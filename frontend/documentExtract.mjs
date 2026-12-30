/**
 * Document bytes → plain text (PDF, text, DOCX). Media must be transcribed separately.
 */
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { MEDIA_KIND, sanitizeTextForLlm, sniffMediaKind } from "./avaContentGuard.mjs";
import { normalizeExtractedDocumentText } from "./documentTextNormalize.mjs";

const MAX_EXCERPT = 200_000;

function extractPdfTextLite(data) {
  const raw = data.toString("latin1");
  const chunks = [];
  const streamRe = /stream\r?\n([\s\S]*?)endstream/g;
  let match;
  while ((match = streamRe.exec(raw))) {
    const body = match[1];
    if (/FlateDecode|\/Filter/i.test(raw.slice(Math.max(0, match.index - 120), match.index))) continue;
    const text = body.replace(/[^\x09\x0a\x0d\x20-\x7e]/g, " ");
    if (text.trim().length > 20) chunks.push(text);
  }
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
  return normalizeExtractedDocumentText([...chunks, ...lit].join("\n")).slice(0, MAX_EXCERPT);
}

export async function extractPdfWithPages(data) {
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
  try {
    const parsed = await pdfParse(data, { pagerender });
    const text = normalizeExtractedDocumentText(parsed?.text || "");
    const fallback = extractPdfTextLite(data);
    return {
      text: sanitizeTextForLlm(text || fallback, { label: "PDF extraction" }),
      pageCount: parsed?.numpages || pageNum || null,
    };
  } catch (err) {
    const fallback = extractPdfTextLite(data);
    return {
      text: sanitizeTextForLlm(fallback, { label: "PDF extraction" }),
      pageCount: null,
    };
  }
}

export function extractDocxText(data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-docx-"));
  const docxPath = path.join(dir, "upload.docx");
  try {
    fs.writeFileSync(docxPath, data);
    const out = spawnSync("unzip", ["-p", docxPath, "word/document.xml"], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
      timeout: 60_000,
    });
    if (out.status !== 0 || !out.stdout) return "";
    const plain = String(out.stdout)
      .replace(/<w:tab[^/]*\/>/g, "\t")
      .replace(/<w:br[^/]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return normalizeExtractedDocumentText(plain).slice(0, MAX_EXCERPT);
  } catch {
    return "";
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/**
 * Extract study text from classified document bytes (never raw audio/video).
 */
export async function extractDocumentText(data, { filename = "", contentType = "", kind } = {}) {
  const mediaKind = kind || sniffMediaKind(data, filename, contentType);
  if (mediaKind === MEDIA_KIND.AUDIO || mediaKind === MEDIA_KIND.VIDEO) {
    const err = new Error("Audio/video must be transcribed before summarization.");
    err.statusCode = 400;
    err.code = "NEEDS_TRANSCRIPTION";
    throw err;
  }
  let text = "";
  let pageCount = null;
  if (mediaKind === MEDIA_KIND.PDF) {
    const parsed = await extractPdfWithPages(data);
    text = parsed.text;
    pageCount = parsed.pageCount;
  } else if (mediaKind === MEDIA_KIND.DOCX) {
    text = extractDocxText(data);
    pageCount = null;
  } else if (mediaKind === MEDIA_KIND.TEXT) {
    text = normalizeExtractedDocumentText(data.toString("utf8"));
    pageCount = 1;
    if (text && !/^\[Page \d+\]/m.test(text)) text = `[Page 1]\n${text}`;
  } else {
    const err = new Error("Unsupported document type. Use PDF, DOCX, TXT, or MD.");
    err.statusCode = 400;
    throw err;
  }
  text = sanitizeTextForLlm(text, { label: "Document extraction" });
  if (!text.trim()) {
    const err = new Error("No readable text was found in that file.");
    err.statusCode = 400;
    throw err;
  }
  return { text, pageCount, mediaKind };
}