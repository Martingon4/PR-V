import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';

const SID = `AC${'0123456789abcdef'.repeat(2)}`;
const TOKEN = 'fedcba9876543210'.repeat(2);

test('values pasted with spaces, quotes or line breaks are cleaned', () => {
  const c = loadConfig({
    TWILIO_ACCOUNT_SID: `  ${SID} `,
    TWILIO_AUTH_TOKEN: `"${TOKEN}"\n`,
    TWILIO_PHONE_NUMBER: ' +17372508034 ',
    STAFF_PASSWORD: ' una frase larga ',
  });
  assert.equal(c.twilio.accountSid, SID);
  assert.equal(c.twilio.authToken, TOKEN);
  assert.equal(c.twilio.phoneNumber, '+17372508034');
  assert.equal(c.staff.password, 'una frase larga');
});

test('a wrong Account SID names the variable and never prints the value', () => {
  const wrong = TOKEN; // e.g. the Auth Token pasted in the SID field
  assert.throws(
    () => loadConfig({ TWILIO_ACCOUNT_SID: wrong, TWILIO_AUTH_TOKEN: TOKEN }),
    (err) => /TWILIO_ACCOUNT_SID/.test(err.message) && !err.message.includes(wrong),
  );
});

test('pasting the whole line "TWILIO_ACCOUNT_SID=AC..." gives a specific hint', () => {
  assert.throws(
    () => loadConfig({ TWILIO_ACCOUNT_SID: `TWILIO_ACCOUNT_SID=${SID}`, TWILIO_AUTH_TOKEN: TOKEN }),
    /deja solo el valor/,
  );
});

test('bad token or phone number format is reported', () => {
  assert.throws(() => loadConfig({ TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: 'short' }), /TWILIO_AUTH_TOKEN/);
  assert.throws(
    () => loadConfig({ TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, TWILIO_PHONE_NUMBER: '737 250 8034' }),
    /TWILIO_PHONE_NUMBER/,
  );
  assert.throws(() => loadConfig({ TWILIO_ACCOUNT_SID: SID }), /Falta TWILIO_AUTH_TOKEN/);
});

test('no Twilio variables at all is valid (simulator only)', () => {
  assert.equal(loadConfig({}).twilio.accountSid, null);
});
