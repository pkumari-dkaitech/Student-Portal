import crypto from "crypto";
import { looksLikeBinaryLeakInText } from "./avaContentGuard.mjs";
import { communityDbEnabled, portalDbQuery } from "./communityDb.mjs";
import { flushStore, readStore, writeStore } from "./studentStore.mjs";
import { bumpVersion, cachedByVersion } from "./ava/cache.mjs";

export const AVA_RECENT_TURN_LIMIT = 12;
const contextScope = (studentId, sessionId) => `ctx:${studentId}:${sessionId}`;
const SUMMARY_SOURCE_LIMIT = 24;
const MAX_CONTENT = 12_000;
let ready;

function cleanId(value) {
  const id = String(value || "").trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(id) ? id : null;
}

function cleanContent(value) {
  let text = String(value || "").replace(/\0/g, "").trim();
  if (looksLikeBinaryLeakInText(text)) {
    text =
      "That response could not be saved because it contained raw audio or binary data instead of text. " +
      "Re-upload your file as PDF, DOCX, or text — or upload audio/video to transcribe first — then ask again.";
  }
  return text.slice(0, MAX_CONTENT);
}

async function ensureTables() {
  if (!communityDbEnabled()) return false;
  if (!ready) {
    ready = portalDbQuery(`
      CREATE TABLE IF NOT EXISTS ava_sessions (
        id text PRIMARY KEY,
        student_id text NOT NULL,
        title text NOT NULL DEFAULT 'Untitled Chat',
        summary text NOT NULL DEFAULT '',
        preserve_memory boolean NOT NULL DEFAULT true,
        summarized_through integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        archived_at timestamptz
      );
      CREATE INDEX IF NOT EXISTS ava_sessions_student_updated
        ON ava_sessions (student_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS ava_messages (
        id text PRIMARY KEY,
        session_id text NOT NULL REFERENCES ava_sessions(id) ON DELETE CASCADE,
        sequence integer NOT NULL,
        role text NOT NULL CHECK (role IN ('user', 'assistant')),
        content text NOT NULL,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (session_id, sequence)
      );
      CREATE INDEX IF NOT EXISTS ava_messages_session_sequence
        ON ava_messages (session_id, sequence);
    `);
  }
  await ready;
  return true;
}

function fileMemory() {
  const store = readStore();
  if (!store.ava_sessions) store.ava_sessions = {};
  if (!store.ava_messages) store.ava_messages = {};
  return store;
}

export function normalizeAvaSessionId(value) {
  return cleanId(value) || crypto.randomUUID();
}

async function ensureSession(studentId, sessionId, title = "Untitled Chat") {
  const sid = normalizeAvaSessionId(sessionId);
  if (await ensureTables()) {
    const result = await portalDbQuery(
      `INSERT INTO ava_sessions (id, student_id, title)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET updated_at = now()
       WHERE ava_sessions.student_id = EXCLUDED.student_id
       RETURNING id, student_id, summary, preserve_memory, summarized_through`,
      [sid, String(studentId), cleanContent(title).slice(0, 120) || "Untitled Chat"],
    );
    if (!result?.rows[0]) throw Object.assign(new Error("This AVA chat belongs to another account."), { statusCode: 403 });
    return result.rows[0];
  }
  const store = fileMemory();
  const existing = store.ava_sessions[sid];
  if (existing && existing.student_id !== String(studentId)) {
    throw Object.assign(new Error("This AVA chat belongs to another account."), { statusCode: 403 });
  }
  if (!existing) {
    store.ava_sessions[sid] = {
      id: sid, student_id: String(studentId), title: cleanContent(title).slice(0, 120) || "Untitled Chat",
      summary: "", preserve_memory: true, summarized_through: 0,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    store.ava_messages[sid] = [];
    writeStore(store);
    await flushStore();
  }
  return store.ava_sessions[sid];
}

function compactSummary(previous, rows) {
  const lines = rows.map((row) => {
    const text = cleanContent(row.content).replace(/\s+/g, " ").slice(0, 240);
    return `${row.role === "user" ? "Student" : "Ava"}: ${text}`;
  });
  return [cleanContent(previous), ...lines].filter(Boolean).join("\n").slice(-4000);
}

async function refreshSummary(studentId, sessionId) {
  if (await ensureTables()) {
    const session = await portalDbQuery(
      "SELECT summary, summarized_through FROM ava_sessions WHERE id=$1 AND student_id=$2",
      [sessionId, String(studentId)],
    );
    const current = session?.rows[0];
    if (!current) return;
    const count = await portalDbQuery("SELECT count(*)::int AS count FROM ava_messages WHERE session_id=$1", [sessionId]);
    const total = count.rows[0]?.count || 0;
    const through = Math.max(0, total - AVA_RECENT_TURN_LIMIT);
    if (through <= current.summarized_through) return;
    const rows = await portalDbQuery(
      `SELECT sequence, role, content FROM ava_messages
       WHERE session_id=$1 AND sequence>$2 AND sequence<=$3 ORDER BY sequence ASC LIMIT $4`,
      [sessionId, current.summarized_through, through, SUMMARY_SOURCE_LIMIT],
    );
    const summary = compactSummary(current.summary, rows.rows);
    const last = rows.rows.at(-1)?.sequence || current.summarized_through;
    await portalDbQuery(
      "UPDATE ava_sessions SET summary=$1, summarized_through=$2, updated_at=now() WHERE id=$3 AND student_id=$4",
      [summary, last, sessionId, String(studentId)],
    );
    return;
  }
  const store = fileMemory();
  const session = store.ava_sessions[sessionId];
  if (!session || session.student_id !== String(studentId)) return;
  const rows = store.ava_messages[sessionId] || [];
  const through = Math.max(0, rows.length - AVA_RECENT_TURN_LIMIT);
  if (through <= (session.summarized_through || 0)) return;
  const added = rows.slice(session.summarized_through || 0, through).slice(0, SUMMARY_SOURCE_LIMIT);
  session.summary = compactSummary(session.summary, added);
  session.summarized_through = (session.summarized_through || 0) + added.length;
  writeStore(store);
  await flushStore();
}

export async function appendAvaMessage(studentId, sessionId, role, content, metadata = {}) {
  const session = await ensureSession(studentId, sessionId, role === "user" ? cleanContent(content).slice(0, 48) : undefined);
  const body = cleanContent(content);
  if (!body) return null;
  const id = crypto.randomUUID();
  if (await ensureTables()) {
    const result = await portalDbQuery(
      `INSERT INTO ava_messages (id, session_id, sequence, role, content, metadata)
       SELECT $1, $2, COALESCE(max(sequence), 0) + 1, $3, $4, $5::jsonb
       FROM ava_messages WHERE session_id=$2 RETURNING id, sequence, role, content, metadata, created_at`,
      [id, session.id, role, body, JSON.stringify(metadata || {})],
    );
    await refreshSummary(studentId, session.id);
    await bumpVersion(contextScope(studentId, session.id));
    return result.rows[0];
  }
  const store = fileMemory();
  const rows = store.ava_messages[session.id] || (store.ava_messages[session.id] = []);
  const row = { id, sequence: rows.length + 1, role, content: body, metadata, created_at: new Date().toISOString() };
  rows.push(row);
  session.updated_at = row.created_at;
  writeStore(store);
  await flushStore();
  await refreshSummary(studentId, session.id);
  await bumpVersion(contextScope(studentId, session.id));
  return row;
}

export async function buildAvaContext(studentId, sessionId, { preserveMemory } = {}) {
  const sid = normalizeAvaSessionId(sessionId);
  // Short-term context: keyed by student, so ownership checks done on load still apply.
  return cachedByVersion(contextScope(studentId, sid), `p:${preserveMemory ?? "default"}`, 300, () => loadAvaContext(studentId, sid, preserveMemory));
}

async function loadAvaContext(studentId, sessionId, preserveMemory) {
  const session = await ensureSession(studentId, sessionId);
  const enabled = preserveMemory === undefined ? session.preserve_memory !== false : Boolean(preserveMemory);
  if (!enabled) return { sessionId: session.id, preserveMemory: false, summary: "", recentTurns: [] };
  if (await ensureTables()) {
    const result = await portalDbQuery(
      `SELECT role, content, sequence, created_at, metadata FROM ava_messages
       WHERE session_id=$1 ORDER BY sequence DESC LIMIT $2`,
      [session.id, AVA_RECENT_TURN_LIMIT],
    );
    return { sessionId: session.id, preserveMemory: true, summary: session.summary || "", recentTurns: result.rows.reverse() };
  }
  const store = fileMemory();
  return {
    sessionId: session.id,
    preserveMemory: true,
    summary: session.summary || "",
    recentTurns: (store.ava_messages[session.id] || []).slice(-AVA_RECENT_TURN_LIMIT),
  };
}

export function avaHistoryMessages(context, { excludeLatestUser = true } = {}) {
  const rows = [...(context?.recentTurns || [])];
  if (excludeLatestUser && rows.at(-1)?.role === "user") rows.pop();
  const messages = rows.map(({ role, content }) => ({ role, content: cleanContent(content) }));
  if (context?.summary) {
    messages.unshift({ role: "system", content: `Earlier conversation summary (context only):\n${context.summary}` });
  }
  return messages;
}

export async function listAvaSessions(studentId, limit = 50) {
  const cap = Math.min(50, Math.max(1, Number(limit) || 50));
  if (await ensureTables()) {
    const result = await portalDbQuery(
      `SELECT s.id, s.title, s.summary, s.preserve_memory, s.created_at, s.updated_at,
              COALESCE(json_agg(json_build_object(
                'id', m.id, 'role', m.role, 'content', m.content, 'created_at', m.created_at, 'metadata', m.metadata
              ) ORDER BY m.sequence) FILTER (WHERE m.id IS NOT NULL), '[]'::json) AS messages
       FROM ava_sessions s LEFT JOIN ava_messages m ON m.session_id=s.id
       WHERE s.student_id=$1 AND s.archived_at IS NULL
       GROUP BY s.id ORDER BY s.updated_at DESC LIMIT $2`,
      [String(studentId), cap],
    );
    return result.rows;
  }
  const store = fileMemory();
  return Object.values(store.ava_sessions)
    .filter((row) => row.student_id === String(studentId) && !row.archived_at)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, cap)
    .map((row) => ({ ...row, messages: store.ava_messages[row.id] || [] }));
}

export async function getAvaSession(studentId, sessionId) {
  const sid = cleanId(sessionId);
  if (!sid) return null;
  if (await ensureTables()) {
    const session = await portalDbQuery(
      `SELECT id, title, summary, preserve_memory, created_at, updated_at
       FROM ava_sessions WHERE id=$1 AND student_id=$2 AND archived_at IS NULL`,
      [sid, String(studentId)],
    );
    if (!session?.rows[0]) return null;
    const messages = await portalDbQuery(
      `SELECT id, role, content, created_at, sequence, metadata FROM ava_messages
       WHERE session_id=$1 ORDER BY sequence ASC`,
      [sid],
    );
    return { ...session.rows[0], messages: messages.rows };
  }
  const store = fileMemory();
  const row = store.ava_sessions[sid];
  if (!row || row.student_id !== String(studentId) || row.archived_at) return null;
  return { ...row, messages: store.ava_messages[sid] || [] };
}

export async function deleteAvaSession(studentId, sessionId) {
  const sid = cleanId(sessionId);
  if (!sid) return false;
  if (await ensureTables()) {
    const result = await portalDbQuery("DELETE FROM ava_sessions WHERE id=$1 AND student_id=$2 RETURNING id", [sid, String(studentId)]);
    await bumpVersion(contextScope(studentId, sid));
    return Boolean(result.rows[0]);
  }
  const store = fileMemory();
  if (store.ava_sessions[sid]?.student_id !== String(studentId)) return false;
  delete store.ava_sessions[sid];
  delete store.ava_messages[sid];
  if (store.ava_session_digests) delete store.ava_session_digests[sid];
  writeStore(store);
  await flushStore();
  await bumpVersion(contextScope(studentId, sid));
  return true;
}
