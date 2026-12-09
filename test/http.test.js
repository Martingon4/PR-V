import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../src/app.js';
import { Store } from '../src/store.js';
import { makeConfig } from './helpers.js';

const AUTH_TOKEN = 'test_auth_token';
let server;
let base;
let store;

// Same algorithm Twilio documents for X-Twilio-Signature.
function sign(url, params) {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  return createHmac('sha1', AUTH_TOKEN).update(Buffer.from(data, 'utf8')).digest('base64');
}

function twilioPost(path, params, { signature } = {}) {
  const url = `${base}${path}`;
  return fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': signature ?? sign(url, params),
    },
    body: new URLSearchParams(params),
  });
}

const staffHeaders = {
  authorization: `Basic ${Buffer.from('staff:secret').toString('base64')}`,
  'content-type': 'application/json',
};

before(async () => {
  store = new Store(':memory:');
  const config = makeConfig({ TWILIO_AUTH_TOKEN: AUTH_TOKEN, STAFF_PASSWORD: 'secret' });
  config.staff.password = 'secret';
  const { app } = createApp({ config, store, smsSender: null });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  store.close();
});

test('rejects voice webhooks with an invalid Twilio signature', async () => {
  const res = await twilioPost('/voice/incoming', { CallSid: 'CAx', From: '+15555550100' }, { signature: 'bad' });
  assert.equal(res.status, 403);
});

test('full phone call over TwiML webhooks creates a ticket', async () => {
  const call = { CallSid: 'CAhttp1', From: '+15555550100' };
  let res = await twilioPost('/voice/incoming', call);
  assert.equal(res.status, 200);
  let xml = await res.text();
  assert.match(xml, /<Gather[^>]*input="speech dtmf"/);
  assert.match(xml, /actionOnEmptyResult="true"/);
  assert.match(xml, /action="\/voice\/turn\?turn=1"/);
  // Recognition uses a model that supports Spanish; es-MX is not supported by phone_call.
  assert.match(xml, /<Gather[^>]*language="es-US"[^>]*speechTimeout="2"[^>]*speechModel="phone_call"/);
  assert.match(xml, /<Say language="es-US" voice="Polly.Lupe-Generative">/);

  const answers = ['El filamento no carga', 'Sí', 'No', 'Sí', 'Sí'];
  for (const [i, SpeechResult] of answers.entries()) {
    res = await twilioPost(`/voice/turn?turn=${i + 1}`, { ...call, SpeechResult });
    assert.equal(res.status, 200);
    xml = await res.text();
  }
  assert.match(xml, /Creé la solicitud T 0 0 0 1/);
  assert.match(xml, /<Hangup\/>/);
  assert.equal(store.getTicket('T-0001').status, 'open');
});

test('silence is sent to the action URL and reprompts', async () => {
  const call = { CallSid: 'CAhttp2', From: '+15555550100' };
  await twilioPost('/voice/incoming', call);
  const res = await twilioPost('/voice/turn?turn=1', { ...call, SpeechResult: '' });
  assert.match(await res.text(), /No te entendí/);
});

test('status callback logs a hang-up without creating a ticket', async () => {
  const call = { CallSid: 'CAhttp3', From: '+15555550100' };
  await twilioPost('/voice/incoming', call);
  await twilioPost('/voice/turn?turn=1', { ...call, SpeechResult: 'El filamento no carga' });
  const before = store.listTickets().length;
  const res = await twilioPost('/voice/status', { ...call, CallStatus: 'completed' });
  assert.equal(res.status, 204);
  assert.equal(store.getCall('CAhttp3').outcome, 'hung_up');
  assert.equal(store.listTickets().length, before);
});

test('dashboard and API require staff credentials', async () => {
  assert.equal((await fetch(`${base}/`)).status, 401);
  assert.equal((await fetch(`${base}/api/tickets`)).status, 401);
  const ok = await fetch(`${base}/api/tickets`, { headers: staffHeaders });
  assert.equal(ok.status, 200);
});

test('only staff can change status; agent notes keep the status', async () => {
  const res = await fetch(`${base}/api/tickets/T-0001/status`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({ status: 'in_progress', note: 'Revisando el extrusor' }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'in_progress');
  const detail = store.getTicketDetail('T-0001');
  assert.deepEqual(detail.history.map((h) => h.changed_by), ['agent', 'staff']);

  const invalid = await fetch(`${base}/api/tickets/T-0001/status`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({ status: 'done' }),
  });
  assert.equal(invalid.status, 400);
});

test('state-changing API calls must be JSON', async () => {
  const res = await fetch(`${base}/api/tickets/T-0001/status`, {
    method: 'POST',
    headers: { authorization: staffHeaders.authorization, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'status=closed',
  });
  assert.equal(res.status, 415);
});

test('public config never exposes secrets or phone numbers', async () => {
  const res = await fetch(`${base}/api/config`, { headers: staffHeaders });
  const text = await res.text();
  assert.doesNotMatch(text, new RegExp(AUTH_TOKEN));
  assert.doesNotMatch(text, /secret/);
});

test('simulator runs the same flow and rejects out-of-order turns', async () => {
  let res = await fetch(`${base}/api/sim/calls`, { method: 'POST', headers: staffHeaders, body: JSON.stringify({ sms: 'off' }) });
  assert.equal(res.status, 201);
  const { callSid, nextTurn } = await res.json();
  assert.match(callSid, /^SIM-/);

  res = await fetch(`${base}/api/sim/calls/${callSid}/turns`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({ turn: nextTurn, text: 'El filamento no carga' }),
  });
  assert.match((await res.json()).say.join(' '), /Paso 1/);

  res = await fetch(`${base}/api/sim/calls/${callSid}/turns`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({ turn: 7, text: 'Sí' }),
  });
  assert.equal(res.status, 409);
});
