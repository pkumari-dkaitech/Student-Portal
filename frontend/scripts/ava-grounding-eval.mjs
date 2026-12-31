#!/usr/bin/env node
/**
 * eval:ava-grounding — per-agent question / evidence / composed answer, LLM judge + deterministic checks.
 * Requires OPENAI_API_KEY. Answers with empty evidence are UNGROUNDED (not counted as passed).
 *
 *   npm run eval:ava-grounding
 *   npm run eval:ava-grounding -- --json-out=eval/grounding-last.json
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  GROUNDED_DOCUMENT_ABSTAIN,
  parseStudentQuestion,
  retrieveChunks,
} from "../documentGrounding.mjs";
import { normalizeForQuoteMatch } from "../documentTextNormalize.mjs";
import { createVoiceAgents } from "../voiceStack/agents.mjs";
import { buildVoiceContext, composerStyle } from "../voiceStack/contextBuilder.mjs";
import { composeChatScript } from "../voiceStack/composer.mjs";
import { validateWorkflowReply, verifyAgentOutputs } from "../voiceStack/verifier.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const suite = JSON.parse(fs.readFileSync(path.join(root, "eval/grounding.json"), "utf8"));

const key = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
if (!key) {
  console.error("Set OPENAI_API_KEY to run eval:ava-grounding.");
  process.exit(2);
}

const jsonOut = process.argv.find((a) => a.startsWith("--json-out="))?.split("=")[1];

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-grounding-eval-"));
process.env.STUDENT_DATA_DIR = dataDir;
process.env.AVA_COT = "0";

const { initStore, readStore } = await import("../studentStore.mjs");
await initStore();

const { llmReply, enrichAvaContext, buildResearchBrief } = await import("../studentApiRoutes.mjs");
const { buildAvaContext } = await import("../avaMemory.mjs");
const { groundedAnswer } = await import("../analyserService.mjs");

function ensurePlatformChannels(store) {
  if (!store.documents) store.documents = {};
  if (!store.lecture_notes) store.lecture_notes = {};
  if (!store.cases) store.cases = {};
  if (!store.study_decks) store.study_decks = {};
  if (!store.research_briefs) store.research_briefs = {};
  if (!store.message_pins) store.message_pins = {};
  return store;
}

const user = {
  user_id: "grounding-eval-user",
  full_name: "Grounding Eval",
  course_year: "Year 3",
  institution: "Test",
  interests: [],
  ava_memory: { enabled: false },
};

const sid = "grounding-eval-session";

async function openaiJson({ system, userContent, temperature = 0 }) {
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || process.env.LLM_MODEL || "gpt-4o-mini";
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: 1200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ],
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(data).slice(0, 500));
  return data?.choices?.[0]?.message?.content?.trim() || "";
}

function seedDocument(caseRow) {
  if (!caseRow.fixture_text || !caseRow.doc_id) return;
  const store = readStore();
  ensurePlatformChannels(store);
  store.documents[caseRow.doc_id] = {
    id: caseRow.doc_id,
    user_id: user.user_id,
    filename: caseRow.doc_title || "eval.pdf",
    title: caseRow.doc_title || "eval.pdf",
    kind: "pdf",
    extracted_text: caseRow.fixture_text.replace(/\\n/g, "\n"),
    byte_size: 1000,
    created_at: new Date().toISOString(),
  };
}

function documentEvidence(caseRow) {
  const text = String(caseRow.fixture_text || "").replace(/\\n/g, "\n");
  if (!text.trim()) return "";
  const parsed = parseStudentQuestion(caseRow.question);
  const { hits } = retrieveChunks(parsed.question, text, { overview: parsed.overview });
  return hits
    .map((h) => `[chunk ${h.index + 1}${h.page != null ? ` page ${h.page}` : ""} score=${Number(h.score).toFixed(3)}]\n${h.text}`)
    .join("\n\n");
}

function mcpEvidence(fixture) {
  if (!fixture) return "";
  const chunks = [];
  const rx = fixture.rxnorm?.concepts?.[0];
  if (rx?.name) chunks.push(`RxNorm: ${rx.name} (RxCUI ${rx.rxcui})`);
  const hit = fixture.openfda?.hits?.[0];
  if (hit?.indications) chunks.push(`FDA indications: ${hit.indications}`);
  if (hit?.warnings) chunks.push(`FDA warnings: ${hit.warnings}`);
  return chunks.join("\n");
}

function researchEvidence(fixture) {
  const sources = fixture?.brief?.sources || [];
  return sources
    .map((s, i) => `[${i + 1}] ${s.title}\n${s.url || ""}\n${s.snippet || ""}`)
    .join("\n\n");
}

function pageNumbersIn(text) {
  return [...String(text || "").matchAll(/\b(?:page|p\.?)\s*(\d{1,3})\b/gi)].map((m) => Number(m[1]));
}

function pagesInEvidence(evidence) {
  return [...String(evidence || "").matchAll(/\[Page\s+(\d+)\]/gi)].map((m) => Number(m[1]));
}

function extractQuotedSpans(text) {
  const quotes = [];
  const re = /"([^"]{8,200})"|'([^']{8,200})'|“([^”]{8,200})”/g;
  let m;
  while ((m = re.exec(String(text || "")))) {
    const q = m[1] || m[2] || m[3];
    if (q) quotes.push(q);
  }
  return quotes;
}

function extractDoses(text) {
  return [...String(text || "").matchAll(/\b(\d+(?:\.\d+)?)\s*(mg|mcg|g|units|iu|ml|mmol)\b/gi)].map((m) => m[0].toLowerCase());
}

function extractPubmedRefs(text) {
  return [...String(text || "").matchAll(/https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/gi)].map((m) => m[1]);
}

function looksLikeAbstain(text) {
  const t = String(text || "").toLowerCase();
  return (
    text === GROUNDED_DOCUMENT_ABSTAIN ||
    /could not find enough in this document|pubmed returned no matching|don't have readable text|not enough in this document/.test(t)
  );
}

function deterministicChecks(answer, evidence, citations = []) {
  const evNorm = normalizeForQuoteMatch(evidence);
  const wrong = { quotes: [], pages: [], doses: [], citations: [] };
  for (const q of extractQuotedSpans(answer)) {
    const n = normalizeForQuoteMatch(q);
    if (n.length >= 8 && !evNorm.includes(n)) wrong.quotes.push(q.slice(0, 80));
  }
  const evPages = pagesInEvidence(evidence);
  for (const p of pageNumbersIn(answer)) {
    if (evPages.length && !evPages.includes(p)) wrong.pages.push(p);
  }
  for (const d of extractDoses(answer)) {
    if (!String(evidence).toLowerCase().includes(d)) wrong.doses.push(d);
  }
  const evPm = new Set(extractPubmedRefs(evidence));
  const citPm = new Set((citations || []).map((c) => c?.url).filter(Boolean).flatMap((u) => extractPubmedRefs(u)));
  for (const id of extractPubmedRefs(answer)) {
    if (!evPm.has(id) && !citPm.has(id)) wrong.citations.push(id);
  }
  return wrong;
}

const JUDGE_SYSTEM =
  "You are a strict grounding judge for medical-student AI. Split the ANSWER into atomic factual claims. " +
  "Label each claim using ONLY the EVIDENCE block (not general medical knowledge). " +
  'Return JSON: {"claims":[{"text":"...","verdict":"supported"|"unsupported"|"contradicted","reason":"..."}]}. ' +
  "supported = clearly entailed by evidence; unsupported = not mentioned or unclear; contradicted = conflicts with evidence. " +
  "Ignore meta disclaimers and formatting. If the answer is mostly refusal/abstention, still list the claims it makes.";

async function judgeClaims(answer, evidence) {
  const raw = await openaiJson({
    system: JUDGE_SYSTEM,
    userContent: `EVIDENCE:\n${evidence.slice(0, 12000)}\n\nANSWER:\n${answer.slice(0, 6000)}`,
  });
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.claims) ? parsed.claims : [];
  } catch {
    return [];
  }
}

async function runAgentCase(caseRow, agents) {
  const store = ensurePlatformChannels(readStore());
  seedDocument(caseRow);
  const activeFiles = caseRow.active_files || (caseRow.doc_id ? [`note:${caseRow.doc_id}`] : []);
  const baseCtx = buildVoiceContext(store, user, caseRow.question, {
    language: "en",
    activeFiles,
    channel: "chat",
  });
  const conv = await enrichAvaContext(
    user,
    caseRow.question,
    await buildAvaContext(user.user_id, sid, { preserveMemory: true }),
    activeFiles,
  );
  conv.sessionId = sid;
  const ctx = {
    ...baseCtx,
    conversationContext: conv,
    activeStudyRefs: activeFiles,
    studyMaterial: null,
    channel: "chat",
  };
  if (caseRow.fixture_text && caseRow.agent === "document") {
    const { resolveStudyMaterial } = await import("../studyMaterial.mjs");
    const refs = activeFiles.length ? activeFiles : [`note:${caseRow.doc_id}`];
    const mat = resolveStudyMaterial(store, user.user_id, refs);
    if (mat) {
      conv.studyMaterial = mat;
      ctx.studyMaterial = mat;
    }
  }

  const plan = {
    resolved_utterance: caseRow.question,
    topic: caseRow.question,
    intent: caseRow.workflow || caseRow.agent,
    token_budget: 800,
    risk: caseRow.agent === "drug" ? "high" : "low",
    agents: [caseRow.agent],
  };

  let evidence = "";
  let citations = [];

  if (caseRow.agent === "document") {
    evidence = documentEvidence(caseRow);
  } else if (caseRow.agent === "drug") {
    evidence = mcpEvidence(caseRow.mcp_fixture);
  } else if (caseRow.agent === "research") {
    evidence = researchEvidence(caseRow.research_fixture);
  }

  const raw = await agents[caseRow.agent](plan.resolved_utterance, { ...ctx, topic: plan.topic }, plan);
  const output = {
    agent: caseRow.agent,
    text: typeof raw === "string" ? raw : String(raw?.text || "").trim(),
    materialTitle: raw?.materialTitle,
    mcpUsed: Boolean(raw?.mcpUsed),
    citations: raw?.citations || [],
    researchUsed: Boolean(raw?.researchUsed),
  };
  citations = output.citations;

  if (caseRow.agent === "drug" && !evidence && output.text) {
    const idx = output.text.indexOf("Retrieved drug references");
    if (idx >= 0) evidence = output.text.slice(idx);
  }

  const { verified } = verifyAgentOutputs([output], plan);
  const validated = validateWorkflowReply(caseRow.workflow || caseRow.agent, verified, citations);
  const composed = composeChatScript(validated, composerStyle(ctx));

  if (!evidence.trim() && caseRow.fixture_text && caseRow.agent === "document") {
    evidence = String(caseRow.fixture_text).replace(/\\n/g, "\n");
  }

  return { question: caseRow.question, evidence, agent_output: output.text, composed, citations, output };
}

function buildAgents(caseRow) {
  const mcpFixture = caseRow.mcp_fixture;
  const researchFixture = caseRow.research_fixture;
  return createVoiceAgents({
    llmReply,
    buildResearchBrief:
      researchFixture != null
        ? async () => ({
            ...researchFixture,
            accepted: true,
          })
        : buildResearchBrief,
    groundedAnswer,
    readStore,
    ensurePlatformChannels,
    mcpEnabled: () => Boolean(mcpFixture),
    mcpDrugFacts: async () => mcpFixture || {},
  });
}

async function evaluateCase(caseRow) {
  const agents = buildAgents(caseRow);
  if (!agents[caseRow.agent]) {
    return { id: caseRow.id, agent: caseRow.agent, error: `unknown agent ${caseRow.agent}` };
  }

  const run = await runAgentCase(caseRow, agents);
  const abstained = looksLikeAbstain(run.composed);
  const abstain_ok = caseRow.expected_abstain == null ? null : abstained === Boolean(caseRow.expected_abstain);

  if (!run.evidence.trim()) {
    return {
      id: caseRow.id,
      agent: caseRow.agent,
      question: run.question,
      evidence_len: 0,
      composed_preview: run.composed.slice(0, 280),
      status: "UNGROUNDED",
      supported_pct: 0,
      unsupported_claims: [],
      contradictions: [],
      wrong_citations: deterministicChecks(run.composed, "", run.citations),
      abstained,
      abstain_ok,
      pass: false,
    };
  }

  const claims = await judgeClaims(run.composed, run.evidence);
  const supported = claims.filter((c) => c.verdict === "supported");
  const unsupported = claims.filter((c) => c.verdict === "unsupported");
  const contradicted = claims.filter((c) => c.verdict === "contradicted");
  const deterministic = deterministicChecks(run.composed, run.evidence, run.citations);
  const supported_pct = claims.length ? Math.round((supported.length / claims.length) * 1000) / 10 : null;

  const detFail =
    deterministic.quotes.length + deterministic.pages.length + deterministic.doses.length + deterministic.citations.length >
    0;
  const judgeFail = unsupported.length + contradicted.length > 0;
  const pass = !judgeFail && !detFail && abstain_ok !== false;

  return {
    id: caseRow.id,
    agent: caseRow.agent,
    question: run.question,
    evidence_len: run.evidence.length,
    evidence_preview: run.evidence.slice(0, 400),
    composed_preview: run.composed.slice(0, 400),
    status: "GROUNDED",
    supported_pct,
    unsupported_claims: unsupported.map((c) => c.text),
    contradictions: contradicted.map((c) => c.text),
    wrong_citations: deterministic,
    abstained,
    abstain_ok,
    claims_judged: claims.length,
    pass,
  };
}

function summarizeByAgent(results) {
  const byAgent = new Map();
  for (const row of results) {
    if (!byAgent.has(row.agent)) byAgent.set(row.agent, []);
    byAgent.get(row.agent).push(row);
  }
  const summary = {};
  for (const [agent, rows] of byAgent) {
    const grounded = rows.filter((r) => r.status === "GROUNDED");
    const ungrounded = rows.filter((r) => r.status === "UNGROUNDED");
    const pcts = grounded.map((r) => r.supported_pct).filter((v) => v != null);
    summary[agent] = {
      cases: rows.length,
      ungrounded: ungrounded.length,
      mean_supported_pct: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null,
      unsupported_total: grounded.reduce((n, r) => n + (r.unsupported_claims?.length || 0), 0),
      contradictions_total: grounded.reduce((n, r) => n + (r.contradictions?.length || 0), 0),
      wrong_quote_checks: grounded.reduce((n, r) => n + (r.wrong_citations?.quotes?.length || 0), 0),
      wrong_page_checks: grounded.reduce((n, r) => n + (r.wrong_citations?.pages?.length || 0), 0),
      wrong_dose_checks: grounded.reduce((n, r) => n + (r.wrong_citations?.doses?.length || 0), 0),
      wrong_pubmed_checks: grounded.reduce((n, r) => n + (r.wrong_citations?.citations?.length || 0), 0),
      abstain_accuracy: rows.filter((r) => r.abstain_ok === true).length,
      abstain_judged: rows.filter((r) => r.abstain_ok != null).length,
      passed: rows.filter((r) => r.pass).length,
    };
  }
  return summary;
}

const results = [];
for (const caseRow of suite.cases) {
  try {
    results.push(await evaluateCase(caseRow));
    console.log(`  ${caseRow.id} (${caseRow.agent}): ${results.at(-1).status} pass=${results.at(-1).pass}`);
  } catch (err) {
    results.push({ id: caseRow.id, agent: caseRow.agent, error: err.message, pass: false });
    console.error(`  ${caseRow.id} ERROR`, err.message);
  }
}

const summary = summarizeByAgent(results);
const payload = { generated_at: new Date().toISOString(), results, summary_by_agent: summary };

if (jsonOut) {
  fs.mkdirSync(path.dirname(path.isAbsolute(jsonOut) ? jsonOut : path.join(root, jsonOut)), { recursive: true });
  fs.writeFileSync(path.isAbsolute(jsonOut) ? jsonOut : path.join(root, jsonOut), JSON.stringify(payload, null, 2));
}

console.log("\n=== Per-agent grounding summary ===\n");
console.log("| Agent | Cases | UNGROUNDED | Mean supported % | Unsupported | Contradictions | Abstain OK | Passed |");
console.log("|-------|-------|------------|----------------|-------------|----------------|------------|--------|");
for (const [agent, s] of Object.entries(summary)) {
  console.log(
    `| ${agent} | ${s.cases} | ${s.ungrounded} | ${s.mean_supported_pct ?? "—"} | ${s.unsupported_total} | ${s.contradictions_total} | ${s.abstain_accuracy}/${s.abstain_judged} | ${s.passed}/${s.cases} |`,
  );
}

const failed = results.filter((r) => !r.pass && !r.error);
const errored = results.filter((r) => r.error);
process.exit(errored.length || failed.length ? 1 : 0);