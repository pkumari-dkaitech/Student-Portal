/**
 * Classify how AVA should handle a turn before invoking research tools.
 */

import { isHealthcareLearningQuery, primaryHealthcareDomain } from "./domainClassification.mjs";
import { lastSubstantiveUserTopic, resolveContextualUtterance } from "./conversationContext.mjs";

export const InteractionMode = {
  RESEARCH_DISCOVERY: "research_discovery",
  LITERATURE_SYNTHESIS: "literature_synthesis",
  RESEARCH_HISTORY: "research_history",
  FOLLOW_UP: "follow_up",
  CAPABILITY_QUESTION: "capability_question",
  GENERAL_QUESTION: "general_question",
};

const RESEARCH_TOOL_RE =
  /\b(research\s+papers?|reserch|search\s+(?:for\s+)?(?:papers?|literature)|fetch\s+(?:research\s+)?papers?|pub\s*med|pomed|from\s+pubmed|evidence(?:-based)?|literature\s+search|journal\s+articles?|systematic\s+reviews?|meta-?analys(?:is|es)|clinical\s+trials?|pmid|recent\s+(?:papers?|studies)|latest\s+(?:papers?|studies|research))\b/i;

const SYNTHESIS_RE =
  /\b(synthesi[sz]e|literature\s+review|compare\s+(?:the\s+)?stud(?:y|ies)|evidence\s+gap|consensus|controvers|state\s+of\s+the\s+art|narrative\s+review)\b/i;

const HISTORY_RE =
  /\b(what\s+did\s+i\s+research|my\s+(?:saved\s+)?research|research\s+i\s+did|research\s+activity|revisit\s+(?:my\s+)?research|previously\s+researched|pehle|maine|kri\s+thi)\b/i;

const CAPABILITY_RE =
  /\b(what can you do|what do you do|your capabilities|can you search pubmed|do you have access|how do you research)\b/i;

const TEACH_RE =
  /\b(explain|what\s+is|what\s+are|how\s+does|teach\s+me|help\s+me\s+understand|describe)\b/i;

function isFollowUp(utterance, recentTurns) {
  const u = String(utterance || "").trim();
  if (u.length > 120) return false;
  const prior = lastSubstantiveUserTopic(recentTurns);
  if (!prior) return false;
  return (
    /\b(that|those|it|this|more|deeper|continue|yes|mechanism|second|first)\b/i.test(u)
    || (u.length < 72 && !RESEARCH_TOOL_RE.test(u) && !TEACH_RE.test(u))
  );
}

function priorTurnWasResearch(recentTurns) {
  const turns = recentTurns || [];
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const role = turns[i]?.role;
    const content = String(turns[i]?.content || "");
    if (role === "assistant" || role === "ava") {
      return /\b(pubmed|retrieved source|research brief|paper)\b/i.test(content);
    }
    if (role === "user") break;
  }
  return false;
}

/**
 * @param {string} utterance
 * @param {{ recent_turns?: Array, recentTurns?: Array }} ctx
 */
export function classifyResearchInteraction(utterance, ctx = {}) {
  const recentTurns = ctx.recent_turns || ctx.recentTurns || [];
  const raw = String(utterance || "").trim();
  const resolved = resolveContextualUtterance(raw, recentTurns);

  if (CAPABILITY_RE.test(raw)) {
    return {
      mode: InteractionMode.CAPABILITY_QUESTION,
      resolved_utterance: raw,
      invoke_research_tools: false,
      invoke_synthesis: false,
      topic: "",
    };
  }

  if (HISTORY_RE.test(raw) && !TEACH_RE.test(raw)) {
    return {
      mode: InteractionMode.RESEARCH_HISTORY,
      resolved_utterance: raw,
      invoke_research_tools: false,
      invoke_synthesis: false,
      topic: "",
    };
  }

  if (SYNTHESIS_RE.test(raw) || (SYNTHESIS_RE.test(resolved) && isHealthcareLearningQuery(resolved, raw))) {
    return {
      mode: InteractionMode.LITERATURE_SYNTHESIS,
      resolved_utterance: resolved,
      invoke_research_tools: true,
      invoke_synthesis: true,
      topic: resolved,
    };
  }

  if (RESEARCH_TOOL_RE.test(raw) || RESEARCH_TOOL_RE.test(resolved)) {
    return {
      mode: InteractionMode.RESEARCH_DISCOVERY,
      resolved_utterance: resolved,
      invoke_research_tools: true,
      invoke_synthesis: true,
      topic: resolved,
    };
  }

  if (isFollowUp(raw, recentTurns) && priorTurnWasResearch(recentTurns)) {
    return {
      mode: InteractionMode.FOLLOW_UP,
      resolved_utterance: resolved,
      invoke_research_tools: true,
      invoke_synthesis: true,
      topic: resolved,
    };
  }

  if (isFollowUp(raw, recentTurns)) {
    return {
      mode: InteractionMode.FOLLOW_UP,
      resolved_utterance: resolved,
      invoke_research_tools: false,
      invoke_synthesis: false,
      topic: lastSubstantiveUserTopic(recentTurns),
    };
  }

  const inScope = isHealthcareLearningQuery(resolved, raw);
  const domain = primaryHealthcareDomain(`${resolved} ${raw}`);

  return {
    mode: inScope && TEACH_RE.test(raw) ? InteractionMode.GENERAL_QUESTION : InteractionMode.GENERAL_QUESTION,
    resolved_utterance: resolved,
    invoke_research_tools: false,
    invoke_synthesis: false,
    topic: domain ? domain.label : "",
  };
}

export function shouldInvokeResearchTools(classification) {
  return Boolean(classification?.invoke_research_tools);
}

export function shouldUseResearchWorkflow(utterance, ctx = {}) {
  const row = classifyResearchInteraction(utterance, ctx);
  return shouldInvokeResearchTools(row);
}