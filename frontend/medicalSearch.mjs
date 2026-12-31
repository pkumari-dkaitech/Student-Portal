/**
 * Evidence-based medical search for the Student Portal.
 * PubMed via MCP stdio subprocess when STUDENT_MCP_TOOLS is enabled, else direct E-utilities.
 * Optionally enrich with Tavily and OpenAI grounding when keys are present.
 */

import { searchPubMed } from "./pubmedFetch.mjs";
import { mcpToolsEnabled, searchPubMedViaMcp } from "./mcp/mcpClient.mjs";
import {
  broadHealthResearchQuery,
  isHealthcareLearningQuery,
  primaryHealthcareDomain,
  suggestedResearchAreas,
} from "./ava/domainClassification.mjs";
import {
  extractTopicFromHistory,
  resolveContextualUtterance,
} from "./ava/conversationContext.mjs";
import { classifyResearchInteraction } from "./ava/researchRouting.mjs";
import { rankPubMedSources } from "./ava/pubmedRanking.mjs";
import {
  formatBroadResearchLead,
  formatResearchBriefUnified,
  mergeNoticeAndBody,
} from "./ava/researchPresentation.mjs";

const MAX_ANSWERS = 8;
const MAX_QUERY_CHARS = 1000;

const MEDICAL_DOMAINS = [
  "pubmed.ncbi.nlm.nih.gov",
  "ncbi.nlm.nih.gov",
  "nih.gov",
  "nlm.nih.gov",
  "medlineplus.gov",
  "who.int",
  "cdc.gov",
  "cochranelibrary.com",
  "cochrane.org",
  "nice.org.uk",
  "bmj.com",
  "nejm.org",
  "thelancet.com",
  "jamanetwork.com",
  "mayoclinic.org",
  "merckmanuals.com",
  "cancer.gov",
  "nhs.uk",
  "aafp.org",
  "heart.org",
  "nature.com",
];

const RESEARCH_INTENT =
  /\b(?:research|reserch|papers?|pprs?|publications?|pubmed|evidence(?:-based)?|literature|journals?|citations?|sources?|studies|clinical trials?|randomi[sz]ed|rcts?|systematic reviews?|meta-?analys(?:is|es)|guidelines?|recent findings?|latest (?:findings?|studies|research)|fetch)\b/i;

const TYPO_FIXES = [
  [/gynacalog\w*/gi, "gynecology"],
  [/gynaecol\w*/gi, "gynecology"],
  [/gynecol\w*/gi, "gynecology"],
  [/obgyn/gi, "obstetrics gynecology"],
  [/reserch/gi, "research"],
  [/pprs\b/gi, "papers"],
  [/gynac\w*/gi, "gynecology"],
];

/** Common chat typos before PubMed search / medical gate. */
export function fixMedicalTypos(raw) {
  let text = String(raw || "");
  for (const [pattern, replacement] of TYPO_FIXES) text = text.replace(pattern, replacement);
  return text;
}

function finalizeResearchTopic(topic) {
  const cleaned = String(topic || "")
    .replace(/\b(?:from|using|in)\s+PubMed\b.*$/i, "")
    .replace(/\b(?:help me(?: with that)?|with that|right now|today|please|thanks)\b.*$/gi, "")
    .replace(/\b(please|recent|latest|tell me|can you|could you|give me|show me|find me|u)\b/gi, " ")
    .replace(/^from\s+PubMed\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/^(research|papers?|pprs|pubmed|literature|recent)$/i.test(cleaned)) return "";
  return cleaned;
}

/** Turn chatty AVA questions into a PubMed-friendly search string. */
export function normalizeResearchQuery(raw) {
  const text = fixMedicalTypos(String(raw || ""))
    .replace(/\b(?:pomed|pub\s+med)\b/gi, "PubMed")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  if (/daily briefing|drug updates?|morning briefing/i.test(text)) {
    return "latest medical research and drug safety updates";
  }
  if (RESEARCH_INTENT.test(text)) {
    const topicSentence = text
      .split(/[.!?]+/)
      .map((part) => part.trim())
      .find((part) => part && isHealthcareLearningQuery(part, part) && !RESEARCH_INTENT.test(part));
    if (topicSentence) return finalizeResearchTopic(topicSentence.replace(/^(?:and|also)\s+/i, "").trim());
    const onMatches = [...text.matchAll(/\bon\s+([a-z][a-z0-9\s\-/]{2,80})/gi)];
    const topic =
      onMatches.at(-1)?.[1]?.trim()
      || text.match(/\b(?:papers?|pprs?|literature|research|reserch)\s+(?:on\s+)?([a-z][a-z0-9\s\-/]{2,80})/i)?.[1]?.trim()
      || text.match(/\bon\s+recent\s+([a-z][a-z0-9\s\-/]{2,80})/i)?.[1]?.trim()
      || text.match(/\b(?:about|regarding)\s+([a-z][a-z0-9\s\-/]{2,80})/i)?.[1]?.trim();
    if (topic) return finalizeResearchTopic(topic) || finalizeResearchTopic(text);
  }
  return finalizeResearchTopic(text);
}

const GENERIC_RESEARCH_TOPIC = /^(research|papers?|pprs|pubmed|literature|recent)$/i;

function isMedicalQuery(query, rawUtterance = query) {
  return isHealthcareLearningQuery(String(query || ""), String(rawUtterance || query || ""));
}

/** PubMed query for AVA research turns; reuses prior user topic when the latest line is only “fetch papers”. */
export function resolveResearchQuery(utterance, conversationContext = null) {
  const turns = conversationContext?.recentTurns || conversationContext?.recent_turns || [];
  const contextual = resolveContextualUtterance(utterance, turns);
  const raw = fixMedicalTypos(String(contextual || utterance || "").trim());
  let query = normalizeResearchQuery(raw);
  if (query && isMedicalQuery(query, raw) && !GENERIC_RESEARCH_TOPIC.test(query)) return query;

  const fromHistory = extractTopicFromHistory(turns, { preferResearch: true });
  if (fromHistory) {
    const prior = normalizeResearchQuery(fromHistory);
    if (prior && !GENERIC_RESEARCH_TOPIC.test(prior)) return prior;
  }

  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i];
    if (turn?.role !== "user") continue;
    const prior = normalizeResearchQuery(turn.content);
    if (prior && isMedicalQuery(prior, turn.content) && !GENERIC_RESEARCH_TOPIC.test(prior)) return prior;
  }

  if (RESEARCH_INTENT.test(raw) && (!query || GENERIC_RESEARCH_TOPIC.test(query))) {
    const domain = primaryHealthcareDomain(raw);
    if (domain) return normalizeResearchQuery(domain.label) || broadHealthResearchQuery(raw);
    return broadHealthResearchQuery(`${raw} ${extractTopicFromHistory(turns)}`.trim());
  }
  return query;
}

function hostAllowed(url) {
  try {
    let host = new URL(url).hostname.toLowerCase();
    if (host.startsWith("www.")) host = host.slice(4);
    return MEDICAL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

const RESEARCH_DISCLAIMER =
  "Educational use only — verify primary sources before clinical application.";

async function fetchPubMedSources(query) {
  if (mcpToolsEnabled()) {
    try {
      const viaMcp = await searchPubMedViaMcp(query, MAX_ANSWERS);
      if (viaMcp.length) return { sources: viaMcp, via: "mcp" };
    } catch (err) {
      console.error("pubmed mcp tool failed, falling back to direct E-utilities", err.message);
    }
  }
  const sources = await searchPubMed(query, { maxResults: MAX_ANSWERS });
  return { sources, via: "direct" };
}

async function searchTavily(query) {
  const key = (process.env.TAVILY_API_KEY || "").trim();
  if (!key) return [];
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      query,
      search_depth: "advanced",
      max_results: MAX_ANSWERS,
      include_answer: false,
      include_raw_content: false,
      include_domains: MEDICAL_DOMAINS,
    }),
  });
  if (!response.ok) return [];
  const data = await response.json();
  const kept = [];
  const seen = new Set();
  for (const item of data.results || []) {
    const url = String(item.url || "").trim();
    if (!url || !hostAllowed(url) || seen.has(url)) continue;
    seen.add(url);
    kept.push({
      title: String(item.title || "Medical source").trim(),
      url,
      content: String(item.content || "").trim(),
      published: item.published_date ? String(item.published_date) : null,
    });
    if (kept.length >= MAX_ANSWERS) break;
  }
  return kept;
}

async function synthesizeWithOpenAI(query, sources) {
  const key = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
  if (!key || !sources.length) return null;
  const base = (process.env.OPENAI_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );
  const numbered = sources
    .map(
      (s, i) =>
        `[${i + 1}] ${s.title}\nURL: ${s.url}\n${String(s.content || "").slice(0, 1200)}`,
    )
    .join("\n\n");
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.STUDENT_SEARCH_MODEL || "gpt-4o-mini",
      temperature: 0.1,
      messages: [
        {
          role: "system",
          content:
            "You write study notes for a medical student. Use only the numbered sources. " +
            "Return a JSON array only. Each item has keys point and url. " +
            "Copy url exactly from a source. At most one point per source, at most 8 items. " +
            "Do not invent citations.",
        },
        {
          role: "user",
          content: `Sources:\n${numbered}\n\nQuestion: ${query}\n\nJSON array:`,
        },
      ],
    }),
  });
  if (!response.ok) return null;
  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content || "";
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((row) => row && typeof row === "object")
      .map((row) => ({
        point: String(row.point || "").trim(),
        url: String(row.url || "").trim(),
      }))
      .filter((row) => row.point && row.url);
  } catch {
    return null;
  }
}

function groundAnswers(points, sources) {
  const byUrl = new Map(sources.map((s) => [s.url, s]));
  const answers = [];
  const seen = new Set();
  for (const point of points || []) {
    const source = byUrl.get(point.url);
    if (!source || !point.point || seen.has(point.url)) continue;
    seen.add(point.url);
    answers.push({
      point: point.point,
      source: {
        title: source.title || "PubMed",
        url: source.url,
        published: source.published || null,
      },
    });
    if (answers.length >= MAX_ANSWERS) break;
  }
  return answers;
}

function fallbackAnswers(sources) {
  return sources.slice(0, MAX_ANSWERS).map((source) => ({
    point: source.content
      ? `${source.title} — ${source.content.slice(0, 280)}`
      : source.title,
    source: {
      title: source.title || "PubMed",
      url: source.url,
      published: source.published || null,
    },
  }));
}

function mergeSources(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const item of list || []) {
      if (!item?.url || seen.has(item.url)) continue;
      seen.add(item.url);
      out.push(item);
      if (out.length >= MAX_ANSWERS) return out;
    }
  }
  return out;
}

function canonicalSourceKey(url) {
  try {
    const parsed = new URL(url);
    let host = parsed.hostname.toLowerCase();
    if (host.startsWith("www.")) host = host.slice(4);
    const path = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${host}${path}`;
  } catch {
    return "";
  }
}

function publicSource(source) {
  return {
    title: source.title || "Medical source",
    url: source.url,
    published: source.published || null,
    pmid: source.pmid || null,
    journal: source.journal || null,
    authors: source.authors || null,
    doi: source.doi || null,
  };
}

export const TOP_CITATION_LINKS = 4;

/** Citations for the client UI — keep the answer body free of paper lists and PMIDs. */
export function topPublicCitations(sources, limit = TOP_CITATION_LINKS) {
  const seen = new Set();
  const out = [];
  for (const row of sources || []) {
    const url = String(row?.url || "").trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ title: row.title || "Medical source", url });
    if (out.length >= limit) break;
  }
  return out;
}

/** Spoken/chat summary from a research brief without enumerating every citation. */
export function briefToSpokenSummary(brief) {
  if (!brief) return "";
  const parts = [];
  const title = String(brief.title || "").trim();
  if (title) parts.push(title);

  const syn = brief.body?.synthesis;
  if (syn) {
    const blocks = [
      ["Key points", syn.consensus],
      ["Debated points", syn.controversies],
      ["Evidence gaps", syn.gaps],
    ];
    for (const [heading, claims] of blocks) {
      const lines = (claims || []).map((row) => String(row?.text || "").trim()).filter(Boolean);
      if (lines.length) parts.push(`${heading}:\n${lines.map((line) => `• ${line}`).join("\n")}`);
    }
  }

  const protocol = brief.body?.protocol;
  if (protocol?.sections?.length) {
    for (const section of protocol.sections) {
      const text = String(section?.text || "").trim();
      if (text) parts.push(`${section.heading}: ${text}`);
    }
  }

  if (parts.length <= (title ? 1 : 0) && brief.sources?.length) {
    const top = brief.sources[0];
    const excerpt = String(top.content || "").replace(/\s+/g, " ").trim().slice(0, 420);
    parts.push(excerpt ? `${top.title}. ${excerpt}` : String(top.title || "").trim());
  }

  return parts.filter(Boolean).join("\n\n").trim();
}

function sourceIndex(sources) {
  const indexed = new Map();
  for (const source of sources) {
    const key = canonicalSourceKey(source?.url);
    if (key) indexed.set(key, source);
  }
  return indexed;
}

function citedSource(url, indexed) {
  const source = indexed.get(canonicalSourceKey(url));
  return source ? publicSource(source) : null;
}

function groundedClaims(items, indexed) {
  const kept = [];
  const seen = new Set();
  for (const item of items || []) {
    if (!item || typeof item !== "object") continue;
    const text = String(item.text || "").replace(/\s+/g, " ").trim();
    const source = citedSource(item.url, indexed);
    if (!text || !source) continue;
    const key = `${canonicalSourceKey(source.url)} ${text.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ text, source });
  }
  return kept;
}

function protocolHeading(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text.includes("introduction")) return "Introduction";
  if (text.includes("method")) return "Methods";
  if (text.includes("result")) return "Results";
  if (text.includes("discussion")) return "Discussion";
  return null;
}

function parseJsonObject(text) {
  const raw = String(text || "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const snippet = raw.slice(start, end + 1).replace(/,(\s*[}\]])/g, "$1");
  try {
    const data = JSON.parse(snippet);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

function sourcePrompt(query, sources) {
  const numbered = sources
    .map(
      (source, index) =>
        `[${index + 1}] ${source.title}\nURL: ${source.url}\n${String(source.content || "").slice(0, 1200)}`,
    )
    .join("\n\n");
  return `Sources:\n${numbered}\n\nQuestion: ${query}`;
}

async function completeResearchJson(system, userText) {
  const key = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
  if (!key) return null;
  const base = (process.env.OPENAI_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.STUDENT_SEARCH_MODEL || "gpt-4o-mini",
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userText },
      ],
    }),
  });
  if (!response.ok) return null;
  const data = await response.json();
  return parseJsonObject(data?.choices?.[0]?.message?.content || "");
}

function groundSynthesis(data, sources) {
  const indexed = sourceIndex(sources);
  const synthesis = {
    consensus: groundedClaims(data?.consensus, indexed),
    controversies: groundedClaims(data?.controversies, indexed),
    gaps: groundedClaims(data?.gaps, indexed),
  };
  if (!synthesis.consensus.length && !synthesis.controversies.length && !synthesis.gaps.length) return null;
  return { synthesis, protocol: null };
}

function groundProtocol(data, sources) {
  const indexed = sourceIndex(sources);
  const picoRaw = data?.pico && typeof data.pico === "object" ? data.pico : {};
  const pico = {};
  for (const key of ["population", "intervention", "comparison", "outcome"]) {
    const text = String(picoRaw[key] || "").replace(/\s+/g, " ").trim();
    if (!text) return null;
    pico[key] = text;
  }
  const order = { Introduction: 0, Methods: 1, Results: 2, Discussion: 3 };
  const sections = [];
  for (const item of data?.sections || []) {
    if (!item || typeof item !== "object") continue;
    const heading = protocolHeading(item.heading);
    const text = String(item.text || "").replace(/\s+/g, " ").trim();
    const sectionSources = [];
    const seen = new Set();
    for (const url of item.urls || []) {
      const source = citedSource(url, indexed);
      if (!source) continue;
      const key = canonicalSourceKey(source.url);
      if (seen.has(key)) continue;
      seen.add(key);
      sectionSources.push(source);
    }
    if (!heading || !text || !sectionSources.length) continue;
    sections.push({ heading, text, sources: sectionSources });
  }
  sections.sort((left, right) => order[left.heading] - order[right.heading]);
  if (!sections.length) return null;
  return { synthesis: null, protocol: { pico, sections } };
}

function fallbackSynthesis(sources) {
  return {
    synthesis: {
      consensus: sources.map((source) => {
        const excerpt = String(source.content || "").replace(/\s+/g, " ").trim().slice(0, 500);
        return {
          text: excerpt || source.title,
          source: publicSource(source),
        };
      }),
      controversies: [],
      gaps: [],
    },
    protocol: null,
  };
}

function fallbackProtocol(query, sources) {
  return {
    synthesis: null,
    protocol: {
      pico: {
        population: "Population described in the retrieved studies.",
        intervention: query.slice(0, 300),
        comparison: "Comparison arm reported by the retrieved studies.",
        outcome: "Primary outcome reported by the retrieved studies.",
      },
      sections: [
        {
          heading: "Introduction",
          text: `Start from these ${sources.length} retrieved paper${sources.length === 1 ? "" : "s"}. Use their stated populations, comparisons, and outcomes.`,
          sources: sources.slice(0, 5).map(publicSource),
        },
      ],
    },
  };
}

const SYNTHESIS_SYSTEM =
  "You write a literature synthesis for a medical student. Use only the numbered sources. " +
  "Return one JSON object and nothing else. Keys: title, consensus, controversies, gaps. " +
  "Each of those three arrays contains objects with keys text and url. " +
  "The url must be copied exactly from a source. " +
  "consensus states points of agreement. controversies states disagreements. gaps states open questions. " +
  "Drop any statement you cannot tie to a source URL. Do not invent citations.";

const PROTOCOL_SYSTEM =
  "You draft a study protocol outline for a medical student. Use only the numbered sources. " +
  "Return one JSON object and nothing else. Keys: title, pico, sections. " +
  "pico has keys population, intervention, comparison, outcome. " +
  "sections is an array of objects with keys heading, text, and urls. " +
  "heading is one of Introduction, Methods, Results, Discussion. " +
  "Every url must be copied exactly from a source. " +
  "Omit a section you cannot support with at least one source URL. Do not invent citations.";

async function draftGroundedBrief(mode, query, sources) {
  const system = mode === "protocol" ? PROTOCOL_SYSTEM : SYNTHESIS_SYSTEM;
  const prompt = sourcePrompt(query, sources);
  let data = await completeResearchJson(system, prompt);
  if (!data) return null;
  let grounded = mode === "protocol" ? groundProtocol(data, sources) : groundSynthesis(data, sources);
  if (grounded) return { title: String(data.title || "").replace(/\s+/g, " ").trim(), body: grounded };
  data = await completeResearchJson(
    "Return one valid JSON object and nothing else. Keep the same content and source URLs.",
    JSON.stringify(data).slice(0, 6000),
  );
  if (!data) return null;
  grounded = mode === "protocol" ? groundProtocol(data, sources) : groundSynthesis(data, sources);
  if (!grounded) return null;
  return { title: String(data.title || "").replace(/\s+/g, " ").trim(), body: grounded };
}

async function retrieveMedicalSources(query) {
  let pubmed = [];
  let pubmedVia = "none";
  let tavily = [];
  let pubmedFailed = false;
  try {
    const row = await fetchPubMedSources(query);
    pubmed = rankPubMedSources(row.sources, query);
    pubmedVia = row.via;
  } catch (err) {
    pubmedFailed = true;
    console.error("pubmed search failed", err.message);
  }
  try {
    tavily = await searchTavily(query);
  } catch (err) {
    console.error("tavily search failed", err.message);
  }
  const merged = mergeSources(pubmed, tavily);
  return {
    sources: rankPubMedSources(merged, query),
    pubmedCount: pubmed.length,
    pubmedFailed,
    pubmedVia,
  };
}

function emptyResearch(accepted, notice, query, mode) {
  return { accepted, notice, query, mode, brief: null };
}

export async function buildResearchBrief(rawQuery, rawMode, options = {}) {
  const mode = rawMode === "protocol" ? "protocol" : "synthesis";
  const conversationContext = options.conversationContext || null;
  const routing = options.routing || classifyResearchInteraction(rawQuery, conversationContext || {});
  const query = resolveResearchQuery(rawQuery, conversationContext);
  if (!query) return emptyResearch(false, "Enter a health-sciences research question or topic.", "", mode);
  if (query.length > MAX_QUERY_CHARS) return emptyResearch(false, "That question is too long.", query, mode);
  if (!isMedicalQuery(query, rawQuery) && !routing.invoke_research_tools) {
    const areas = suggestedResearchAreas(`${rawQuery} ${query}`);
    return emptyResearch(
      false,
      areas.length
        ? `Name a specific topic in ${areas.join(", ")}, or ask for “recent papers on …”.`
        : "Name a health-sciences topic (clinical, neuroscience, psychology, or public health) to search PubMed.",
      query,
      mode,
    );
  }

  const retrieved = await retrieveMedicalSources(query);
  if (!retrieved.sources.length) {
    return emptyResearch(
      true,
      retrieved.pubmedFailed
        ? "PubMed could not be reached. Try again in a moment."
        : "No medical sources were found for this question.",
      query,
      mode,
    );
  }

  let drafted = null;
  try {
    drafted = await draftGroundedBrief(mode, query, retrieved.sources);
  } catch (err) {
    console.error("research brief synthesize failed", err.message);
  }
  const body = drafted?.body || (mode === "protocol" ? fallbackProtocol(query, retrieved.sources) : fallbackSynthesis(retrieved.sources));
  const title = drafted?.title || query.slice(0, 180);
  const pubmedCount = retrieved.sources.filter((source) => /pubmed\.ncbi\.nlm\.nih\.gov/i.test(source.url)).length;
  const sourceLabel = `${retrieved.sources.length} retrieved source${retrieved.sources.length === 1 ? "" : "s"}`;
  const broadLead =
    GENERIC_RESEARCH_TOPIC.test(normalizeResearchQuery(rawQuery)) || GENERIC_RESEARCH_TOPIC.test(query)
      ? formatBroadResearchLead(query, suggestedResearchAreas(`${rawQuery} ${query}`))
      : "";
  if (retrieved.pubmedVia === "mcp") {
    console.info("research retrieval: PubMed through MCP", { query, pubmedCount });
  }
  const brief = {
    title,
    sources: retrieved.sources.map(publicSource),
    body,
    disclaimer: RESEARCH_DISCLAIMER,
  };
  const unifiedText = formatResearchBriefUnified(brief, query);

  return {
    accepted: true,
    notice: mergeNoticeAndBody(
      broadLead,
      drafted
        ? `Cited brief from ${sourceLabel} (${pubmedCount} PubMed).`
        : pubmedCount > 0
          ? `PubMed returned ${pubmedCount} paper${pubmedCount === 1 ? "" : "s"}. Each claim maps to a retrieved record.`
          : `Retrieved ${sourceLabel}. Each claim maps to a retrieved record.`,
    ),
    retrieval: { pubmedVia: retrieved.pubmedVia },
    query,
    mode,
    brief,
    response_text: unifiedText,
  };
}

export async function runMedicalSearch(rawQuery) {
  const query = String(rawQuery || "").replace(/\s+/g, " ").trim();
  if (!query) {
    return { accepted: false, notice: "Enter a medical search query.", query: "", answers: [] };
  }
  if (query.length > MAX_QUERY_CHARS) {
    return { accepted: false, notice: "That question is too long.", query, answers: [] };
  }
  if (!isMedicalQuery(query)) {
    return {
      accepted: false,
      notice: "This search covers health-sciences topics (clinical care, neuroscience, psychology, public health, and related fields).",
      query,
      answers: [],
    };
  }

  const retrieved = await retrieveMedicalSources(query);
  const sources = retrieved.sources;
  if (!sources.length) {
    return {
      accepted: true,
      notice: "No medical sources were found for this question.",
      query,
      answers: [],
    };
  }

  let answers = [];
  try {
    const points = await synthesizeWithOpenAI(query, sources);
    if (points?.length) answers = groundAnswers(points, sources);
  } catch (err) {
    console.error("search synthesize failed", err.message);
  }
  if (!answers.length) answers = fallbackAnswers(sources);

  const pubmedCount = answers.filter((a) => /pubmed\.ncbi\.nlm\.nih\.gov/i.test(a.source.url)).length;
  return {
    accepted: true,
    notice:
      pubmedCount > 0
        ? `Showing ${answers.length} grounded point${answers.length === 1 ? "" : "s"} (${pubmedCount} PubMed).`
        : `Showing ${answers.length} grounded medical source${answers.length === 1 ? "" : "s"}.`,
    query,
    answers,
  };
}
