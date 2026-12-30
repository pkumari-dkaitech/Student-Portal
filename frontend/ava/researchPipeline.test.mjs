import assert from "node:assert/strict";
import {
  isHealthcareLearningQuery,
  primaryHealthcareDomain,
  scoreHealthcareDomains,
} from "./domainClassification.mjs";
import { resolveContextualUtterance, enrichUtteranceWithRecentContext } from "./conversationContext.mjs";
import {
  classifyResearchInteraction,
  InteractionMode,
  shouldInvokeResearchTools,
} from "./researchRouting.mjs";
import { rankPubMedSources } from "./pubmedRanking.mjs";
import { formatPaperBlock } from "./researchPresentation.mjs";
import { normalizeResearchQuery, resolveResearchQuery } from "../medicalSearch.mjs";

assert.ok(isHealthcareLearningQuery("cognitive behavioral therapy for anxiety"));
assert.ok(isHealthcareLearningQuery("neuroscience of memory consolidation"));
assert.ok(isHealthcareLearningQuery("population vaccination coverage inequity"));
assert.ok(!isHealthcareLearningQuery("best pizza topping"));

const psych = primaryHealthcareDomain("randomized trial of CBT for depression");
assert.equal(psych?.key, "psychology_behavioral");

const neuro = scoreHealthcareDomains("hippocampal synaptic plasticity in mice");
assert.ok(neuro.neuroscience >= 0.2);

const discovery = classifyResearchInteraction("fetch recent pubmed papers on mindfulness interventions", {});
assert.equal(discovery.mode, InteractionMode.RESEARCH_DISCOVERY);
assert.ok(shouldInvokeResearchTools(discovery));

const capability = classifyResearchInteraction("what can you do with research?", {});
assert.equal(capability.mode, InteractionMode.CAPABILITY_QUESTION);
assert.ok(!shouldInvokeResearchTools(capability));

const teach = classifyResearchInteraction("explain what is cardiology", {});
assert.equal(teach.mode, InteractionMode.GENERAL_QUESTION);
assert.ok(!shouldInvokeResearchTools(teach));

const turns = [
  { role: "user", content: "Tell me about depression treatments" },
  { role: "assistant", content: "SSRIs and CBT are common options." },
];
const follow = resolveContextualUtterance("any recent papers on that?", turns);
assert.match(follow, /depression|continuing/i);

const enriched = enrichUtteranceWithRecentContext("yes mechanism", [
  { role: "assistant", content: "Heart failure reduces cardiac output." },
]);
assert.match(enriched, /Continue from your previous reply/i);

const ranked = rankPubMedSources(
  [
    {
      title: "A systematic review of CBT for anxiety",
      content: "Randomized trials show benefit.",
      published: "2024 Jan",
      url: "https://pubmed.ncbi.nlm.nih.gov/1/",
    },
    {
      title: "Unrelated dermatology case report",
      content: "Skin rash.",
      published: "2010",
      url: "https://pubmed.ncbi.nlm.nih.gov/2/",
    },
  ],
  "cognitive behavioral therapy anxiety",
);
assert.match(ranked[0].title, /systematic review/i);

const block = formatPaperBlock(
  {
    title: "CBT for anxiety disorders",
    authors: "Smith J",
    published: "2023",
    content: "Abstract: CBT reduced symptom scores versus waitlist.",
    url: "https://pubmed.ncbi.nlm.nih.gov/999/",
  },
  1,
  "anxiety CBT",
);
assert.match(block, /Smith J/);
assert.match(block, /2023/);
assert.match(block, /pubmed\.ncbi\.nlm\.nih\.gov\/999/);
assert.match(block, /Key findings:/);

assert.equal(normalizeResearchQuery("reserch pprs on gynacology"), "gynecology");

const resolved = resolveResearchQuery("find papers from pubmed", {
  recent_turns: [{ role: "user", content: "I'm studying public health nutrition policy" }],
});
assert.ok(resolved.length > 4);

console.log("research pipeline tests passed");