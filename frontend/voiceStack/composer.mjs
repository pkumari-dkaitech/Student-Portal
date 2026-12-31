import { prepareForSpeech, stripCitationBlocks, sweetenLocalText } from "../avaPersona.mjs";

const EMPTY_TUTOR_FALLBACK =
  "I couldn’t assemble an answer for that. Try asking a clear medical study question — for example, “What is cardiology?” or “Explain heart failure.”";

export function composeChatScript(verifiedOutputs, style) {
  if (!verifiedOutputs.length) return EMPTY_TUTOR_FALLBACK;
  if (verifiedOutputs.length === 1) {
    const row = verifiedOutputs[0];
    const limit = row.agent === "research" || row.researchUsed ? 14000 : style.verbosity === "brief" ? 6000 : 9000;
    const text = stripCitationBlocks(row.text);
    return text.length <= limit ? text : `${text.slice(0, limit).replace(/\s+\S*$/, "").trim()}…`;
  }
  const merged = verifiedOutputs.map((row) => stripCitationBlocks(row.text)).join("\n\n");
  const limit = style.verbosity === "brief" ? 6000 : 9000;
  return merged.length <= limit ? merged.trim() : `${merged.slice(0, limit).replace(/\s+\S*$/, "").trim()}…`;
}

export function composeSpokenScript(verifiedOutputs, style) {
  if (!verifiedOutputs.length) {
    return prepareForSpeech(EMPTY_TUTOR_FALLBACK);
  }
  if (verifiedOutputs.length === 1) {
    const row = verifiedOutputs[0];
    const isResearch = row.agent === "research" || row.researchUsed;
    const limit = isResearch ? 12000 : style.verbosity === "brief" ? 2400 : 4000;
    const single = stripCitationBlocks(row.text);
    if (single.length <= limit) return prepareForSpeech(sweetenLocalText(single));
    return prepareForSpeech(sweetenLocalText(truncateComplete(single, limit)));
  }
  const merged = verifiedOutputs.map((row) => stripCitationBlocks(row.text)).join("\n\n");
  const trimmed = truncateComplete(merged, style.verbosity === "brief" ? 2400 : 4000);
  return prepareForSpeech(sweetenLocalText(trimmed));
}

function truncateComplete(value, limit) {
  const text = String(value || "").trim();
  if (text.length <= limit) return text;
  const excerpt = text.slice(0, limit + 1);
  const boundary = Math.max(excerpt.lastIndexOf(". "), excerpt.lastIndexOf("! "), excerpt.lastIndexOf("? "), excerpt.lastIndexOf("\n"));
  return `${(boundary >= Math.floor(limit * 0.55) ? excerpt.slice(0, boundary + 1) : text.slice(0, limit).replace(/\s+\S*$/, "")).trim()}…`;
}
