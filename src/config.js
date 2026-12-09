import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const TICKET_STATUSES = Object.freeze(['open', 'in_progress', 'resolved', 'closed']);

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Validates that every step reference in the guide points to an existing step,
 * so a typo in the guide fails at startup instead of in the middle of a call.
 */
export function validateGuide(guide, machineId) {
  const errors = [];
  if (guide.machineId !== machineId) {
    errors.push(`guide.machineId "${guide.machineId}" no coincide con la máquina configurada "${machineId}"`);
  }
  if (!guide.problem?.code || !guide.problem?.label) errors.push('guide.problem.code y guide.problem.label son obligatorios');
  if (!Array.isArray(guide.problem?.matchers?.allGroups)) errors.push('guide.problem.matchers.allGroups debe ser una lista');
  const steps = guide.steps ?? {};
  if (!steps[guide.firstStep]) errors.push(`firstStep "${guide.firstStep}" no existe`);
  for (const [id, step] of Object.entries(steps)) {
    if (!step.title || !step.prompt) errors.push(`el paso "${id}" necesita title y prompt`);
    for (const key of ['onYes', 'onNo']) {
      const outcome = step[key];
      if (!outcome) {
        errors.push(`el paso "${id}" necesita ${key}`);
        continue;
      }
      const kinds = ['next', 'resolved', 'noApplicableStep'].filter((k) => outcome[k] !== undefined);
      if (kinds.length !== 1) errors.push(`${id}.${key} debe tener exactamente uno de next, resolved o noApplicableStep`);
      if (outcome.next !== undefined && !steps[outcome.next]) errors.push(`${id}.${key}.next apunta a "${outcome.next}", que no existe`);
    }
  }
  if (errors.length) throw new Error(`Guía inválida:\n- ${errors.join('\n- ')}`);
  return guide;
}

function intFromEnv(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Loads workshop rules, the approved guide and environment settings.
 * Secrets and phone numbers come only from the environment.
 */
export function loadConfig(env = process.env, overrides = {}) {
  const workshopPath = resolve(ROOT_DIR, env.WORKSHOP_CONFIG ?? 'config/workshop.json');
  const workshop = overrides.workshop ?? readJson(workshopPath);
  const guide = validateGuide(
    overrides.guide ?? readJson(resolve(ROOT_DIR, workshop.guideFile)),
    workshop.machine.id,
  );

  const maxSteps = intFromEnv(env.MAX_STEPS_PER_CALL, workshop.dialog.maxStepsPerCall);
  if (maxSteps < 1) throw new Error('maxStepsPerCall debe ser al menos 1');

  const twilio = {
    accountSid: env.TWILIO_ACCOUNT_SID || null,
    authToken: env.TWILIO_AUTH_TOKEN || null,
    phoneNumber: env.TWILIO_PHONE_NUMBER || null,
    messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID || null,
  };
  twilio.smsConfigured = Boolean(
    workshop.sms?.enabled && twilio.accountSid && twilio.authToken && (twilio.phoneNumber || twilio.messagingServiceSid),
  );

  return {
    port: intFromEnv(env.PORT, 3000),
    // On Render, RENDER_EXTERNAL_URL is set automatically (https://<service>.onrender.com).
    publicBaseUrl: (env.PUBLIC_BASE_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '') || null,
    databasePath: env.DATABASE_PATH || resolve(ROOT_DIR, 'data/taller.db'),
    allowUnsignedWebhooks: env.ALLOW_UNSIGNED_WEBHOOKS === 'true',
    // Trial accounts only: Twilio's trial proxy sends webhooks without a signature.
    trialUnsignedWebhooks: env.TWILIO_TRIAL_UNSIGNED_WEBHOOKS === 'true',
    staff: {
      user: env.STAFF_USER || 'staff',
      password: env.STAFF_PASSWORD || null,
    },
    twilio,
    workshop: {
      ...workshop,
      dialog: { ...workshop.dialog, maxStepsPerCall: maxSteps },
    },
    safety: {
      procedureMessage: workshop.safety.procedureMessage,
      mode: env.SAFETY_ESCALATION_MODE || workshop.safety.escalation.mode || 'none',
      contactName: env.SAFETY_CONTACT_NAME || workshop.safety.escalation.contactName || null,
      contactPhone: env.SAFETY_CONTACT_PHONE || null,
    },
    guide,
  };
}
