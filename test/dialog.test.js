import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, runCall, said, fakeSender } from './helpers.js';

const DEMO_PATH = ['El filamento no carga', 'Sí', 'No, sigue sin cargar', 'Sí, gira'];

test('demo: three steps without fixing it, then a ticket with the attempted steps', async () => {
  const { store, service } = setup();
  const r = await runCall(service, 'CA1', [...DEMO_PATH, 'Sí']);

  assert.match(said(r[1]), /Paso 1\./);
  assert.match(said(r[2]), /Paso 2\./);
  assert.match(said(r[3]), /Paso 3\./);
  assert.match(said(r[4]), /máximo por llamada/);
  assert.equal(r[4].end, false);
  assert.match(said(r[5]), /Creé la solicitud T 0 0 0 1/);
  assert.doesNotMatch(said(r[5]), /SMS/, 'no SMS offer when Twilio SMS is not configured');
  assert.equal(r[5].end, true);

  const [ticket] = store.listTickets();
  assert.equal(ticket.id, 'T-0001');
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.machine_id, 'DemoFDM-01');
  assert.equal(ticket.reason, 'step_limit');
  const detail = store.getTicketDetail('T-0001');
  assert.equal(detail.notes[0].steps.length, 3);
  assert.equal(store.getCall('CA1').outcome, 'ticket_created');
});

test('never proposes more steps than the configured limit', async () => {
  const { service } = setup({ env: { MAX_STEPS_PER_CALL: '2' } });
  const r = await runCall(service, 'CA2', ['El filamento no carga', 'Sí', 'No']);
  assert.match(said(r[3]), /Ya hicimos 2 pasos/);
  assert.doesNotMatch(said(r[3]), /Paso 3/);
});

test('resolved during the call: no ticket, outcome recorded', async () => {
  const { store, service } = setup();
  const r = await runCall(service, 'CA3', ['El filamento no carga', 'Sí', 'Sí, ya carga']);
  assert.match(said(r[3]), /no crearé ninguna solicitud/);
  assert.equal(r[3].end, true);
  assert.equal(store.listTickets().length, 0);
  const call = store.getCall('CA3');
  assert.equal(call.outcome, 'resolved');
  assert.match(call.summary, /Cortar la punta/);
});

test('no applicable step in the guide: offers a ticket instead of improvising', async () => {
  const { service } = setup();
  const r = await runCall(service, 'CA4', ['El filamento no carga', 'No']);
  assert.match(said(r[2]), /no voy a improvisar/);
  assert.match(said(r[2]), /¿Quieres que cree una solicitud/);
});

test('problem not covered by the guide: offers a ticket, creates it on yes', async () => {
  const { store, service } = setup();
  const r = await runCall(service, 'CA5', ['La cama caliente no calienta nada', 'Sí']);
  assert.match(said(r[1]), /no está en la guía aprobada/);
  assert.doesNotMatch(said(r[1]), /Paso/);
  const [ticket] = store.listTickets();
  assert.equal(ticket.problem_code, 'not_covered');
  assert.equal(ticket.reason, 'not_covered');
});

test('caller asks for a ticket in the middle of the diagnosis', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA6', ['El filamento no carga', 'Mejor crea una solicitud']);
  const [ticket] = store.listTickets();
  assert.equal(ticket.reason, 'caller_request');
});

test('declining the ticket records the call but creates nothing', async () => {
  const { store, service } = setup();
  const r = await runCall(service, 'CA7', [...DEMO_PATH, 'No']);
  assert.equal(r[5].end, true);
  assert.equal(store.listTickets().length, 0);
  assert.equal(store.getCall('CA7').outcome, 'unresolved_no_ticket');
});

test('open ticket for the same case: asks, then appends a note instead of creating one', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA8', [...DEMO_PATH, 'Sí']);
  const r = await runCall(service, 'CA9', [...DEMO_PATH, 'Sí', 'Sí, es el mismo']);
  assert.match(said(r[5]), /Ya hay una solicitud abierta.*T 0 0 0 1.*¿Se trata del mismo caso\?/);
  assert.match(said(r[6]), /Agregué la información/);
  assert.equal(store.listTickets().length, 1);
  const detail = store.getTicketDetail('T-0001');
  assert.equal(detail.notes.length, 2);
  assert.equal(detail.notes[1].kind, 'follow_up_call');
  assert.equal(store.getCall('CA9').outcome, 'ticket_updated');
});

test('open ticket but a different case: creates a new ticket', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA10', [...DEMO_PATH, 'Sí']);
  await runCall(service, 'CA11', [...DEMO_PATH, 'Sí', 'No, es otro']);
  assert.deepEqual(store.listTickets().map((t) => t.id), ['T-0002', 'T-0001']);
});

test('duplicate check also covers in_progress tickets (configurable)', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA12', [...DEMO_PATH, 'Sí']);
  store.setStatus({ ticketId: 'T-0001', status: 'in_progress', changedBy: 'ana' });
  const r = await runCall(service, 'CA13', [...DEMO_PATH, 'Sí']);
  assert.match(said(r[5]), /Ya hay una solicitud abierta/);

  store.setStatus({ ticketId: 'T-0001', status: 'resolved', changedBy: 'ana' });
  const r2 = await runCall(service, 'CA14', [...DEMO_PATH, 'Sí']);
  assert.match(said(r2[5]), /Creé la solicitud T 0 0 0 2/);
});

test('caller says it was fixed: note added, status untouched', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA15', [...DEMO_PATH, 'Sí']);
  const r = await runCall(service, 'CA16', ['Ya se resolvió', 'Sí']);
  assert.match(said(r[1]), /el personal decidirá si la cierra/);
  assert.match(said(r[2]), /Su estado no cambia/);
  const detail = store.getTicketDetail('T-0001');
  assert.equal(detail.status, 'open');
  assert.equal(detail.notes.at(-1).kind, 'caller_reports_resolved');
});

test('agent never changes ticket status in any flow', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA17', [...DEMO_PATH, 'Sí']);
  await runCall(service, 'CA18', ['El filamento no carga', 'Sí', 'Ya carga', 'Sí']);
  const history = store.getTicketDetail('T-0001').history;
  assert.deepEqual(history.map((h) => [h.to_status, h.changed_by]), [['open', 'agent']]);
});

test('SMS is offered only when configured, and confirmed only after Twilio success', async () => {
  const sender = fakeSender();
  const { config, service } = setup({ smsSender: sender });
  config.twilio.smsConfigured = true;
  const r = await runCall(service, 'CA19', [...DEMO_PATH, 'Sí', 'Sí']);
  assert.match(said(r[5]), /¿Quieres que te envíe el número de solicitud por SMS\?/);
  assert.match(said(r[6]), /Twilio aceptó el SMS/);
  assert.equal(sender.sent.length, 1);
  assert.equal(sender.sent[0].to, '+15555550100');
  assert.doesNotMatch(sender.sent[0].body, /hora|día|minuto/i, 'SMS must not promise times');
});

test('SMS failure is reported honestly', async () => {
  const sender = fakeSender({ ok: false });
  const { service } = setup({ smsSender: sender });
  const r = await runCall(service, 'CA20', [...DEMO_PATH, 'Sí', 'Sí']);
  assert.match(said(r[6]), /No pude enviar el SMS/);
  assert.doesNotMatch(said(r[6]), /aceptó/);
});

test('no SMS offer when the caller number is not usable', async () => {
  const { service } = setup({ smsSender: fakeSender() });
  const r = await runCall(service, 'CA21', [...DEMO_PATH, 'Sí'], { callerNumber: 'anonymous' });
  assert.doesNotMatch(said(r[5]), /SMS/);
  assert.equal(r[5].end, true);
});

test('danger stops the diagnosis; without contact it says nobody was notified', async () => {
  const { store, service } = setup();
  const r = await runCall(service, 'CA22', ['El filamento no carga', 'Espera, sale humo del extrusor']);
  assert.equal(r[2].end, true);
  assert.match(said(r[2]), /Detén el diagnóstico/);
  assert.match(said(r[2]), /no he avisado a nadie/);
  assert.equal(r[2].transfer, null);
  assert.equal(store.getCall('CA22').outcome, 'safety_stop');
  assert.equal(store.listTickets().length, 0);
});

test('danger with dial escalation transfers the call without claiming anyone was told', async () => {
  const { service } = setup({ env: { SAFETY_ESCALATION_MODE: 'dial', SAFETY_CONTACT_PHONE: '+15555550199' } });
  const r = await runCall(service, 'CA23', ['Huele a quemado']);
  assert.deepEqual(r[1].transfer, { number: '+15555550199' });
  assert.doesNotMatch(said(r[1]), /avisé/);
});

test('danger with SMS escalation confirms only after Twilio success', async () => {
  const env = { SAFETY_ESCALATION_MODE: 'sms', SAFETY_CONTACT_PHONE: '+15555550199', SAFETY_CONTACT_NAME: 'Ana' };
  const ok = setup({ env, smsSender: fakeSender() });
  const r1 = await runCall(ok.service, 'CA24', ['Hay chispas en la fuente']);
  assert.match(said(r1[1]), /Twilio aceptó un SMS de alerta para Ana/);

  const failing = setup({ env, smsSender: fakeSender({ ok: false }) });
  const r2 = await runCall(failing.service, 'CA25', ['Hay chispas en la fuente']);
  assert.match(said(r2[1]), /no he avisado a nadie/);
});

test('retried webhook for the same turn returns the cached answer and creates one ticket', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA26', DEMO_PATH);
  const first = await service.turn({ callSid: 'CA26', turn: 5, text: 'Sí', digits: '' });
  const retry = await service.turn({ callSid: 'CA26', turn: 5, text: 'Sí', digits: '' });
  assert.deepEqual(retry, first);
  assert.equal(store.listTickets().length, 1);
});

test('concurrent duplicate webhooks still create a single ticket', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA27', DEMO_PATH);
  const [a, b] = await Promise.all([
    service.turn({ callSid: 'CA27', turn: 5, text: 'Sí', digits: '' }),
    service.turn({ callSid: 'CA27', turn: 5, text: 'Sí', digits: '' }),
  ]);
  assert.deepEqual(a, b);
  assert.equal(store.listTickets().length, 1);
});

test('createTicket is idempotent per key at the storage level', () => {
  const { store } = setup();
  const payload = { idempotencyKey: 'k1', machineId: 'DemoFDM-01', problemCode: 'p', problemLabel: 'P', channel: 'phone' };
  const a = store.createTicket(payload);
  const b = store.createTicket(payload);
  assert.equal(a.created, true);
  assert.equal(b.created, false);
  assert.equal(a.ticket.id, b.ticket.id);
});

test('hang-up mid-diagnosis is logged and never creates a ticket', async () => {
  const { store, service } = setup();
  await runCall(service, 'CA28', ['El filamento no carga', 'Sí']);
  await service.hangup({ callSid: 'CA28' });
  assert.equal(store.getCall('CA28').outcome, 'hung_up');
  assert.equal(store.listTickets().length, 0);
});

test('never promises response or repair times', async () => {
  const { service } = setup();
  const r = await runCall(service, 'CA29', [...DEMO_PATH, 'Sí']);
  const all = r.map(said).join(' ');
  assert.doesNotMatch(all, /\b(minutos|horas|mañana|hoy mismo|pronto|en breve)\b/i);
  assert.match(all, /No puedo indicarte tiempos de atención/);
});

test('simulated channel: fake SMS is labelled as simulated', async () => {
  const { service } = setup();
  const start = await service.begin({ callSid: 'SIM-1', channel: 'simulated', callerNumber: null, simOptions: { sms: 'success' } });
  let turn = start.nextTurn;
  let last;
  for (const text of [...DEMO_PATH, 'Sí', 'Sí']) {
    last = await service.turn({ callSid: 'SIM-1', turn, text, digits: '' });
    turn = last.nextTurn;
  }
  assert.match(said(last), /Simulación: aquí se enviaría el SMS. No se envió ningún mensaje real/);
});
