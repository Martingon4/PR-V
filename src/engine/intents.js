/**
 * Rule-based classification of short Spanish utterances coming from speech
 * recognition. Deliberately conservative: when a phrase mixes "sí" and "no",
 * the result is "unclear" and the agent asks again instead of guessing.
 */

export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Phrases that contain "no" but do not negate the answer.
const BENIGN_NO = [/\bno hay problema\b/g, /\bno pasa nada\b/g, /\bningun problema\b/g, /\bsin problema\b/g];

const DANGER = [
  /\bhumo\b/, /\bhumea\b/, /\bfuego\b/, /\bllamas\b/, /\bllamarada/, /\bincendi/, /\bchispa/, /\bchisporrote/,
  /\b(olor|huele) a quemado\b/, /\bse (esta )?quem(a|o|ando)\b/, /\bquemadura/, /\bme queme\b/,
  /\bdescarga electrica\b/, /\bme dio (una )?descarga\b/, /\bme dio (un )?toque\b/, /\bme dio corriente\b/,
  /\belectrocut/, /\bcable (pelado|derretido|quemado)/, /\bherid/, /\bsangr/, /\bexplot/, /\bderrame\b/,
];

const NEGATED_TICKET = /\bno\s+(quiero|necesito|hace falta|crees|crear|abras|abrir|levantes|levantar|gracias)\b/;
const TICKET = [
  /\b(crea|crear|creame|abre|abrir|abreme|levanta|levantar|haz|hacer|genera|generar|registra|registrar|quiero|necesito|pon|poner)\s+(me\s+)?(un|una|la|el)?\s*(solicitud|ticket|reporte|orden|incidencia)/,
  /^(una\s+)?(solicitud|ticket|reporte)( por favor)?$/,
  /\b(que venga|llama a|necesito a|quiero hablar con) (un|una|el|la|alguien)/,
  /\bun tecnico\b/,
];

const RESOLVED = [
  /\bse (resolvio|soluciono|arreglo|compuso)\b/, /\bresuelto\b/, /\bsolucionado\b/, /\barreglado\b/,
  /\bya (carga|cargo|funciona|funciono|entra|entro|avanza|avanzo|sirve|jala|jalo|quedo|pasa|paso|esta bien)\b/,
  /\bfunciona bien\b/, /\bquedo bien\b/, /\bya se (resolvio|soluciono|arreglo)\b/,
];

// The bare noun ("una solicitud de reparación") counts as a request only when not negated.
const TICKET_NOUN = /\b(solicitud|ticket|reporte)\b/;

const NEGATION = /\b(no|nop|nel|negativo|tampoco|nada|nunca|sigue sin|sigue igual|todavia no|aun no)\b/;
const AFFIRMATION = /\b(si|sip|claro|correcto|afirmativo|exacto|asi es|eso es|de acuerdo|vale|ok|okay|okey|adelante|hazlo|dale|aja|simon|andale|orale|por supuesto|efectivamente)\b/;
// Polite acceptances that only mean "yes" when they are the whole answer
// ("quiero intentarlo otra vez" must not count as yes).
const AFFIRMATION_WHOLE = /^(si )?((la|lo) )?(quiero|por favor|me gustaria|hazla|creala)( por favor)?$/;
// Checked before negation because these phrases contain "no".
const REPEAT = /\b(repite|repitelo|repitemelo|repitas|repetir|puedes repetir|no (te )?escuche|no (te )?entendi|que dijiste|como dices|dilo (otra vez|de nuevo))\b/;
const UNSURE = /(\bno (lo )?se( bien)?$|\bno (lo )?se si\b|\bno estoy segur|\bni idea\b|\bquien sabe\b|\bno sabria\b|\bno puedo (ver|saber|revisar)\b)/;

/**
 * @returns {'danger'|'ticket'|'resolved'|'yes'|'no'|'repeat'|'unclear'|'silence'}
 */
export function classifyAnswer(text, digits) {
  if (digits === '1') return 'yes';
  if (digits === '2') return 'no';
  if (digits === '0') return 'ticket';
  if (digits === '9') return 'repeat';

  let t = normalize(text);
  if (!t) return 'silence';
  if (DANGER.some((re) => re.test(t))) return 'danger';
  if (NEGATED_TICKET.test(t)) return 'no';
  if (TICKET.some((re) => re.test(t))) return 'ticket';
  if (TICKET_NOUN.test(t) && !NEGATION.test(t)) return 'ticket';

  if (REPEAT.test(t)) return 'repeat';
  if (UNSURE.test(t)) return 'unclear';

  for (const re of BENIGN_NO) t = t.replace(re, ' ');
  const negated = NEGATION.test(t);
  if (!negated && RESOLVED.some((re) => re.test(t))) return 'resolved';

  const affirmed = AFFIRMATION.test(t) || AFFIRMATION_WHOLE.test(t.trim());
  if (affirmed && !negated) return 'yes';
  if (negated && !affirmed) return 'no';
  return 'unclear';
}

/** True if the free-text description matches the guide's problem matchers. */
export function matchesProblem(text, matchers) {
  const t = normalize(text);
  if (!t) return false;
  if ((matchers.noneOf ?? []).some((term) => t.includes(normalize(term)))) return false;
  return matchers.allGroups.every((group) => group.some((term) => t.includes(normalize(term))));
}

export function wordCount(text) {
  const t = normalize(text);
  return t ? t.split(' ').length : 0;
}
