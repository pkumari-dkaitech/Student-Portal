/**
 * Optional chain-of-thought planner for complex text chat (AVA_COT=1, default off).
 * Internal reasoning must not appear in replies, TTS, history, digests, or AVA_TRACE logs.
 */

export function avaCotEnabled() {
  const flag = String(process.env.AVA_COT || "0").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes" || flag === "on";
}

const COMPLEX_INTENT =
  /\b(compare|contrast|differential|mechanism|pathophysiology|why does|work\s*up|algorithm|treatment options?|versus|vs\.|diagnose|management of|outline the|stepwise|multi[- ]step)\b/i;

/** Extra completion budget so JSON includes both reasoning + answer. */
const COT_COMPLETION_RESERVE = 420;

export function isComplexTextChatIntent(message, channel = "chat") {
  if (String(channel || "chat") !== "chat") return false;
  const text = String(message || "").trim();
  if (!text) return false;
  if (COMPLEX_INTENT.test(text)) return true;
  return text.length >= 140 && /\?/.test(text);
}

export function cotMaxTokens(baseMaxTokens) {
  const base = Math.max(256, Number(baseMaxTokens) || 1100);
  return base + COT_COMPLETION_RESERVE;
}

const COT_SYSTEM_APPEND =
  "\n\nFor this turn only: reason privately first, then write the student reply. " +
  "You MUST respond with a single JSON object and nothing else. " +
  'Put keys in this order: {"reasoning":"short internal step labels only; never paste upload quotes","answer":"student-facing markdown reply only"}. ' +
  "All teaching content belongs in answer.";

export function cotSystemAugment(systemPrompt) {
  return `${systemPrompt}${COT_SYSTEM_APPEND}`;
}

function answerFromObject(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  const answer = parsed.answer;
  if (typeof answer !== "string" || !answer.trim()) return null;
  return { answer: answer.trim() };
}

/** Parse by JSON keys only; never return reasoning to callers. */
export function parseCotJson(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  try {
    const parsed = answerFromObject(JSON.parse(text));
    if (parsed) return parsed;
  } catch {
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return answerFromObject(JSON.parse(text.slice(start, end + 1)));
    } catch {
    }
  }
  return null;
}

/** True if raw model text still looks like CoT JSON (reasoning must not ship to students). */
export function cotJsonLooksLikeLeak(text) {
  const raw = String(text || "");
  if (!raw.includes("{")) return false;
  if (/"reasoning"\s*:/.test(raw) && !parseCotJson(raw)?.answer) return true;
  return false;
}

export function finalizeCotReply(raw, { useCot }) {
  if (!useCot) return String(raw || "").trim() || null;
  const parsed = parseCotJson(raw);
  if (parsed?.answer) return parsed.answer;
  return null;
}