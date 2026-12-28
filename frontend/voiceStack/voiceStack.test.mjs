import assert from "node:assert/strict";
import { attachDocumentAgent, routeVoiceTurn } from "./router.mjs";
import { verifyAgentOutputs } from "./verifier.mjs";
import { composeSpokenScript } from "./composer.mjs";
import { createVoiceAgents } from "./agents.mjs";
import { normalizeResearchQuery } from "../medicalSearch.mjs";
import { handleOrchestratedTurn } from "./orchestrator.mjs";

const plan = await routeVoiceTurn("quiz me on heart failure", { weak_topics: ["cardiology"] }, null);
assert.ok(plan.agents.includes("quiz"));

assert.equal(
  normalizeResearchQuery("Physiology and cardiology. Give me recent research papers from POMED right now."),
  "Physiology and cardiology",
);
assert.equal(
  normalizeResearchQuery("Give me recent papers on heart failure from PubMed right now"),
  "heart failure",
);

const forcedResearch = await routeVoiceTurn(
  "Physiology and cardiology. Give me recent research papers from PubMED right now.",
  {},
  async () => JSON.stringify({ intent: "answer", risk: "low", agents: ["tutor"], token_budget: 600 }),
);
assert.deepEqual(forcedResearch.agents, ["research"]);

const orchestratedResearch = await handleOrchestratedTurn({
  utterance: "Physiology and cardiology, Give me recent research papers from PubMED right now.",
  user: { user_id: "student-1", full_name: "Jennie", interests: [] },
  store: {},
  language: "en",
  activeFiles: [],
  conversationContext: null,
  chatJson: async () => JSON.stringify({ intent: "answer", risk: "low", agents: ["tutor"], token_budget: 600 }),
  deps: {
    loadAvaLearning: async () => ({ topics: {}, cards: [], active_quiz: null }),
    llmReply: async () => "This generic tutor response must not be used.",
    buildResearchBrief: async (query) => ({
      accepted: true,
      query,
      brief: {
        body: { synthesis: { consensus: [] } },
        sources: [{ title: "Recent cardiology paper", published: "2026 Dec", url: "https://pubmed.ncbi.nlm.nih.gov/12345678/" }],
      },
    }),
    readStore: () => ({}),
    ensurePlatformChannels: (store) => store,
    writeStore: () => {},
  },
});
assert.deepEqual(orchestratedResearch.plan.agents, ["research"]);
assert.match(orchestratedResearch.text, /Recent cardiology paper \(2026 Dec\)/i);
assert.equal(orchestratedResearch.citations[0]?.url, "https://pubmed.ncbi.nlm.nih.gov/12345678/");

const recalledResearch = await handleOrchestratedTurn({
  utterance: "phle maine blood pressure ke bare me kya research kri thi",
  user: { user_id: "student-1", full_name: "Jennie", interests: [] },
  store: {},
  language: "hinglish",
  activeFiles: [],
  conversationContext: {
    activities: [{ source: "medical_research", event_type: "search", topic_text: "blood pressure" }],
  },
  chatJson: async () => JSON.stringify({ agents: ["research"] }),
  deps: { loadAvaLearning: async () => ({ topics: {}, cards: [], active_quiz: null }) },
});
assert.match(recalledResearch.text, /saved research activity includes blood pressure/i);
assert.deepEqual(recalledResearch.citations, []);
assert.deepEqual(recalledResearch.tools_used, ["orchestrator", "activity-history"]);

const unknownResearchHistory = await handleOrchestratedTurn({
  utterance: "I previously researched blood pressure",
  user: { user_id: "student-1", full_name: "Jennie", interests: [] },
  store: {}, language: "en", activeFiles: [], conversationContext: null,
  chatJson: async () => JSON.stringify({ agents: ["research"] }),
  deps: { loadAvaLearning: async () => ({ topics: {}, cards: [], active_quiz: null }) },
});
assert.match(unknownResearchHistory.text, /can.t verify/i);
assert.deepEqual(unknownResearchHistory.citations, []);

for (const query of [
  "What do clinical trials say about SGLT2 inhibitors?",
  "Give me evidence-based sources for hypertension management",
  "Show citations and recent findings in atrial fibrillation",
]) {
  const researchPlan = await routeVoiceTurn(query, {}, async () => JSON.stringify({ agents: ["tutor"] }));
  assert.deepEqual(researchPlan.agents, ["research"], `must ground research query: ${query}`);
}

const drugPlan = await routeVoiceTurn("What is metformin?", {}, async () => JSON.stringify({
  intent: "answer", risk: "low", agents: ["tutor"], token_budget: 600,
  resolved_utterance: "What is metformin?", topic: "metformin",
}));
assert.deepEqual(drugPlan.agents, ["drug"], "drug queries must be forced through the drug agent");

let capturedPrompt = "";
const agents = createVoiceAgents({
  llmReply: async (prompt) => { capturedPrompt = prompt; return "Metformin teaching answer. Verify with an official formulary."; },
  mcpEnabled: () => true,
  mcpDrugFacts: async () => ({
    rxnorm: { concepts: [{ name: "metformin", rxcui: "6809" }] },
    openfda: { hits: [{ brand: "metformin", indications: "Adjunct to diet and exercise.", warnings: "Check renal function." }] },
  }),
});
const drugOutput = await agents.drug("What is metformin?", { user: {}, language: "en" });
assert.equal(drugOutput.mcpUsed, true);
assert.equal(drugOutput.citations.length, 2);
assert.match(capturedPrompt, /Retrieved drug references/);
assert.doesNotMatch(capturedPrompt, /MCP/i);
assert.match(capturedPrompt, /RxNorm/);
assert.match(capturedPrompt, /FDA label/);

const withDoc = attachDocumentAgent(
  { agents: ["tutor"], resolved_utterance: "explain this PDF", token_budget: 600, risk: "low", intent: "answer" },
  { utterance: "explain this PDF", documents: [{ id: "1", title: "cardio.pdf" }] },
);
assert.ok(withDoc.agents.includes("document"));

const withoutDoc = attachDocumentAgent(
  { agents: ["document"], resolved_utterance: "what are my interests", token_budget: 600, risk: "low", intent: "answer" },
  { utterance: "what are my interests", documents: [{ id: "1", title: "cardio.pdf" }] },
);
assert.deepEqual(withoutDoc.agents, ["tutor"]);

const profileAnswer = await handleOrchestratedTurn({
  utterance: "what are my interests",
  user: { user_id: "student-1", full_name: "Jennie", interests: ["Gynecology", "Cardiology"] },
  store: { documents: { old: { id: "old", user_id: "student-1", filename: "nook2015.pdf" } } },
  language: "en",
  activeFiles: [],
  conversationContext: null,
  chatJson: async () => JSON.stringify({ agents: ["document"] }),
  deps: { loadAvaLearning: async () => ({ topics: {}, cards: [], active_quiz: null }) },
});
assert.equal(profileAnswer.text, "Your saved academic interests are: Gynecology, Cardiology.");
assert.deepEqual(profileAnswer.tools_used, ["orchestrator", "student-profile"]);

const { verified } = verifyAgentOutputs([{ agent: "tutor", text: "Test answer." }], plan);
assert.equal(verified.length, 1);
const spoken = composeSpokenScript(verified, { verbosity: "brief" });
assert.ok(spoken.length > 5);

console.log("voiceStack.test.mjs: ok");
