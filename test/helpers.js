import { loadConfig } from '../src/config.js';
import { Store } from '../src/store.js';
import { CallService } from '../src/services/calls.js';

export function makeConfig(env = {}, overrides = {}) {
  return loadConfig({ DATABASE_PATH: ':memory:', ...env }, overrides);
}

/** Fake Twilio SMS sender that records what it was asked to send. */
export function fakeSender({ ok = true } = {}) {
  const sent = [];
  const sender = async (msg) => {
    sent.push(msg);
    return ok ? { ok: true, simulated: false, sid: `SM${sent.length}` } : { ok: false, simulated: false, error: 'boom' };
  };
  sender.sent = sent;
  return sender;
}

export function setup({ env, smsSender = null, configOverride } = {}) {
  const config = makeConfig(env);
  if (configOverride) configOverride(config);
  const store = new Store(':memory:');
  const service = new CallService({ config, store, smsSender });
  return { config, store, service };
}

/** Drives a phone call through the service with a list of caller utterances. */
export async function runCall(service, callSid, utterances, { callerNumber = '+15555550100' } = {}) {
  const responses = [await service.begin({ callSid, channel: 'phone', callerNumber })];
  let turn = 1;
  for (const text of utterances) {
    responses.push(await service.turn({ callSid, turn, text, digits: '', callerNumber }));
    turn += 1;
  }
  return responses;
}

export const said = (response) => response.say.join(' ');
