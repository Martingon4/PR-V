import express from 'express';
import { resolve } from 'node:path';
import { ROOT_DIR } from './config.js';
import { staffAuth, twilioSignature } from './auth.js';
import { voiceRouter } from './routes/voice.js';
import { apiRouter } from './routes/api.js';
import { CallService } from './services/calls.js';

export function createApp({ config, store, smsSender, verifyUnsignedCall = null }) {
  const app = express();
  const callService = new CallService({ config, store, smsSender });

  app.disable('x-powered-by');
  // Needed so req.protocol is https behind ngrok or a hosting proxy.
  app.set('trust proxy', true);
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    });
    next();
  });

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.use(
    '/voice',
    voiceRouter({
      callService,
      config,
      signatureCheck: twilioSignature({
        authToken: config.twilio.authToken,
        publicBaseUrl: config.publicBaseUrl,
        allowUnsigned: config.allowUnsignedWebhooks,
        accountSid: config.twilio.accountSid,
        verifyUnsignedCall,
      }),
    }),
  );

  const auth = staffAuth(config.staff);
  app.use('/api', auth, apiRouter({ store, callService, config }));
  app.use('/', auth, express.static(resolve(ROOT_DIR, 'public')));

  app.use((err, req, res, next) => {
    console.error('[error]', err);
    if (res.headersSent) return next(err);
    res.status(500).json({ error: 'Error interno' });
  });

  return { app, callService };
}
