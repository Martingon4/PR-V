import twilio from 'twilio';

const DEFAULT_MAX_AGE_MS = 15 * 60 * 1000; // trial calls are capped at 10 minutes

/**
 * Verifies an unsigned webhook by looking up its CallSid in our own Twilio
 * account. Needed only for trial accounts: Twilio's "Try out Voice" proxy
 * (user agent TwilioProxy) forwards webhooks without X-Twilio-Signature.
 *
 * A request passes only if the call exists in this account and started
 * recently. Verified calls are cached so each turn doesn't hit the API.
 */
export function createCallVerifier({ accountSid, authToken, maxAgeMs = DEFAULT_MAX_AGE_MS, fetchCall }) {
  const client = fetchCall ? null : twilio(accountSid, authToken);
  const lookup = fetchCall ?? ((callSid) => client.calls(callSid).fetch());
  const verified = new Map(); // callSid -> expiresAt (ms)

  return async function verifyCall(callSid) {
    const now = Date.now();
    for (const [sid, expiresAt] of verified) if (expiresAt <= now) verified.delete(sid);
    if (verified.has(callSid)) return true;
    try {
      const call = await lookup(callSid);
      const created = new Date(call.dateCreated ?? call.startTime ?? 0).getTime();
      if (!Number.isFinite(created) || now - created > maxAgeMs) return false;
      verified.set(callSid, created + maxAgeMs);
      return true;
    } catch {
      return false;
    }
  };
}
