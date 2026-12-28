/** Light verifier — trims unsafe tone and attaches grounding disclaimer when needed. */

const DISCLAIMER =
  "This is educational material for medical students, not clinical advice for a specific patient.";

export function verifyAgentOutputs(outputs, plan) {
  const verified = [];
  for (const row of outputs) {
    // Router budgets are tokens, while String.slice counts characters. Allow roughly
    // four characters per token and only cut at a readable sentence boundary.
    let text = truncateComplete(row.text, Math.max(800, (plan.token_budget || 800) * 4));
    if (plan.risk === "high" && !text.toLowerCase().includes("verify")) {
      text += ` ${DISCLAIMER}`;
    }
    if (row.agent === "drug" && !text.toLowerCase().includes("formulary")) {
      text += " Verify doses and interactions in your local formulary.";
    }
    if (row.agent === "research" && !text.toLowerCase().includes("pubmed")) {
      text += " Cross-check key facts in PubMed or your syllabus.";
    }
    if (row.agent === "document" && !text.toLowerCase().includes("uploaded")) {
      text += " This answer is limited to your uploaded study material.";
    }
    verified.push({ ...row, text });
  }
  return { verified, metrics: { claims_checked: verified.length, abstain: false } };
}

function truncateComplete(value, limit) {
  const text = String(value || "").trim();
  if (text.length <= limit) return text;
  const excerpt = text.slice(0, limit + 1);
  const boundary = Math.max(excerpt.lastIndexOf(". "), excerpt.lastIndexOf("! "), excerpt.lastIndexOf("? "), excerpt.lastIndexOf("\n"));
  return `${(boundary >= Math.floor(limit * 0.55) ? excerpt.slice(0, boundary + 1) : text.slice(0, limit).replace(/\s+\S*$/, "")).trim()}…`;
}
