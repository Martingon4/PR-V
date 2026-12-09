import express from 'express';
import twilio from 'twilio';
import { TurnMismatchError } from '../services/calls.js';

const { VoiceResponse } = twilio.twiml;
const ENDED_STATUSES = new Set(['completed', 'busy', 'failed', 'no-answer', 'canceled']);

/**
 * @param baseUrl PUBLIC_BASE_URL. When set, action URLs are absolute so they
 * keep pointing at this server even if Twilio proxies the TwiML (trial accounts).
 */
export function buildTwiml(response, voiceConfig, baseUrl = '') {
  const base = baseUrl ?? '';
  const twiml = new VoiceResponse();
  const sayOptions = { language: voiceConfig.language };
  if (voiceConfig.ttsVoice) sayOptions.voice = voiceConfig.ttsVoice;

  if (response.end) {
    for (const text of response.say) twiml.say(sayOptions, text);
    if (response.transfer) {
      const dial = twiml.dial({ action: `${base}/voice/dial-result`, method: 'POST', timeout: 25 });
      dial.number(response.transfer.number);
    } else {
      twiml.hangup();
    }
    return twiml.toString();
  }

  const recognition = voiceConfig.recognition ?? {};
  const speechModel = recognition.speechModel ?? voiceConfig.speechModel ?? null;
  let speechTimeout = recognition.speechTimeout ?? voiceConfig.speechTimeout ?? 'auto';
  // Twilio: when speechModel is set, speechTimeout must be a positive integer, not "auto".
  if (speechModel && !Number.isInteger(speechTimeout)) speechTimeout = 2;
  const gatherOptions = {
    input: 'speech dtmf',
    action: `${base}/voice/turn?turn=${response.nextTurn}`,
    method: 'POST',
    actionOnEmptyResult: true,
    language: recognition.language ?? voiceConfig.language,
    speechTimeout,
    timeout: recognition.timeout ?? 6,
    numDigits: 1,
  };
  if (voiceConfig.hints?.length) gatherOptions.hints = voiceConfig.hints.join(', ');
  if (speechModel) gatherOptions.speechModel = speechModel;
  const gather = twiml.gather(gatherOptions);
  for (const text of response.say) gather.say(sayOptions, text);
  return twiml.toString();
}

function sendTwiml(res, xml) {
  res.type('text/xml').send(xml);
}

export function voiceRouter({ callService, config, signatureCheck }) {
  const router = express.Router();
  const voice = config.workshop.voice;
  // Access log without request bodies (speech transcripts and phone numbers stay out of logs).
  router.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => console.log(`[voice] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - started} ms)`));
    next();
  });
  router.use(express.urlencoded({ extended: false }), signatureCheck);

  const failSafe = (res) => {
    const twiml = new VoiceResponse();
    twiml.say(
      { language: voice.language, ...(voice.ttsVoice ? { voice: voice.ttsVoice } : {}) },
      'Lo siento, ocurrió un error en el sistema y tengo que terminar la llamada. Por favor avisa directamente al personal del taller.',
    );
    twiml.hangup();
    sendTwiml(res, twiml.toString());
  };

  router.post('/incoming', async (req, res) => {
    try {
      const { CallSid, From } = req.body;
      if (!CallSid) return res.status(400).send('Falta CallSid');
      const response = await callService.begin({ callSid: CallSid, channel: 'phone', callerNumber: From });
      sendTwiml(res, buildTwiml(response, voice, config.publicBaseUrl));
    } catch (err) {
      console.error('[voice/incoming]', err);
      failSafe(res);
    }
  });

  router.post('/turn', async (req, res) => {
    try {
      const turn = Number.parseInt(req.query.turn, 10);
      const { CallSid, From, SpeechResult, Digits, Confidence } = req.body;
      if (!CallSid || !Number.isInteger(turn)) return res.status(400).send('Parámetros inválidos');
      // Diagnostics without content: whether speech arrived, its length and confidence.
      console.log(
        `[voice] turno ${turn}: voz=${SpeechResult === undefined ? 'sin parámetro' : `${String(SpeechResult).length} caracteres`}` +
          ` confianza=${Confidence ?? '-'} tecla=${Digits ? 'sí' : 'no'}`,
      );
      const response = await callService.turn({ callSid: CallSid, turn, text: SpeechResult ?? '', digits: Digits ?? '', callerNumber: From });
      sendTwiml(res, buildTwiml(response, voice, config.publicBaseUrl));
    } catch (err) {
      if (!(err instanceof TurnMismatchError)) console.error('[voice/turn]', err);
      failSafe(res);
    }
  });

  router.post('/dial-result', async (req, res) => {
    const { CallSid, DialCallStatus } = req.body;
    const answered = CallSid ? await callService.recordDialResult({ callSid: CallSid, dialStatus: DialCallStatus }) : false;
    const twiml = new VoiceResponse();
    if (!answered) {
      twiml.say(
        { language: voice.language, ...(voice.ttsVoice ? { voice: voice.ttsVoice } : {}) },
        'No fue posible comunicarte con el contacto de seguridad, así que no he avisado a nadie. Avisa directamente a una persona responsable del taller.',
      );
    }
    twiml.hangup();
    sendTwiml(res, twiml.toString());
  });

  router.post('/status', async (req, res) => {
    const { CallSid, CallStatus } = req.body;
    if (CallSid && ENDED_STATUSES.has(CallStatus)) {
      try {
        await callService.hangup({ callSid: CallSid });
      } catch (err) {
        console.error('[voice/status]', err);
      }
    }
    res.sendStatus(204);
  });

  return router;
}
