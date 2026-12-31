/**
 * Lecture PDF ingest: page-ordered extraction, OCR for scans, hierarchical summarization.
 */
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {
  looksLikeBinaryLeakInText,
  MEDIA_KIND,
  sanitizeTextForLlm,
  sniffMediaKind,
} from "./avaContentGuard.mjs";
import { extractDocumentText } from "./documentExtract.mjs";
import { chunkDocumentText } from "./documentGrounding.mjs";
import { normalizeExtractedDocumentText } from "./documentTextNormalize.mjs";
import { excerptFromUpload } from "./analyserService.mjs";
import { transcribeClip } from "./voiceTranscribe.mjs";
import { openAiHttp } from "./openaiHttp.mjs";

import { PAGE_MARKER_RE } from "./lecturePages.mjs";

export { PAGE_MARKER_RE };
export const MAX_PROCESSED_TEXT = 200_000;

export function isCorruptLectureText(text) {
  return looksLikeBinaryLeakInText(text) || !String(text || "").trim();
}

/** Resolve lecture upload into a processing kind (document or media to transcribe). */
export function validateLectureUpload(filename, data, contentType = "") {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
  if (!buf.length) {
    const err = new Error("Choose a lecture file to upload.");
    err.statusCode = 400;
    throw err;
  }
  const media = sniffMediaKind(buf, filename, contentType);
  if (media === MEDIA_KIND.PDF) return "pdf";
  if (media === MEDIA_KIND.DOCX) return "docx";
  if (media === MEDIA_KIND.TEXT) return "note";
  if (media === MEDIA_KIND.AUDIO) return "audio";
  if (media === MEDIA_KIND.VIDEO) return "video";
  const lower = String(filename || "").toLowerCase();
  if (lower.endsWith(".pdf")) {
    const err = new Error("That file is not a valid PDF. Export or save your lecture as a PDF and try again.");
    err.statusCode = 400;
    throw err;
  }
  const err = new Error(
    "Upload a lecture PDF, DOCX, text notes (.txt / .md), or an audio/video file to transcribe.",
  );
  err.statusCode = 400;
  throw err;
}
const MIN_CHARS_PER_PAGE = 72;
const OCR_MAX_PAGES = 8;
const BATCH_CHUNKS = 5;

function compact(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

export function isLikelyScannedPdf(text, pageCount) {
  const pages = Math.max(1, Number(pageCount) || 1);
  const chars = String(text || "").replace(/\s/g, "").length;
  return chars / pages < MIN_CHARS_PER_PAGE;
}

async function pdfParseWithPageMarkers(data) {
  const mod = await import("pdf-parse/lib/pdf-parse.js");
  const pdfParse = mod.default || mod;
  let pageNum = 0;
  const pagerender = async (pageData) => {
    const renderOptions = { normalizeWhitespace: false, disableCombineTextItems: false };
    const textContent = await pageData.getTextContent(renderOptions);
    let lastY;
    let body = "";
    for (const item of textContent.items) {
      if (lastY == null || lastY === item.transform[5]) body += item.str;
      else body += `\n${item.str}`;
      lastY = item.transform[5];
    }
    pageNum += 1;
    return `[Page ${pageNum}]\n${body.trim()}\n`;
  };
  const parsed = await pdfParse(data, { pagerender });
  const text = normalizeExtractedDocumentText(parsed?.text || "");
  return { text, pageCount: parsed?.numpages || pageNum || null };
}

function pdftotextPages(data, pageCount) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-lecture-"));
  const pdfPath = path.join(dir, "in.pdf");
  try {
    fs.writeFileSync(pdfPath, data);
    const total = Math.max(1, Number(pageCount) || 1);
    const parts = [];
    for (let page = 1; page <= total; page += 1) {
      const result = spawnSync(
        "pdftotext",
        ["-layout", "-f", String(page), "-l", String(page), pdfPath, "-"],
        { encoding: "utf8", maxBuffer: 4 * 1024 * 1024, timeout: 60_000 },
      );
      const slice = String(result.stdout || "").trim();
      if (slice) parts.push(`[Page ${page}]\n${slice}`);
    }
    const text = normalizeExtractedDocumentText(parts.join("\n\n"));
    return { text, pageCount: total };
  } catch {
    return { text: "", pageCount: pageCount || null };
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

async function visionOcrPdfPages(pdfBuffer, pageCount, openaiChat) {
  if (typeof openaiChat !== "function") return "";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-ocr-"));
  const pdfPath = path.join(dir, "scan.pdf");
  const prefix = path.join(dir, "p");
  const pages = Math.min(OCR_MAX_PAGES, Math.max(1, Number(pageCount) || OCR_MAX_PAGES));
  try {
    fs.writeFileSync(pdfPath, pdfBuffer);
    const ppm = spawnSync(
      "pdftoppm",
      ["-png", "-r", "144", "-f", "1", "-l", String(pages), pdfPath, prefix],
      { timeout: 120_000 },
    );
    if (ppm.status !== 0) return "";
    const files = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".png"))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const parts = [];
    for (let i = 0; i < files.length; i += 1) {
      const page = i + 1;
      const bytes = fs.readFileSync(path.join(dir, files[i]));
      const b64 = bytes.toString("base64");
      const extracted = await openaiChat({
        system:
          "You extract lecture text from a scanned page image. Return plain text only: preserve headings, lists, tables as text, and label diagrams briefly in [Figure: ...] if visible. Do not invent content.",
        userContent: {
          vision: true,
          imageBase64: b64,
          mediaType: "image/png",
          text: `OCR lecture page ${page}. Output the readable text in reading order.`,
        },
        temperature: 0,
        max_tokens: 1800,
      });
      const body = compact(extracted);
      if (body) parts.push(`[Page ${page}]\n${body}`);
    }
    return normalizeExtractedDocumentText(parts.join("\n\n"));
  } catch (err) {
    console.error("lecture OCR failed", err.message);
    return "";
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

export async function extractLectureDocument(kind, data, { openaiChat, filename = "", contentType = "" } = {}) {
  if (kind === "docx") {
    const { text, pageCount } = await extractDocumentText(data, { filename, contentType, kind: MEDIA_KIND.DOCX });
    return { text, pageCount, ocrUsed: false, method: "docx" };
  }
  if (kind === "note") {
    const { text, pageCount } = await extractDocumentText(data, { filename, contentType, kind: MEDIA_KIND.TEXT });
    return { text, pageCount: pageCount || 1, ocrUsed: false, method: "text" };
  }
  if (kind !== "pdf") return { text: "", pageCount: null, ocrUsed: false, method: "none" };

  let text = "";
  let pageCount = null;
  let method = "pdf-parse";

  try {
    const parsed = await pdfParseWithPageMarkers(data);
    text = parsed.text;
    pageCount = parsed.pageCount;
  } catch (err) {
    console.error("pdf-parse page markers failed", err.message);
  }

  if (!text.trim()) {
    const fallback = await excerptFromUpload("pdf", data);
    text = fallback.text || "";
    pageCount = fallback.pageCount;
    method = "excerpt-fallback";
    if (text && !PAGE_MARKER_RE.test(text)) {
      text = `[Page 1]\n${text}`;
    }
  }

  if (isLikelyScannedPdf(text, pageCount) && !pageCount) {
    try {
      const mod = await import("pdf-parse/lib/pdf-parse.js");
      const pdfParse = mod.default || mod;
      const meta = await pdfParse(data, { max: 1 });
      pageCount = meta?.numpages || null;
    } catch {
      /* ignore */
    }
  }

  let ocrUsed = false;
  if (isLikelyScannedPdf(text, pageCount)) {
    const ocrText = await visionOcrPdfPages(data, pageCount, openaiChat);
    if (ocrText.trim().length > text.trim().length) {
      text = ocrText;
      ocrUsed = true;
      method = "ocr-vision";
    } else {
      const poppler = pdftotextPages(data, pageCount);
      if (poppler.text.trim().length > text.trim().length) {
        text = poppler.text;
        method = "pdftotext";
      }
    }
  }

  text = text.slice(0, MAX_PROCESSED_TEXT);
  return { text, pageCount, ocrUsed, method };
}

function batchChunks(chunks, size = BATCH_CHUNKS) {
  const batches = [];
  for (let i = 0; i < chunks.length; i += size) {
    batches.push(chunks.slice(i, i + size));
  }
  return batches;
}

async function summarizeChunkBatch(batch, openaiChat, batchIndex) {
  const body = batch.map((c) => c.text).join("\n\n---\n\n").slice(0, 14_000);
  const raw = await openaiChat({
    system:
      "Summarize this lecture excerpt for medical students. Use bullet points. Include definitions, mechanisms, and clinical hooks only when present in the text. Note [Figure]/table content if mentioned. End with one line: Pages: list page numbers from [Page N] markers.",
    userContent: `Batch ${batchIndex + 1}:\n\n${body}`,
    temperature: 0.2,
    max_tokens: 900,
  });
  return compact(raw) || body.slice(0, 1200);
}

async function buildStudyPackage(fullText, meta, openaiChat) {
  const title = meta.title || "Lecture";
  const fallbackPreview = compact(fullText).slice(0, 400);
  if (typeof openaiChat !== "function") {
    return {
      summary: fallbackPreview,
      studyNotesMarkdown: `## ${title}\n\n${fullText.slice(0, 8000)}`,
      topics: [
        {
          name: title,
          definition: fallbackPreview.slice(0, 240),
          explanation: fullText.slice(0, 2000),
          examples: [],
          questions: [],
        },
      ],
      externalNote: "Structured notes need OPENAI_API_KEY on the server.",
    };
  }

  const chunks = chunkDocumentText(fullText);
  let synthesisSource = fullText.slice(0, 16_000);
  if (chunks.length > BATCH_CHUNKS) {
    const partials = [];
    const batches = batchChunks(chunks);
    for (let i = 0; i < batches.length; i += 1) {
      partials.push(await summarizeChunkBatch(batches[i], openaiChat, i));
    }
    synthesisSource = partials.join("\n\n### Section digest\n\n").slice(0, 24_000);
  }

  const raw = await openaiChat({
    system: `You create lecture study materials for medical students. Use ONLY the provided lecture text/digests — do not add external facts. If something is missing, say it is not in the lecture.
Return a single JSON object:
{
  "summary": "2-4 sentences on core concepts",
  "study_notes_markdown": "markdown with ## headings: Overview, Key definitions, Mechanisms/pathophysiology, Clinical relevance, Diagrams & tables (describe only what is in the text), Exam pearls & terminology (bold key terms)",
  "topics": [{"name":"","definition":"","explanation":"","examples":[""],"exam_points":[""]}],
  "diagram_notes": "short notes on figures/tables mentioned, or empty string",
  "pages_covered": "e.g. 1-12"
}
No markdown fences. Max 5 topics.`,
    userContent: `Lecture title: ${title}\nPages in source: ${meta.pageCount ?? "unknown"}\nOCR used: ${meta.ocrUsed ? "yes" : "no"}\n\nSOURCE:\n${synthesisSource}`,
    temperature: 0.2,
    max_tokens: 2800,
  });

  const parsed = parseStudyJson(raw);
  if (parsed) return parsed;

  return {
    summary: compact(raw).slice(0, 600) || fallbackPreview,
    studyNotesMarkdown: `## ${title}\n\n${synthesisSource.slice(0, 6000)}`,
    topics: [
      {
        name: title,
        definition: fallbackPreview.slice(0, 240),
        explanation: synthesisSource.slice(0, 1800),
        examples: [],
        questions: [],
      },
    ],
    diagram_notes: "",
    pages_covered: "",
  };
}

function parseStudyJson(raw) {
  const text = String(raw || "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const data = JSON.parse(text.slice(start, end + 1));
    const topics = (Array.isArray(data.topics) ? data.topics : []).slice(0, 8).map((row) => ({
      name: compact(row.name) || "Topic",
      definition: compact(row.definition),
      explanation: String(row.explanation || "").trim(),
      examples: Array.isArray(row.examples) ? row.examples.map(compact).filter(Boolean).slice(0, 6) : [],
      questions: [],
      exam_points: Array.isArray(row.exam_points) ? row.exam_points.map(compact).filter(Boolean).slice(0, 6) : [],
    }));
    return {
      summary: compact(data.summary),
      studyNotesMarkdown: String(data.study_notes_markdown || "").trim(),
      topics,
      diagram_notes: compact(data.diagram_notes),
      pages_covered: compact(data.pages_covered),
    };
  } catch {
    return null;
  }
}

export function buildAssistantText({ filename, pageCount, summary, studyNotesMarkdown, ocrUsed, pagesCovered }) {
  const lines = [
    `Processed **${filename}**${pageCount ? ` (${pageCount} pages)` : ""}${ocrUsed ? " — scanned pages read with OCR" : ""}.`,
    "",
    "### Brief summary",
    summary || "_Summary not available._",
    "",
    studyNotesMarkdown || "",
  ];
  if (pagesCovered) {
    lines.push("", `_Source pages referenced: ${pagesCovered}_`);
  }
  lines.push(
    "",
    "Ask follow-up questions about this lecture, or say **quiz me**, **flashcards**, or **revision notes** — answers stay grounded in your upload.",
  );
  return lines.join("\n").trim();
}

export async function processLectureUpload({ kind, data, filename, title, openaiChat, contentType = "" }) {
  let workKind = kind;
  let workData = data;
  let methodHint = kind;
  if (kind === "audio" || kind === "video") {
    const transcript = await transcribeClip(data, { filename, contentType, language: "en" });
    workData = Buffer.from(`[Transcript — ${filename}]\n\n${transcript}`, "utf8");
    workKind = "note";
    methodHint = "transcript";
  }
  const { text, pageCount, ocrUsed, method } = await extractLectureDocument(workKind, workData, {
    openaiChat,
    filename,
    contentType,
  });
  const combinedMethod = methodHint === "transcript" ? "transcript" : method;
  if (!text.trim()) {
    const err = new Error(
      "Could not read text from that file. Try a text-based PDF or a clearer scan.",
    );
    err.statusCode = 400;
    throw err;
  }

  const safeText = sanitizeTextForLlm(text, { label: "Lecture processing" });
  const study = await buildStudyPackage(safeText, { title, pageCount, ocrUsed }, openaiChat);
  const chunks = chunkDocumentText(safeText);

  const assistant_text = sanitizeTextForLlm(
    buildAssistantText({
      filename,
      pageCount: methodHint === "transcript" ? null : pageCount,
      summary: study.summary,
      studyNotesMarkdown: study.studyNotesMarkdown,
      ocrUsed,
      pagesCovered: study.pages_covered,
    }),
    { label: "Assistant lecture summary" },
  );

  const topics = (study.topics || []).map((topic) => ({
    name: topic.name,
    definition: topic.definition,
    explanation: topic.explanation,
    examples: topic.examples || [],
    questions: (topic.exam_points || []).slice(0, 4).map((point) => ({ prompt: `Exam pearl: ${point}`, answer: point })),
  }));

  return {
    processed_text: safeText,
    excerpt: safeText.slice(0, 20_000),
    page_count: pageCount,
    summary: study.summary,
    study_notes_markdown: study.studyNotesMarkdown,
    assistant_text,
    notes: { title, topics },
    lecture_chunks: chunks.map((c) => ({ index: c.index, text: c.text })),
    processing: {
      method: combinedMethod,
      ocr_used: ocrUsed,
      chunk_count: chunks.length,
      hierarchical: chunks.length > BATCH_CHUNKS,
      diagram_notes: study.diagram_notes || "",
    },
  };
}

export function createOpenaiChatClient(config) {
  const key = (config?.key || process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
  const base = (config?.base || process.env.OPENAI_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );
  const model = config?.model || process.env.OPENAI_MODEL || process.env.LLM_MODEL || "gpt-4o-mini";
  if (!key) return null;

  return async function openaiChat({ system, userContent, temperature = 0.2, max_tokens = 1200 }) {
    let userMessage;
    if (userContent && typeof userContent === "object" && userContent.vision) {
      userMessage = {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: `data:${userContent.mediaType || "image/png"};base64,${userContent.imageBase64}`,
            },
          },
          { type: "text", text: userContent.text || "" },
        ],
      };
    } else {
      userMessage = { role: "user", content: String(userContent || "") };
    }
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
          userMessage,
        ],
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(detail.slice(0, 300) || `LLM HTTP ${response.status}`);
    }
    const data = await response.json();
    return data?.choices?.[0]?.message?.content?.trim() || "";
  };
}