import { classifyAnswer, matchesProblem, wordCount } from './intents.js';

/**
 * Deterministic call flow. The agent can only say steps that exist in the
 * approved guide; anything else ends in an offer to create a repair request.
 *
 * Side effects (tickets, notes, SMS) go through `ctx.effects`, so this module
 * can be tested without a database or Twilio.
 */

export const NOT_COVERED = Object.freeze({ code: 'not_covered', label: 'Problema no cubierto por la guía' });

export const OFFER_REASONS = Object.freeze({
  caller_request: 'La persona pidió la solicitud.',
  not_covered: 'El problema no está cubierto por la guía aprobada.',
  no_applicable_step: 'La guía no tiene un paso aplicable para este resultado.',
  step_limit: 'Se alcanzó el límite de pasos por llamada sin resolver el problema.',
  unclear_answers: 'No se obtuvieron respuestas claras durante el diagnóstico.',
});

export const OUTCOME_LABELS = Object.freeze({
  resolved: 'Resuelto durante la llamada',
  ticket_created: 'Solicitud creada',
  ticket_updated: 'Información agregada a una solicitud existente',
  unresolved_no_ticket: 'Sin resolver; la persona no quiso solicitud',
  unresolved_no_answer: 'Sin resolver; sin respuesta clara',
  no_problem_described: 'No se entendió el fallo',
  safety_stop: 'Diagnóstico detenido por condición peligrosa',
  hung_up: 'La llamada terminó antes de cerrar el flujo',
});

const ANSWER_LABELS = { yes: 'sí', no: 'no', resolved: 'se resolvió', interrupted: 'sin respuesta (se pidió la solicitud)' };

export function initialState(machineId) {
  return {
    phase: 'await_problem',
    machineId,
    problem: null,
    attempts: [],
    currentStepId: null,
    reprompts: 0,
    offerReason: null,
    offerDetail: null,
    candidateTicketId: null,
    ticket: null,
    outcome: null,
  };
}

export function spokenTicketId(id) {
  return String(id).replace(/-/g, ' ').split('').filter((c) => c !== ' ').join(' ');
}

function spokenDate(iso) {
  return new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function describeAttempt(attempt, index) {
  const result = attempt.resultText ? `${attempt.resultText}` : `respuesta: ${ANSWER_LABELS[attempt.answer] ?? attempt.answer}`;
  const heard = attempt.heard ? ` (dijo: «${attempt.heard}»)` : '';
  return `${index + 1}. ${attempt.title}: ${result}${heard}`;
}

/** Plain-text summary used for ticket notes and the call log. */
export function buildSummary(state, extra) {
  const lines = [];
  if (state.problem) {
    const desc = state.problem.description ? `«${state.problem.description}» ` : '';
    lines.push(`Problema reportado: ${desc}(${state.problem.label}).`);
  }
  if (state.attempts.length) {
    lines.push(`Pasos intentados: ${state.attempts.map(describeAttempt).join('; ')}.`);
  } else {
    lines.push('Pasos intentados: ninguno.');
  }
  if (state.offerDetail) lines.push(state.offerDetail);
  if (state.offerReason) lines.push(`Motivo: ${OFFER_REASONS[state.offerReason]}`);
  if (extra) lines.push(extra);
  return lines.join(' ');
}

function guideStep(ctx, id) {
  return ctx.config.guide.steps[id];
}

function result(state, say, { end = false, transfer = null } = {}) {
  return { state, say: Array.isArray(say) ? say : [say], end, transfer };
}

function stepPrompt(ctx, state) {
  const step = guideStep(ctx, state.currentStepId);
  return `Paso ${state.attempts.length + 1}. ${step.prompt}`;
}

async function finish(ctx, state, outcome, extra, ticketId) {
  state.phase = 'ended';
  state.outcome = outcome;
  await ctx.effects.finalize({ outcome, summary: buildSummary(state, extra), ticketId: ticketId ?? state.ticket?.id ?? null });
}

// ---------- Entry points ----------

export function startCall(ctx) {
  const { machine } = ctx.config.workshop;
  const state = initialState(machine.id);
  return result(state, [
    `Hola. Soy el asistente de voz del taller para ${machine.spokenName}.`,
    'Describe el fallo en una frase. Si notas humo, chispas u olor a quemado, dilo y detendré el diagnóstico.',
  ]);
}

export async function handleTurn(prevState, input, ctx) {
  const state = structuredClone(prevState);
  if (state.phase === 'ended') return result(state, 'La llamada ya terminó.', { end: true });

  const text = (input.text ?? '').trim();
  const intent = classifyAnswer(text, input.digits);
  if (intent === 'danger') return safetyStop(ctx, state, text);

  switch (state.phase) {
    case 'await_problem':
      return onProblem(ctx, state, text, intent);
    case 'in_step':
      return onStepAnswer(ctx, state, text, intent);
    case 'offer_ticket':
      return onOfferTicket(ctx, state, intent);
    case 'confirm_duplicate':
      return onConfirmDuplicate(ctx, state, intent);
    case 'confirm_resolved_link':
      return onConfirmResolvedLink(ctx, state, text, intent);
    case 'offer_sms':
      return onOfferSms(ctx, state, intent);
    default:
      throw new Error(`Fase desconocida: ${state.phase}`);
  }
}

/** Called when the call ends without the flow reaching a final outcome. */
export async function handleHangup(state, ctx) {
  if (state.phase === 'ended') return;
  await finish(ctx, structuredClone(state), 'hung_up');
}

// ---------- Phases ----------

function maxReprompts(ctx) {
  return ctx.config.workshop.dialog.maxReprompts;
}

async function onProblem(ctx, state, text, intent) {
  const { guide } = ctx.config;

  if (intent === 'resolved') {
    state.problem = null;
    return resolvedFlow(ctx, state, text);
  }

  if (matchesProblem(text, guide.problem.matchers)) {
    state.problem = { code: guide.problem.code, label: guide.problem.label, description: text };
    if (intent === 'ticket') return goToTicket(ctx, state, 'caller_request');
    state.phase = 'in_step';
    state.currentStepId = guide.firstStep;
    state.reprompts = 0;
    const max = ctx.config.workshop.dialog.maxStepsPerCall;
    return result(state, [
      `Entendido: ${guide.problem.label.toLowerCase()}. Seguiré la guía aprobada, un paso a la vez, con un máximo de ${max} ${max === 1 ? 'paso' : 'pasos'} en esta llamada. Si quieres una solicitud de reparación, dilo en cualquier momento.`,
      stepPrompt(ctx, state),
    ]);
  }

  if (intent === 'ticket') {
    state.problem = { ...NOT_COVERED, description: text };
    return goToTicket(ctx, state, 'caller_request');
  }

  // Short or empty answers are more likely recognition problems than new faults.
  if (wordCount(text) < 3) {
    state.reprompts += 1;
    if (state.reprompts > maxReprompts(ctx)) {
      await finish(ctx, state, 'no_problem_described', text ? `Última respuesta: «${text}».` : null);
      return result(state, 'No logré entender el fallo. Puedes volver a llamar cuando quieras. Hasta luego.', { end: true });
    }
    return result(state, 'No te entendí. Describe el fallo en una frase, por ejemplo: el filamento no carga.');
  }

  state.problem = { ...NOT_COVERED, description: text };
  state.reprompts = 0;
  return offerTicket(
    state,
    'not_covered',
    null,
    'Ese problema no está en la guía aprobada para esta máquina, así que no voy a sugerir pasos. ¿Quieres que cree una solicitud de reparación?',
  );
}

function offerTicket(state, reason, detail, question) {
  state.phase = 'offer_ticket';
  state.offerReason = reason;
  state.offerDetail = detail;
  state.currentStepId = null;
  state.reprompts = 0;
  return result(state, question);
}

async function onStepAnswer(ctx, state, text, intent) {
  const step = guideStep(ctx, state.currentStepId);
  const record = (answer, resultText) =>
    state.attempts.push({ stepId: state.currentStepId, title: step.title, answer, heard: text || null, resultText: resultText ?? null });

  if (intent === 'ticket') {
    record('interrupted');
    return goToTicket(ctx, state, 'caller_request');
  }
  if (intent === 'resolved') {
    record('resolved', 'la persona indicó que se resolvió');
    return resolvedFlow(ctx, state, text);
  }
  if (intent === 'repeat') return result(state, stepPrompt(ctx, state));

  if (intent !== 'yes' && intent !== 'no') {
    state.reprompts += 1;
    if (state.reprompts > maxReprompts(ctx)) {
      return offerTicket(
        state,
        'unclear_answers',
        `No hubo respuesta clara al paso «${step.title}».`,
        'No logré entender tus respuestas. ¿Quieres que cree una solicitud de reparación con lo que llevamos?',
      );
    }
    return result(state, 'No te entendí. Responde sí o no, o di repite para escuchar el paso otra vez.');
  }

  state.reprompts = 0;
  const outcome = intent === 'yes' ? step.onYes : step.onNo;
  record(intent, step.results?.[intent]);

  if (outcome.resolved) return resolvedFlow(ctx, state, text);

  if (outcome.noApplicableStep) {
    return offerTicket(
      state,
      'no_applicable_step',
      outcome.noApplicableStep,
      `Anotado. ${outcome.noApplicableStep} No tengo un paso aprobado para esto, así que no voy a improvisar. ¿Quieres que cree una solicitud de reparación con lo que ya intentamos?`,
    );
  }

  const max = ctx.config.workshop.dialog.maxStepsPerCall;
  if (state.attempts.length >= max) {
    return offerTicket(
      state,
      'step_limit',
      null,
      `Anotado. Ya hicimos ${max} ${max === 1 ? 'paso' : 'pasos'}, que es el máximo por llamada, y el problema sigue. ¿Quieres que cree una solicitud de reparación con los pasos intentados?`,
    );
  }

  state.currentStepId = outcome.next;
  return result(state, ['Anotado.', stepPrompt(ctx, state)]);
}

async function onOfferTicket(ctx, state, intent) {
  if (intent === 'yes' || intent === 'ticket') return goToTicket(ctx, state, state.offerReason);
  if (intent === 'resolved') return resolvedFlow(ctx, state, null);
  if (intent === 'no') {
    await finish(ctx, state, 'unresolved_no_ticket');
    return result(
      state,
      'De acuerdo, no crearé una solicitud. Registré los pasos intentados en el historial de esta llamada. Hasta luego.',
      { end: true },
    );
  }
  if (intent === 'repeat') return result(state, '¿Quieres que cree una solicitud de reparación? Responde sí o no.');
  state.reprompts += 1;
  if (state.reprompts > maxReprompts(ctx)) {
    await finish(ctx, state, 'unresolved_no_answer');
    return result(
      state,
      'No recibí una respuesta clara, así que no crearé la solicitud. Registré los pasos en el historial de la llamada. Hasta luego.',
      { end: true },
    );
  }
  return result(state, 'No te entendí. ¿Quieres que cree una solicitud de reparación? Responde sí o no.');
}

async function goToTicket(ctx, state, reason) {
  state.offerReason = reason;
  state.currentStepId = null;
  state.reprompts = 0;
  if (!state.problem) state.problem = { ...NOT_COVERED, description: null };

  const candidate = await ctx.effects.findOpenTicket({ machineId: state.machineId, problemCode: state.problem.code });
  if (candidate) {
    state.phase = 'confirm_duplicate';
    state.candidateTicketId = candidate.id;
    return result(
      state,
      `Ya hay una solicitud abierta para esta máquina y este problema: la ${spokenTicketId(candidate.id)}, registrada el ${spokenDate(candidate.created_at)}. ¿Se trata del mismo caso?`,
    );
  }
  return createTicketAndContinue(ctx, state, null);
}

async function createTicketAndContinue(ctx, state, extraNote) {
  const summary = buildSummary(state, extraNote);
  const ticket = await ctx.effects.createTicket({
    machineId: state.machineId,
    problemCode: state.problem.code,
    problemLabel: state.problem.label,
    description: state.problem.description,
    reason: state.offerReason,
    note: { kind: 'call_summary', body: summary, steps: state.attempts },
  });
  state.ticket = { id: ticket.id, action: 'created' };
  return afterTicket(ctx, state, `Creé la solicitud ${spokenTicketId(ticket.id)} con los pasos que intentamos.`);
}

async function onConfirmDuplicate(ctx, state, intent) {
  const candidateId = state.candidateTicketId;
  if (intent === 'yes') {
    await ctx.effects.appendNote({
      ticketId: candidateId,
      kind: 'follow_up_call',
      body: buildSummary(state),
      steps: state.attempts,
    });
    state.ticket = { id: candidateId, action: 'updated' };
    return afterTicket(ctx, state, `Agregué la información de esta llamada a la solicitud ${spokenTicketId(candidateId)}.`);
  }
  if (intent === 'no' || intent === 'ticket') {
    return createTicketAndContinue(ctx, state, `La persona indicó que no es el mismo caso que ${candidateId}.`);
  }
  if (intent === 'repeat') return result(state, `¿Es el mismo caso que la solicitud ${spokenTicketId(candidateId)}? Responde sí o no.`);
  state.reprompts += 1;
  if (state.reprompts > maxReprompts(ctx)) {
    return createTicketAndContinue(ctx, state, `Posible duplicado de ${candidateId}; la persona no lo confirmó.`);
  }
  return result(state, `No te entendí. ¿Es el mismo caso que la solicitud ${spokenTicketId(candidateId)}? Responde sí o no.`);
}

async function afterTicket(ctx, state, sentence) {
  state.reprompts = 0;
  if (await ctx.effects.smsAvailable()) {
    state.phase = 'offer_sms';
    return result(state, [sentence, '¿Quieres que te envíe el número de solicitud por SMS?']);
  }
  return closing(ctx, state, [sentence]);
}

async function onOfferSms(ctx, state, intent) {
  const id = state.ticket.id;
  if (intent === 'yes') {
    const sms = await ctx.effects.sendSms({
      purpose: 'ticket',
      body: ticketSmsBody(ctx, state),
    });
    let sentence;
    if (sms.ok && sms.simulated) sentence = 'Simulación: aquí se enviaría el SMS. No se envió ningún mensaje real.';
    else if (sms.ok) sentence = 'Twilio aceptó el SMS para envío.';
    else sentence = `No pude enviar el SMS. Tu número de solicitud es ${spokenTicketId(id)}.`;
    return closing(ctx, state, [sentence], sms.ok ? null : 'El SMS no se pudo enviar.');
  }
  if (intent === 'no') return closing(ctx, state, [`De acuerdo. Tu número de solicitud es ${spokenTicketId(id)}.`]);
  if (intent === 'repeat') return result(state, '¿Quieres que te envíe el número de solicitud por SMS? Responde sí o no.');
  state.reprompts += 1;
  if (state.reprompts > maxReprompts(ctx)) {
    return closing(ctx, state, [`No enviaré el SMS. Tu número de solicitud es ${spokenTicketId(id)}.`]);
  }
  return result(state, 'No te entendí. ¿Quieres el número de solicitud por SMS? Responde sí o no.');
}

export function ticketSmsBody(ctx, state) {
  const { workshop } = ctx.config;
  return `${workshop.workshopName}: solicitud ${state.ticket.id} registrada para ${workshop.machine.id} (${state.problem.label}). El personal del taller la revisará.`;
}

async function closing(ctx, state, sentences, extra) {
  const responseTimes = ctx.config.workshop.pending?.responseTimes;
  const timeSentence =
    typeof responseTimes === 'string' && responseTimes.trim()
      ? responseTimes.trim()
      : 'No puedo indicarte tiempos de atención.';
  const outcome = state.ticket.action === 'updated' ? 'ticket_updated' : 'ticket_created';
  await finish(ctx, state, outcome, extra);
  return result(state, [...sentences, `El personal del taller revisará la solicitud. ${timeSentence} Gracias por llamar.`], { end: true });
}

// ---------- Resolved ----------

async function resolvedFlow(ctx, state, text) {
  state.currentStepId = null;
  state.reprompts = 0;
  state.offerReason = null;
  const candidate = await ctx.effects.findOpenTicket({ machineId: state.machineId, problemCode: state.problem?.code ?? null });
  if (candidate) {
    state.phase = 'confirm_resolved_link';
    state.candidateTicketId = candidate.id;
    state.resolvedHeard = text || null;
    return result(
      state,
      `Me alegra que se haya resuelto. Hay una solicitud abierta para esta máquina, la ${spokenTicketId(candidate.id)}. ¿Es el mismo caso? Si lo es, anotaré que ya se resolvió; el personal decidirá si la cierra.`,
    );
  }
  await finish(ctx, state, 'resolved');
  return result(
    state,
    'Me alegra que se haya resuelto. Registré el resultado de la llamada y no crearé ninguna solicitud. Hasta luego.',
    { end: true },
  );
}

async function onConfirmResolvedLink(ctx, state, text, intent) {
  const candidateId = state.candidateTicketId;
  if (intent === 'yes') {
    await ctx.effects.appendNote({
      ticketId: candidateId,
      kind: 'caller_reports_resolved',
      body: buildSummary(state, 'Quien llamó indica que el problema se resolvió. El estado no se cambió automáticamente.'),
      steps: state.attempts,
    });
    await finish(ctx, state, 'resolved', `Se anotó en ${candidateId} que quien llamó lo reporta resuelto.`, candidateId);
    return result(
      state,
      `Anoté en la solicitud ${spokenTicketId(candidateId)} que el problema se resolvió. Su estado no cambia: el personal del taller la revisará y decidirá si la cierra. Hasta luego.`,
      { end: true },
    );
  }
  if (intent === 'repeat') return result(state, `¿Es el mismo caso que la solicitud ${spokenTicketId(candidateId)}? Responde sí o no.`);
  if (intent === 'no' || state.reprompts >= maxReprompts(ctx)) {
    await finish(ctx, state, 'resolved');
    return result(state, 'Entendido. Registré el resultado de la llamada sin modificar esa solicitud. Hasta luego.', { end: true });
  }
  state.reprompts += 1;
  return result(state, `No te entendí. ¿Es el mismo caso que la solicitud ${spokenTicketId(candidateId)}? Responde sí o no.`);
}

// ---------- Safety ----------

async function safetyStop(ctx, state, text) {
  const { safety } = ctx.config;
  state.currentStepId = null;
  state.safetyReport = text || null;
  const say = [safety.procedureMessage];
  let transfer = null;
  let extra = `Condición peligrosa reportada: «${text}».`;
  const contact = safety.contactName || 'el contacto de seguridad del taller';

  if (safety.mode === 'dial' && safety.contactPhone) {
    if (ctx.channel === 'simulated') {
      say.push(`Simulación: aquí se transferiría la llamada a ${contact}. No se hizo ninguna llamada real.`);
      extra += ' Escalamiento por llamada simulado.';
    } else {
      say.push(`Te voy a comunicar con ${contact}.`);
      transfer = { number: safety.contactPhone };
      extra += ' Se intentó transferir la llamada al contacto de seguridad.';
    }
  } else if (safety.mode === 'sms' && safety.contactPhone && (await ctx.effects.smsAvailable({ forEscalation: true }))) {
    const sms = await ctx.effects.sendSms({
      purpose: 'safety_alert',
      to: safety.contactPhone,
      body: `ALERTA de seguridad en ${ctx.config.workshop.machine.id}. Quien llama reporta: «${text}». Revisa la máquina en persona.`,
    });
    if (sms.ok && sms.simulated) {
      say.push('Simulación: aquí se enviaría un SMS de alerta al contacto de seguridad. No se envió ningún mensaje real, así que no he avisado a nadie.');
      extra += ' Alerta SMS simulada.';
    } else if (sms.ok) {
      say.push(`Twilio aceptó un SMS de alerta para ${contact}. Eso no confirma que lo haya leído; si puedes, avisa también en persona a alguien del taller.`);
      extra += ' Twilio aceptó la alerta SMS.';
    } else {
      say.push('No pude enviar la alerta, así que no he avisado a nadie. Avisa directamente a una persona responsable del taller.');
      extra += ' La alerta SMS falló.';
    }
  } else {
    say.push('El taller no tiene configurado un contacto de escalamiento en este sistema, así que no he avisado a nadie. Avisa directamente a una persona responsable del taller.');
    extra += ' No hay contacto de escalamiento configurado; no se avisó a nadie.';
  }

  await finish(ctx, state, 'safety_stop', extra);
  return result(state, say, { end: true, transfer });
}
