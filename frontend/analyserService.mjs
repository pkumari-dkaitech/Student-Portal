/**
 * Student document analyser — same API shape as the Python
 * feature/student-community-channels analyser_service.
 *
 * Upload → extract text → answer only from that material (OpenAI when configured).
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { MEDIA_KIND, sanitizeTextForLlm, sniffMediaKind } from "./avaContentGuard.mjs";
import { extractDocumentText } from "./documentExtract.mjs";
import { answerFromSharedDocument, parseStudentQuestion } from "./documentGrounding.mjs";
import { normalizeExtractedDocumentText } from "./documentTextNormalize.mjs";
import { transcribeClip } from "./voiceTranscribe.mjs";
import { openAiHttp } from "./openaiHttp.mjs";
import { avaTraceEnabled, logAvaTrace } from "./avaTrace.mjs";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_EXCERPT = 20_000;
const MAX_QUESTION = 2_000;
const PDF_MAGIC = Buffer.from("%PDF");
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

const STUDY_SYSTEM =
  "You are a study tutor for medical students. Explain only what is supported " +
  "by the uploaded document text or image. If the material does not contain the answer, say that clearly. " +
  "Never invent citations, page numbers, measurements, or findings that are not visible. " +
  "Write in clear markdown: start with ## Quick answer (2–3 short sentences), then ## Explained simply (short bullets), " +
  "optional ## Clinical context, ## Key takeaways & exam points, and ## Supporting excerpts from your document with quoted visible text. " +
  "Use plain language, explain jargon in parentheses, and avoid copying long unstructured paragraphs from the source.";

function uploadRoot() {
  const candidates = [
    process.env.STUDENT_ANALYSER_UPLOAD_DIR,
    process.env.STUDENT_DATA_DIR ? path.join(process.env.STUDENT_DATA_DIR, "analyser") : null,
    path.join(process.cwd(), ".data", "analyser"),
    path.join("/tmp", "dkai-analyser"),
  ].filter(Boolean);
  let lastErr = null;
  for (const candidate of candidates) {
    try {
      const root = path.resolve(candidate);
      fs.mkdirSync(root, { recursive: true });
      fs.accessSync(root, fs.constants.W_OK);
      return root;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("No writable analyser upload directory.");
}

function safeFilename(name) {
  const base = path.basename(String(name || "document")).replace(/\x00/g, "").trim();
  const cleaned = [...base].map((ch) => (/[a-zA-Z0-9._-]/.test(ch) ? ch : "_")).join("");
  return cleaned.replace(/^[._]+|[._]+$/g, "").slice(0, 180) || "document";
}

function looksLikeText(data) {
  if (!data?.length || data.includes(0)) return false;
  try {
    data.toString("utf8");
    return true;
  } catch {
    return false;
  }
}

function contentTypeOf(value) {
  return String(value || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
}

export function validateAnalyserUpload(data, filename, contentType) {
  if (!data?.length) {
    const err = new Error("The file is empty.");
    err.statusCode = 400;
    throw err;
  }
  if (data.length > MAX_BYTES) {
    const err = new Error("File exceeds the 10 MB limit.");
    err.statusCode = 400;
    throw err;
  }
  const safeName = safeFilename(filename);
  const extension = path.extname(safeName).toLowerCase();
  const media = contentTypeOf(contentType);

  if (extension === ".pdf" || media === "application/pdf") {
    if (!data.subarray(0, 4).equals(PDF_MAGIC)) {
      const err = new Error("That PDF looks invalid.");
      err.statusCode = 400;
      throw err;
    }
    return { kind: "pdf", safeName: safeName.endsWith(".pdf") ? safeName : `${safeName}.pdf`, mediaType: "application/pdf" };
  }
  if (extension === ".txt" || extension === ".md" || media === "text/plain") {
    if (sniffMediaKind(data, safeName, media) === MEDIA_KIND.AUDIO || sniffMediaKind(data, safeName, media) === MEDIA_KIND.VIDEO) {
      const err = new Error("That file is audio or video, not plain text. Upload it as media to transcribe, or use a PDF.");
      err.statusCode = 400;
      throw err;
    }
    if (!looksLikeText(data)) {
      const err = new Error("That text file could not be read.");
      err.statusCode = 400;
      throw err;
    }
    const ext = extension === ".md" ? ".md" : ".txt";
    return { kind: "note", safeName: safeName.endsWith(ext) ? safeName : `${safeName}${ext}`, mediaType: "text/plain" };
  }
  if (extension === ".docx" || media === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    if (sniffMediaKind(data, safeName, media) !== MEDIA_KIND.DOCX && !data.subarray(0, 2).equals(Buffer.from("PK"))) {
      const err = new Error("That Word document looks invalid.");
      err.statusCode = 400;
      throw err;
    }
    return {
      kind: "docx",
      safeName: safeName.endsWith(".docx") ? safeName : `${safeName}.docx`,
      mediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
  }
  if (
    media.startsWith("audio/")
    || media.startsWith("video/")
    || /\.(mp3|m4a|wav|ogg|webm|mp4|mov)$/i.test(extension)
  ) {
    const sniffed = sniffMediaKind(data, safeName, media);
    if (sniffed === MEDIA_KIND.AUDIO) {
      return { kind: "audio", safeName, mediaType: media || "audio/mpeg" };
    }
    if (sniffed === MEDIA_KIND.VIDEO) {
      return { kind: "video", safeName, mediaType: media || "video/mp4" };
    }
    const err = new Error("Upload a recognizable audio or video file for transcription.");
    err.statusCode = 400;
    throw err;
  }
  if (extension === ".png" || media === "image/png") {
    if (!data.subarray(0, 8).equals(PNG_MAGIC)) {
      const err = new Error("That PNG looks invalid.");
      err.statusCode = 400;
      throw err;
    }
    return { kind: "image", safeName: safeName.endsWith(".png") ? safeName : `${safeName}.png`, mediaType: "image/png" };
  }
  if (extension === ".jpg" || extension === ".jpeg" || media === "image/jpeg") {
    if (!data.subarray(0, 3).equals(JPEG_MAGIC)) {
      const err = new Error("That JPEG looks invalid.");
      err.statusCode = 400;
      throw err;
    }
    return { kind: "image", safeName: /\.jpe?g$/i.test(safeName) ? safeName : `${safeName}.jpg`, mediaType: "image/jpeg" };
  }
  if (extension === ".webp" || media === "image/webp") {
    const ok = data.length >= 12 && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP";
    if (!ok) {
      const err = new Error("That WebP looks invalid.");
      err.statusCode = 400;
      throw err;
    }
    return { kind: "image", safeName: safeName.endsWith(".webp") ? safeName : `${safeName}.webp`, mediaType: "image/webp" };
  }
  const err = new Error("Upload a PDF, DOCX, text file, image, or audio/video lecture to transcribe.");
  err.statusCode = 400;
  throw err;
}

/** Text for analyser / study decks — never raw media bytes. */
export async function extractedTextFromUpload(validated, data, opts = {}) {
  if (validated.kind === "audio" || validated.kind === "video") {
    const transcript = await transcribeClip(data, {
      filename: validated.safeName,
      contentType: validated.mediaType,
      language: opts.language || "en",
    });
    const text = sanitizeTextForLlm(`[Transcript — ${validated.safeName}]\n\n${transcript}`, { label: "Transcription" });
    return { text, pageCount: 1, source: "transcript" };
  }
  const mediaKind =
    validated.kind === "pdf" ? MEDIA_KIND.PDF : validated.kind === "docx" ? MEDIA_KIND.DOCX : MEDIA_KIND.TEXT;
  const { text, pageCount } = await extractDocumentText(data, {
    filename: validated.safeName,
    contentType: validated.mediaType,
    kind: mediaKind,
  });
  return { text, pageCount, source: "extract" };
}

export function storeAnalyserFile(data, ownerId, safeName) {
  try {
    const key = path.join(String(ownerId), `${crypto.randomUUID()}_${safeName}`);
    const full = path.join(uploadRoot(), key);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, data);
    return { storageBackend: "disk", storageKey: key, contentBase64: null };
  } catch (err) {
    console.error("analyser disk store failed; keeping inline bytes", err.message);
    return {
      storageBackend: "inline",
      storageKey: null,
      contentBase64: Buffer.from(data).toString("base64"),
    };
  }
}

export function readAnalyserStored(doc) {
  if (doc?.storage_backend === "inline" || doc?.content_base64) {
    return Buffer.from(String(doc.content_base64 || ""), "base64");
  }
  const storageKey = doc?.storage_key;
  if (!storageKey || storageKey.includes("..") || path.isAbsolute(storageKey)) {
    const err = new Error("Document not found");
    err.statusCode = 404;
    throw err;
  }
  const full = path.join(uploadRoot(), storageKey);
  if (!fs.existsSync(full)) {
    const err = new Error("Document not found");
    err.statusCode = 404;
    throw err;
  }
  return fs.readFileSync(full);
}

export function deleteAnalyserStored(doc) {
  if (!doc) return;
  if (doc.storage_backend === "inline" || !doc.storage_key) return;
  if (doc.storage_key.includes("..") || path.isAbsolute(doc.storage_key)) return;
  try {
    fs.unlinkSync(path.join(uploadRoot(), doc.storage_key));
  } catch {
    /* already gone */
  }
}

function extractPdfText(data) {
  // Lightweight PDF text pull (no native deps). Good enough for study notes / text PDFs.
  const raw = data.toString("latin1");
  const chunks = [];
  const streamRe = /stream\r?\n([\s\S]*?)endstream/g;
  let match;
  while ((match = streamRe.exec(raw))) {
    const body = match[1];
    if (/FlateDecode|\/Filter/i.test(raw.slice(Math.max(0, match.index - 120), match.index))) {
      continue;
    }
    const text = body.replace(/[^\x09\x0a\x0d\x20-\x7e]/g, " ");
    if (text.trim().length > 20) chunks.push(text);
  }
  // Also harvest literal strings "(...)" near Tj / TJ operators.
  const lit = [];
  const litRe = /\((?:\\.|[^\\)]){2,}\)(?:\s*Tj|\s*')/g;
  while ((match = litRe.exec(raw))) {
    lit.push(
      match[0]
        .replace(/\)\s*Tj$/, "")
        .replace(/\)\s*'$/, "")
        .slice(1)
        .replace(/\\([nrtbf()\\])/g, (_, ch) => ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" }[ch] || ch)),
    );
  }
  const joined = [...chunks, ...lit].join("\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return normalizeExtractedDocumentText(joined).slice(0, MAX_EXCERPT);
}

function finalizeExtractedText(text) {
  return normalizeExtractedDocumentText(String(text || "")).slice(0, MAX_EXCERPT);
}

export async function excerptFromUpload(kind, data, opts = {}) {
  const validated = {
    kind,
    safeName: opts.filename || (kind === "pdf" ? "document.pdf" : "notes.txt"),
    mediaType: opts.contentType || (kind === "pdf" ? "application/pdf" : "text/plain"),
  };
  if (kind === "audio" || kind === "video") {
    return extractedTextFromUpload(validated, data, opts);
  }
  if (kind === "pdf" || kind === "note" || kind === "docx") {
    const mediaKind = kind === "pdf" ? MEDIA_KIND.PDF : kind === "docx" ? MEDIA_KIND.DOCX : MEDIA_KIND.TEXT;
    const { text, pageCount } = await extractDocumentText(data, {
      filename: validated.safeName,
      contentType: validated.mediaType,
      kind: mediaKind,
    });
    return { text: finalizeExtractedText(text), pageCount };
  }
  return { text: "", pageCount: null };
}

export function serializeDocument(doc) {
  return {
    id: doc.id,
    filename: doc.filename,
    kind: doc.kind,
    content_type: doc.content_type,
    byte_size: doc.byte_size,
    page_count: doc.page_count ?? null,
    created_at: doc.created_at,
  };
}

export function serializeMessage(message) {
  return {
    id: message.id,
    role: message.role,
    body: message.body,
    created_at: message.created_at,
  };
}

async function openaiChat({ system, userContent, temperature = 0.2, max_tokens = 1200 }) {
  const key = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
  const base = (process.env.OPENAI_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || process.env.LLM_MODEL || "gpt-4o-mini";
  if (!key) return null;
  const response = await openAiHttp(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ],
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail.slice(0, 300) || `LLM HTTP ${response.status}`);
  }
  const data = await response.json();
  return data?.choices?.[0]?.message?.content?.trim() || null;
}

export async function groundedAnswer({
  kind,
  question,
  extractedText,
  imageBytes,
  mediaType,
  document_id = null,
} = {}) {
  const traceStart = Date.now();
  let traceMeta = { pages: [], scores: [], abstain_reason: null };
  const tracePath = kind === "image" ? "document.grounded.image" : "document.grounded";

  const logGroundedTrace = () => {
    if (!avaTraceEnabled()) return;
    logAvaTrace({
      path: tracePath,
      session_id: null,
      expanded_query_len: Buffer.byteLength(String(question || ""), "utf8"),
      layers: { doc_excerpt: Buffer.byteLength(String(extractedText || ""), "utf8") },
      document_id: document_id ?? null,
      pages: traceMeta.pages ?? [],
      scores: traceMeta.scores ?? [],
      abstain_reason: traceMeta.abstain_reason ?? null,
      latency_ms: Date.now() - traceStart,
    });
  };

  try {
  if (kind === "image") {
    if (!imageBytes?.length) {
      const err = new Error("Document not found");
      err.statusCode = 404;
      throw err;
    }
    const key = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
    const base = (process.env.OPENAI_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
    const model = process.env.OPENAI_MODEL || process.env.LLM_MODEL || "gpt-4o-mini";
    if (!key) {
      return "Image Q&A needs OPENAI_API_KEY on the student portal. Set it on Render, then ask again.";
    }
    const parsed = parseStudentQuestion(question);
    const simpleNote = parsed.simple
      ? " Use very simple language suitable for a junior medical student."
      : "";
    const response = await openAiHttp(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 1200,
        messages: [
          { role: "system", content: STUDY_SYSTEM },
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: {
                  url: `data:${mediaType || "image/png"};base64,${imageBytes.toString("base64")}`,
                },
              },
              {
                type: "text",
                text:
                  `Explain this uploaded study image only from what is visible in it.${simpleNote} ` +
                  `Follow the markdown section structure from your instructions.\n\nQuestion: ${parsed.question}`,
              },
            ],
          },
        ],
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(detail.slice(0, 300) || `LLM HTTP ${response.status}`);
    }
    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content?.trim();
    if (!answer) {
      const err = new Error("The document assistant returned an empty answer.");
      err.statusCode = 502;
      throw err;
    }
    return answer;
  }

  const openai = (params) => openaiChat(params);
  const answer = await answerFromSharedDocument({
    question,
    extractedText,
    openaiChat: openai,
    temperature: 0,
    onRetrievalTrace: (meta) => {
      traceMeta = meta;
    },
  });
  if (traceMeta.abstain_reason == null && answer && String(answer).includes("could not find")) {
    traceMeta = { ...traceMeta, abstain_reason: "abstain" };
  }
  return answer;
  } finally {
    logGroundedTrace();
  }
}

/** Parse multipart/form-data and return { fields, file?: { filename, contentType, data } }. */
export function readMultipartUpload(req) {
  return new Promise((resolve, reject) => {
    const header = String(req.headers["content-type"] || "");
    const match = header.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!match) {
      resolve({ fields: {} });
      return;
    }
    const boundary = Buffer.from(`--${(match[1] || match[2] || "").trim()}`);
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("error", reject);
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const fields = {};
      let file = null;
      let start = 0;
      while (start < raw.length) {
        const boundaryAt = raw.indexOf(boundary, start);
        if (boundaryAt < 0) break;
        let partStart = boundaryAt + boundary.length;
        if (raw[partStart] === 0x2d && raw[partStart + 1] === 0x2d) break; // --
        if (raw[partStart] === 0x0d && raw[partStart + 1] === 0x0a) partStart += 2;
        const nextBoundary = raw.indexOf(boundary, partStart);
        if (nextBoundary < 0) break;
        let partEnd = nextBoundary;
        if (raw[partEnd - 2] === 0x0d && raw[partEnd - 1] === 0x0a) partEnd -= 2;
        const part = raw.subarray(partStart, partEnd);
        const headerEnd = part.indexOf(Buffer.from("\r\n\r\n"));
        if (headerEnd < 0) {
          start = nextBoundary;
          continue;
        }
        const head = part.subarray(0, headerEnd).toString("utf8");
        const body = part.subarray(headerEnd + 4);
        const nameMatch = head.match(/name="([^"]+)"/i);
        const fileMatch = head.match(/filename="([^"]*)"/i);
        const typeMatch = head.match(/Content-Type:\s*([^\r\n]+)/i);
        if (fileMatch && nameMatch) {
          file = {
            field: nameMatch[1],
            filename: fileMatch[1] || "document",
            contentType: typeMatch?.[1]?.trim() || "application/octet-stream",
            data: Buffer.from(body),
          };
        } else if (nameMatch) {
          fields[nameMatch[1]] = body.toString("utf8");
        }
        start = nextBoundary;
      }
      resolve({ fields, file });
    });
  });
}
