/**
 * Rule-based workflow detection for the latest user turn.
 * Explicit new requests override an in-progress voice/chat quiz.
 */

import { shouldUseResearchWorkflow } from "../ava/researchRouting.mjs";

const RESEARCH_RE =
  /\b(research\s+papers?|reserch|real-?world\s+research|search\s+(?:for\s+)?(?:papers?|literature|pprs)|fetch\s+(?:research\s+)?papers?|pub\s*med|pomed|from\s+pubmed|evidence(?:-based)?|literature\s+search|journal\s+articles?|citations?|clinical\s+trials?|systematic\s+reviews?|meta-?analys(?:is|es)|pmid)\b/i;
const QUIZ_START_RE =
  /\b(generate\s+(?:a\s+)?quiz|create\s+(?:a\s+)?quiz|quiz\s+me|test\s+me|mcqs?|multiple\s+choice|quiz\s+on\s+what)\b/i;
const CASE_RE =
  /\b(clinical\s+case|case\s+stud(?:y|ies)|patient\s+presents|vignette|simulate\s+(?:a\s+)?case)\b/i;
const EXPLAIN_RE =
  /\b(explain|what\s+is|what\s+are|describe|teach\s+me|help\s+me\s+understand|how\s+does|can\s+explain)\b/i;
const STUDY_TOPIC_RE = /\b(i\s+want\s+to\s+)?study\b/i;
const DRUG_RE =
  /\b(drug|dose|dosing|interaction|pharmacology|mechanism\s+of\s+action)\b|\b\w+(?:mab|nib|olol|pril|sartan|statin|mycin|cillin)\b/i;
const PLANNER_RE = /\b(study\s+plan|calendar|streak|schedule|remind|planner|dashboard)\b/i;
const ROADMAP_RE = /\b(road\s*map|roadmap|prep\s+plan|study\s+roadmap)\b/i;
const REVISION_RE = /\b(revis\w*|flashcards?|spaced\s+repetition|due\s+cards?)\b/i;
const QUIZ_STOP_RE = /\b(stop|cancel|skip|end)\s+(?:the\s+)?quiz\b/i;
const QUIZ_ANSWER_RE = /^(?:answer[:\s]*)?([A-D])(?:[).:\s]|$)/i;

export const WORKFLOW_AGENTS = {
  research: ["research"],
  quiz_start: ["quiz"],
  quiz_answer: ["quiz"],
  explain: ["tutor"],
  case: ["case"],
  drug: ["drug"],
  planner: ["planner"],
  revision: ["revision"],
  document: ["document"],
};

export function extractQuizTopic(utterance) {
  return (
    utterance.match(/\b(?:quiz|test)\s+me\s+(?:on|about)\s+(.+?)[.?!]?$/i)?.[1]?.trim()
    || utterance.match(/\b(?:generate|create)\s+(?:a\s+)?quiz\s+(?:based\s+on|on|about)\s+(.+?)[.?!]?$/i)?.[1]?.trim()
    || utterance.match(/\b(?:quiz|mcqs?)\s+(?:on|about|for)\s+(.+?)[.?!]?$/i)?.[1]?.trim()
    || null
  );
}

/** @param {string} utterance @param {{ activeQuiz?: object|null, recentTurns?: Array }} state */
export function detectWorkflow(utterance, state = {}) {
  const text = String(utterance || "").trim();
  const lower = text.toLowerCase();
  const activeQuiz = state.activeQuiz && state.activeQuiz.phase === "asking";

  if (QUIZ_STOP_RE.test(lower)) {
    return { id: "idle", agents: ["tutor"], clearQuiz: true, exclusive: true };
  }

  if (RESEARCH_RE.test(lower) || shouldUseResearchWorkflow(text, { recent_turns: state.recentTurns })) {
    return { id: "research", agents: WORKFLOW_AGENTS.research, clearQuiz: true, exclusive: true };
  }
  if (QUIZ_START_RE.test(lower)) {
    return {
      id: "quiz_start",
      agents: WORKFLOW_AGENTS.quiz_start,
      topic: extractQuizTopic(text) || null,
      clearQuiz: true,
      exclusive: true,
    };
  }
  if (CASE_RE.test(lower) && !RESEARCH_RE.test(lower)) {
    return { id: "case", agents: WORKFLOW_AGENTS.case, clearQuiz: true, exclusive: true };
  }
  if ((EXPLAIN_RE.test(lower) || STUDY_TOPIC_RE.test(lower)) && !/\bmy\s+interests\b/.test(lower) && !RESEARCH_RE.test(lower) && !QUIZ_START_RE.test(lower)) {
    return { id: "explain", agents: WORKFLOW_AGENTS.explain, clearQuiz: true, exclusive: true };
  }
  if (DRUG_RE.test(lower) && !RESEARCH_RE.test(lower)) {
    return { id: "drug", agents: WORKFLOW_AGENTS.drug, clearQuiz: true, exclusive: true };
  }
  if (ROADMAP_RE.test(lower)) {
    return { id: "roadmap", agents: ["tutor"], clearQuiz: !!activeQuiz, exclusive: true };
  }
  if (PLANNER_RE.test(lower) && !ROADMAP_RE.test(lower) && !/\broad\s*map\b/i.test(lower)) {
    return { id: "planner", agents: WORKFLOW_AGENTS.planner, clearQuiz: !!activeQuiz, exclusive: true };
  }
  if (REVISION_RE.test(lower)) {
    return { id: "revision", agents: WORKFLOW_AGENTS.revision, clearQuiz: !!activeQuiz, exclusive: true };
  }

  if (activeQuiz) {
    if (QUIZ_ANSWER_RE.test(text) || isLikelyQuizAnswer(text, state.activeQuiz)) {
      return { id: "quiz_answer", agents: WORKFLOW_AGENTS.quiz_answer, clearQuiz: false, exclusive: true };
    }
    // Any other explicit-style sentence while quizzing → cancel quiz and re-detect would need recurse; treat long questions as new explain
    if (EXPLAIN_RE.test(lower) || text.length > 80) {
      return { id: "explain", agents: WORKFLOW_AGENTS.explain, clearQuiz: true, exclusive: true };
    }
  }

  return { id: "general", agents: null, clearQuiz: false, exclusive: false };
}

function isLikelyQuizAnswer(text, activeQuiz) {
  if (!activeQuiz?.questions?.length) return false;
  const q = activeQuiz.questions[activeQuiz.current_index || 0];
  if (!q?.options?.length) return false;
  const normalized = text.trim().toLowerCase();
  if (normalized.length > 120) return false;
  const letter = normalized.match(/^([a-d])\b/)?.[1];
  if (letter) return true;
  return q.options.some((opt) => normalized === String(opt).trim().toLowerCase());
}

export function parseQuizAnswer(utterance, question) {
  const text = String(utterance || "").trim();
  const letter = text.match(QUIZ_ANSWER_RE)?.[1]?.toUpperCase();
  if (letter) {
    const index = letter.charCodeAt(0) - 65;
    if (index >= 0 && index < (question?.options?.length || 0)) return index;
  }
  const lower = text.toLowerCase();
  const idx = (question?.options || []).findIndex((opt) => lower === String(opt).trim().toLowerCase());
  return idx >= 0 ? idx : null;
}

export function publicQuizSession(activeQuiz) {
  if (!activeQuiz || activeQuiz.phase !== "asking") return null;
  const index = Number(activeQuiz.current_index) || 0;
  const question = activeQuiz.questions?.[index];
  if (!question) return null;
  return {
    topic: activeQuiz.topic || "Quiz",
    question_index: index,
    total: activeQuiz.questions.length,
    score: Number(activeQuiz.score) || 0,
    stem: question.stem,
    options: question.options,
  };
}