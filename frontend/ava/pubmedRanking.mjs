/**
 * Rank PubMed records by semantic overlap, recency, and study-design signals.
 */

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

function overlapScore(queryTokens, haystack) {
  const blob = ` ${String(haystack || "").toLowerCase()} `;
  let hits = 0;
  for (const token of queryTokens) {
    if (blob.includes(` ${token} `)) hits += 1;
  }
  return queryTokens.length ? hits / queryTokens.length : 0;
}

function parseYear(published) {
  const m = String(published || "").match(/\b(19|20)\d{2}\b/);
  return m ? Number(m[0]) : null;
}

function evidenceQualityScore(title, content) {
  const blob = `${title} ${content}`.toLowerCase();
  if (/\b(meta-?analysis|systematic review)\b/.test(blob)) return 1;
  if (/\b(randomi[sz]ed|randomised|controlled trial|rct|clinical trial)\b/.test(blob)) return 0.85;
  if (/\b(review|guideline|cohort|prospective|longitudinal)\b/.test(blob)) return 0.6;
  if (/\bcase report\b/.test(blob)) return 0.25;
  return 0.4;
}

export function rankPubMedSources(sources, query) {
  const queryTokens = tokenize(query);
  const currentYear = new Date().getFullYear();
  const scored = (sources || []).map((source) => {
    const title = source.title || "";
    const content = source.content || "";
    const semantic = overlapScore(queryTokens, `${title} ${title} ${content}`);
    const year = parseYear(source.published);
    const recency = year ? Math.min(1, Math.max(0, (year - (currentYear - 12)) / 12)) : 0.35;
    const evidence = evidenceQualityScore(title, content);
    const score = semantic * 0.5 + recency * 0.25 + evidence * 0.25;
    return { source, score, semantic, recency, evidence };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((row) => row.source);
}

export function relevanceBlurb(query, source) {
  const q = tokenize(query).slice(0, 6).join(", ");
  const excerpt = String(source.content || "").replace(/\s+/g, " ").trim().slice(0, 280);
  if (excerpt) return excerpt;
  return q ? `Matches your query focus: ${q}.` : "Retrieved from PubMed for your search.";
}