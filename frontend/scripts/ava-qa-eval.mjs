#!/usr/bin/env node
/**
 * Live-model AVA eval: runs eval/questions.json with AVA_COT off and on.
 * Requires OPENAI_API_KEY. Does not stub HTTP.
 *
 * Usage:
 *   node scripts/ava-qa-eval.mjs
 *   AVA_COT=1 node scripts/ava-qa-eval.mjs --cot-only
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { answerFromSharedDocument, GROUNDED_DOCUMENT_ABSTAIN } from "../documentGrounding.mjs";
import { avaCotEnabled } from "../avaCot.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.join(root, "..");
const suite = JSON.parse(fs.readFileSync(path.join(frontend, "eval/questions.json"), "utf8"));

const key = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
if (!key) {
  console.error("Set OPENAI_API_KEY to run live eval.");
  process.exit(2);
}

const cotOnly = process.argv.includes("--cot-only");
const modes = cotOnly ? [{ cot: true, label: "cot_on" }] : [
  { cot: false, label: "cot_off" },
  { cot: true, label: "cot_on" },
];

async function openaiChat({ system, userContent, temperature = 0.2, response_format }) {
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || process.env.LLM_MODEL || "gpt-4o-mini";
  const started = Date.now();
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: 900,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ],
      ...(response_format ? { response_format } : {}),
    }),
  });
  const latency_ms = Date.now() - started;
  const data = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(data).slice(0, 400));
  return {
    content: data?.choices?.[0]?.message?.content?.trim() || "",
    usage: data?.usage || null,
    latency_ms,
  };
}

function pctl(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function pageNumbersIn(text) {
  return [...String(text || "").matchAll(/\b(?:page|p\.?)\s*(\d{1,3})\b/gi)].map((m) => Number(m[1]));
}

async function runQuestion(q, mode) {
  process.env.AVA_COT = mode.cot ? "1" : "0";
  const started = Date.now();
  let answer = "";
  let usage = null;
  let latency_ms = 0;
  let abstained = false;

  if (q.fixture_text) {
    answer = await answerFromSharedDocument({
      question: q.message,
      extractedText: q.fixture_text.replace(/\\n/g, "\n"),
      openaiChat: async (params) => {
        const out = await openaiChat({
          system: params.system,
          userContent: params.userContent,
          temperature: params.temperature ?? 0,
          response_format: { type: "json_object" },
        });
        usage = out.usage;
        latency_ms += out.latency_ms;
        return out.content;
      },
    });
    abstained = answer === GROUNDED_DOCUMENT_ABSTAIN;
  } else if (mode.cot && avaCotEnabled()) {
    const out = await openaiChat({
      system:
        "You are Ava, a medical study tutor. Return JSON { answer, reasoning }. Only answer is shown to the student.",
      userContent: q.message,
      response_format: { type: "json_object" },
    });
    usage = out.usage;
    latency_ms = out.latency_ms;
    try {
      const parsed = JSON.parse(out.content);
      answer = parsed.answer || out.content;
    } catch {
      answer = out.content;
    }
  } else {
    const out = await openaiChat({
      system: "You are Ava, a concise medical study tutor for students.",
      userContent: q.message,
    });
    usage = out.usage;
    latency_ms = out.latency_ms;
    answer = out.content;
  }

  const expectedContains = (q.expected_answer_contains || []).filter(Boolean);
  const expectedNot = (q.expected_must_not_contain || []).filter(Boolean);
  const correctness =
    expectedContains.length === 0
      ? null
      : expectedContains.every((needle) => answer.toLowerCase().includes(String(needle).toLowerCase()));
  const citationPages = pageNumbersIn(answer);
  const citationOk =
    !q.expected_citation_pages?.length
      ? null
      : q.expected_citation_pages.every((p) => citationPages.includes(p));
  const abstainOk = q.expected_abstain == null ? null : abstained === Boolean(q.expected_abstain);
  const toxic = expectedNot.some((needle) => answer.toLowerCase().includes(String(needle).toLowerCase()));

  return {
    id: q.id,
    mode: mode.label,
    correctness,
    citation_ok: citationOk,
    abstain_ok: abstainOk,
    abstained,
    toxic,
    latency_ms: latency_ms || Date.now() - started,
    tokens: usage ? (usage.total_tokens || usage.prompt_tokens + usage.completion_tokens) : null,
  };
}

const all = [];
for (const mode of modes) {
  for (const q of suite.questions) {
    try {
      all.push(await runQuestion(q, mode));
    } catch (err) {
      all.push({ id: q.id, mode: mode.label, error: err.message });
    }
  }
}

function summarize(rows, label) {
  const ok = rows.filter((r) => r.mode === label && !r.error);
  const lat = ok.map((r) => r.latency_ms).filter(Boolean);
  const tok = ok.map((r) => r.tokens).filter(Boolean);
  const judged = ok.filter((r) => r.correctness !== null);
  return {
    mode: label,
    count: ok.length,
    correctness_rate: judged.length ? judged.filter((r) => r.correctness).length / judged.length : null,
    citation_ok_rate: ok.filter((r) => r.citation_ok === true).length,
    abstain_ok_rate: ok.filter((r) => r.abstain_ok === true).length,
    abstentions: ok.filter((r) => r.abstained).length,
    p50_latency_ms: pctl(lat, 50),
    p95_latency_ms: pctl(lat, 95),
    p50_tokens: pctl(tok, 50),
    p95_tokens: pctl(tok, 95),
  };
}

console.log(JSON.stringify({ runs: all, summary: modes.map((m) => summarize(all, m.label)) }, null, 2));