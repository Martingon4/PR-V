import { timingSafeEqual, createHash } from 'node:crypto';
import twilio from 'twilio';

function safeEqual(a, b) {
  // Hash first so inputs of different length can be compared in constant time.
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

/** HTTP Basic auth for the staff dashboard and API. */
export function staffAuth({ user, password }) {
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const sep = decoded.indexOf(':');
      const u = decoded.slice(0, sep);
      const p = decoded.slice(sep + 1);
      if (sep > 0 && safeEqual(u, user) && safeEqual(p, password)) {
        req.staffUser = u;
        return next();
      }
    }
    res.set('WWW-Authenticate', 'Basic realm="Taller a voz - personal", charset="UTF-8"');
    return res.status(401).send('Se requiere autenticación del personal.');
  };
}

const CALL_SID = /^CA[0-9a-f]{32}$/;

/**
 * Validates X-Twilio-Signature. Without TWILIO_AUTH_TOKEN the voice webhooks
 * are rejected unless ALLOW_UNSIGNED_WEBHOOKS=true (local testing only).
 *
 * `verifyUnsignedCall` (optional, trial accounts only) accepts requests that
 * carry NO signature header if the CallSid belongs to `accountSid` and the
 * Twilio API confirms the call. A request with a wrong signature is always
 * rejected.
 */
export function twilioSignature({ authToken, publicBaseUrl, allowUnsigned, accountSid, verifyUnsignedCall }) {
  return async (req, res, next) => {
    if (!authToken) {
      if (allowUnsigned) return next();
      return res.status(403).send('Webhooks deshabilitados: falta TWILIO_AUTH_TOKEN.');
    }
    const base = publicBaseUrl ?? `${req.protocol}://${req.get('host')}`;
    const url = `${base}${req.originalUrl}`;
    const signature = req.get('x-twilio-signature');
    const params = req.body ?? {};

    if (signature) {
      if (twilio.validateRequest(authToken, signature, url, params)) return next();
    } else if (verifyUnsignedCall) {
      const { CallSid, AccountSid } = params;
      if (AccountSid === accountSid && CALL_SID.test(CallSid ?? '') && (await verifyUnsignedCall(CallSid))) return next();
    }

    console.warn(
      `[voice] firma rechazada: url=${url} firma=${signature ? 'presente' : 'ausente'} ` +
        `modo-prueba=${verifyUnsignedCall ? 'activo' : 'inactivo'} user-agent=${req.get('user-agent') ?? '-'}`,
    );
    return res.status(403).send('Firma de Twilio inválida.');
  };
}

/** Rejects state-changing requests that are not JSON (blocks cross-site form posts). */
export function requireJson(req, res, next) {
  if (req.method === 'GET' || req.is('application/json')) return next();
  return res.status(415).json({ error: 'Se requiere Content-Type: application/json' });
}
