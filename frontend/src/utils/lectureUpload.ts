/** Client-side checks for AVA lecture uploads — must align with server `validateLectureUpload`. */

const DOC_EXT = /\.(pdf|txt|md|text|docx)$/i;
const MEDIA_EXT = /\.(mp3|m4a|wav|ogg|webm|mp4|mov|mkv|avi)$/i;

export const LECTURE_UPLOAD_HINT =
  "Upload a PDF, DOCX, or text notes — or audio/video to transcribe into study notes. Voice clips use the microphone, not this attachment.";

export function lectureFileRejectedByName(file: File): string | null {
  const name = file.name.trim().toLowerCase();
  if (!name) return "Choose a file to upload.";
  if (DOC_EXT.test(name) || MEDIA_EXT.test(name)) return null;
  const type = (file.type || "").toLowerCase();
  if (
    type === "application/pdf"
    || type === "text/plain"
    || type.startsWith("audio/")
    || type.startsWith("video/")
    || type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return null;
  }
  return LECTURE_UPLOAD_HINT;
}

function bytesStartWith(bytes: Uint8Array, seq: number[]): boolean {
  if (bytes.length < seq.length) return false;
  return seq.every((b, i) => bytes[i] === b);
}

export async function lectureFileRejectedByContent(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const name = file.name.toLowerCase();
  if (bytesStartWith(head, [0x25, 0x50, 0x44, 0x46])) return null; // %PDF
  if (bytesStartWith(head, [0x50, 0x4b, 0x03, 0x04]) && name.endsWith(".docx")) return null;
  if (bytesStartWith(head, [0x49, 0x44, 0x33])) return null; // MP3 → server transcribes
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return null;
  if (bytesStartWith(head.slice(4, 8), [0x66, 0x74, 0x79, 0x70])) return null;
  if (bytesStartWith(head, [0x52, 0x49, 0x46, 0x46])) return null;
  if (bytesStartWith(head, [0x4f, 0x67, 0x67, 0x53])) return null;
  if (name.endsWith(".pdf")) return "That file is not a valid PDF. Re-save or export as PDF and try again.";
  if (/\.(txt|md|text)$/.test(name)) return null;
  if (MEDIA_EXT.test(name)) return null;
  return null;
}

export async function validateLectureFile(file: File): Promise<string | null> {
  const byName = lectureFileRejectedByName(file);
  if (byName) return byName;
  return lectureFileRejectedByContent(file);
}