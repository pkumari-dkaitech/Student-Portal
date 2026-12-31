/**
 * STUDENT_VOICE_ORCHESTRATOR on: which paths hit AVA_COT / AVA_TRACE.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-obs-"));
process.env.STUDENT_DATA_DIR = dataDir;
process.env.OPENAI_API_KEY = "test-key";
process.env.AVA_COT = "1";
process.env.AVA_TRACE = "1";
process.env.STUDENT_VOICE_ORCHESTRATOR = "true";

const traceRows = [];
const origInfo = console.info;
console.info = (tag, ...args) => {
  if (tag === "[ava-trace]") traceRows.push(JSON.parse(args[0]));
  origInfo(tag, ...args);
};

const { openAiHttp, setOpenAiHttpResponder } = await import("./openaiHttp.mjs");
setOpenAiHttpResponder(async (_url, _init, body) => {
  const sys = String(body?.messages?.[0]?.content || body?.messages?.[1]?.content || "");
  if (/MCQs|questions/i.test(sys)) {
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                questions: [
                  { stem: "GFR Q1", options: ["a", "b", "c", "d"], correct_index: 0, explanation: "e" },
                  { stem: "GFR Q2", options: ["a", "b", "c", "d"], correct_index: 1, explanation: "e" },
                  { stem: "GFR Q3", options: ["a", "b", "c", "d"], correct_index: 2, explanation: "e" },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  if (/route one medical/i.test(sys)) {
    return new Response(
      JSON.stringify({ choices: [{ message: { content: '{"agents":["quiz"],"topic":"glomerular filtration"}' } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  if (/reason privately first/i.test(sys)) {
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"reasoning":"labels","answer":"Complex chat stub."}' } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  return new Response(
    JSON.stringify({ choices: [{ message: { content: "plain stub" } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
});

globalThis.fetch = async (url, init) => {
  if (String(url).includes("/chat/completions")) return openAiHttp(url, init);
  if (String(url).includes("api.tavily.com")) {
    return new Response(JSON.stringify({ results: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  if (String(url).includes("pubmed") || String(url).includes("eutils")) {
    return new Response(
      JSON.stringify({ esearchresult: { idlist: [] } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  return new Response("{}", { status: 404 });
};

const { initStore, readStore } = await import("./studentStore.mjs");
await initStore();
const { orchestratedVoiceTurn } = await import("./studentApiRoutes.mjs");
const { handleOrchestratedTurn } = await import("./voiceStack/orchestrator.mjs");

const user = { user_id: "obs-user", full_name: "Obs", ava_memory: { enabled: false } };
const store = readStore();
const emptyCtx = { recentTurns: [], sessionId: "obs-1", preserveMemory: true };

const complexChat =
  "Compare the pathophysiology and treatment algorithm for HFrEF versus HFpEF in a stepwise exam answer.";

traceRows.length = 0;
const chatOut = await orchestratedVoiceTurn(complexChat, user, "en", [], store, emptyCtx, { channel: "chat" });
const chatTrace = traceRows.filter((r) => String(r.path).includes("chat.llm"));
assert.ok(chatOut?.text);
assert.ok(chatTrace.some((r) => r.cot === true), "complex chat should set cot=true in trace");

traceRows.length = 0;
const quizOut = await orchestratedVoiceTurn("quiz me on glomerular filtration", user, "en", [], store, emptyCtx, {
  channel: "voice",
});
const quizTraces = traceRows.length;
assert.ok(quizOut?.text);

traceRows.length = 0;
const researchOut = await handleOrchestratedTurn({
  utterance: "recent papers on heart failure clinical trials evidence",
  user,
  store,
  language: "en",
  activeFiles: [],
  conversationContext: emptyCtx,
  channel: "voice",
  chatJson: async () => '{"agents":["research"]}',
  deps: {
    llmReply: async () => "research llm",
    buildResearchBrief: async () => ({
      accepted: true,
      brief: { sources: [{ title: "Paper", url: "https://pubmed.ncbi.nlm.nih.gov/1/" }] },
      response_text: "Research synthesis stub.",
    }),
    readStore: () => store,
    ensurePlatformChannels: (s) => s,
    writeStore: () => {},
    loadAvaLearning: async () => ({ topics: {}, cards: [], active_quiz: null }),
    saveAvaLearning: async () => {},
    groundedAnswer: async () => "doc",
    streakDays: 0,
  },
});
assert.ok(researchOut?.text);
const researchTraces = traceRows.length;

traceRows.length = 0;
const drugOut = await handleOrchestratedTurn({
  utterance: "metformin mechanism and contraindications",
  user,
  store,
  language: "en",
  activeFiles: [],
  conversationContext: emptyCtx,
  channel: "voice",
  chatJson: async () => '{"agents":["drug"]}',
  deps: {
    llmReply: async (m, u, lang, f, ctx, opts) => {
      const { llmReply } = await import("./studentApiRoutes.mjs");
      return llmReply(m, u, lang, f, ctx, opts);
    },
    buildResearchBrief: async () => null,
    readStore: () => store,
    ensurePlatformChannels: (s) => s,
    writeStore: () => {},
    loadAvaLearning: async () => ({ topics: {}, cards: [], active_quiz: null }),
    saveAvaLearning: async () => {},
    groundedAnswer: async () => "doc",
    streakDays: 0,
  },
});
assert.ok(drugOut?.text);
const drugTraces = traceRows.filter((r) => String(r.path).includes("llm"));

const skips = [
  "AVA_COT: orchestrator quiz (generateQuizQuestions via chatJson; not complex-chat CoT)",
  "AVA_COT: orchestrator research (buildResearchBrief; no llmReplyCore CoT)",
  "AVA_COT: orchestrator drug (llmReply channel voice — CoT is chat-only)",
  "AVA_COT: document groundedAnswer",
  "AVA_TRACE: research agent (no llmReplyCore unless fallback)",
  "AVA_TRACE: quiz start (chatJson MCQs; not llmReplyCore)",
  "AVA_TRACE: planner agent (template-only)",
  "AVA_TRACE: avaMemoryCommand shortcut",
];

console.log("\n=== AVA_COT / AVA_TRACE (orchestrator on) ===\n");
console.log(`complex chat: traces=${chatTrace.length} cot=true`);
console.log(`quiz: llmReplyCore traces during quiz start=${quizTraces}`);
console.log(`research: llmReplyCore traces=${researchTraces}`);
console.log(`drug: llm traces=${drugTraces.length}`);
console.log("\nSkips:");
for (const line of skips) console.log(`- ${line}`);

console.log("\navaObservabilityOrchestrator.test.mjs: ok");