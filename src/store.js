import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TICKET_STATUSES } from './config.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  machine_id TEXT NOT NULL,
  problem_code TEXT NOT NULL,
  problem_label TEXT NOT NULL,
  description TEXT,
  reason TEXT,
  status TEXT NOT NULL CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  channel TEXT NOT NULL,
  caller_masked TEXT,
  source_call_sid TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tickets_lookup ON tickets (machine_id, problem_code, status);

CREATE TABLE IF NOT EXISTS ticket_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id TEXT NOT NULL REFERENCES tickets (id),
  author TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  steps_json TEXT,
  call_sid TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id TEXT NOT NULL REFERENCES tickets (id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calls (
  call_sid TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  caller_masked TEXT,
  machine_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  next_turn INTEGER NOT NULL DEFAULT 0,
  state_json TEXT NOT NULL,
  transcript_json TEXT NOT NULL DEFAULT '[]',
  outcome TEXT,
  summary TEXT,
  ticket_id TEXT
);

CREATE TABLE IF NOT EXISTS call_turns (
  call_sid TEXT NOT NULL REFERENCES calls (call_sid),
  turn INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (call_sid, turn)
);

CREATE TABLE IF NOT EXISTS messages (
  idempotency_key TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  to_masked TEXT,
  ok INTEGER NOT NULL,
  simulated INTEGER NOT NULL DEFAULT 0,
  provider_sid TEXT,
  error TEXT,
  created_at TEXT NOT NULL
);
`;

const now = () => new Date().toISOString();

function parseTicket(row) {
  return row ? { ...row } : null;
}

function parseCall(row) {
  if (!row) return null;
  const { state_json, transcript_json, ...rest } = row;
  return { ...rest, state: JSON.parse(state_json), transcript: JSON.parse(transcript_json) };
}

export function maskPhone(number) {
  if (!number) return null;
  const digits = String(number).replace(/\D/g, '');
  if (digits.length < 4) return '•••';
  return `•••${digits.slice(-4)}`;
}

export class Store {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (path !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  close() {
    this.db.close();
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ---------- Tickets ----------

  getTicket(id) {
    return parseTicket(this.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id));
  }

  /** Most recent ticket for the machine and problem whose status is in `statuses`. */
  findOpenTicket({ machineId, problemCode, statuses }) {
    const marks = statuses.map(() => '?').join(', ');
    const sql = problemCode
      ? `SELECT * FROM tickets WHERE machine_id = ? AND problem_code = ? AND status IN (${marks}) ORDER BY seq DESC LIMIT 1`
      : `SELECT * FROM tickets WHERE machine_id = ? AND status IN (${marks}) ORDER BY seq DESC LIMIT 1`;
    const params = problemCode ? [machineId, problemCode, ...statuses] : [machineId, ...statuses];
    return parseTicket(this.db.prepare(sql).get(...params));
  }

  /**
   * Creates a ticket plus its first note. Repeating the call with the same
   * idempotency key returns the existing ticket instead of creating another.
   */
  createTicket({ idempotencyKey, idPrefix = 'T-', machineId, problemCode, problemLabel, description, reason, channel, callerMasked, callSid, note }) {
    return this.transaction(() => {
      const existing = this.db.prepare('SELECT * FROM tickets WHERE idempotency_key = ?').get(idempotencyKey);
      if (existing) return { ticket: parseTicket(existing), created: false };

      const { next } = this.db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM tickets').get();
      const id = `${idPrefix}${String(next).padStart(4, '0')}`;
      const ts = now();
      this.db
        .prepare(
          `INSERT INTO tickets (id, seq, machine_id, problem_code, problem_label, description, reason, status, channel,
             caller_masked, source_call_sid, idempotency_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, next, machineId, problemCode, problemLabel, description ?? null, reason ?? null, channel,
          callerMasked ?? null, callSid ?? null, idempotencyKey, ts, ts);
      this.db
        .prepare('INSERT INTO status_history (ticket_id, from_status, to_status, changed_by, created_at) VALUES (?, NULL, ?, ?, ?)')
        .run(id, 'open', 'agent', ts);
      if (note) this.#insertNote({ ticketId: id, author: 'agent', callSid, idempotencyKey: `${idempotencyKey}:note`, ...note });
      return { ticket: this.getTicket(id), created: true };
    });
  }

  #insertNote({ ticketId, author, kind, body, steps, callSid, idempotencyKey }) {
    const ts = now();
    const result = this.db
      .prepare(
        `INSERT INTO ticket_notes (ticket_id, author, kind, body, steps_json, call_sid, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (idempotency_key) DO NOTHING`,
      )
      .run(ticketId, author, kind, body, steps ? JSON.stringify(steps) : null, callSid ?? null, idempotencyKey ?? null, ts);
    if (result.changes > 0) this.db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?').run(ts, ticketId);
    return result.changes > 0;
  }

  /** Adds a note without touching the ticket status. Idempotent per key. */
  appendNote({ ticketId, author = 'agent', kind, body, steps, callSid, idempotencyKey }) {
    if (!this.getTicket(ticketId)) throw new Error(`La solicitud ${ticketId} no existe`);
    return this.transaction(() => this.#insertNote({ ticketId, author, kind, body, steps, callSid, idempotencyKey }));
  }

  /** Staff-only operation. The voice agent has no code path that calls this. */
  setStatus({ ticketId, status, changedBy, note }) {
    if (!TICKET_STATUSES.includes(status)) throw new Error(`Estado inválido: ${status}`);
    return this.transaction(() => {
      const ticket = this.getTicket(ticketId);
      if (!ticket) throw new Error(`La solicitud ${ticketId} no existe`);
      if (ticket.status === status) return ticket;
      const ts = now();
      this.db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?').run(status, ts, ticketId);
      this.db
        .prepare('INSERT INTO status_history (ticket_id, from_status, to_status, changed_by, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(ticketId, ticket.status, status, changedBy, ts);
      if (note) this.#insertNote({ ticketId, author: `staff:${changedBy}`, kind: 'staff_note', body: note });
      return this.getTicket(ticketId);
    });
  }

  listTickets() {
    return this.db
      .prepare(
        `SELECT t.*, (SELECT COUNT(*) FROM ticket_notes n WHERE n.ticket_id = t.id) AS note_count
         FROM tickets t ORDER BY t.seq DESC`,
      )
      .all()
      .map(parseTicket);
  }

  getTicketDetail(id) {
    const ticket = this.getTicket(id);
    if (!ticket) return null;
    const notes = this.db
      .prepare('SELECT * FROM ticket_notes WHERE ticket_id = ? ORDER BY id')
      .all(id)
      .map(({ steps_json, ...n }) => ({ ...n, steps: steps_json ? JSON.parse(steps_json) : null }));
    const history = this.db.prepare('SELECT * FROM status_history WHERE ticket_id = ? ORDER BY id').all(id);
    return { ...ticket, notes, history };
  }

  // ---------- Calls ----------

  getCall(callSid) {
    return parseCall(this.db.prepare('SELECT * FROM calls WHERE call_sid = ?').get(callSid));
  }

  /** Inserts the call if it is new. Returns true only for the first insert. */
  createCall({ callSid, channel, callerMasked, machineId, state }) {
    const result = this.db
      .prepare(
        `INSERT INTO calls (call_sid, channel, caller_masked, machine_id, started_at, state_json)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (call_sid) DO NOTHING`,
      )
      .run(callSid, channel, callerMasked ?? null, machineId, now(), JSON.stringify(state));
    return result.changes > 0;
  }

  /** Persists the result of one turn so a retried webhook gets the same answer. */
  saveTurn({ callSid, turn, state, transcriptEntries, response }) {
    this.transaction(() => {
      const call = this.getCall(callSid);
      const transcript = [...call.transcript, ...transcriptEntries];
      this.db
        .prepare('INSERT INTO call_turns (call_sid, turn, response_json, created_at) VALUES (?, ?, ?, ?)')
        .run(callSid, turn, JSON.stringify(response), now());
      this.db
        .prepare('UPDATE calls SET next_turn = ?, state_json = ?, transcript_json = ? WHERE call_sid = ?')
        .run(turn + 1, JSON.stringify(state), JSON.stringify(transcript), callSid);
    });
  }

  getTurnResponse(callSid, turn) {
    const row = this.db.prepare('SELECT response_json FROM call_turns WHERE call_sid = ? AND turn = ?').get(callSid, turn);
    return row ? JSON.parse(row.response_json) : null;
  }

  /** Records the call outcome once; later attempts do not overwrite it. */
  finalizeCall({ callSid, outcome, summary, ticketId }) {
    const result = this.db
      .prepare('UPDATE calls SET outcome = ?, summary = ?, ticket_id = ?, ended_at = ? WHERE call_sid = ? AND outcome IS NULL')
      .run(outcome, summary, ticketId ?? null, now(), callSid);
    return result.changes > 0;
  }

  markCallEnded(callSid) {
    this.db.prepare('UPDATE calls SET ended_at = COALESCE(ended_at, ?) WHERE call_sid = ?').run(now(), callSid);
  }

  appendTranscript(callSid, entries) {
    this.transaction(() => {
      const call = this.getCall(callSid);
      if (!call) return;
      this.db
        .prepare('UPDATE calls SET transcript_json = ? WHERE call_sid = ?')
        .run(JSON.stringify([...call.transcript, ...entries]), callSid);
    });
  }

  appendCallSummary(callSid, text) {
    this.db
      .prepare("UPDATE calls SET summary = TRIM(COALESCE(summary, '') || ' ' || ?) WHERE call_sid = ?")
      .run(text, callSid);
  }

  listCalls() {
    return this.db
      .prepare('SELECT * FROM calls ORDER BY started_at DESC LIMIT 200')
      .all()
      .map(parseCall)
      .map(({ state, transcript, ...c }) => ({ ...c, problem_label: state.problem?.label ?? null, steps: state.attempts?.length ?? 0 }));
  }

  // ---------- Messages ----------

  getMessage(idempotencyKey) {
    const row = this.db.prepare('SELECT * FROM messages WHERE idempotency_key = ?').get(idempotencyKey);
    return row ? { ...row, ok: Boolean(row.ok), simulated: Boolean(row.simulated) } : null;
  }

  recordMessage({ idempotencyKey, purpose, toMasked, ok, simulated, providerSid, error }) {
    this.db
      .prepare(
        `INSERT INTO messages (idempotency_key, purpose, to_masked, ok, simulated, provider_sid, error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (idempotency_key) DO NOTHING`,
      )
      .run(idempotencyKey, purpose, toMasked ?? null, ok ? 1 : 0, simulated ? 1 : 0, providerSid ?? null, error ?? null, now());
  }
}
