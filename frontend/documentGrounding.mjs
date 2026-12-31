/**
 * Grounded document Q&A: retrieve relevant chunks, model outputs claims with quotes,
 * drop any claim whose quote is not a literal substring of the retrieved chunk.
 */
import { looksLikeBinaryLeakInText } from "./avaContentGuard.mjs";
import { pageLabelForChunk } from "./lecturePages.mjs";
import { normalizeExtractedDocumentText, normalizeForQuoteMatch } from "./documentTextNormalize.mjs";

const CHUNK_CHARS = 900;
const CHUNK_OVERLAP = 140;
const TOP_K = 5;
const MIN_BEST_SCORE = 0.08;
const MIN_HIT_SCORE = 0.1;

const STOP = new Set(
  "a an the and or but if in on at to for of is are was were be been being have has had do does did will would can could should may might from with about into than that this these those it its as by not".split(
    " ",
  ),
);

const ABSTAIN =
  "I could not find enough in this document to answer that safely. Try rephrasing, naming a heading from the file, or ask for an overview of a section that appears in the PDF.";

export const DOCUMENT_UNAVAILABLE =
  "I don't have readable text for that uploaded file in this chat. Please attach the PDF again (paperclip), wait for it to load, then ask your question — I'll answer only from that document.";

export const STUDENT_SIMPLE_MARKER = "[[STUDENT_SIMPLE_EXPLANATION]]";

const CLAIM_BASE =
  "You answer medical study questions using ONLY the numbered source chunks. " +
  "Return one JSON object and nothing else. Shape: {\"claims\":[{\"text\":\"...\",\"source_index\":1,\"quote\":\"...\"}]}. " +
  "Rules: source_index matches a chunk number. quote MUST be copied exactly from that chunk (contiguous words). " +
  "text must be a clear, student-friendly explanation supported only by quote — never add facts beyond the quote. " +
  "Use short sentences, not dense paragraphs. When you use a medical term, add a brief plain-English gloss in parentheses if the chunk supports it. " +
  "Optional fields on each claim (only when supported by the quote): \"term\" (jargon label), \"plain\" (simple meaning), \"clinical\" (one-line clinical relevance), \"exam\" (exam pearl). " +
  "At most 5 claims. No duplicate ideas. If chunks do not contain the answer, return {\"claims\":[]}.";

const CLAIM_SYSTEM = `${CLAIM_BASE} Write for a typical clinical-year medical student.`;

const CLAIM_SYSTEM_SIMPLE = `${CLAIM_BASE} Write in very simple language for a junior medical student: everyday words, short sentences, immediate term explanations.`;

/** Strip mobile/app markers and isolate the retrieval question. */
export function parseStudentQuestion(raw) {
  let question = compactWhitespace(raw);
  let simple = false;
  if (question.startsWith(STUDENT_SIMPLE_MARKER)) {
    simple = true;
    question = compactWhitespace(question.slice(STUDENT_SIMPLE_MARKER.length));
  }
  const studentMatch = /^Student question:\s*([\s\S]*?)(?:\n\n|$)/i.exec(question);
  if (studentMatch) {
    question = compactWhitespace(studentMatch[1]);
  }
  const overview =
    /^Provide a document overview/i.test(question) || isDocumentOverviewQuestion(question);
  return { question, simple, overview };
}

/** Broad document-summary / structure questions — use spread retrieval, not keyword-only scoring. */
export function isDocumentOverviewQuestion(question) {
  const q = String(question || "").trim();
  if (!q) return false;
  return /\b(summar(?:y|ize|ise)|overview|brief\s+description|roadmap|outline|structure|table\s+of\s+contents|key\s+findings?|important\s+concepts|what\s+does\s+(?:this|the|my)\s+report|report\s+tell|explain\s+(?:the\s+)?findings?|each\s+section|walk\s+me\s+through)\b/i.test(
    q,
  );
}

function compactWhitespace(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim();
}

function paragraphBody(text) {
  return String(text || "")
    .split(/\n{2,}/)
    .map((part) => part.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

function keywords(question) {
  return [
    ...new Set(
      compactWhitespace(question)
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    ),
  ];
}

export function chunkDocumentText(raw) {
  const text = normalizeExtractedDocumentText(raw);
  if (!text) return [];
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let buffer = "";

  function flush() {
    const piece = paragraphBody(buffer);
    if (piece.length >= 40) chunks.push(piece);
    buffer = "";
  }

  for (const para of paragraphs.length ? paragraphs : [text]) {
    if (!buffer) {
      buffer = para;
    } else if (`${buffer} ${para}`.length <= CHUNK_CHARS) {
      buffer = `${buffer}\n\n${para}`;
    } else {
      flush();
      buffer = para;
    }
    while (buffer.length > CHUNK_CHARS) {
      const slice = buffer.slice(0, CHUNK_CHARS);
      chunks.push(slice);
      buffer = buffer.slice(CHUNK_CHARS - CHUNK_OVERLAP);
    }
  }
  flush();
  if (!chunks.length && text) chunks.push(text.slice(0, CHUNK_CHARS));
  return chunks.map((body, index) => {
    const page = pageLabelForChunk(body);
    return { index, text: body, ...(page != null ? { page } : {}) };
  });
}

export function scoreChunk(question, chunkText) {
  const keys = keywords(question);
  if (!keys.length) return 0.05;
  const lower = chunkText.toLowerCase();
  let hits = 0;
  for (const key of keys) {
    if (lower.includes(key)) hits += 1;
  }
  const density = hits / keys.length;
  const lengthPenalty = Math.min(1, chunkText.length / 200);
  return density * 0.85 + lengthPenalty * 0.15;
}

function spreadOverviewChunks(chunks, topK) {
  if (!chunks.length) return [];
  if (chunks.length <= topK) return chunks.map((c, i) => ({ ...c, score: 1 - i * 0.05 }));
  const indices = new Set([0, Math.floor(chunks.length / 3), Math.floor((2 * chunks.length) / 3), chunks.length - 1]);
  const picked = [...indices].sort((a, b) => a - b);
  while (picked.length < topK && picked.length < chunks.length) {
    const next = picked.length;
    picked.push(Math.min(chunks.length - 1, Math.floor((next * chunks.length) / (topK + 1))));
  }
  return [...new Set(picked)]
    .slice(0, topK)
    .map((index, ordinal) => ({ ...chunks[index], score: Math.max(0.5, 1 - ordinal * 0.08) }));
}

export function retrieveChunks(question, extractedText, { topK = TOP_K, overview = false } = {}) {
  const chunks = chunkDocumentText(extractedText);
  if (!chunks.length) {
    return { hits: [], abstain: true, reason: "empty_document" };
  }
  const useOverview = overview || isDocumentOverviewQuestion(question);
  if (useOverview) {
    const hits = spreadOverviewChunks(chunks, topK);
    return { hits, abstain: false, reason: null };
  }
  const scored = chunks
    .map((chunk) => ({ ...chunk, score: scoreChunk(question, chunk.text) }))
    .sort((left, right) => right.score - left.score);
  const best = scored[0]?.score ?? 0;
  if (best < MIN_BEST_SCORE) {
    return { hits: [], abstain: true, reason: "low_relevance" };
  }
  const hits = scored.filter((row) => row.score >= MIN_HIT_SCORE).slice(0, topK);
  return { hits: hits.length ? hits : [scored[0]], abstain: false, reason: null };
}

export function quoteInSource(quote, sourceText) {
  const rawQ = String(quote || "");
  const rawSrc = String(sourceText || "");
  if (!rawQ.trim() || !rawSrc) return false;
  if (rawSrc.includes(rawQ)) return true;
  const q = normalizeForQuoteMatch(rawQ);
  const src = normalizeForQuoteMatch(rawSrc);
  if (!q || !src) return false;
  if (src.includes(q)) return true;
  return src.toLowerCase().includes(q.toLowerCase());
}

export function verifyClaims(claims, hits) {
  const byOrdinal = new Map(hits.map((h, i) => [i + 1, h]));
  const kept = [];
  const seen = new Set();

  for (const raw of claims || []) {
    if (!raw || typeof raw !== "object") continue;
    const text = compactWhitespace(raw.text);
    const quote = compactWhitespace(raw.quote);
    const sourceIndex = Number(raw.source_index);
    if (!text || !quote || !Number.isFinite(sourceIndex)) continue;
    const hit = byOrdinal.get(sourceIndex);
    if (!hit) continue;
    if (!quoteInSource(quote, hit.text)) continue;
    const key = `${sourceIndex}:${quote.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const term = compactWhitespace(raw.term);
    const plain = compactWhitespace(raw.plain);
    const clinical = compactWhitespace(raw.clinical);
    const exam = compactWhitespace(raw.exam);
    kept.push({
      text,
      quote,
      source_index: sourceIndex,
      chunk_index: hit.index,
      page: hit.page ?? pageLabelForChunk(hit.text),
      score: hit.score,
      ...(term ? { term } : {}),
      ...(plain ? { plain } : {}),
      ...(clinical ? { clinical } : {}),
      ...(exam ? { exam } : {}),
    });
  }
  return kept;
}

export function localClaimsFromHits(question, hits) {
  const keys = keywords(question);
  const claims = [];
  for (const hit of hits.slice(0, 2)) {
    const sentences = hit.text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
    const ranked = sentences
      .map((sentence) => {
        const lower = sentence.toLowerCase();
        const score = keys.reduce((n, k) => n + (lower.includes(k) ? 1 : 0), 0);
        return { sentence, score };
      })
      .sort((a, b) => b.score - a.score);
    const pick = (ranked[0]?.score ? ranked.filter((r) => r.score > 0) : ranked).slice(0, 2);
    for (const row of pick) {
      const quote = row.sentence.slice(0, 320);
      if (!quoteInSource(quote, hit.text)) continue;
      claims.push({
        text: row.sentence.slice(0, 500),
        quote,
        source_index: hits.indexOf(hit) + 1,
        chunk_index: hit.index,
        page: hit.page ?? pageLabelForChunk(hit.text),
        score: hit.score,
      });
    }
  }
  return claims.slice(0, 4);
}

function parseClaimsJson(text) {
  const raw = String(text || "").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  try {
    const data = JSON.parse(raw.slice(start, end + 1));
    return Array.isArray(data?.claims) ? data.claims : [];
  } catch {
    return [];
  }
}

function uniqueClaims(verified) {
  const seen = new Set();
  const out = [];
  for (const claim of verified || []) {
    const key = claim.text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(claim);
  }
  return out;
}

function firstSentences(text, maxSentences = 3) {
  const parts = String(text || "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.slice(0, maxSentences).join(" ").trim();
}

function claimBullet(claim, { simple } = {}) {
  const term = claim.term?.trim();
  const plain = claim.plain?.trim();
  if (term && plain) {
    return `- **${term}** — ${plain}`;
  }
  if (plain && simple) {
    return `- ${plain}`;
  }
  let line = claim.text?.trim() || "";
  if (line.length > 220) {
    line = firstSentences(line, 2) || line.slice(0, 200).trim();
  }
  return line ? `- ${line}` : "";
}

function examBullets(claims) {
  const lines = [];
  const seen = new Set();
  for (const claim of claims) {
    const exam = claim.exam?.trim();
    if (exam) {
      const key = exam.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        lines.push(`- ${exam}`);
      }
      continue;
    }
    const text = claim.text?.trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const short = firstSentences(text, 1);
    if (short) lines.push(`- ${short}`);
    if (lines.length >= 5) break;
  }
  return lines.join("\n");
}

function clinicalSection(claims) {
  const lines = [];
  const seen = new Set();
  for (const claim of claims) {
    const clinical = claim.clinical?.trim();
    if (!clinical) continue;
    const key = clinical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`- ${clinical}`);
  }
  return lines.join("\n");
}

function comparisonTable(claims) {
  const rows = claims.filter((c) => c.term && c.plain && c.term.toLowerCase() !== c.plain.toLowerCase());
  if (rows.length < 2 || rows.length > 4) return "";
  const header = "| Term | In simple words |\n| --- | --- |";
  const body = rows
    .slice(0, 4)
    .map((c) => `| ${c.term.replace(/\|/g, "\\|")} | ${c.plain.replace(/\|/g, "\\|")} |`)
    .join("\n");
  return `${header}\n${body}`;
}

export function formatStudentAnswer(verified, hits, { simple = false, overview = false } = {}) {
  const claims = uniqueClaims(verified);
  if (!claims.length) return ABSTAIN;

  if (overview) {
    const summaryText = firstSentences(claims.map((c) => c.text).join(" "), 3);
    const findingBullets = claims
      .slice(0, 5)
      .map((c) => claimBullet(c, { simple }))
      .filter(Boolean)
      .join("\n");
    const conceptBullets = claims
      .map((c) => {
        if (c.term && c.plain) return `- **${c.term}**: ${c.plain}`;
        return claimBullet(c, { simple });
      })
      .filter(Boolean)
      .slice(0, 6)
      .join("\n");
    const exam = examBullets(claims);
    const lines = [
      "## Summary",
      summaryText || claims[0].text,
      "",
      "## Key findings",
      findingBullets || `- ${claims[0].text}`,
      "",
      "## Important concepts",
      conceptBullets || findingBullets || `- ${claims[0].text}`,
    ];
    if (exam) {
      lines.push("", "## Key takeaways & exam points", exam);
    }
    lines.push("", "## Supporting excerpts from your document", "");
    claims.forEach((claim, index) => {
      const pageLoc = claim.page != null && claim.page !== "" ? `, p. ${claim.page}` : "";
      const loc = Number.isFinite(claim.chunk_index) ? ` (passage ${claim.chunk_index + 1}${pageLoc})` : pageLoc ? ` (${pageLoc.trim()})` : "";
      lines.push(`> [${index + 1}]${loc} “${normalizeForQuoteMatch(claim.quote)}”`, "");
    });
    lines.push(
      `_Based on ${hits.length} passage${hits.length === 1 ? "" : "s"} from your upload (${claims.length} verified point${claims.length === 1 ? "" : "s"}). Study aid only — not clinical advice._`,
    );
    return lines.join("\n").trim();
  }

  const quick = firstSentences(
    claims
      .slice(0, 2)
      .map((c) => c.text)
      .join(" "),
    3,
  );
  const explainBullets = claims
    .map((c) => claimBullet(c, { simple }))
    .filter(Boolean)
    .join("\n");
  const clinical = clinicalSection(claims);
  const exam = examBullets(claims);
  const table = simple ? "" : comparisonTable(claims);

  const lines = ["## Quick answer", quick || claims[0].text, "", "## Explained simply", explainBullets];
  if (clinical) {
    lines.push("", "## Clinical context", clinical);
  }
  if (table) {
    lines.push("", "## Terms at a glance", table);
  }
  if (exam) {
    lines.push("", "## Key takeaways & exam points", exam);
  }
  lines.push("", "## Supporting excerpts from your document", "");
  claims.forEach((claim, index) => {
    const pageLoc = claim.page != null && claim.page !== "" ? `, p. ${claim.page}` : "";
    const loc = Number.isFinite(claim.chunk_index) ? ` (passage ${claim.chunk_index + 1}${pageLoc})` : pageLoc ? ` (${pageLoc.trim()})` : "";
    lines.push(`> [${index + 1}]${loc} “${normalizeForQuoteMatch(claim.quote)}”`, "");
  });
  lines.push(
    `_Based on ${hits.length} passage${hits.length === 1 ? "" : "s"} from your upload (${claims.length} verified point${claims.length === 1 ? "" : "s"}). Study aid only — not clinical advice._`,
  );
  return lines.join("\n").trim();
}

export async function answerFromSharedDocument({
  question,
  extractedText,
  openaiChat,
  temperature = 0,
  onRetrievalTrace,
}) {
  const parsed = parseStudentQuestion(question);
  const q = parsed.question;
  if (!q) return ABSTAIN;
  if (looksLikeBinaryLeakInText(extractedText)) {
    return (
      "This upload is audio or binary data, not readable lecture text. " +
      "Upload a PDF, DOCX, or text file — or upload audio/video so AVA can transcribe it first — then ask again."
    );
  }

  const retrieval = retrieveChunks(q, extractedText, { overview: parsed.overview });
  const { hits, abstain, reason: abstainReason } = retrieval;
  if (typeof onRetrievalTrace === "function") {
    onRetrievalTrace({
      abstain: abstain || !hits.length,
      abstain_reason: abstain ? abstainReason || "no_hits" : null,
      scores: (hits || []).map((h) => Number(h.score?.toFixed?.(3) ?? h.score ?? 0)),
      pages: (hits || []).map((h) => h.page ?? null).filter((p) => p != null),
      chunk_indices: (hits || []).map((h) => h.index),
    });
  }
  if (abstain || !hits.length) return ABSTAIN;

  const sourcesBlock = hits
    .map((hit, ordinal) => {
      const pageHint = hit.page != null && hit.page !== "" ? `, page ${hit.page}` : "";
      return `[${ordinal + 1}] (chunk ${hit.index + 1}${pageHint}, score ${hit.score.toFixed(2)})\n${hit.text}`;
    })
    .join("\n\n");

  const claimSystem = parsed.simple ? CLAIM_SYSTEM_SIMPLE : CLAIM_SYSTEM;

  let verified = [];
  let llmAttempted = false;
  if (openaiChat) {
    llmAttempted = true;
    try {
      const raw = await openaiChat({
        system: claimSystem,
        userContent: `Sources:\n${sourcesBlock}\n\nQuestion: ${q}\n\nJSON:`,
        temperature,
        max_tokens: 1100,
      });
      verified = verifyClaims(parseClaimsJson(raw), hits);
    } catch (err) {
      console.error("grounded document llm failed", err.message);
    }
  }

  if (!verified.length && !llmAttempted) {
    verified = verifyClaims(localClaimsFromHits(q, hits), hits);
  }

  if (!verified.length) return ABSTAIN;
  return formatStudentAnswer(verified, hits, { simple: parsed.simple, overview: parsed.overview });
}

export { ABSTAIN as GROUNDED_DOCUMENT_ABSTAIN };