import express from 'express';
import { randomUUID } from 'node:crypto';
import { TICKET_STATUSES } from '../config.js';
import { OUTCOME_LABELS, OFFER_REASONS } from '../engine/dialog.js';
import { TurnMismatchError } from '../services/calls.js';
import { requireJson } from '../auth.js';

const SIM_SMS_MODES = new Set(['off', 'success', 'failure']);

/** Configuration visible to staff. Never includes secrets or full phone numbers. */
function publicConfig(config) {
  const { workshop, guide, twilio, safety } = config;
  return {
    workshop: {
      name: workshop.workshopName,
      machine: workshop.machine,
      dialog: workshop.dialog,
      duplicateCheckStatuses: workshop.tickets.duplicateCheckStatuses,
      voice: { language: workshop.voice.language, ttsVoice: workshop.voice.ttsVoice },
      pending: workshop.pending,
    },
    guide: {
      approval: guide.approval,
      problem: { code: guide.problem.code, label: guide.problem.label },
      firstStep: guide.firstStep,
      steps: guide.steps,
    },
    twilio: {
      voiceWebhooksSigned: Boolean(twilio.authToken),
      smsConfigured: twilio.smsConfigured,
      phoneNumberConfigured: Boolean(twilio.phoneNumber),
      publicBaseUrl: config.publicBaseUrl,
    },
    safety: {
      procedureMessage: safety.procedureMessage,
      mode: safety.mode,
      contactName: safety.contactName,
      contactConfigured: Boolean(safety.contactPhone),
    },
    statuses: TICKET_STATUSES,
    outcomeLabels: OUTCOME_LABELS,
    reasonLabels: OFFER_REASONS,
  };
}

export function apiRouter({ store, callService, config }) {
  const router = express.Router();
  router.use(express.json({ limit: '20kb' }), requireJson);

  router.get('/config', (req, res) => res.json(publicConfig(config)));

  router.get('/tickets', (req, res) => res.json(store.listTickets()));

  router.get('/tickets/:id', (req, res) => {
    const ticket = store.getTicketDetail(req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Solicitud no encontrada' });
    res.json(ticket);
  });

  // Status changes are a staff action; the voice agent has no route to this.
  router.post('/tickets/:id/status', (req, res) => {
    const { status, note } = req.body ?? {};
    if (!TICKET_STATUSES.includes(status)) return res.status(400).json({ error: 'Estado inválido' });
    if (!store.getTicket(req.params.id)) return res.status(404).json({ error: 'Solicitud no encontrada' });
    const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 2000) : null;
    const ticket = store.setStatus({ ticketId: req.params.id, status, changedBy: req.staffUser, note: cleanNote });
    res.json(ticket);
  });

  router.post('/tickets/:id/notes', (req, res) => {
    const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 2000) : '';
    if (!body) return res.status(400).json({ error: 'La nota está vacía' });
    if (!store.getTicket(req.params.id)) return res.status(404).json({ error: 'Solicitud no encontrada' });
    store.appendNote({ ticketId: req.params.id, author: `staff:${req.staffUser}`, kind: 'staff_note', body });
    res.status(201).json(store.getTicketDetail(req.params.id));
  });

  router.get('/calls', (req, res) => res.json(store.listCalls()));

  router.get('/calls/:sid', (req, res) => {
    const call = store.getCall(req.params.sid);
    if (!call) return res.status(404).json({ error: 'Llamada no encontrada' });
    const { state, ...rest } = call;
    res.json({ ...rest, attempts: state.attempts, problem: state.problem, phase: state.phase });
  });

  // ---------- Browser simulator (no Twilio involved) ----------

  router.post('/sim/calls', async (req, res) => {
    const sms = SIM_SMS_MODES.has(req.body?.sms) ? req.body.sms : 'off';
    const callSid = `SIM-${randomUUID()}`;
    const response = await callService.begin({ callSid, channel: 'simulated', callerNumber: null, simOptions: { sms } });
    res.status(201).json({ callSid, ...response });
  });

  router.post('/sim/calls/:sid/turns', async (req, res) => {
    const { sid } = req.params;
    if (!sid.startsWith('SIM-')) return res.status(400).json({ error: 'Solo llamadas simuladas' });
    const turn = Number.parseInt(req.body?.turn, 10);
    const text = typeof req.body?.text === 'string' ? req.body.text.slice(0, 500) : '';
    const digits = typeof req.body?.digits === 'string' ? req.body.digits.slice(0, 1) : '';
    try {
      res.json(await callService.turn({ callSid: sid, turn, text, digits, callerNumber: null }));
    } catch (err) {
      if (err instanceof TurnMismatchError) return res.status(409).json({ error: err.message });
      throw err;
    }
  });

  router.post('/sim/calls/:sid/hangup', async (req, res) => {
    if (!req.params.sid.startsWith('SIM-')) return res.status(400).json({ error: 'Solo llamadas simuladas' });
    await callService.hangup({ callSid: req.params.sid });
    res.sendStatus(204);
  });

  return router;
}
