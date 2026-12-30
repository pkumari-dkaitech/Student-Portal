/**
 * Resolve pronouns and short follow-ups using recent conversation turns.
 */

const FOLLOW_UP_MARKERS =
  /\b(yes|yeah|sure|ok|okay|that|those|this|it|they|them|same topic|go on|continue|more on|deeper|elaborate|what about|and what|tell me more|expand|second|first|the other)\b/i;

const RESEARCH_CONTEXT =
  /\b(papers?|pubmed|studies|research|evidence|literature|sources?|citation)\b/i;

function normalizeTurns(recentTurns = []) {
  return (recentTurns || []).map((row) => ({
    role: row.role === "ava" ? "assistant" : row.role,
    content: String(row.content || "").trim(),
  }));
}

export function extractTopicFromHistory(recentTurns = [], { preferResearch = false } = {}) {
  const turns = normalizeTurns(recentTurns);
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i];
    if (turn.role !== "user") continue;
    let line = turn.content.replace(/\b(?:from|on)\s+pubmed\b/gi, "").trim();
    if (preferResearch && !RESEARCH_CONTEXT.test(line) && line.length > 120) continue;
    line = line
      .replace(/\b(?:give me|fetch|find|show|recent|latest|papers?|research)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (line.length >= 4) return line;
  }
  return "";
}

/** Last non-empty user line that looks like a substantive topic (not a greeting). */
export function lastSubstantiveUserTopic(recentTurns = []) {
  const turns = normalizeTurns(recentTurns);
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i];
    if (turn.role !== "user") continue;
    const line = turn.content.trim();
    if (line.length < 8) continue;
    if (/^(?:hi|hello|thanks)\b/i.test(line)) continue;
    return line;
  }
  return "";
}

export function lastAssistantSnippet(recentTurns = [], limit = 500) {
  const turns = normalizeTurns(recentTurns);
  const last = [...turns].reverse().find((row) => row.role === "assistant");
  return last ? last.content.slice(0, limit) : "";
}

/**
 * Rewrite short or referential utterances into a self-contained query for routing / PubMed.
 */
export function resolveContextualUtterance(utterance, recentTurns = []) {
  const u = String(utterance || "").trim();
  if (!u) return u;
  if (u.length > 140 && !FOLLOW_UP_MARKERS.test(u)) return u;

  const priorUser = lastSubstantiveUserTopic(recentTurns);
  const priorAssistant = lastAssistantSnippet(recentTurns, 400);
  const needsContext =
    u.length < 96
    && (FOLLOW_UP_MARKERS.test(u) || RESEARCH_CONTEXT.test(u) || /^(?:more|why|how)\b/i.test(u));

  if (!needsContext && !priorUser) return u;
  if (!needsContext) return u;

  const topic = priorUser || priorAssistant.slice(0, 200);
  if (!topic) return u;

  if (RESEARCH_CONTEXT.test(u) && !RESEARCH_CONTEXT.test(topic)) {
    return `${u} (topic continuity: ${topic})`;
  }
  return `${u} — continuing: ${topic}`;
}

/** Enriched prompt for the tutor LLM (not for PubMed query strings). */
export function enrichUtteranceWithRecentContext(utterance, recentTurns = []) {
  const u = String(utterance || "").trim();
  if (u.length > 96) return u;
  const snippet = lastAssistantSnippet(recentTurns);
  if (!snippet) return u;
  if (!FOLLOW_UP_MARKERS.test(u)) return u;
  return (
    `Continue from your previous reply (use it for context; do not ask what topic they mean).\n\n` +
    `Your last message:\n${snippet}\n\n` +
    `Student now:\n${u}`
  );
}