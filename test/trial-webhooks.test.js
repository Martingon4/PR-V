import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { Store } from '../src/store.js';
import { createCallVerifier } from '../src/services/call-verifier.js';
import { makeConfig } from './helpers.js';

const ACCOUNT = `AC${'1'.repeat(32)}`;
const KNOWN_CALL = `CA${'a'.repeat(32)}`;
const OLD_CALL = `CA${'b'.repeat(32)}`;
const UNKNOWN_CALL = `CA${'c'.repeat(32)}`;
let server;
let base;
const lookups = [];

before(async () => {
  const config = makeConfig({ TWILIO_AUTH_TOKEN: 'b'.repeat(32), TWILIO_ACCOUNT_SID: ACCOUNT, STAFF_PASSWORD: 'x' });
  const verifyUnsignedCall = createCallVerifier({
    fetchCall: async (sid) => {
      lookups.push(sid);
      if (sid === KNOWN_CALL) return { dateCreated: new Date() };
      if (sid === OLD_CALL) return { dateCreated: new Date(Date.now() - 60 * 60 * 1000) };
      throw new Error('404');
    },
  });
  const { app } = createApp({ config, store: new Store(':memory:'), smsSender: null, verifyUnsignedCall });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const post = (path, params, headers = {}) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(params),
  });

test('trial proxy: unsigned request for a real recent call of this account is accepted', async () => {
  const res = await post('/voice/incoming', { CallSid: KNOWN_CALL, AccountSid: ACCOUNT, From: '+15555550100' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<Gather/);
});

test('trial proxy: later turns of the same call use the cache instead of the API', async () => {
  const before = lookups.length;
  const res = await post('/voice/turn?turn=1', { CallSid: KNOWN_CALL, AccountSid: ACCOUNT, SpeechResult: 'El filamento no carga' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Paso 1/);
  assert.equal(lookups.length, before);
});

test('trial proxy: unknown, old or foreign-account calls are rejected', async () => {
  assert.equal((await post('/voice/incoming', { CallSid: UNKNOWN_CALL, AccountSid: ACCOUNT })).status, 403);
  assert.equal((await post('/voice/incoming', { CallSid: OLD_CALL, AccountSid: ACCOUNT })).status, 403);
  assert.equal((await post('/voice/incoming', { CallSid: KNOWN_CALL, AccountSid: `AC${'9'.repeat(32)}` })).status, 403);
  assert.equal((await post('/voice/incoming', { CallSid: 'not-a-sid', AccountSid: ACCOUNT })).status, 403);
});

test('a request with a wrong signature is rejected even for a known call', async () => {
  const res = await post('/voice/incoming', { CallSid: KNOWN_CALL, AccountSid: ACCOUNT }, { 'x-twilio-signature': 'forged' });
  assert.equal(res.status, 403);
});
