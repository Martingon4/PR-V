import { randomBytes } from 'node:crypto';
import { loadConfig } from './config.js';
import { Store } from './store.js';
import { createApp } from './app.js';
import { createTwilioSmsSender } from './services/sms.js';
import { createCallVerifier } from './services/call-verifier.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  // Clear startup error (shown in Render's logs) instead of a stack trace.
  console.error(`[error] ${err.message}`);
  process.exit(1);
}

if (!config.staff.password) {
  config.staff.password = randomBytes(12).toString('base64url');
  console.warn(
    `[aviso] STAFF_PASSWORD no está definido. Contraseña temporal para esta ejecución: usuario "${config.staff.user}", contraseña "${config.staff.password}".`,
  );
}
if (!config.twilio.authToken) {
  console.warn(
    config.allowUnsignedWebhooks
      ? '[aviso] ALLOW_UNSIGNED_WEBHOOKS=true: los webhooks /voice aceptan peticiones sin firma. Úsalo solo en local.'
      : '[aviso] Falta TWILIO_AUTH_TOKEN: los webhooks /voice responderán 403. El simulador del panel sí funciona.',
  );
}
if (!config.twilio.smsConfigured) console.warn('[aviso] SMS no configurado: el agente no ofrecerá SMS en llamadas reales.');
if (config.safety.mode !== 'none' && !config.safety.contactPhone) {
  console.warn('[aviso] Hay modo de escalamiento pero falta SAFETY_CONTACT_PHONE: el agente dirá que no avisó a nadie.');
}

const store = new Store(config.databasePath);
let verifyUnsignedCall = null;
if (config.trialUnsignedWebhooks && config.twilio.accountSid && config.twilio.authToken) {
  verifyUnsignedCall = createCallVerifier({ accountSid: config.twilio.accountSid, authToken: config.twilio.authToken });
  console.warn(
    '[aviso] TWILIO_TRIAL_UNSIGNED_WEBHOOKS=true: se aceptan webhooks sin firma solo si la llamada existe en tu cuenta de Twilio. Desactívalo al pasar a una cuenta de pago.',
  );
}

const { app } = createApp({ config, store, smsSender: createTwilioSmsSender(config.twilio), verifyUnsignedCall });

const server = app.listen(config.port, () => {
  console.log(`Taller a voz escuchando en http://localhost:${config.port}`);
  console.log(`Webhook de voz para Twilio: ${config.publicBaseUrl ?? '<PUBLIC_BASE_URL>'}/voice/incoming`);
});

function shutdown() {
  server.close(() => {
    store.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
