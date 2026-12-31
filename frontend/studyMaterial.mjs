/** Resolve lecture notes / analyser documents + session attachment context (AVA + voice). */
import { looksLikeBinaryLeakInText } from "./avaContentGuard.mjs";
import { isHealthcareLearningQuery } from "./ava/domainClassification.mjs";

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

const NON_MEDICAL_TECH =
  /\b(playwright|puppeteer|selenium|npm install|webpack|typescript|javascript|browser automation|webm|vp8|vp9|docker compose)\b/i;

export const NON_MEDICAL_UPLOAD =
  "This upload isn’t medical or healthcare study material. Upload lecture notes, a textbook page, or ask a medical question and I’ll help from there.";

export function isNonMedicalStudyMaterial(text) {
  const sample = String(text || "").slice(0, 4000);
  if (!sample.trim()) return false;
  if (isHealthcareLearningQuery(sample, sample)) return false;
  return NON_MEDICAL_TECH.test(sample);
}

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
  for (const name of normalizeFileList(activeFiles)) push(name);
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

/** Drop session attachment refs whose resolved text is clearly not medical study material. */
export function filterMedicalActiveFiles(store, userId, activeFiles = []) {
  return normalizeFileList(activeFiles).filter((token) => {
    const material = resolveStudyMaterial(store, userId, [token]);
    if (!material?.extractedText) return true;
    return !isNonMedicalStudyMaterial(material.extractedText);
  });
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

/** True when answers must stay on uploaded file excerpts (not general tutor knowledge). */
export function shouldBindToUploadedDocuments(utterance, activeFiles = [], store = null, userId = null) {
  if (!hasActiveStudyUploads(activeFiles)) return false;
  if (store && userId) {
    const material = resolveStudyMaterial(store, userId, activeFiles);
    if (material?.extractedText && isNonMedicalStudyMaterial(material.extractedText)) {
      return isDocumentScopedQuestion(utterance) || EXPLICIT_DOCUMENT_REF.test(String(utterance || ""));
    }
  }
  if (isDocumentScopedQuestion(utterance)) return true;
  if (EXPLICIT_DOCUMENT_REF.test(String(utterance || ""))) return true;
  const q = String(utterance || "").trim();
  if (LECTURE_STUDY_TOOLS.test(q)) return true;
  if (
    q.length <= 120 &&
    !GENERAL_CURRICULUM.test(q) &&
    (/[?]\s*$/.test(q) || /\b(why|how|when|where|which|more|again|continue|yes|ok|okay)\b/i.test(q))
  ) {
    return true;
  }
  return false;
}

/** Route voice/chat turns to the Document Agent while a lecture upload is active. */
export function shouldAutoRouteLectureToDocument(utterance, activeFiles = []) {
  if (!hasActiveStudyUploads(activeFiles)) return false;
  return shouldBindToUploadedDocuments(utterance, activeFiles);
}

export function resolveStudyMaterial(store, userId, rawList = []) {
  const { names, noteIds, documentIds } = parseStudyRefs(rawList);
  const notes = Object.values(store.lecture_notes || {}).filter((row) => row.user_id === userId);
  const docs = Object.values(store.documents || {}).filter(
    (row) => row.user_id === userId && String(row.extracted_text || "").trim(),
  );

  for (const id of noteIds) {
    const note = notes.find((row) => row.id === id);
    const text = lectureExtractedText(note);
    if (text) return materialRow("note", note, text);
  }

  for (const id of documentIds) {
    const doc = docs.find((row) => row.id === id);
    if (doc) return materialRow(doc.kind || "pdf", doc, doc.extracted_text);
  }

  if (names.size) {
    const note = notes.find((row) => names.has(String(row.filename || "").toLowerCase()));
    const text = lectureExtractedText(note);
    if (text) return materialRow("note", note, text);
    const doc = docs.find((row) => names.has(String(row.filename || row.title || "").toLowerCase()));
    if (doc) return materialRow(doc.kind || "pdf", doc, doc.extracted_text);
  }

  return null;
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

export function expandDocumentFollowUp(utterance, material) {
  const text = String(utterance || "").trim();
  if (!material?.title || !/\b(point|paragraph|section|slide|page)\s*\d+|explain\s+(?:the\s+)?(?:second|third|2nd|3rd)|^#\d+\b/i.test(text)) {
    return utterance;
  }
  return `${text}\n\n(Answer only from the attached lecture/file: "${material.title}".)`;
}