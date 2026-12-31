/** Redact secrets and trim noisy provider errors before writing server logs. */
export function sanitizeLogMessage(raw) {
  let out = String(raw || "");
  out = out.replace(/\bsk-[a-z0-9_-]{8,}\b/gi, "sk-[redacted]");
  out = out.replace(/(Bearer\s+)\S+/gi, "$1[redacted]");
  out = out.replace(/\b(api[_-]?key\s*[:=]\s*)\S+/gi, "$1[redacted]");
  try {
    const parsed = JSON.parse(out);
    const msg = parsed?.error?.message || parsed?.message;
    if (msg) out = String(msg);
  } catch {
    /* keep trimmed text */
  }
  if (/incorrect api key provided/i.test(out)) {
    return "OpenAI API key rejected. Set a valid OPENAI_API_KEY in the repo root .env and restart npm run api.";
  }
  return out.replace(/\s+/g, " ").trim().slice(0, 280);
}