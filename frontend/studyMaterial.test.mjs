import assert from "node:assert/strict";
import {
  activeStudyRefsFromTurns,
  extractFilenamesFromUserContent,
  isDocumentScopedQuestion,
  mergeActiveFiles,
  resolveSessionActiveFiles,
  shouldBindToUploadedDocuments,
} from "./studyMaterial.mjs";

assert.deepEqual(extractFilenamesFromUserContent("Uploaded report.pdf\nWhat is this?"), ["report.pdf"]);
assert.deepEqual(extractFilenamesFromUserContent("brief summary\n(Uploaded lab.pdf)"), ["lab.pdf"]);

assert.equal(isDocumentScopedQuestion("Give me a brief description of this report"), true);
assert.equal(isDocumentScopedQuestion("What is the segmental approach to CHD?"), false);

const ctx = {
  recentTurns: [
    { role: "user", content: "Uploaded sterling.pdf\nSummarize it", metadata: { active_files: ["sterling.pdf"] } },
    { role: "assistant", content: "Summary here" },
    { role: "user", content: "What does the report tell us about?" },
  ],
};
assert.ok(activeStudyRefsFromTurns(ctx.recentTurns).includes("sterling.pdf"));
assert.deepEqual(resolveSessionActiveFiles([], ctx), ["sterling.pdf"]);
assert.deepEqual(mergeActiveFiles(["a.pdf"], ["b.pdf"]), ["a.pdf", "b.pdf"]);

assert.equal(shouldBindToUploadedDocuments("What is Cardiology?", ["sterling.pdf"]), false);
assert.equal(shouldBindToUploadedDocuments("Summarize this report", ["sterling.pdf"]), true);
assert.equal(shouldBindToUploadedDocuments("Explain my uploaded PDF", ["sterling.pdf"]), true);
assert.equal(shouldBindToUploadedDocuments("Quiz me on this lecture", ["note:abc"]), true);
assert.equal(shouldBindToUploadedDocuments("tell me more?", ["lecture.pdf"]), true);
assert.equal(shouldBindToUploadedDocuments("hello there", ["lecture.pdf"]), false);

console.log("studyMaterial.test.mjs: ok");