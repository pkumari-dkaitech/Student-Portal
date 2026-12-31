import assert from "node:assert/strict";
import { normalizeExtractedDocumentText } from "./documentTextNormalize.mjs";
import {
  answerFromSharedDocument,
  chunkDocumentText,
  formatStudentAnswer,
  GROUNDED_DOCUMENT_ABSTAIN,
  parseStudentQuestion,
  quoteInSource,
  retrieveChunks,
  verifyClaims,
  isDocumentOverviewQuestion,
} from "./documentGrounding.mjs";

const doc = `
Heart failure (HF) is a clinical syndrome of reduced cardiac output.
HFrEF is defined by left ventricular ejection fraction below 40 percent.
ACE inhibitors reduce mortality in HFrEF when started after stabilization.

Diuretics relieve congestion but do not improve long-term survival alone.
`.trim();

assert.ok(chunkDocumentText(doc).length >= 1);

const { hits, abstain } = retrieveChunks("What is HFrEF ejection fraction cutoff?", doc);
assert.equal(abstain, false);
assert.ok(hits.length > 0);
assert.ok(hits[0].text.toLowerCase().includes("ejection fraction"));

const verified = verifyClaims(
  [
    {
      text: "HFrEF uses EF below 40%.",
      source_index: 1,
      quote: "HFrEF is defined by left ventricular ejection fraction below 40 percent.",
    },
    {
      text: "Fake claim.",
      source_index: 1,
      quote: "this sentence is not in the chunk",
    },
  ],
  hits,
);
assert.equal(verified.length, 1);
assert.ok(quoteInSource(verified[0].quote, hits[0].text));

const broken = normalizeExtractedDocumentText(
  "Percutaneous coron-\n ary interven-\n tional care is eff ective.\n\nFollow-up matters.",
);
assert.ok(broken.includes("coronary"));
assert.ok(broken.includes("interventional"));
assert.ok(broken.includes("effective"));
const { hits: brokenHits } = retrieveChunks("interventional effective", broken);
assert.ok(brokenHits.length > 0);
assert.ok(quoteInSource("interventional", brokenHits[0].text));

const richClaims = verifyClaims(
  [
    {
      text: "Heart failure means the heart cannot pump well enough for the body's needs.",
      source_index: 1,
      quote: "Heart failure (HF) is a clinical syndrome of reduced cardiac output.",
      term: "Heart failure",
      plain: "The heart pump is too weak to meet the body's blood flow needs.",
      clinical: "Patients may have breathlessness and fluid retention when output is low.",
      exam: "HF is a syndrome of reduced cardiac output — not a single disease name only.",
    },
  ],
  hits,
);
const formatted = formatStudentAnswer(richClaims, hits, { simple: false, overview: false });
assert.ok(formatted.includes("## Quick answer"));
assert.ok(formatted.includes("## Explained simply"));
assert.ok(formatted.includes("## Supporting excerpts"));
assert.ok(formatted.includes("Heart failure"));

const parsed = parseStudentQuestion("[[STUDENT_SIMPLE_EXPLANATION]]\nWhat is HF?");
assert.equal(parsed.simple, true);
assert.ok(parsed.question.includes("What is HF"));

assert.equal(isDocumentOverviewQuestion("Give me a brief description of the report"), true);
const overviewHits = retrieveChunks("brief description of this pathology report", doc, { overview: true });
assert.equal(overviewHits.abstain, false);
assert.ok(overviewHits.hits.length >= 1);

const diabetesOnly = "[Page 1]\nOnly diabetes content here.";
const offTopic = await answerFromSharedDocument({
  question: "What is the quantum entanglement dose?",
  extractedText: diabetesOnly,
  openaiChat: async () => JSON.stringify({ claims: [] }),
});
assert.equal(offTopic, GROUNDED_DOCUMENT_ABSTAIN);

const badQuote = await answerFromSharedDocument({
  question: "What is diabetes?",
  extractedText: diabetesOnly,
  openaiChat: async () =>
    JSON.stringify({
      claims: [{ text: "Fake", source_index: 1, quote: "not in document at all" }],
    }),
});
assert.equal(badQuote, GROUNDED_DOCUMENT_ABSTAIN);

const longDoc = `${"[Page 1]\nAlpha section about bradycardia.\n\n".repeat(8)}[Page 9]\nBeta section about tachycardia.`;
const summarize = await answerFromSharedDocument({
  question: "Summarize this document",
  extractedText: longDoc,
  openaiChat: async () =>
    JSON.stringify({
      claims: [
        {
          text: "Bradycardia and tachycardia appear in different sections.",
          source_index: 1,
          quote: "Alpha section about bradycardia.",
        },
      ],
    }),
});
assert.ok(summarize.includes("Quick answer") || summarize.includes("bradycardia"));

console.log("documentGrounding.test.mjs: ok");