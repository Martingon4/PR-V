import twilio from 'twilio';

const E164 = /^\+[1-9]\d{7,14}$/;

export function isE164(number) {
  return typeof number === 'string' && E164.test(number);
}

/**
 * Sends SMS through Twilio. Only reports `ok: true` when the Twilio API call
 * succeeds (the message was accepted by Twilio; delivery is not guaranteed).
 */
export function createTwilioSmsSender(twilioConfig) {
  if (!twilioConfig.smsConfigured) return null;
  const client = twilio(twilioConfig.accountSid, twilioConfig.authToken);
  return async ({ to, body }) => {
    try {
      const params = { to, body };
      if (twilioConfig.messagingServiceSid) params.messagingServiceSid = twilioConfig.messagingServiceSid;
      else params.from = twilioConfig.phoneNumber;
      const message = await client.messages.create(params);
      return { ok: true, simulated: false, sid: message.sid };
    } catch (err) {
      return { ok: false, simulated: false, error: err?.message ?? String(err) };
    }
  };
}

/** Fake sender for the browser simulator. Never contacts Twilio. */
export function createSimulatedSmsSender(mode) {
  if (mode !== 'success' && mode !== 'failure') return null;
  return async () =>
    mode === 'success'
      ? { ok: true, simulated: true, sid: 'SIMULATED' }
      : { ok: false, simulated: true, error: 'Fallo simulado' };
}
