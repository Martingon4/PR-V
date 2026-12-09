import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyAnswer, matchesProblem } from '../src/engine/intents.js';
import { setup, runCall, said } from './helpers.js';

const cases = {
  yes: ['Sí.', 'Claro que sí', 'Ajá', 'Por favor', 'La quiero.', 'Sí, quiero', 'Ándale', 'Me gustaría'],
  no: ['No.', 'No, sigue sin cargar.', 'Ya no carga.', 'No se resolvió.', 'No quiero solicitud.', 'Lo intenté otra vez y no carga'],
  ticket: ['Crea una solicitud, por favor.', 'No, mejor crea una solicitud.', 'ticket', 'una solicitud de reparación', 'Quiero un reporte'],
  resolved: ['Ya carga.', 'Sí, ya carga, no hay problema.', 'Se resolvió'],
  danger: ['Sale humo de la boquilla', 'Huele a quemado'],
  repeat: ['No te escuché, repite.', 'Quiero que me lo repitas'],
  unclear: ['No sé.', 'Sí, pero no carga', 'Me llamo Ana', 'Quiero intentarlo otra vez', 'Me gustaría que vinieran'],
};

for (const [expected, phrases] of Object.entries(cases)) {
  for (const phrase of phrases) {
    test(`"${phrase}" -> ${expected}`, () => assert.equal(classifyAnswer(phrase), expected));
  }
}

test('silence and keypad fallbacks', () => {
  assert.equal(classifyAnswer(''), 'silence');
  assert.equal(classifyAnswer('', '1'), 'yes');
  assert.equal(classifyAnswer('', '2'), 'no');
  assert.equal(classifyAnswer('', '0'), 'ticket');
});

test('"descargar el filamento" is not the load problem', () => {
  const matchers = { allGroups: [['filament'], ['carg']], noneOf: ['descarg'] };
  assert.equal(matchesProblem('El filamento no carga', matchers), true);
  assert.equal(matchesProblem('No puedo descargar el filamento', matchers), false);
});

// Regression: exact answers from a real call on 2026-12-09 that failed to create the ticket.
test('real call: "por favor" / "La quiero" / "una solicitud de reparación" create the ticket', async () => {
  for (const answer of ['por favor', 'La quiero.', 'una solicitud de reparación']) {
    const { store, service } = setup();
    const r = await runCall(service, `CAreal-${answer}`, [
      'por alguna razón cuando trato de imprimir de repente se detiene la hoja',
      answer,
    ]);
    assert.match(said(r[1]), /no está en la guía aprobada/);
    assert.match(said(r[2]), /Creé la solicitud T 0 0 0 1/, `"${answer}" debería crear la solicitud`);
    assert.equal(store.listTickets().length, 1);
  }
});
