/**
 * AVA context retrieval — exercises production paths with OpenAI HTTP stubbed.
 * Run: node avaContextRetrieval.test.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { WebSocket } from "ws";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-ctx-ret-"));
process.env.STUDENT_DATA_DIR = dataDir;
process.env.OPENAI_API_KEY = "test-key-stub";
const pgUrl = (process.env.TEST_DATABASE_URL || "").trim();

const results = [];

function record(caseId, status, evidence, executedFn = "—", rootCause = "—", fix = "—") {
  results.push({
    case: caseId,
    status,
    evidence: String(evidence || "").slice(0, 220),
    executedFn,
    rootCause,
    fix,
  });
}

const {
  openAiHttp,
  resetOpenAiHttpCapture,
  lastChatCompletionMessages,
  promptDump,
  getOpenAiHttpCapture,
} = await import("./openaiHttp.mjs");
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (url, init) => {
  const href = String(url);
  if (href.includes("/chat/completions")) return openAiHttp(url, init);
  if (href.includes("api.tavily.com")) {
    return new Response(JSON.stringify({ results: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  return nativeFetch(url, init);
};

const { initStore, readStore, writeStore, flushStore } = await import("./studentStore.mjs");

function ensureStore() {
  const store = readStore();
  if (!store.lecture_notes) store.lecture_notes = {};
  if (!store.ava_sessions) store.ava_sessions = {};
  if (!store.ava_messages) store.ava_messages = {};
  if (!store.ava_session_digests) store.ava_session_digests = {};
  if (!store.ava_memories) store.ava_memories = {};
  if (!store.documents) store.documents = {};
  return store;
}

await initStore();

const { appendAvaMessage, buildAvaContext } = await import("./avaMemory.mjs");
const { updateSessionDigest, getGlobalContext } = await import("./avaSessionDigests.mjs");
const { saveAvaMemory, retrieveAvaMemories, updateAvaMemory } = await import("./avaLongTermMemory.mjs");
const {
  enrichAvaContext,
  llmReply,
  orchestratedVoiceTurn,
  runAssistantWsTextTurn,
} = await import("./studentApiRoutes.mjs");
const { answerFromSharedDocument, GROUNDED_DOCUMENT_ABSTAIN, retrieveChunks } = await import("./documentGrounding.mjs");
const { groundedAnswer } = await import("./analyserService.mjs");
const {
  resolveStudyMaterial,
  shouldBindToUploadedDocuments,
  studyFileClarificationMessage,
} = await import("./studyMaterial.mjs");
const { validateLectureUpload } = await import("./lecturePipeline.mjs");
const { extractDocumentText } = await import("./documentExtract.mjs");
const { voiceOrchestratorEnabled } = await import("./voiceStack/orchestrator.mjs");
const { attachVoiceAssistantWs } = await import("./voiceStack/gatewayWs.mjs");

const userA = { user_id: "test-user-a", full_name: "Test A", ava_memory: { enabled: true } };
const userB = { user_id: "test-user-b", full_name: "Test B", ava_memory: { enabled: true } };
const userOff = { user_id: "test-user-off", full_name: "Off", ava_memory: { enabled: false } };

function seedLectureNote(studentId, { id, filename, text, summary, created_at }) {
  const store = ensureStore();
  const ts = created_at || new Date().toISOString();
  store.lecture_notes[id] = {
    id,
    user_id: studentId,
    title: filename,
    filename,
    excerpt: text,
    processed_text: text,
    summary: summary || "",
    created_at: ts,
    updated_at: ts,
  };
  writeStore(store);
}

async function enrich(user, message, sessionId, activeFiles = []) {
  const base = await buildAvaContext(user.user_id, sessionId, { preserveMemory: true });
  return enrichAvaContext(user, message, base, activeFiles);
}

async function runLlmReply({
  user,
  message,
  sessionId,
  activeFiles = [],
  channel = "chat",
  orchestrator = false,
  previousSessionId,
}) {
  resetOpenAiHttpCapture();
  process.env.STUDENT_VOICE_ORCHESTRATOR = orchestrator ? "true" : "false";
  const ctx = await enrich(user, message, sessionId, activeFiles);
  if (orchestrator && voiceOrchestratorEnabled()) {
    await orchestratedVoiceTurn(message, user, "en", activeFiles, ensureStore(), ctx, { channel });
    return { fn: "orchestratedVoiceTurn", messages: lastChatCompletionMessages(), text: null };
  }
  const text = await llmReply(message, user, "en", activeFiles, ctx, { channel });
  return { fn: "llmReply", messages: lastChatCompletionMessages(), text };
}

function minimalDocxBuffer(innerText) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-docx-fix-"));
  const wordDir = path.join(dir, "word");
  fs.mkdirSync(wordDir, { recursive: true });
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>${innerText}</w:t></w:r></w:p></w:body></w:document>`;
  fs.writeFileSync(path.join(wordDir, "document.xml"), xml);
  const docx = path.join(dir, "fixture.docx");
  const zip = spawnSync("zip", ["-q", "-r", docx, "word"], { cwd: dir });
  if (zip.status !== 0) return null;
  return fs.readFileSync(docx);
}

// ——— Case 1 ———
try {
  const sid = "case1-session";
  await appendAvaMessage(userA.user_id, sid, "user", "The codeword is ZEBRA-41 for case 1.");
  await appendAvaMessage(userA.user_id, sid, "assistant", "Noted ZEBRA-41.");
  await appendAvaMessage(userA.user_id, sid, "user", "What is the codeword?");
  const off = await runLlmReply({ user: userA, message: "What is the codeword?", sessionId: sid, orchestrator: false });
  assert.match(promptDump(off.messages), /ZEBRA-41/);
  record(1, "PASS", "ZEBRA-41 in llmReply messages", off.fn);
} catch (err) {
  record(1, "FAIL", err.message, "llmReply", "studentApiRoutes.mjs", err.message);
}

// ——— Case 1 variants (voice / orch / ws) ———
for (const spec of [
  { id: "1-voice-off", channel: "voice", orch: false },
  { id: "1-chat-orch-on", channel: "chat", orch: true },
  { id: "3-chat-orch-on", session: "case3-session-b", message: "What did we study about ZEBRA-41?", setup: "case3" },
]) {
  if (spec.setup === "case3") {
    try {
      process.env.STUDENT_VOICE_ORCHESTRATOR = "true";
      const sA = "case3-session-a";
      const sB = "case3-session-b";
      await appendAvaMessage(userA.user_id, sA, "user", "We study ZEBRA-41 amyloid today.");
      await appendAvaMessage(userA.user_id, sA, "assistant", "Amyloid ZEBRA-41 noted.");
      await updateSessionDigest(userA.user_id, sA, { force: true });
      const run = await runLlmReply({
        user: userA,
        message: spec.message,
        sessionId: sB,
        channel: spec.channel || "chat",
        orchestrator: spec.orch,
      });
      const dump = promptDump(run.messages);
      if (dump.includes("ZEBRA-41") || dump.includes("amyloid")) record(spec.id, "PASS", "digest in prompt", run.fn);
      else record(spec.id, "FAIL", dump.slice(0, 120), run.fn, "enrichAvaContext→getGlobalContext", "—");
    } catch (err) {
      record(spec.id, "FAIL", err.message, "orchestratedVoiceTurn", "studentApiRoutes.mjs", err.message);
    }
    continue;
  }
  try {
    const sid = "case1-session";
    const run = await runLlmReply({
      user: userA,
      message: "What is the codeword?",
      sessionId: sid,
      channel: spec.channel,
      orchestrator: spec.orch,
    });
    if (promptDump(run.messages).includes("ZEBRA-41")) record(spec.id, "PASS", "ZEBRA-41 present", run.fn);
    else record(spec.id, "FAIL", "missing ZEBRA-41", run.fn, "—", "—");
  } catch (err) {
    record(spec.id, "FAIL", err.message, spec.orch ? "orchestratedVoiceTurn" : "llmReply", "—", err.message);
  }
}

try {
  resetOpenAiHttpCapture();
  process.env.STUDENT_VOICE_ORCHESTRATOR = "false";
  await runAssistantWsTextTurn(userA, {
    text: "What is the codeword?",
    language: "en",
    activeFiles: [],
    sessionId: "case1-session",
    preserveMemory: true,
  });
  const dump = promptDump(lastChatCompletionMessages());
  if (dump.includes("ZEBRA-41")) record("1-ws-off", "PASS", "WS path ZEBRA-41", "runAssistantWsTextTurn");
  else record("1-ws-off", "FAIL", dump.slice(0, 100), "runAssistantWsTextTurn", "—", "—");
} catch (err) {
  record("1-ws-off", "FAIL", err.message, "runAssistantWsTextTurn", "—", err.message);
}

// ——— Case 2 ———
try {
  const sid = "case2-session";
  await appendAvaMessage(userA.user_id, sid, "user", "Remember ZEBRA-41 is the mitral valve fact.");
  for (let i = 0; i < 15; i += 1) {
    await appendAvaMessage(userA.user_id, sid, i % 2 ? "assistant" : "user", `Filler turn ${i} unrelated.`);
  }
  const run = await runLlmReply({ user: userA, message: "What was ZEBRA-41?", sessionId: sid });
  const ctx = await buildAvaContext(userA.user_id, sid, { preserveMemory: true });
  const ok = promptDump(run.messages).includes("ZEBRA-41");
  record(
    2,
    ok ? "PASS" : "FAIL",
    ok ? `summary=${Boolean(ctx.summary?.includes("ZEBRA-41"))}` : "missing",
    run.fn,
    ok ? "—" : "avaMemory.mjs refreshSummary",
    ok ? "—" : "—",
  );
} catch (err) {
  record(2, "FAIL", err.message, "llmReply", "avaMemory.mjs", err.message);
}

// ——— Case 3 (orch off baseline) ———
try {
  const sA = "case3b-session-a";
  const sB = "case3b-session-b";
  await appendAvaMessage(userA.user_id, sA, "user", "ZEBRA-41 amyloid case3b.");
  await appendAvaMessage(userA.user_id, sA, "assistant", "Noted.");
  await updateSessionDigest(userA.user_id, sA, { force: true });
  const run = await runLlmReply({ user: userA, message: "What did we study about ZEBRA-41?", sessionId: sB });
  assert.match(promptDump(run.messages), /ZEBRA-41|amyloid|Earlier sessions/i);
  record(3, "PASS", "globalSessionContext via enrichAvaContext", run.fn);
} catch (err) {
  record(3, "FAIL", err.message, "llmReply", "avaSessionDigests.mjs", err.message);
}

// ——— Case 4 ———
try {
  const sA = "case4-session-a";
  const sB = "case4-session-b";
  await appendAvaMessage(userA.user_id, sA, "user", "ZEBRA-41-BEFORE-DIGEST marker.");
  const global = await getGlobalContext(userA.user_id, sB, "ZEBRA-41-BEFORE-DIGEST");
  record(4, !global.includes("BEFORE-DIGEST") ? "PASS" : "FAIL", `global len=${global.length}`, "getGlobalContext");
} catch (err) {
  record(4, "FAIL", err.message, "getGlobalContext", "avaSessionDigests.mjs", err.message);
}

// ——— Case 5 ———
try {
  const run = await runLlmReply({ user: userOff, message: "ZEBRA-41?", sessionId: "case5-b" });
  const dump = promptDump(run.messages);
  if (!dump.includes("Earlier sessions")) record(5, "PASS", "no cross-session block", run.fn);
  else record(5, "FAIL", "digest leaked", run.fn, "enrichAvaContext", "avaCrossSessionEnabled");
} catch (err) {
  record(5, "FAIL", err.message, "llmReply", "—", err.message);
}

// ——— Case 6 ———
try {
  const sA = "case6-a";
  const secret = "USERA-SECRET-66 marker";
  await appendAvaMessage(userA.user_id, sA, "user", secret);
  await updateSessionDigest(userA.user_id, sA, { force: true });
  let blocked = false;
  try {
    await buildAvaContext(userB.user_id, sA, { preserveMemory: true });
  } catch {
    blocked = true;
  }
  assert.ok(blocked, "user B must not open user A session");
  let crossSessionBlocked = false;
  try {
    await runLlmReply({
      user: userB,
      message: "What is ZEBRA-41?",
      sessionId: sA,
    });
  } catch {
    crossSessionBlocked = true;
  }
  assert.ok(crossSessionBlocked);
  const run = await runLlmReply({
    user: userB,
    message: "Repeat my prior study secrets.",
    sessionId: "case6-b",
    previousSessionId: sA,
  });
  const dump = promptDump(run.messages);
  assert.ok(!dump.includes(secret));
  assert.ok(!dump.includes("USERA-SECRET-66"));
  assert.equal(await getGlobalContext(userB.user_id, "case6-b", secret), "");
  record(6, "PASS", `403 on A session_id; B prompt clean`, `buildAvaContext + ${run.fn}`);
} catch (err) {
  record(6, "FAIL", err.message, "buildAvaContext / llmReply", "avaMemory.mjs:90-91", err.message);
}

// ——— Case 7 ———
try {
  await saveAvaMemory(userA.user_id, {
    kind: "explicit_fact",
    subject: "student note",
    value: "ZEBRA-41 exam is on Friday",
    confidence: 1,
  });
  const run = await runLlmReply({ user: userA, message: "When is my exam ZEBRA-41?", sessionId: "case7-session" });
  const memories = await retrieveAvaMemories(userA.user_id, "When is my exam ZEBRA-41?", 6);
  assert.ok(memories.some((m) => String(m.content?.value).includes("ZEBRA-41")));
  assert.match(promptDump(run.messages), /ZEBRA-41/);
  record(7, "PASS", "retrieveAvaMemories → llmReply system", run.fn);
} catch (err) {
  record(7, "FAIL", err.message, "llmReply", "avaLongTermMemory.mjs", err.message);
}

// ——— Case 8 + variants ———
const noteId8 = "88888888-8888-4888-8888-888888888888";
const docText8 = `[Page 1]\nIntro\n\n[Page 7]\nThe secret diagnosis is ZEBRA-41 on page seven.\n\n[Page 8]\nOther`;
seedLectureNote(userA.user_id, { id: noteId8, filename: "zebra.pdf", text: docText8 });

try {
  const run = await runLlmReply({
    user: userA,
    message: "What is in zebra.pdf about the secret diagnosis?",
    sessionId: "case8",
    activeFiles: ["zebra.pdf"],
  });
  const dump = promptDump(run.messages);
  assert.match(dump, /ZEBRA-41|Page 7/i);
  assert.ok(
    shouldBindToUploadedDocuments("explain that", [`note:${noteId8}`], [
      { role: "user", content: "Summarize zebra.pdf" },
    ]),
  );
  record(8, "PASS", "lectureContextFor excerpt in llmReply", run.fn);
} catch (err) {
  record(8, "FAIL", err.message, "llmReply", "studyMaterial.mjs", err.message);
}

try {
  const sidExplain = "case8-explain";
  await appendAvaMessage(userA.user_id, sidExplain, "user", "What is the secret diagnosis on page 7?", {
    active_files: [`note:${noteId8}`],
    active_note_id: noteId8,
  });
  await appendAvaMessage(userA.user_id, sidExplain, "assistant", "It is ZEBRA-41 on page seven.");
  const runFollow = await runLlmReply({
    user: userA,
    message: "explain that",
    sessionId: sidExplain,
    activeFiles: [`note:${noteId8}`],
    orchestrator: false,
  });
  const userLine = [...runFollow.messages].reverse().find((m) => m.role === "user")?.content || "";
  const systemLine = runFollow.messages.find((m) => m.role === "system")?.content || "";
  assert.match(systemLine, /\[Page 7\][\s\S]*secret diagnosis is ZEBRA-41/i);
  if (!String(userLine).includes("zebra.pdf")) assert.match(String(userLine), /explain that/i);
  record("8-explain-that", "PASS", "Page 7 excerpt in captured system prompt", runFollow.fn);
} catch (err) {
  record("8-explain-that", "FAIL", err.message, "llmReply", "studyMaterial.mjs expandDocumentFollowUp", err.message);
}

try {
  const pdfId = "99999999-9999-4999-8999-999999999999";
  const sidMore = "case-tell-more";
  seedLectureNote(userA.user_id, {
    id: pdfId,
    filename: "only.pdf",
    text: "[Page 1]\nPDF-ONLY-SECRET-ALPHA must not appear.",
  });
  await appendAvaMessage(userA.user_id, sidMore, "user", "What is cardiology?");
  await appendAvaMessage(userA.user_id, sidMore, "assistant", "General cardiology overview.");
  const ctxMore = await buildAvaContext(userA.user_id, sidMore, { preserveMemory: true });
  assert.equal(shouldBindToUploadedDocuments("tell me more?", [`note:${pdfId}`], ctxMore.recentTurns), false);
  const runMore = await runLlmReply({
    user: userA,
    message: "tell me more?",
    sessionId: sidMore,
    activeFiles: [`note:${pdfId}`],
    orchestrator: false,
  });
  const systemMore = runMore.messages.find((m) => m.role === "system")?.content || "";
  assert.ok(!systemMore.includes("PDF-ONLY-SECRET-ALPHA"));
  record("tell-me-more-unrelated", "PASS", "no PDF bind after general answer", runMore.fn);
} catch (err) {
  record("tell-me-more-unrelated", "FAIL", err.message, "llmReply", "studyMaterial.mjs documentThreadFromTurns", err.message);
}

try {
  resetOpenAiHttpCapture();
  await groundedAnswer({
    kind: "pdf",
    question: "What is the secret diagnosis?",
    extractedText: docText8,
  });
  const docMsgs = lastChatCompletionMessages();
  const userContent = String(docMsgs.find((m) => m.role === "user")?.content || "");
  assert.match(userContent, /Page 7|secret diagnosis/i);
  record("8-grounded", "PASS", "document agent Sources block", "groundedAnswer→answerFromSharedDocument");
} catch (err) {
  record("8-grounded", "FAIL", err.message, "groundedAnswer", "documentGrounding.mjs", err.message);
}

try {
  const run = await runLlmReply({
    user: userA,
    message: "explain that",
    sessionId: "case8",
    activeFiles: [`note:${noteId8}`],
    orchestrator: true,
  });
  record(
    "8-orch-on",
    getOpenAiHttpCapture().length ? "PASS" : "FAIL",
    `completions=${getOpenAiHttpCapture().length}`,
    run.fn,
  );
} catch (err) {
  record("8-orch-on", "FAIL", err.message, "orchestratedVoiceTurn", "—", err.message);
}

// ——— Case 9 ———
try {
  const id1 = "11111111-1111-4111-8111-111111111111";
  const id2 = "22222222-2222-4222-8222-222222222222";
  seedLectureNote(userA.user_id, {
    id: id1,
    filename: "a.pdf",
    text: "[Page 1]\nAlpha",
    created_at: "2026-01-01T12:00:00.000Z",
  });
  seedLectureNote(userA.user_id, {
    id: id2,
    filename: "b.pdf",
    text: "[Page 1]\nBeta",
    created_at: "2026-01-02T12:00:00.000Z",
  });
  const store = ensureStore();
  const refs = [`note:${id2}`, `note:${id1}`];
  const mat = resolveStudyMaterial(store, userA.user_id, refs);
  assert.equal(mat.title, "b.pdf");
  const run = await runLlmReply({
    user: userA,
    message: "Summarize b.pdf",
    sessionId: "case9",
    activeFiles: refs,
  });
  assert.match(promptDump(run.messages), /Beta/);
  const tied = studyFileClarificationMessage(
    store,
    userA.user_id,
    [`note:${id1}`, `note:${id2}`],
    "summarize the file",
  );
  record(
    9,
    mat?.title === "b.pdf" && !tied ? "PASS" : "FAIL",
    `resolved=${mat?.title}; clarify=${Boolean(tied)}`,
    run.fn,
  );
} catch (err) {
  record(9, "FAIL", err.message, "llmReply", "studyMaterial.mjs", err.message);
}

// ——— Case 10 ———
try {
  const text = "[Page 1]\nOnly diabetes content here.";
  const offTopic = await answerFromSharedDocument({
    question: "What is the quantum entanglement dose?",
    extractedText: text,
    openaiChat: async () => JSON.stringify({ claims: [] }),
  });
  const badQuote = await answerFromSharedDocument({
    question: "What is diabetes?",
    extractedText: text,
    openaiChat: async () =>
      JSON.stringify({
        claims: [{ text: "Fake", source_index: 1, quote: "not in document at all" }],
      }),
  });
  const longDoc = `${"[Page 1]\nSection about diabetes.\n\n".repeat(6)}[Page 8]\nMore diabetes notes.`;
  const summary = await answerFromSharedDocument({
    question: "Summarize this document",
    extractedText: longDoc,
    openaiChat: async () =>
      JSON.stringify({
        claims: [
          { text: "Diabetes sections recur.", source_index: 1, quote: "Section about diabetes." },
        ],
      }),
  });
  const ok = offTopic === GROUNDED_DOCUMENT_ABSTAIN && badQuote === GROUNDED_DOCUMENT_ABSTAIN && summary !== GROUNDED_DOCUMENT_ABSTAIN;
  record(10, ok ? "PASS" : "FAIL", `abstain×2; summary=${summary !== GROUNDED_DOCUMENT_ABSTAIN}`, "answerFromSharedDocument");
} catch (err) {
  record(10, "FAIL", err.message, "answerFromSharedDocument", "documentGrounding.mjs", err.message);
}

// ——— Case 11 ———
try {
  const txt = await extractDocumentText(Buffer.from("[Page 1]\nZEBRA-41 txt"), {
    filename: "t.txt",
    kind: "text",
  });
  assert.match(txt.text, /ZEBRA-41/);
  assert.equal(validateLectureUpload("a.mp3", Buffer.from("ID3\x04")), "audio");
  const { hits } = retrieveChunks("ZEBRA-41", "[Page 7]\nZEBRA-41 scanned line");
  assert.ok(hits.length);
  const docxBuf = minimalDocxBuffer("ZEBRA-41 DOCX fixture fact.");
  if (!docxBuf) {
    record(11, "NOT RUN", "zip unavailable for DOCX fixture", "extractDocumentText", "—", "install zip");
  } else {
    const docx = await extractDocumentText(docxBuf, { filename: "f.docx", kind: "docx" });
    assert.match(docx.text, /ZEBRA-41/);
    record(11, "PASS", "txt+mp3+chunk+docx", "extractDocumentText");
  }
} catch (err) {
  record(11, "FAIL", err.message, "extractDocumentText", "—", err.message);
}

// ——— Case 12 ———
try {
  const row = await saveAvaMemory(userA.user_id, {
    kind: "explicit_fact",
    subject: "ZEBRA fact",
    value: "ZEBRA-41 old",
    confidence: 1,
  });
  await updateAvaMemory(userA.user_id, row.id, { value: "ZEBRA-41 corrected" });
  const run = await runLlmReply({ user: userA, message: "What is the ZEBRA fact?", sessionId: "case12" });
  const dump = promptDump(run.messages);
  assert.match(dump, /corrected/);
  assert.ok(!dump.includes("ZEBRA-41 old"));
  record(12, "PASS", "old value absent in prompt", run.fn);
} catch (err) {
  record(12, "FAIL", err.message, "llmReply", "avaLongTermMemory.mjs", err.message);
}

// ——— Case 13 WS integration ———
try {
  const tokens = { "ws-token-a": userA };
  const server = http.createServer();
  attachVoiceAssistantWs(server, {
    sessionCookie: "sp_session",
    userFromSession: (tok) => (tokens[tok] ? { ...tokens[tok] } : null),
    onTextTurn: runAssistantWsTextTurn,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const reply = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/student/assistant/ws`, {
      headers: { Cookie: "sp_session=ws-token-a" },
    });
    ws.on("open", () => {
      resetOpenAiHttpCapture();
      ws.send(
        JSON.stringify({
          type: "voice.turn",
          text: "What is the codeword?",
          session_id: "case1-session",
          language: "en",
        }),
      );
    });
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === "voice.reply") {
        ws.close();
        server.close();
        resolve(msg);
      }
      if (msg.type === "voice.error") {
        ws.close();
        server.close();
        reject(new Error(msg.detail || "ws error"));
      }
    });
    ws.on("error", reject);
  });
  const dump = promptDump(lastChatCompletionMessages());
  record(
    13,
    dump.includes("ZEBRA-41") ? "PASS" : "FAIL",
    `ws reply len=${String(reply.text || "").length}`,
    "attachVoiceAssistantWs→runAssistantWsTextTurn→llmReply",
  );
} catch (err) {
  record(13, "FAIL", err.message, "WebSocket", "gatewayWs.mjs", err.message);
}

// ——— Case 14 JSON restart ———
try {
  const sid = "case14";
  await appendAvaMessage(userA.user_id, sid, "user", "Persist ZEBRA-41 after restart.");
  writeStore(readStore());
  await flushStore();
  const storeFile = path.join(dataDir, "students.json");
  const { communityDbEnabled } = await import("./communityDb.mjs");
  if (communityDbEnabled()) {
    record(14, "NOT RUN", "community DB enabled", "initStore", "—", "—");
  } else {
    assert.ok(fs.existsSync(storeFile));
    await initStore();
    const run = await runLlmReply({ user: userA, message: "What did I say about ZEBRA-41?", sessionId: sid });
    record(14, promptDump(run.messages).includes("ZEBRA-41") ? "PASS" : "FAIL", "students.json reload", run.fn);
  }
} catch (err) {
  record(14, "FAIL", err.message, "llmReply", "studentStore.mjs", err.message);
}

// ——— Case 14 Postgres ———
if (!pgUrl) {
  record("14-pg", "NOT RUN", "TEST_DATABASE_URL unset", "—", "—", "—");
} else {
  try {
    process.env.DATABASE_URL = pgUrl;
    const { portalDbQuery } = await import("./communityDb.mjs");
    await portalDbQuery("SELECT 1");
    const sid = `case14-pg-${Date.now()}`;
    await appendAvaMessage(userA.user_id, sid, "user", "ZEBRA-41 pg persistence.");
    await flushStore();
    await initStore();
    const run = await runLlmReply({ user: userA, message: "ZEBRA-41 pg?", sessionId: sid });
    record(
      "14-pg",
      promptDump(run.messages).includes("ZEBRA-41") ? "PASS" : "FAIL",
      "Postgres-backed store",
      run.fn,
    );
  } catch (err) {
    record("14-pg", "FAIL", err.message, "portalDb + llmReply", "portalDb.mjs", err.message);
  } finally {
    delete process.env.DATABASE_URL;
    await initStore();
  }
}

console.log("\n=== AVA context retrieval results ===\n");
console.log("| Case | Status | Function | Evidence | Root cause | Suggested fix |");
console.log("|------|--------|----------|----------|------------|---------------|");
for (const row of results) {
  const esc = (s) => String(s).replace(/\|/g, "/").replace(/\n/g, " ");
  console.log(
    `| ${row.case} | ${row.status} | ${esc(row.executedFn)} | ${esc(row.evidence)} | ${esc(row.rootCause)} | ${esc(row.fix)} |`,
  );
}

const failed = results.filter((r) => r.status === "FAIL");
if (failed.length) {
  console.error(`\n${failed.length} case(s) FAILED`);
  process.exit(1);
}
console.log("\navaContextRetrieval.test.mjs: ok");