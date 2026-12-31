import assert from "node:assert/strict";
import { avaStudyTutorPolicy, avaSystemPrompt, prepareForSpeech, stripCitationBlocks } from "./avaPersona.mjs";

const chat = avaSystemPrompt({ full_name: "Test", institution: "College", course_year: "Y3" }, { channel: "chat" });
assert.match(chat, /Do not ask clarifying questions/i);
assert.match(chat, /definition or specific information/i);
assert.match(avaStudyTutorPolicy("chat"), /proper definition/i);
assert.match(avaStudyTutorPolicy("chat"), /must never be spoken/i);
assert.doesNotMatch(avaStudyTutorPolicy("chat"), /## Quick answer/i);
assert.doesNotMatch(avaStudyTutorPolicy("chat"), /diabetes/i);

const voice = avaSystemPrompt({ full_name: "Test", institution: "College", course_year: "Y3" }, { channel: "voice" });
assert.match(voice, /Do not ask clarifying questions/i);
assert.match(voice, /Never read citations/i);

const spoken = prepareForSpeech(
  "**Heart failure** is a syndrome.\n\n## References\n1. Example paper https://pubmed.ncbi.nlm.nih.gov/123/\nTop source: https://medlineplus.gov/heartfailure.html",
);
assert.match(spoken, /Heart failure is a syndrome/);
assert.doesNotMatch(spoken, /https?:/i);
assert.doesNotMatch(spoken, /References/i);
assert.doesNotMatch(spoken, /pubmed/i);

assert.equal(
  stripCitationBlocks("Insulin moves glucose into cells.\n\nTop sources: https://example.com/a · https://example.com/b"),
  "Insulin moves glucose into cells.",
);

console.log("avaPersona.test.mjs: ok");
