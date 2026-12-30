/**
 * Strict separation: document text vs generated text vs media binaries.
 * Nothing that looks like audio/video/container bytes may enter LLM prompts or chat history.
 */

const PDF_MAGIC = Buffer.from("%PDF");
const ZIP_MAGIC = Buffer.from("PK\x03\x04");
const ID3_MAGIC = Buffer.from("ID3");

const BINARY_TEXT_PATTERNS = [
  /ID3[\x00-\x04*]/,
  /TSSE/,
  /Lavf\d/i,
  /encoder=Lavf/i,
  /\x00{4,}/,
];

export const MEDIA_KIND = {
  PDF: "pdf",
  TEXT: "text",
  DOCX: "docx",
  IMAGE: "image",
  AUDIO: "audio",
  VIDEO: "video",
  UNKNOWN: "unknown",
};

export function sniffMediaKind(buffer, filename = "", contentType = "") {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const lower = String(filename || "").toLowerCase();
  const type = String(contentType || "").split(";")[0].trim().toLowerCase();

  if (buf.subarray(0, 4).equals(PDF_MAGIC) || type === "application/pdf" || lower.endsWith(".pdf")) {
    return buf.subarray(0, 4).equals(PDF_MAGIC) ? MEDIA_KIND.PDF : MEDIA_KIND.UNKNOWN;
  }
  if (buf.subarray(0, 3).equals(ID3_MAGIC) || isMp3FrameSync(buf)) return MEDIA_KIND.AUDIO;
  if (buf.length >= 8 && buf.subarray(4, 8).toString("ascii") === "ftyp") return MEDIA_KIND.VIDEO;
  if (buf.subarray(0, 4).toString("ascii") === "RIFF") {
    if (buf.length >= 12 && buf.subarray(8, 12).toString("ascii") === "WAVE") return MEDIA_KIND.AUDIO;
    return MEDIA_KIND.UNKNOWN;
  }
  if (buf.subarray(0, 4).toString("ascii") === "OggS") return MEDIA_KIND.AUDIO;
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return MEDIA_KIND.VIDEO;

  if (
    (buf.subarray(0, 2).equals(ZIP_MAGIC.subarray(0, 2)) && lower.endsWith(".docx"))
    || type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return MEDIA_KIND.DOCX;
  }

  if (type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg)$/i.test(lower)) return MEDIA_KIND.AUDIO;
  if (type.startsWith("video/") || /\.(mp4|mov|webm|mkv)$/i.test(lower)) return MEDIA_KIND.VIDEO;
  if (type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(lower)) return MEDIA_KIND.IMAGE;
  if (type.startsWith("text/") || /\.(txt|md|markdown)$/i.test(lower)) return MEDIA_KIND.TEXT;

  return MEDIA_KIND.UNKNOWN;
}

function isMp3FrameSync(buf) {
  return buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
}

export function isMediaBinaryKind(kind) {
  return kind === MEDIA_KIND.AUDIO || kind === MEDIA_KIND.VIDEO;
}

export function looksLikeBinaryLeakInText(text) {
  const sample = String(text || "").slice(0, 12_000);
  if (!sample.trim()) return false;
  if (sample.includes("\u0000")) return true;
  for (const pattern of BINARY_TEXT_PATTERNS) {
    if (pattern.test(sample)) return true;
  }
  let nonPrintable = 0;
  const len = Math.min(sample.length, 1200);
  for (let i = 0; i < len; i += 1) {
    const code = sample.charCodeAt(i);
    if (code === 0xfffd || (code < 32 && code !== 9 && code !== 10 && code !== 13)) nonPrintable += 1;
  }
  return nonPrintable > Math.max(24, Math.floor(len * 0.08));
}

export function sanitizeTextForLlm(text, { label = "content" } = {}) {
  const raw = String(text || "");
  if (!raw.trim()) return "";
  if (looksLikeBinaryLeakInText(raw)) {
    const err = new Error(
      `${label} looks like raw audio or binary data, not readable lecture text. Re-upload a PDF, text notes, or an audio file to transcribe.`,
    );
    err.statusCode = 400;
    err.code = "BINARY_TEXT_LEAK";
    throw err;
  }
  return raw.trim();
}

/** @deprecated alias */
export function isCorruptLectureText(text) {
  return looksLikeBinaryLeakInText(text);
}

export function assertJsonResponseNotBinary(payload, contentType = "") {
  const type = String(contentType || "").toLowerCase();
  if (type.includes("audio/") || type.includes("video/")) {
    const err = new Error("Expected JSON from API but received media bytes.");
    err.statusCode = 502;
    throw err;
  }
  if (Buffer.isBuffer(payload) || payload instanceof Uint8Array) {
    const buf = Buffer.from(payload);
    if (buf.subarray(0, 3).equals(ID3_MAGIC) || isMp3FrameSync(buf)) {
      const err = new Error("Audio buffer was passed where text/JSON was expected.");
      err.statusCode = 502;
      throw err;
    }
  }
}

export function assertAudioResponseBuffer(buffer, contentType = "") {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const type = String(contentType || "").toLowerCase();
  if (type.includes("application/json") || type.includes("text/")) {
    const err = new Error("TTS returned an error payload instead of audio.");
    err.statusCode = 502;
    throw err;
  }
  if (!buf.length) {
    const err = new Error("Empty audio response.");
    err.statusCode = 502;
    throw err;
  }
  if (buf[0] === 0x7b || buf[0] === 0x5b) {
    const err = new Error("TTS returned JSON instead of audio.");
    err.statusCode = 502;
    throw err;
  }
  return buf;
}