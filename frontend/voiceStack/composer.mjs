import { prepareForSpeech, sweetenLocalText } from "../avaPersona.mjs";

export function composeSpokenScript(verifiedOutputs, style) {
  if (!verifiedOutputs.length) {
    return prepareForSpeech("I need a bit more detail. What topic should we focus on?");
  }
  if (verifiedOutputs.length === 1) {
    return prepareForSpeech(sweetenLocalText(verifiedOutputs[0].text));
  }
  const merged = verifiedOutputs.map((row) => row.text).join("\n\n");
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
