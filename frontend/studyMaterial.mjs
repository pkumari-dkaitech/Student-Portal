/** Resolve lecture notes / analyser documents + session attachment context (AVA + voice). */
import { looksLikeBinaryLeakInText } from "./avaContentGuard.mjs";

const UPLOAD_LINE = /^\s*Uploaded\s+(.+?)\s*$/im;
const UPLOAD_PAREN = /\(Uploaded\s+([^)]+)\)/gi;

const DOCUMENT_SCOPE =
  /\b(summar(?:y|ize|ise)|overview|brief\s+description|describe\s+(?:this|the|my)\s+(?:report|document|pdf|file)|what\s+does\s+(?:this|the|my)\s+report|report\s+(?:say|tell|roadmap|outline|structure)|roadmap|key\s+findings?|explain\s+(?:the\s+)?findings?|important\s+concepts|each\s+section|section(?:s)?\s+(?:of|in)\s+(?:this|the|my)\s+(?:report|document)|from\s+(?:this|the|my)\s+(?:upload|uploaded|pdf|document|report)|this\s+(?:report|document|pdf|file|upload)|uploaded\s+(?:report|document|pdf|file)|pathology\s+report|lab\s+report)\b/i;

const DOCUMENT_SCOPE_LOOSE =
  /\b(the\s+report|my\s+report|that\s+report|this\s+upload|my\s+upload|the\s+upload|correct\s+(?:about|regarding)\s+(?:that|this|the)|what\s+you\s+said\s+about\s+(?:the|this|my)\s+(?:report|document|upload))\b/i;

const EXPLICIT_DOCUMENT_REF =
  /\b(this|that|the|my|uploaded|attached)\s+(document|pdf|file|paper|notes?|slides?|lecture|report)\b|\bfrom (?:my|the|this|that) (?:notes?|slides?|document|pdf|file|report|upload)\b/i;

const LECTURE_STUDY_TOOLS =
  /\b(quiz(?:\s+me)?|flashcards?|mcqs?|test\s+me|revise|revision(?:\s+notes?)?|study\s+notes?|exam\s+pearls?|key\s+terms?|tell\s+me\s+more|go\s+deeper|explain\s+(?:that|this|it|again)|what\s+about|follow[- ]up|diagram|table|figure|illustration)\b/i;

const GENERAL_CURRICULUM =
  /\bwhat\s+is\s+(?:the\s+)?[a-z][a-z\s-]{2,40}\??$|\bdefine\s+[a-z][a-z\s-]{2,40}\b|\bexplain\s+(?:cardiology|ecg|anatomy|physiology)\b/i;

export function parseStudyRefs(rawList = []) {
  const names = new Set();
  const noteIds = new Set();
  const documentIds = new Set();
  for (const item of rawList) {
    const token = String(item || "").trim();
    if (!token) continue;
    const note = token.match(/^note:([a-f0-9-]{36})$/i);
    const doc = token.match(/^doc:([a-f0-9-]{36})$/i);
    if (note) noteIds.add(note[1]);
    else if (doc) documentIds.add(doc[1]);
    else names.add(token.toLowerCase());
  }
  return { names, noteIds, documentIds };
}

export function extractFilenamesFromUserContent(content) {
  const names = new Set();
  const text = String(content || "");
  const line = UPLOAD_LINE.exec(text);
  if (line?.[1]) names.add(line[1].trim());
  let match;
  const re = new RegExp(UPLOAD_PAREN.source, UPLOAD_PAREN.flags);
  while ((match = re.exec(text))) {
    if (match[1]?.trim()) names.add(match[1].trim());
  }
  return [...names];
}

function normalizeFileList(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((item) => String(item || "").trim()).filter(Boolean);
}

/** Collect attachment refs from recent Ava turns (metadata, note:/doc: ids, filenames). */
export function activeStudyRefsFromTurns(recentTurns = [], activeFiles = []) {
  const seen = new Set();
  const ordered = [];
  const push = (raw) => {
    const token = String(raw || "").trim();
    if (!token) return;
    const key = token.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.unshift(token);
  };
  const clientFiles = normalizeFileList(activeFiles);
  for (let i = clientFiles.length - 1; i >= 0; i -= 1) push(clientFiles[i]);
  for (const turn of [...recentTurns].reverse().slice(0, 12)) {
    const meta = turn?.metadata || {};
    if (meta.active_note_id) push(`note:${meta.active_note_id}`);
    if (meta.active_document_id) push(`doc:${meta.active_document_id}`);
    for (const name of normalizeFileList(meta.active_files)) push(name);
    if (turn?.role === "user") {
      for (const name of extractFilenamesFromUserContent(turn.content)) push(name);
    }
  }
  return ordered.slice(-8);
}

export function mergeActiveFiles(clientFiles, sessionFiles) {
  const out = [];
  const seen = new Set();
  for (const name of [...normalizeFileList(clientFiles), ...normalizeFileList(sessionFiles)]) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.slice(-8);
}

export function resolveSessionActiveFiles(clientFiles, conversationContext) {
  return mergeActiveFiles(clientFiles, activeStudyRefsFromTurns(conversationContext?.recentTurns || []));
}

export function isDocumentScopedQuestion(utterance) {
  const q = String(utterance || "").trim();
  if (!q) return false;
  if (DOCUMENT_SCOPE.test(q)) return true;
  if (DOCUMENT_SCOPE_LOOSE.test(q)) return true;
  return false;
}

export function hasActiveStudyUploads(activeFiles = []) {
  return normalizeFileList(activeFiles).length > 0;
}

const VAGUE_CONTINUATION =
  /^(?:tell\s+me\s+more|say\s+more|explain\s+(?:that|this|it|again)|go\s+deeper|what\s+about\s+(?:that|it)|in\s+other\s+words|paraphrase\s+(?:that|this|it)?|clarify\s+(?:that|this))\??[.!]?$/i;

/** Prior user turn was about an upload (not a general curriculum question). */
export function documentThreadFromTurns(recentTurns = [], { excludeLatestUser = true } = {}) {
  let rows = [...(recentTurns || [])];
  if (excludeLatestUser && rows.at(-1)?.role === "user") rows = rows.slice(0, -1);
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const turn = rows[i];
    if (turn?.role !== "user") continue;
    const text = String(turn.content || "");
    if (isDocumentScopedQuestion(text) || EXPLICIT_DOCUMENT_REF.test(text)) return true;
    const meta = turn.metadata || {};
    if (meta.active_note_id || meta.active_document_id || normalizeFileList(meta.active_files).length) return true;
    if (extractFilenamesFromUserContent(text).length) return true;
    return false;
  }
  return false;
}

function isVagueContinuation(utterance) {
  const q = String(utterance || "").trim();
  return VAGUE_CONTINUATION.test(q);
}

/** True when answers must stay on uploaded file excerpts (not general tutor knowledge). */
export function shouldBindToUploadedDocuments(utterance, activeFiles = [], recentTurns = []) {
  if (!hasActiveStudyUploads(activeFiles)) return false;
  const q = String(utterance || "").trim();
  const vague = isVagueContinuation(q);
  const docThread = documentThreadFromTurns(recentTurns, { excludeLatestUser: false });
  if (vague && !docThread) return false;
  if (isDocumentScopedQuestion(utterance)) return true;
  if (EXPLICIT_DOCUMENT_REF.test(q)) return true;
  if (LECTURE_STUDY_TOOLS.test(q)) {
    if (vague && !docThread) return false;
    return true;
  }
  if (
    q.length <= 120 &&
    !GENERAL_CURRICULUM.test(q) &&
    (/[?]\s*$/.test(q) || /\b(why|how|when|where|which|more|again|continue|yes|ok|okay)\b/i.test(q))
  ) {
    if (/\bmore\b/i.test(q) && !docThread) return false;
    return true;
  }
  return false;
}

/** Route voice/chat turns to the Document Agent while a lecture upload is active. */
export function shouldAutoRouteLectureToDocument(utterance, activeFiles = [], recentTurns = []) {
  if (!hasActiveStudyUploads(activeFiles)) return false;
  return shouldBindToUploadedDocuments(utterance, activeFiles, recentTurns);
}

function normalizeRefList(rawList = []) {
  return (Array.isArray(rawList) ? rawList : [rawList]).map((item) => String(item || "").trim()).filter(Boolean);
}

function materialForToken(store, userId, token) {
  const notes = Object.values(store.lecture_notes || {}).filter((row) => row.user_id === userId);
  const docs = Object.values(store.documents || {}).filter(
    (row) => row.user_id === userId && String(row.extracted_text || "").trim(),
  );
  const note = token.match(/^note:([a-f0-9-]{36})$/i);
  if (note) {
    const row = notes.find((r) => r.id === note[1]);
    const text = lectureExtractedText(row);
    if (text) return materialRow("note", row, text);
    return null;
  }
  const doc = token.match(/^doc:([a-f0-9-]{36})$/i);
  if (doc) {
    const row = docs.find((r) => r.id === doc[1]);
    if (row) return materialRow(row.kind || "pdf", row, row.extracted_text);
    return null;
  }
  const key = token.toLowerCase();
  const noteByName = notes.find((row) => key === String(row.filename || "").toLowerCase());
  const noteText = lectureExtractedText(noteByName);
  if (noteText) return materialRow("note", noteByName, noteText);
  const docByName = docs.find((row) => key === String(row.filename || row.title || "").toLowerCase());
  if (docByName) return materialRow(docByName.kind || "pdf", docByName, docByName.extracted_text);
  return null;
}

/** First matching token wins — `activeStudyRefsFromTurns` orders most-recent refs first. */
export function resolveStudyMaterial(store, userId, rawList = []) {
  const list = normalizeRefList(rawList);
  const seen = new Set();
  for (const token of list) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const material = materialForToken(store, userId, token);
    if (material) return material;
  }
  return null;
}

const GENERIC_FILE_QUESTION =
  /\b(?:summar(?:y|ize|ise)|explain|describe|tell\s+me\s+about|overview\s+of|what(?:'s|\s+is)\s+in)\s+(?:this|the|my|that)?\s*(?:file|upload|document|pdf|report)\b|\bsummarize\s+(?:it|them)\b/i;

/** When several uploads are tied on recency and the question does not name one, ask which file. */
export function studyFileClarificationMessage(store, userId, rawList = [], utterance = "") {
  const q = String(utterance || "").trim();
  if (!q || !GENERIC_FILE_QUESTION.test(q)) return null;
  const list = normalizeRefList(rawList);
  if (list.length < 2) return null;
  const materials = [];
  const seenIds = new Set();
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const material = materialForToken(store, userId, list[i]);
    if (!material?.id || seenIds.has(material.id)) continue;
    seenIds.add(material.id);
    materials.push(material);
  }
  if (materials.length < 2) return null;
  const mentioned = materials.some((m) => q.toLowerCase().includes(String(m.title || "").toLowerCase()));
  if (mentioned) return null;
  const stamp = (row) => Date.parse(row?.created_at || row?.updated_at || "") || 0;
  const notes = Object.values(store.lecture_notes || {}).filter((row) => row.user_id === userId);
  const latestStamp = Math.max(...materials.map((m) => stamp(notes.find((n) => n.id === m.id) || m)));
  const tied = materials.filter((m) => {
    const row = notes.find((n) => n.id === m.id) || m;
    return stamp(row) === latestStamp;
  });
  if (tied.length < 2) return null;
  const titles = tied.map((m) => m.title || "upload");
  return `You have several files attached (${titles.join(", ")}). Which one should I use? Name the file (for example “${titles[0]}”) and ask again.`;
}

function lectureExtractedText(note) {
  const text = String(note?.processed_text || note?.excerpt || "").trim();
  if (looksLikeBinaryLeakInText(text)) return "";
  return text;
}

function materialRow(kind, row, extractedText) {
  return {
    kind,
    id: row.id,
    title: row.filename || row.title,
    extractedText: String(extractedText || "").trim(),
    page_count: row.page_count ?? null,
    chunkCount: chunkEstimate(extractedText),
    summary: row.summary || null,
    study_notes_markdown: row.study_notes_markdown || null,
  };
}

function chunkEstimate(text) {
  const len = String(text || "").length;
  return len ? Math.max(1, Math.ceil(len / 900)) : 0;
}

const VAGUE_DOC_FOLLOWUP =
  /^(?:explain\s+(?:that|this|it|again)|tell\s+me\s+more|go\s+deeper|what\s+about\s+(?:that|it)|can\s+you\s+elaborate|say\s+more|in\s+other\s+words|paraphrase\s+(?:that|this|it)?|clarify\s+(?:that|this))\??[.!]?$/i;

export function expandDocumentFollowUp(utterance, material) {
  const text = String(utterance || "").trim();
  if (!material?.title) return utterance;
  const fileHint = `(Answer only from the attached lecture/file: "${material.title}". Use prior turns in this chat only to resolve "that" / "this" / "it".)`;
  if (VAGUE_DOC_FOLLOWUP.test(text) || (text.length <= 80 && LECTURE_STUDY_TOOLS.test(text))) {
    return `${text}\n\n${fileHint}`;
  }
  if (!/\b(point|paragraph|section|slide|page)\s*\d+|explain\s+(?:the\s+)?(?:second|third|2nd|3rd)|^#\d+\b/i.test(text)) {
    return utterance;
  }
  return `${text}\n\n${fileHint}`;
}