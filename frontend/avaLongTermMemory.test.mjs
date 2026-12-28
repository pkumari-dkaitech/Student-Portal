import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-long-memory-"));
process.env.STUDENT_DATA_DIR = dataDir;
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.OPENAI_API_KEY;
delete process.env.LLM_API_KEY;

const { initStore, readStore, writeStore } = await import("./studentStore.mjs");
const memory = await import("./avaLongTermMemory.mjs");
await initStore();

const sid = "student-memory-test";
assert.deepEqual(memory.automaticExtractionEvaluation(), { passed: true, score: 1, total: 4 });
const combined = memory.extractAutomaticMemory("My target exam is NEET-PG. I prefer concise explanations with clinical examples.");
assert.deepEqual(combined.map((row) => row.kind), ["goal", "preference"], "one turn should extract every supported memory");

const first = await memory.saveAvaMemory(sid, { kind: "goal", subject: "exam", value: "NEET-PG", source_message_id: "message-1" });
assert.equal(first.content.value, "NEET-PG");
assert.equal(first.source_message_id, "message-1");
await memory.saveAvaMemory(sid, { kind: "goal", subject: "exam", value: "USMLE Step 1" });
const active = await memory.listAvaMemories(sid);
assert.equal(active.length, 1, "contradicting memories should supersede, not merge");
assert.equal(active[0].content.value, "USMLE Step 1");

const recalled = await memory.retrieveAvaMemories(sid, "What is my exam?", 6);
assert.equal(recalled[0].subject, "exam");
assert.equal(recalled[0].layer, "personal");

await memory.saveAvaMemory(sid, { kind: "study_context", subject: "temporary revision", value: "Review tonight", expires_at: "2020-01-01T00:00:00.000Z" });
assert.equal((await memory.listAvaMemories(sid)).some((row) => row.subject === "temporary revision"), false, "expired memories must not be retrieved");

await assert.rejects(
  () => memory.saveAvaMemory(sid, { kind: "explicit_fact", subject: "health", value: "I was diagnosed with asthma" }),
  /Sensitive/,
);

await memory.logStudentActivity(sid, "study", "quiz_answer", { topic_text: "cardiology", outcome: "4/5" });
const activities = await memory.retrieveStudentActivity(sid, "cardiology");
assert.equal(activities[0].event_type, "quiz_answer");
await memory.logStudentActivity(sid, "study", "quiz_answer", { topic_text: "cardiac output", outcome: "incorrect", payload: { correct: false } });
await memory.logStudentActivity(sid, "study", "quiz_answer", { topic_text: "cardiac output", outcome: "incorrect", payload: { correct: false } });
const profile = await memory.getAvaMemoryProfile(sid);
assert.equal(profile.weaknesses.some((row) => row.topic === "cardiac output"), true, "repeated failures should create a learning gap");
const gap = profile.memories.find((row) => row.kind === "learning_gap");
assert.equal(gap.layer, "learning");
assert.equal((await memory.updateAvaMemory(sid, gap.id, { value: "Review Frank-Starling mechanism", feedback: "useful" })).feedback, "useful");

const learning = { topics: { cardiology: { attempts: 1, correct: 1, mastery: 100 } }, cards: [], active_quiz: null };
await memory.saveAvaLearning(sid, learning);
assert.deepEqual(await memory.loadAvaLearning(sid), learning);

const legacyStore = readStore();
legacyStore.voice_learning = { legacy: { topics: { renal: { mastery: 50 } }, cards: [], active_quiz: null } };
writeStore(legacyStore);
assert.equal((await memory.loadAvaLearning("legacy")).topics.renal.mastery, 50);
assert.equal(readStore().voice_learning.legacy, undefined);

assert.equal(await memory.clearAvaMemories(sid), 3);
assert.equal((await memory.listAvaMemories(sid)).length, 0);

fs.rmSync(dataDir, { recursive: true, force: true });
console.log("ava long-term memory tests passed");
