import assert from "node:assert/strict";
import { chunkDocumentText } from "./documentGrounding.mjs";
import { pageLabelForChunk } from "./lecturePages.mjs";
import {
  buildAssistantText,
  isLikelyScannedPdf,
  extractLectureDocument,
  validateLectureUpload,
  isCorruptLectureText,
} from "./lecturePipeline.mjs";

assert.equal(isLikelyScannedPdf("tiny", 5), true);
assert.equal(isLikelyScannedPdf("[Page 1]\n".padEnd(500, "x"), 2), false);

const sample = `[Page 1]\nHeart failure overview\n\n[Page 2]\nHFrEF vs HFpEF`;
const chunks = chunkDocumentText(sample);
assert.ok(chunks.length >= 1);
assert.ok(pageLabelForChunk(chunks[0].text));

const assistant = buildAssistantText({
  filename: "cardio.pdf",
  pageCount: 12,
  summary: "HF mechanisms.",
  studyNotesMarkdown: "## Notes\n- Item",
  ocrUsed: false,
  pagesCovered: "1-12",
});
assert.match(assistant, /cardio\.pdf/);
assert.match(assistant, /quiz me/i);

const noteText = await extractLectureDocument("note", Buffer.from("Lecture line one.\n\nSection two."));
assert.match(noteText.text, /\[Page 1\]/);

assert.equal(validateLectureUpload("audio.mp3", Buffer.from("ID3\x04\x00")), "audio");
assert.equal(isCorruptLectureText("ID3\u0004\u0000 junk"), true);
assert.equal(isCorruptLectureText("Normal lecture about photosynthesis."), false);
assert.equal(validateLectureUpload("notes.txt", Buffer.from("hello")), "note");
assert.equal(validateLectureUpload("lec.pdf", Buffer.from("%PDF-1.4")), "pdf");

console.log("lecturePipeline.test.mjs: ok");