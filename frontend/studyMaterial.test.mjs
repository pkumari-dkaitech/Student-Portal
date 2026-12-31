import assert from "node:assert/strict";
import {
  activeStudyRefsFromTurns,
  extractFilenamesFromUserContent,
  isDocumentScopedQuestion,
  mergeActiveFiles,
  resolveSessionActiveFiles,
  resolveStudyMaterial,
  shouldBindToUploadedDocuments,
  expandDocumentFollowUp,
  documentThreadFromTurns,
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
assert.equal(
  shouldBindToUploadedDocuments("tell me more?", ["lecture.pdf"], [{ role: "user", content: "Summarize this report" }]),
  true,
);
const afterGeneral = [
  { role: "user", content: "What is Cardiology?" },
  { role: "assistant", content: "Cardiology is the study of the heart." },
];
assert.equal(shouldBindToUploadedDocuments("tell me more?", ["lecture.pdf"], afterGeneral), false);
assert.ok(documentThreadFromTurns(afterGeneral) === false);
assert.equal(
  shouldBindToUploadedDocuments("tell me more?", ["lecture.pdf"], [{ role: "user", content: "Summarize this report" }]),
  true,
);
assert.equal(shouldBindToUploadedDocuments("hello there", ["lecture.pdf"]), false);

const id1 = "11111111-1111-4111-8111-111111111111";
const id2 = "22222222-2222-4222-8222-222222222222";
const store = {
  lecture_notes: {
    [id1]: { id: id1, user_id: "u1", filename: "a.pdf", processed_text: "Alpha", created_at: "2026-01-01T00:00:00.000Z" },
    [id2]: {
      id: id2,
      user_id: "u1",
      filename: "b.pdf",
      processed_text: "Beta",
      created_at: "2026-01-02T00:00:00.000Z",
    },
  },
};
assert.equal(resolveStudyMaterial(store, "u1", [`note:${id2}`, `note:${id1}`]).title, "b.pdf");
assert.equal(resolveStudyMaterial(store, "u1", [`note:${id1}`, `note:${id2}`]).title, "a.pdf");

const material = { title: "zebra.pdf", extractedText: "x" };
assert.match(expandDocumentFollowUp("explain that", material), /zebra\.pdf/);
assert.match(expandDocumentFollowUp("in other words", material), /zebra\.pdf/);
assert.match(expandDocumentFollowUp("What is on page 7?", material), /page 7/);
assert.equal(expandDocumentFollowUp("What is diabetes?", material), "What is diabetes?");

console.log("studyMaterial.test.mjs: ok");