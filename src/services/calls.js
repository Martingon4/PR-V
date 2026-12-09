import { startCall, handleTurn, handleHangup } from '../engine/dialog.js';
import { maskPhone } from '../store.js';
import { isE164, createSimulatedSmsSender } from './sms.js';

export class TurnMismatchError extends Error {}

/**
 * Connects the dialog engine with storage and SMS. Shared by the Twilio voice
 * webhooks and the browser simulator so both follow exactly the same rules.
 */
export class CallService {
  constructor({ config, store, smsSender }) {
    this.config = config;
    this.store = store;
    this.smsSender = smsSender;
    this.locks = new Map();
  }

  /** Serializes work per call so concurrent retries cannot double-apply a turn. */
  async #withLock(callSid, fn) {
    const previous = this.locks.get(callSid) ?? Promise.resolve();
    const run = previous.catch(() => {}).then(fn);
    this.locks.set(callSid, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(callSid) === run) this.locks.delete(callSid);
    }
  }

  #context(call, callerNumber) {
    const { config, store } = this;
    const callSid = call.call_sid;
    const channel = call.channel;
    const simOptions = call.state.simOptions ?? {};
    const sender = channel === 'simulated' ? createSimulatedSmsSender(simOptions.sms) : this.smsSender;
    const statuses = config.workshop.tickets.duplicateCheckStatuses;

    return {
      config,
      channel,
      callSid,
      effects: {
        findOpenTicket: async ({ machineId, problemCode }) => store.findOpenTicket({ machineId, problemCode, statuses }),
        createTicket: async (payload) =>
          store.createTicket({
            ...payload,
            idempotencyKey: `${callSid}:ticket`,
            idPrefix: config.workshop.tickets.idPrefix,
            channel,
            callerMasked: maskPhone(callerNumber),
            callSid,
          }).ticket,
        appendNote: async ({ ticketId, kind, body, steps }) =>
          store.appendNote({ ticketId, kind, body, steps, callSid, idempotencyKey: `${callSid}:note:${kind}:${ticketId}` }),
        smsAvailable: async ({ forEscalation = false } = {}) => {
          if (!sender) return false;
          if (forEscalation) return true;
          return channel === 'simulated' || isE164(callerNumber);
        },
        sendSms: async ({ purpose, to, body }) => {
          const target = to ?? callerNumber;
          const idempotencyKey = `${callSid}:sms:${purpose}`;
          const previous = store.getMessage(idempotencyKey);
          if (previous) return { ok: previous.ok, simulated: previous.simulated, sid: previous.provider_sid };
          if (!sender) return { ok: false, simulated: channel === 'simulated', error: 'SMS no configurado' };
          const res = await sender({ to: target, body });
          store.recordMessage({
            idempotencyKey,
            purpose,
            toMasked: maskPhone(target),
            ok: res.ok,
            simulated: res.simulated,
            providerSid: res.sid,
            error: res.error,
          });
          return res;
        },
        finalize: async ({ outcome, summary, ticketId }) => store.finalizeCall({ callSid, outcome, summary, ticketId }),
      },
    };
  }

  #response(res, turn) {
    return { say: res.say, end: res.end, transfer: res.transfer, nextTurn: turn + 1 };
  }

  /**
   * Starts a call. If Twilio repeats the initial webhook, the stored greeting
   * is returned instead of starting over.
   */
  async begin({ callSid, channel, callerNumber, simOptions }) {
    return this.#withLock(callSid, async () => {
      const cached = this.store.getTurnResponse(callSid, 0);
      if (cached) return cached;
      const start = startCall({ config: this.config });
      const state = { ...start.state, simOptions: channel === 'simulated' ? simOptions ?? {} : undefined };
      this.store.createCall({
        callSid,
        channel,
        callerMasked: maskPhone(callerNumber),
        machineId: this.config.workshop.machine.id,
        state,
      });
      const response = this.#response(start, 0);
      this.store.saveTurn({
        callSid,
        turn: 0,
        state,
        transcriptEntries: start.say.map((text) => ({ role: 'agent', text })),
        response,
      });
      return response;
    });
  }

  async turn({ callSid, turn, text, digits, callerNumber }) {
    return this.#withLock(callSid, async () => {
      const call = this.store.getCall(callSid);
      if (!call) throw new TurnMismatchError('Llamada desconocida');
      if (turn < call.next_turn) {
        const cached = this.store.getTurnResponse(callSid, turn);
        if (cached) return cached;
      }
      if (turn !== call.next_turn) throw new TurnMismatchError(`Turno ${turn} inesperado; se esperaba ${call.next_turn}`);

      const ctx = this.#context(call, callerNumber);
      const res = await handleTurn(call.state, { text, digits }, ctx);
      const response = this.#response(res, turn);
      const heard = text || (digits ? `[tecla ${digits}]` : '[silencio]');
      this.store.saveTurn({
        callSid,
        turn,
        state: { ...res.state, simOptions: call.state.simOptions },
        transcriptEntries: [{ role: 'caller', text: heard }, ...res.say.map((t) => ({ role: 'agent', text: t }))],
        response,
      });
      return response;
    });
  }

  /** Records the outcome when the caller hangs up mid-flow. Never creates tickets. */
  async hangup({ callSid }) {
    return this.#withLock(callSid, async () => {
      const call = this.store.getCall(callSid);
      if (!call) return;
      await handleHangup(call.state, this.#context(call, null));
      this.store.markCallEnded(callSid);
    });
  }

  /** Result of a <Dial> transfer to the safety contact. */
  async recordDialResult({ callSid, dialStatus }) {
    const answered = dialStatus === 'completed' || dialStatus === 'answered';
    const text = answered
      ? 'La transferencia al contacto de seguridad fue atendida.'
      : `La transferencia al contacto de seguridad no se completó (${dialStatus || 'sin estado'}); no se avisó a nadie.`;
    this.store.appendCallSummary(callSid, text);
    this.store.appendTranscript(callSid, [{ role: 'system', text }]);
    return answered;
  }
}
