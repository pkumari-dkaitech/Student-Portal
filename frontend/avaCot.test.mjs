import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  avaCotEnabled,
  cotJsonLooksLikeLeak,
  cotMaxTokens,
  finalizeCotReply,
  isComplexTextChatIntent,
  parseCotJson,
} from "./avaCot.mjs";

const prev = process.env.AVA_COT;
process.env.AVA_COT = "0";
assert.equal(avaCotEnabled(), false);
process.env.AVA_COT = "1";
assert.equal(avaCotEnabled(), true);
process.env.AVA_COT = prev;

assert.equal(isComplexTextChatIntent("What is the differential diagnosis for chest pain?", "chat"), true);
assert.equal(isComplexTextChatIntent("What is cardiology?", "chat"), false);
assert.equal(isComplexTextChatIntent("Compare HFrEF vs HFpEF mechanisms?", "voice"), false);

assert.ok(cotMaxTokens(1100) > 1100);

const ordered = parseCotJson(
  '{"reasoning":"step A; step B","answer":"## Quick answer\\nHF basics only."}',
);
assert.match(ordered.answer, /HF basics only/);
assert.equal("reasoning" in (ordered || {}), false);

const reversed = parseCotJson(
  '{"answer":"Visible answer text.","reasoning":"hidden labels"}',
);
assert.equal(reversed.answer, "Visible answer text.");

for (const bad of [
  '{"reasoning":"leak only"}',
  '{"reasoning":"partial"',
  "not json at all",
  '{"answer":""}',
]) {
  const out = finalizeCotReply(bad, { useCot: true });
  assert.equal(out, null, `must not surface malformed CoT: ${bad.slice(0, 40)}`);
}

assert.equal(finalizeCotReply('{"reasoning":"x","answer":"Safe."}', { useCot: true }), "Safe.");

// Integration: append + llmReply must not persist reasoning
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-cot-int-"));
process.env.STUDENT_DATA_DIR = dataDir;
process.env.OPENAI_API_KEY = "test-key";
process.env.AVA_COT = "1";

const { openAiHttp, resetOpenAiHttpCapture, setOpenAiHttpResponder } = await import("./openaiHttp.mjs");
setOpenAiHttpResponder(async () =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: '{"reasoning":"SECRET-STEP-99","answer":"## Quick answer\\nStudent safe text."}',
          },
        },
      ],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  ),
);

const { appendAvaMessage, buildAvaContext } = await import("./avaMemory.mjs");
const { enrichAvaContext, llmReply } = await import("./studentApiRoutes.mjs");
const user = { user_id: "cot-user", full_name: "CoT", ava_memory: { enabled: false } };
const sid = "cot-session";
const msg = "Compare the pathophysiology of HFrEF versus HFpEF for an exam answer.";
const ctx = await enrichAvaContext(user, msg, await buildAvaContext(user.user_id, sid, { preserveMemory: true }), []);
resetOpenAiHttpCapture();
const reply = await llmReply(msg, user, "en", [], ctx, { channel: "chat" });
assert.match(reply, /Student safe text/);
assert.ok(!String(reply).includes("SECRET-STEP-99"));
await appendAvaMessage(user.user_id, sid, "assistant", reply, { channel: "chat" });
const stored = (await buildAvaContext(user.user_id, sid, { preserveMemory: true })).recentTurns.at(-1)?.content || "";
assert.ok(!stored.includes("SECRET-STEP-99"));
assert.ok(!stored.includes('"reasoning"'));
assert.ok(reply != null && String(reply).trim().length > 0);

// CoT parse failure → one retry without CoT
let completionCalls = 0;
setOpenAiHttpResponder(async (_url, _init, body) => {
  completionCalls += 1;
  const cot = body?.response_format?.type === "json_object";
  const content = cot
    ? '{"reasoning":"hidden only"}'
  : "Recovered plain answer after CoT failure.";
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
});
const retryReply = await llmReply(msg, user, "en", [], ctx, { channel: "chat" });
assert.equal(completionCalls, 2);
assert.match(retryReply, /Recovered plain answer/);
assert.ok(retryReply != null);

// Both attempts fail → standard unavailable text (never null)
completionCalls = 0;
setOpenAiHttpResponder(async (_url, _init, body) => {
  completionCalls += 1;
  const cot = body?.response_format?.type === "json_object";
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: cot ? '{"reasoning":"x"}' : "" } }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
});
const failedReply = await llmReply(msg, user, "en", [], ctx, { channel: "chat" });
assert.equal(completionCalls, 2);
assert.match(failedReply, /reach the study AI/i);
await appendAvaMessage(user.user_id, sid, "assistant", failedReply, { channel: "chat" });
const failStored = (await buildAvaContext(user.user_id, sid, { preserveMemory: true })).recentTurns.at(-1)?.content || "";
assert.match(failStored, /reach the study AI/i);

console.log("avaCot.test.mjs: ok");