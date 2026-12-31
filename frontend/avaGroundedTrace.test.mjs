import assert from "node:assert/strict";
import { setOpenAiHttpResponder } from "./openaiHttp.mjs";

const traceRows = [];
const prevTrace = process.env.AVA_TRACE;
const prevInfo = console.info;
process.env.AVA_TRACE = "1";
process.env.OPENAI_API_KEY = "test-key";
console.info = (...args) => {
  if (args[0] === "[ava-trace]" && typeof args[1] === "string") {
    traceRows.push(JSON.parse(args[1]));
  }
  prevInfo(...args);
};

setOpenAiHttpResponder(async () =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ claims: [{ text: "ZEBRA-99 is in the upload.", supported: true }] }) } }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  ),
);

const { groundedAnswer } = await import("./analyserService.mjs");

const extractedText =
  "[Page 1]\nRenal glomerulus and ZEBRA-99 filtration fact.\n\n" +
  "[Page 7]\nSecondary passage about secretion.";

traceRows.length = 0;
await groundedAnswer({
  kind: "pdf",
  question: "What is ZEBRA-99?",
  extractedText,
  document_id: "doc-trace-42",
});

assert.equal(traceRows.length, 1, "exactly one grounded trace per call");
const row = traceRows[0];
assert.equal(row.path, "document.grounded");
assert.equal(row.document_id, "doc-trace-42");
assert.ok(Array.isArray(row.pages));
assert.ok(row.pages.length >= 1);
assert.ok(Array.isArray(row.scores));
assert.ok(row.scores.length >= 1);
assert.ok("abstain_reason" in row);

process.env.AVA_TRACE = prevTrace;
console.info = prevInfo;
console.log("avaGroundedTrace.test.mjs: ok");