// Staff dashboard. All untrusted text (transcripts, notes) is inserted with
// textContent through el(), never as HTML.

const STATUS_LABELS = { open: 'Abierta', in_progress: 'En curso', resolved: 'Resuelta', closed: 'Cerrada' };
const CHANNEL_LABELS = { phone: 'Teléfono', simulated: 'Simulada' };
const ANSWER_LABELS = { yes: 'sí', no: 'no', resolved: 'se resolvió', interrupted: 'sin respuesta (se pidió la solicitud)' };
const NOTE_KINDS = {
  call_summary: 'Resumen de la llamada',
  follow_up_call: 'Nueva llamada sobre el mismo caso',
  caller_reports_resolved: 'Quien llamó reporta que se resolvió',
  staff_note: 'Nota del personal',
};
let cfg = null;
let selectedTicket = null;
let selectedCall = null;
const knownTickets = new Set();
let firstTicketLoad = true;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const fmt = (iso) => (iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const badge = (cls, text) => el('span', { class: `badge ${cls}` }, text);

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
  });
  if (!res.ok && res.status !== 204) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Error ${res.status}`);
  }
  return res.status === 204 ? null : res.json();
}

// ---------- Tabs ----------

document.querySelectorAll('.tab').forEach((btn) =>
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('is-active', b === btn));
    document.querySelectorAll('.panel').forEach((p) => (p.hidden = p.id !== `tab-${btn.dataset.tab}`));
    if (btn.dataset.tab === 'calls') loadCalls();
  }),
);

// ---------- Tickets ----------

async function loadTickets() {
  const tickets = await api('/tickets');
  const body = document.getElementById('tickets-body');
  body.replaceChildren(
    ...tickets.map((t) => {
      const isNew = !firstTicketLoad && !knownTickets.has(t.id);
      knownTickets.add(t.id);
      return el(
        'tr',
        { class: [isNew && 'is-new', selectedTicket === t.id && 'is-selected'].filter(Boolean).join(' '), onclick: () => showTicket(t.id) },
        el('td', {}, el('strong', {}, t.id)),
        el('td', {}, badge(t.status, STATUS_LABELS[t.status])),
        el('td', {}, t.problem_label),
        el('td', {}, fmt(t.created_at)),
        el('td', {}, t.note_count),
        el('td', {}, badge(t.channel, CHANNEL_LABELS[t.channel] ?? t.channel)),
      );
    }),
  );
  firstTicketLoad = false;
  document.getElementById('tickets-empty').hidden = tickets.length > 0;
  document.getElementById('tickets-updated').textContent = `Actualizado ${new Date().toLocaleTimeString('es-MX')}`;
  if (selectedTicket) showTicket(selectedTicket, { keepForm: true });
}

function stepsList(steps) {
  if (!steps?.length) return el('p', { class: 'muted' }, 'Sin pasos intentados.');
  return el(
    'ol',
    { class: 'steps' },
    steps.map((s) => el('li', {}, `${s.title}: `, el('strong', {}, s.resultText ?? ANSWER_LABELS[s.answer] ?? s.answer), s.heard ? ` («${s.heard}»)` : '')),
  );
}

async function showTicket(id, { keepForm = false } = {}) {
  const box = document.getElementById('ticket-detail');
  if (keepForm && box.contains(document.activeElement)) return; // don't wipe what staff is typing
  selectedTicket = id;
  const t = await api(`/tickets/${encodeURIComponent(id)}`);
  const firstSteps = t.notes.find((n) => n.steps)?.steps;

  const statusSelect = el('select', { name: 'status' }, cfg.statuses.map((s) => el('option', { value: s, selected: s === t.status }, STATUS_LABELS[s])));
  const statusNote = el('textarea', { rows: 2, placeholder: 'Nota opcional sobre el cambio' });
  const noteText = el('textarea', { rows: 2, placeholder: 'Nota interna' });
  const msg = el('p', { class: 'muted' });

  const changeStatus = async (e) => {
    e.preventDefault();
    try {
      await api(`/tickets/${encodeURIComponent(id)}/status`, { method: 'POST', body: JSON.stringify({ status: statusSelect.value, note: statusNote.value }) });
      msg.textContent = 'Estado actualizado.';
      document.activeElement.blur();
      await loadTickets();
    } catch (err) {
      msg.textContent = err.message;
    }
  };
  const addNote = async (e) => {
    e.preventDefault();
    try {
      await api(`/tickets/${encodeURIComponent(id)}/notes`, { method: 'POST', body: JSON.stringify({ body: noteText.value }) });
      document.activeElement.blur();
      await loadTickets();
    } catch (err) {
      msg.textContent = err.message;
    }
  };

  box.replaceChildren(
    el('h2', {}, `${t.id} `, badge(t.status, STATUS_LABELS[t.status]), ' ', badge(t.channel, CHANNEL_LABELS[t.channel] ?? t.channel)),
    el(
      'dl',
      { class: 'kv' },
      el('dt', {}, 'Máquina'), el('dd', {}, t.machine_id),
      el('dt', {}, 'Problema'), el('dd', {}, t.problem_label),
      el('dt', {}, 'Descripción'), el('dd', {}, t.description ? `«${t.description}»` : '—'),
      el('dt', {}, 'Motivo'), el('dd', {}, cfg.reasonLabels[t.reason] ?? t.reason ?? '—'),
      el('dt', {}, 'Quien llamó'), el('dd', {}, t.caller_masked ?? '—'),
      el('dt', {}, 'Creada'), el('dd', {}, fmt(t.created_at)),
    ),
    el('h3', {}, 'Pasos ya intentados'),
    stepsList(firstSteps),
    el('h3', {}, 'Notas'),
    ...t.notes.map((n) =>
      el('div', { class: 'note' }, el('div', { class: 'meta' }, `${NOTE_KINDS[n.kind] ?? n.kind} · ${n.author} · ${fmt(n.created_at)}`), n.body),
    ),
    el('h3', {}, 'Historial de estado'),
    el('ul', {}, t.history.map((h) => el('li', {}, `${fmt(h.created_at)}: ${h.from_status ? STATUS_LABELS[h.from_status] + ' → ' : ''}${STATUS_LABELS[h.to_status]} (${h.changed_by})`))),
    el('h3', {}, 'Acciones del personal'),
    el('p', { class: 'muted' }, 'Solo el personal cambia el estado. El agente de voz únicamente crea solicitudes y agrega notas.'),
    el('form', { class: 'staff-form', onsubmit: changeStatus }, statusSelect, statusNote, el('button', { type: 'submit', class: 'primary' }, 'Cambiar estado')),
    el('form', { class: 'staff-form', onsubmit: addNote }, noteText, el('button', { type: 'submit' }, 'Agregar nota')),
    msg,
  );
  document.querySelectorAll('#tickets-body tr').forEach((tr) => tr.classList.toggle('is-selected', tr.firstChild.textContent === id));
}

// ---------- Calls ----------

function outcomeBadge(outcome) {
  if (!outcome) return badge('closed', 'En curso');
  const cls = outcome === 'safety_stop' ? 'safety' : outcome === 'resolved' ? 'resolved' : outcome.startsWith('ticket') ? 'open' : 'closed';
  return badge(cls, cfg.outcomeLabels[outcome] ?? outcome);
}

async function loadCalls() {
  const calls = await api('/calls');
  document.getElementById('calls-body').replaceChildren(
    ...calls.map((c) =>
      el(
        'tr',
        { class: selectedCall === c.call_sid ? 'is-selected' : null, onclick: () => showCall(c.call_sid) },
        el('td', {}, fmt(c.started_at)),
        el('td', {}, badge(c.channel, CHANNEL_LABELS[c.channel] ?? c.channel)),
        el('td', {}, outcomeBadge(c.outcome)),
        el('td', {}, c.steps),
        el('td', {}, c.ticket_id ?? '—'),
      ),
    ),
  );
  document.getElementById('calls-empty').hidden = calls.length > 0;
}

async function showCall(sid) {
  selectedCall = sid;
  const c = await api(`/calls/${encodeURIComponent(sid)}`);
  document.getElementById('call-detail').replaceChildren(
    el('h2', {}, 'Llamada ', badge(c.channel, CHANNEL_LABELS[c.channel] ?? c.channel)),
    el(
      'dl',
      { class: 'kv' },
      el('dt', {}, 'Identificador'), el('dd', {}, c.call_sid),
      el('dt', {}, 'Quien llamó'), el('dd', {}, c.caller_masked ?? '—'),
      el('dt', {}, 'Resultado'), el('dd', {}, outcomeBadge(c.outcome)),
      el('dt', {}, 'Solicitud'), el('dd', {}, c.ticket_id ?? '—'),
    ),
    el('h3', {}, 'Resumen'),
    el('p', {}, c.summary ?? '—'),
    el('h3', {}, 'Pasos'),
    stepsList(c.attempts),
    el('h3', {}, 'Transcripción'),
    el('div', { class: 'transcript' }, c.transcript.map((t) => el('p', {}, el('span', { class: 'who' }, t.role === 'agent' ? 'Agente:' : t.role === 'caller' ? 'Persona:' : 'Sistema:'), t.text))),
  );
}

// ---------- Simulator ----------

const sim = { callSid: null, turn: null, ended: true };
const simLog = document.getElementById('sim-log');
const simText = document.getElementById('sim-text');
const simForm = document.getElementById('sim-form');
const SpeechRecognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;

function bubble(role, text) {
  simLog.append(el('div', { class: `bubble ${role}` }, text));
  simLog.scrollTop = simLog.scrollHeight;
}

function speak(lines) {
  if (!document.getElementById('sim-tts').checked || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(lines.join(' '));
  u.lang = cfg.workshop.voice.language;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function setSimActive(active) {
  sim.ended = !active;
  simText.disabled = !active;
  simForm.querySelector('button[type=submit]').disabled = !active;
  document.getElementById('sim-mic').disabled = !active || !SpeechRecognition;
  document.getElementById('sim-hangup').disabled = !active;
  document.getElementById('sim-start').disabled = active;
  if (active) simText.focus();
}

function showAgent(res) {
  res.say.forEach((line) => bubble('agent', line));
  speak(res.say);
  sim.turn = res.nextTurn;
  if (res.end) {
    bubble('system', 'La llamada simulada terminó.');
    setSimActive(false);
    loadTickets();
  }
}

document.getElementById('sim-start').addEventListener('click', async () => {
  simLog.replaceChildren();
  const res = await api('/sim/calls', { method: 'POST', body: JSON.stringify({ sms: document.getElementById('sim-sms').value }) });
  sim.callSid = res.callSid;
  bubble('system', 'Llamada simulada iniciada.');
  setSimActive(true);
  showAgent(res);
});

async function sendSim(text) {
  if (sim.ended || !text.trim()) return;
  bubble('caller', text);
  simText.value = '';
  try {
    showAgent(await api(`/sim/calls/${sim.callSid}/turns`, { method: 'POST', body: JSON.stringify({ turn: sim.turn, text }) }));
  } catch (err) {
    bubble('system', `Error: ${err.message}`);
  }
}

simForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendSim(simText.value);
});
document.getElementById('sim-quick').addEventListener('click', (e) => {
  if (e.target.dataset.say) sendSim(e.target.dataset.say);
});
document.getElementById('sim-hangup').addEventListener('click', async () => {
  await api(`/sim/calls/${sim.callSid}/hangup`, { method: 'POST', body: '{}' });
  bubble('system', 'Colgaste la llamada simulada.');
  setSimActive(false);
});
document.getElementById('sim-mic').addEventListener('click', () => {
  const rec = new SpeechRecognition();
  rec.lang = cfg.workshop.voice.language;
  rec.interimResults = false;
  rec.onresult = (e) => sendSim(e.results[0][0].transcript);
  rec.onerror = (e) => bubble('system', `Micrófono: ${e.error}`);
  rec.start();
});

// ---------- Config ----------

function renderConfig() {
  const w = cfg.workshop;
  const pending = (v) => (v === null || v === undefined ? el('span', { class: 'pending' }, 'PENDIENTE') : String(v));
  const steps = Object.entries(cfg.guide.steps);
  document.getElementById('config-body').replaceChildren(
    el(
      'dl',
      { class: 'kv' },
      el('dt', {}, 'Máquina'), el('dd', {}, `${w.machine.id} · ${w.machine.name}`),
      el('dt', {}, 'Problema cubierto'), el('dd', {}, cfg.guide.problem.label),
      el('dt', {}, 'Guía'), el('dd', {}, `estado: ${cfg.guide.approval.status}, aprobada por: `, pending(cfg.guide.approval.approvedBy === 'PENDIENTE' ? null : cfg.guide.approval.approvedBy)),
      el('dt', {}, 'Pasos máximos por llamada'), el('dd', {}, w.dialog.maxStepsPerCall),
      el('dt', {}, 'Duplicados'), el('dd', {}, `se buscan solicitudes en estado: ${w.duplicateCheckStatuses.map((s) => STATUS_LABELS[s]).join(', ')}`),
      el('dt', {}, 'Voz'), el('dd', {}, `${w.voice.language} · ${w.voice.ttsVoice}`),
      el('dt', {}, 'Webhooks firmados'), el('dd', {}, cfg.twilio.voiceWebhooksSigned ? 'Sí (TWILIO_AUTH_TOKEN definido)' : pending(null)),
      el('dt', {}, 'SMS de Twilio'), el('dd', {}, cfg.twilio.smsConfigured ? 'Configurado' : pending(null)),
      el('dt', {}, 'URL pública'), el('dd', {}, cfg.twilio.publicBaseUrl ?? pending(null)),
      el('dt', {}, 'Escalamiento'), el('dd', {}, `modo: ${cfg.safety.mode}; contacto: `, cfg.safety.contactConfigured ? cfg.safety.contactName ?? 'configurado' : pending(null)),
      el('dt', {}, 'Procedimiento de seguridad'), el('dd', {}, cfg.safety.procedureMessage),
      el('dt', {}, 'Horarios'), el('dd', {}, pending(w.pending.openingHours)),
      el('dt', {}, 'Prioridades'), el('dd', {}, pending(w.pending.priorities)),
      el('dt', {}, 'Tiempos de atención'), el('dd', {}, pending(w.pending.responseTimes)),
    ),
    el('h3', {}, 'Pasos de la guía aprobada'),
    el('ol', { class: 'steps' }, steps.map(([id, s]) => el('li', {}, el('strong', {}, s.title), ` (${id}): ${s.prompt}`))),
  );
}

// ---------- Boot ----------

cfg = await api('/config');
document.getElementById('machine-line').textContent = `${cfg.workshop.machine.name} · ${cfg.guide.problem.label}`;
renderConfig();
await loadTickets();
setInterval(() => loadTickets().catch(() => {}), 4000);
