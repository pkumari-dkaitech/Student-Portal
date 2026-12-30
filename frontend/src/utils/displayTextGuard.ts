/** Block raw audio/container bytes from appearing in chat UI. */

const LEAK_RE = [/ID3[\x00-\x04*]/, /TSSE/, /Lavf\d/i];

export function looksLikeBinaryLeak(text: string): boolean {
  const sample = String(text || "").slice(0, 24_000);
  if (!sample.trim() || sample.includes("\u0000")) return true;
  for (const re of LEAK_RE) {
    if (re.test(sample)) return true;
  }
  let bad = 0;
  const len = Math.min(sample.length, 4000);
  for (let i = 0; i < len; i += 1) {
    const c = sample.charCodeAt(i);
    if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) bad += 1;
  }
  return bad > Math.max(24, Math.floor(len * 0.06));
}

export function sanitizeChatDisplayText(text: string): string {
  if (!looksLikeBinaryLeak(text)) return text;
  return (
    "This message contained invalid binary data (often from an MP3 mistaken for a document). " +
    "Upload PDF, DOCX, or text for summaries — or upload audio/video to transcribe first — then ask again."
  );
}