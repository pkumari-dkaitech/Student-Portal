/**
 * Consistent research output for chat and voice (same facts, voice may be shorter spoken).
 */

import { relevanceBlurb } from "./pubmedRanking.mjs";
import { suggestedResearchAreas } from "./domainClassification.mjs";

function yearFromPublished(published) {
  const m = String(published || "").match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : "n.d.";
}

function keyFinding(source) {
  const abstract = String(source.content || "").replace(/\s+/g, " ").trim();
  if (abstract.length > 60) return abstract.slice(0, 420);
  return abstract || "See abstract on PubMed for full findings.";
}

export function formatPaperBlock(source, index, query) {
  const title = String(source.title || "Untitled").trim();
  const authors = source.authors ? `Authors: ${source.authors}.` : "";
  const journal = source.journal ? `Journal: ${source.journal}.` : "";
  const year = yearFromPublished(source.published);
  const relevance = relevanceBlurb(query, source);
  const url = source.url || (source.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${source.pmid}/` : "");
  return [
    `${index}. ${title} (${year})`,
    authors,
    journal,
    `Key findings: ${keyFinding(source)}`,
    `Relevance: ${relevance}`,
    url ? `Source: ${url}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * @param {{ title?: string, sources?: object[], body?: object }} brief
 * @param {string} query
 */
export function formatResearchBriefUnified(brief, query = "") {
  if (!brief?.sources?.length) return "";
  const blocks = brief.sources.map((source, i) => formatPaperBlock(source, i + 1, query));
  const header = String(brief.title || query || "Research results").trim();
  const synthesis = brief.body?.synthesis;
  const synParts = [];
  if (synthesis?.consensus?.length) {
    synParts.push(
      "Synthesis — consensus:\n" + synthesis.consensus.map((row) => `• ${row.text}`).join("\n"),
    );
  }
  return [header, ...synParts, "Papers:", ...blocks].filter(Boolean).join("\n\n");
}

export function formatBroadResearchLead(query, areas) {
  const list = areas?.length ? areas.join(", ") : "clinical medicine, neuroscience, psychology, and public health";
  return (
    `Here are peer-reviewed sources for “${query}”. ` +
    `You can also narrow to: ${list}.`
  );
}

export function mergeNoticeAndBody(notice, body) {
  const a = String(notice || "").trim();
  const b = String(body || "").trim();
  if (a && b) return `${a}\n\n${b}`;
  return a || b;
}

export function suggestedAreasForQuery(query) {
  return suggestedResearchAreas(query);
}