import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Runs on the file store by default. Set AVA_TEST_DATABASE_URL to run the same checks on Postgres.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-memory-v2-"));
process.env.STUDENT_DATA_DIR = dataDir;
for (const name of ["DATABASE_URL", "POSTGRES_URL", "OPENAI_API_KEY", "LLM_API_KEY"]) delete process.env[name];
if (process.env.AVA_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.AVA_TEST_DATABASE_URL;

const { initStore, readStore } = await import("../studentStore.mjs");
const memory = await import("../avaLongTermMemory.mjs");
const sessions = await import("../avaMemory.mjs");
const { handleOrchestratedTurn } = await import("../voiceStack/orchestrator.mjs");
const { captureClinicalCase, captureResearch } = await import("./capture.mjs");
const { validateCandidates } = await import("./extractor.mjs");
const { buildRecommendations } = await import("./adaptive.mjs");
const { buildKnowledgeGraph } = await import("./graph.mjs");
const { retrievalMetrics } = await import("./evaluation.mjs");
const { RETRIEVAL_CASES } = await import("./fixtures.mjs");
const { closeCache } = await import("./cache.mjs");
const { closeVectorIndex } = await import("./vectorIndex.mjs");
await initStore();

const sid = `s-${Date.now()}`;
const active = async (kind) => (await memory.listAvaMemories(sid)).filter((row) => row.kind === kind);

// Retrieval quality on the labelled cases
const metrics = retrievalMetrics(RETRIEVAL_CASES);
assert.equal(metrics.recall, 1, JSON.stringify(metrics));
assert.equal(metrics.irrelevant_rate, 0, JSON.stringify(metrics));

// Adaptive loop: two misses open a gap, three in a row close it, one later slip does not reopen it
const answer = (correct) => memory.logStudentActivity(sid, "study", "quiz_answer", { topic_text: "acid base", payload: { correct } });
await answer(false); await answer(false);
assert.equal((await active("learning_gap")).length, 1);
let recs = buildRecommendations({ memories: await memory.listAvaMemories(sid), learning: {}, studentId: sid, store: { documents: { d: { id: "d", user_id: sid, filename: "Acid base notes.pdf" }, x: { id: "x", user_id: "other", filename: "Acid base secret.pdf" } } } });
assert.deepEqual(recs[0].materials.map((row) => row.id), ["d"], "only the student's own material is recommended");
await answer(true); await answer(true);
assert.equal((await active("learning_gap")).length, 1, "two correct answers are not enough");
await answer(true);
assert.equal((await active("learning_gap")).length, 0);
assert.equal((await active("mastery")).length, 1);
await answer(false);
assert.equal((await active("learning_gap")).length, 0, "one slip after recovery must not reopen the gap");
await answer(false);
assert.equal((await active("learning_gap")).length, 1);
assert.equal((await active("mastery")).length, 0);

// Automatic research memories: academic disease names are fine, personal disclosures are not
await captureResearch(sid, { query: "cancer immunotherapy trials", sources: [{ title: "Checkpoint inhibitors in cancer", url: "https://pubmed.ncbi.nlm.nih.gov/123/" }, { title: "Blog", url: "https://example.com" }] });
assert.equal((await active("research_reference")).length, 1);
assert.deepEqual(await captureResearch(sid, { query: "I have cancer what papers apply" }), []);

// Clinical capture screens identifiers in free text
await captureClinicalCase(sid, { id: "c1", specialty: "cardiology", submission: { primary_diagnosis: "pericarditis", differentials: ["myocardial infarction"], management_plan: "Call Mr Sharma on 9876543210" } });
const reasoning = (await active("clinical_reasoning"))[0].content.value;
assert.match(reasoning, /myocardial infarction/);
assert.doesNotMatch(reasoning, /Sharma|9876/);

// Request input cannot switch off the sensitive filter
await assert.rejects(() => memory.saveAvaMemory(sid, { value: "I have depression", metadata: { academic: true }, academic: true }), /Sensitive/);

// LLM output is kept only when its evidence is really in the message
const message = "Renal physiology never sticks for me";
const reply = (evidence) => JSON.stringify({ memories: [{ kind: "learning_gap", subject: "renal physiology", value: "Finds it hard to retain", evidence, confidence: 0.9 }] });
assert.equal(validateCandidates(reply("never sticks"), message).length, 1);
assert.equal(validateCandidates(reply("I failed renal"), message).length, 0);
assert.equal(validateCandidates("not json", message), null);

// Cross-session: saved in one chat, recalled in another; history stays per session
await sessions.appendAvaMessage(sid, "chat-a", "user", "My target exam is NEET-PG");
await memory.saveAvaMemory(sid, { kind: "goal", subject: "exam", value: "NEET-PG" });
await sessions.appendAvaMessage(sid, "chat-b", "user", "hello");
assert.equal((await sessions.buildAvaContext(sid, "chat-b")).recentTurns.length, 1);
await sessions.appendAvaMessage(sid, "chat-b", "assistant", "hi");
assert.equal((await sessions.buildAvaContext(sid, "chat-b")).recentTurns.length, 2, "cached context must refresh after a new turn");
assert.ok((await memory.retrieveAvaMemories(sid, "what exam am I preparing for")).some((row) => row.content.value === "NEET-PG"));

// Edits, forgetting and rejection take effect on the very next retrieval (cache invalidation)
const exam = (await active("goal"))[0];
await memory.updateAvaMemory(sid, exam.id, { value: "USMLE Step 1" });
assert.ok((await memory.retrieveAvaMemories(sid, "what exam am I preparing for")).some((row) => row.content.value === "USMLE Step 1"));
await memory.updateAvaMemory(sid, exam.id, { feedback: "incorrect" });
assert.equal((await memory.retrieveAvaMemories(sid, "what exam am I preparing for")).some((row) => row.id === exam.id), false);
assert.equal((await memory.retrieveAvaMemories("someone-else", "what exam am I preparing for")).length, 0);

// Voice sync: a spoken quiz answer reaches the same gap pipeline that chat retrieval reads
let asked = "";
const quizQuestionsJson = () =>
  JSON.stringify({
    questions: [
      { stem: "Vignette for glomerular filtration Q1", options: ["a", "b", "c", "d"], correct_index: 0, explanation: "review" },
      { stem: "Vignette for glomerular filtration Q2", options: ["a", "b", "c", "d"], correct_index: 1, explanation: "review" },
      { stem: "Vignette for glomerular filtration Q3", options: ["a", "b", "c", "d"], correct_index: 2, explanation: "review" },
    ],
  });
const turn = (utterance) =>
  handleOrchestratedTurn({
    utterance,
    user: { user_id: sid },
    store: readStore(),
    language: "en",
    chatJson: async ({ system, userContent } = {}) => {
      const sys = String(system || "");
      const topic = String(userContent || "");
      if (/MCQs|questions/i.test(sys) || /Topic:/i.test(topic)) {
        asked = topic.includes("glomerular") ? topic : "glomerular filtration";
        return quizQuestionsJson();
      }
      return JSON.stringify({ agents: ["quiz"], topic: "glomerular filtration", intent: "quiz" });
    },
    deps: {
      llmReply: async (message) => {
        const prompt = String(message || "");
        return /Judge this/.test(prompt) ? '{"correct":false,"feedback":"Review it."}' : `Fallback ${prompt}`;
      },
      loadAvaLearning: memory.loadAvaLearning,
      saveAvaLearning: memory.saveAvaLearning,
      writeStore: () => {},
      readStore,
      logQuizAnswer: (topic, correct) =>
        memory.logStudentActivity(sid, "voice_quiz", "quiz_answer", { topic_text: topic, payload: { correct } }),
    },
  });
await turn("quiz me on glomerular filtration");
await turn("b");
await turn("a");
assert.match(String(asked), /glomerular filtration/i);
assert.ok((await memory.retrieveAvaMemories(sid, "revise glomerular filtration")).some((row) => row.kind === "learning_gap" && row.topic === "glomerular filtration"));

const graph = buildKnowledgeGraph({ studentId: sid, memories: await memory.listAvaMemories(sid), learning: await memory.loadAvaLearning(sid) });
assert.ok(graph.edges.some((edge) => edge.relation === "struggles_with"));
assert.ok(graph.edges.some((edge) => edge.relation === "supported_by"));
assert.ok(graph.edges.every((edge) => graph.nodes.some((node) => node.id === edge.from) && graph.nodes.some((node) => node.id === edge.to)));

await memory.saveAvaMemory(sid, { kind: "study_context", subject: "expired", value: "old", expires_at: "2020-01-01T00:00:00Z" });
const total = (await memory.listAvaMemories(sid)).length;
assert.equal(await memory.clearAvaMemories(sid), total + 1, "clear all includes expired rows");
assert.equal((await memory.retrieveAvaMemories(sid, "quiz me")).length, 0);

await closeCache();
await closeVectorIndex();
fs.rmSync(dataDir, { recursive: true, force: true });
console.log("ava memory v2 tests passed");
process.exit(0);