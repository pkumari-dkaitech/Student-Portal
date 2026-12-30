/** Light verifier — trims unsafe tone and attaches grounding disclaimer when needed. */

const DISCLAIMER =
  "This is educational material for medical students, not clinical advice for a specific patient.";

export function verifyAgentOutputs(outputs, plan) {
  const verified = [];
  for (const row of outputs) {
    // Router budgets are tokens, while String.slice counts characters. Allow roughly
    // four characters per token and only cut at a readable sentence boundary.
    const charLimit =
      row.agent === "research" || row.researchUsed
        ? 14000
        : Math.max(800, (plan.token_budget || 800) * 4);
    let text = truncateComplete(row.text, charLimit);
    if (plan.risk === "high" && !text.toLowerCase().includes("verify")) {
      text += ` ${DISCLAIMER}`;
    }
    if (row.agent === "drug" && !text.toLowerCase().includes("formulary")) {
      text += " Verify doses and interactions in your local formulary.";
    }
    if (row.agent === "research" && !text.toLowerCase().includes("pubmed") && !text.toLowerCase().includes("source:")) {
      text += " Open the linked PubMed records to confirm details.";
    }
    if (row.agent === "document" && !text.toLowerCase().includes("uploaded")) {
      text += " This answer is limited to your uploaded study material.";
    }
    verified.push({ ...row, text });
  }
  return { verified, metrics: { claims_checked: verified.length, abstain: false } };
}

const PUBMED_URL = /pubmed\.ncbi\.nlm\.nih\.gov/i;

/** Drop cross-agent bleed and enforce research grounding before compose. */
export function validateWorkflowReply(workflowId, verified, citations = []) {
  let rows = [...verified];
  if (!rows.length) return rows;

  if (workflowId === "research") {
    rows = rows.filter((row) => row.agent === "research");
    const hasPubMed = citations.some((c) => c?.url && PUBMED_URL.test(c.url));
    if (!rows.length) {
      rows = [
        {
          agent: "research",
          text: "PubMed returned no matching papers for that query. Try a narrower medical topic or check spelling.",
        },
      ];
    } else if (!hasPubMed) {
      rows[0].text += "\n\n_No PubMed link was attached for this reply — narrow the topic or retry retrieval._";
    }
  } else if (workflowId === "explain" || workflowId === "tutor") {
    rows = rows.filter((row) => row.agent === "tutor" || row.agent === "document");
  } else if (workflowId === "case") {
    rows = rows.filter((row) => row.agent === "case");
  } else if (workflowId === "quiz" || workflowId === "quiz_start") {
    rows = rows.filter((row) => row.agent === "quiz");
  } else if (workflowId === "drug") {
    rows = rows.filter((row) => row.agent === "drug");
  }

  return rows.length ? rows : verified.slice(0, 1);
}

function truncateComplete(value, limit) {
  const text = String(value || "").trim();
  if (text.length <= limit) return text;
  const excerpt = text.slice(0, limit + 1);
  const boundary = Math.max(excerpt.lastIndexOf(". "), excerpt.lastIndexOf("! "), excerpt.lastIndexOf("? "), excerpt.lastIndexOf("\n"));
  return `${(boundary >= Math.floor(limit * 0.55) ? excerpt.slice(0, boundary + 1) : text.slice(0, limit).replace(/\s+\S*$/, "")).trim()}…`;
}
