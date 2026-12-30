import assert from "node:assert/strict";
import {
  assertAudioResponseBuffer,
  looksLikeBinaryLeakInText,
  MEDIA_KIND,
  sanitizeTextForLlm,
  sniffMediaKind,
} from "./avaContentGuard.mjs";
import { validateLectureUpload } from "./lecturePipeline.mjs";

const mp3Head = Buffer.from("ID3\x04\x00\x00\x00\x00\x00TSSE");
const pdfHead = Buffer.from("%PDF-1.4\n");
const docxHead = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(8)]);

assert.equal(sniffMediaKind(mp3Head, "lec.mp3"), MEDIA_KIND.AUDIO);
assert.equal(sniffMediaKind(pdfHead, "a.pdf"), MEDIA_KIND.PDF);
assert.equal(sniffMediaKind(docxHead, "notes.docx"), MEDIA_KIND.DOCX);

assert.equal(looksLikeBinaryLeakInText("ID3\x04\x00TSSE Lavf61.7.100"), true);
assert.equal(looksLikeBinaryLeakInText("Photosynthesis converts light to chemical energy."), false);

assert.throws(() => sanitizeTextForLlm("ID3\x04 Lavf61.7.103", { label: "Test" }), /binary/i);
assert.equal(sanitizeTextForLlm("Valid lecture notes about the heart.", { label: "Test" }), "Valid lecture notes about the heart.");

assert.equal(validateLectureUpload("biology.mp3", mp3Head), "audio");
assert.equal(validateLectureUpload("notes.pdf", pdfHead), "pdf");
assert.throws(() => validateLectureUpload("fake.pdf", mp3Head), /valid PDF/i);

const fakeMp3Tts = Buffer.concat([Buffer.from([0xff, 0xfb]), Buffer.alloc(120)]);
assert.ok(assertAudioResponseBuffer(fakeMp3Tts, "audio/mpeg").length > 0);
assert.throws(() => assertAudioResponseBuffer(Buffer.from('{"detail":"no"}'), "application/json"));

console.log("avaDocumentVoicePipeline.test.mjs: ok");