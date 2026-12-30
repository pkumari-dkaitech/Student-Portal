/**
 * Structured turn intent: rules first, optional LLM with recent chat context.
 */
import { enrichUtteranceWithRecentContext } from "../ava/conversationContext.mjs";
import { classifyResearchInteraction, InteractionMode } from "../ava/researchRouting.mjs";

export { enrichUtteranceWithRecentContext };

const INTENTS = new Set(["quiz", "roadmap", "profile_update", "progress", "research", "clarify", "general"]);

export function researchTopicsFromContext(ctx = {}) {
  const activityTopics = (ctx.activities || [])
    .filter((row) => row.source === "medical_research" && row.topic_text)
    .map((row) => String(row.topic_text).trim());
  return [...new Set([...activityTopics, ...(ctx.recent_research || [])].filter(Boolean))];
}

export function recentTurnLines(recentTurns = [], limit = 6) {
  return (recentTurns || []).slice(-limit).map((row) => `${row.role}: ${String(row.content || "").slice(0, 280)}`);
}

const ROUTING_SKIP_LLM = new Set(["quiz", "quiz_answer", "roadmap", "profile_update", "progress"]);

/** Obvious study questions — answer immediately; do not ask what they mean. */
export function isStraightforwardStudyQuestion(text, ctx = {}) {
  const u = String(text || "").trim();
  if (!u || u.length < 2) return false;
  if (isResearchHistoryRecall(u)) return false;
  if (ctx.active_quiz?.phase === "asking") return false;
  if (/\b(quiz|mcqs?|test\s+me|pub\s*med|research\s+papers?|roadmap|what\s+did\s+i\s+research|my\s+memories)\b/i.test(u)) {
    return false;
  }
  if (isTeachOrExplainRequest(u)) return true;
  if (/\b(why|how|when|which|what|who)\b/i.test(u) && u.length >= 12) return true;
  if (/\b(cause|symptom|sign|treat|diagnos|prognosis|pathophys|mechanism|side\s+effect|contraindic|differential|investigation|management)\w*/i.test(u)) {
    return true;
  }
  if (/\b(difference\s+between|compare|versus|vs\.?)\b/i.test(u)) return true;
  if (/\b(yes|yeah|sure|okay|ok|please)\b/i.test(u) && /\b(deeper|more|mechanism|management|diagnos|exam|that|those|option)\b/i.test(u)) {
    return true;
  }
  if (/\b(go\s+deeper|tell\s+me\s+more|more\s+detail|expand\s+on|continue)\b/i.test(u)) return true;
  if (u.length <= 56 && /\b(mechanism|pathophys|diagnos|management|exam|ecg|pearls?|pharma)\b/i.test(u)) return true;
  return false;
}

export function shouldAnswerImmediately(utterance, ctx = {}) {
  if (isStraightforwardStudyQuestion(utterance, ctx)) return true;
  const ruled = ruleClassifyTurnIntent(utterance, ctx);
  return ruled.intent === "general" && ruled.confidence >= 0.9;
}

/** Direct teaching questions must reach the tutor, not clarify / research-history shortcuts. */
export function isTeachOrExplainRequest(text) {
  const u = String(text || "").trim();
  if (!u) return false;
  if (/\b(what\s+are\s+my|my\s+interests|who\s+am\s+i|my\s+profile|what\s+exam|what\s+do\s+you\s+remember|my\s+memories)\b/i.test(u)) {
    return false;
  }
  return (
    /\b(explain|what\s+is|what\s+are|how\s+does|how\s+do|teach\s+me|help\s+me\s+understand|tell\s+me\s+about|describe)\b/i.test(u)
    || /\b(i\s+want\s+to\s+)?study\b/i.test(u)
    || /\b(i\s+want\s+to\s+(?:learn|study)|want\s+to\s+learn|learn\s+(?:about|how)\s+)/i.test(u)
    || /\b(can|could)\s+you\s+explain\b/i.test(u)
    || /\bcan\s+explain\b/i.test(u)
    || (/\b(heart\s+failure|ecg|ekg|diabetes|cardiology|pathology|anatomy)\b/i.test(u)
      && /\b(explain|what\s+is|learn|study|tell\s+me|aspects?)\b/i.test(u))
    || /\baspects?\s+of\b/i.test(u)
    || (/\b(answer|explain)\b/i.test(u) && /\b(don't|do not)\s+know\s+any\s+research\b/i.test(u))
  );
}

function isResearchHistoryRecall(text) {
  const u = String(text || "").trim();
  if (isTeachOrExplainRequest(u)) return false;
  if (/\b(don't|do not)\s+know\s+any\s+research\b/i.test(u)) return false;
  const historyRef = /\b(previously|earlier|before|last\s+time|what\s+i\s+searched|pehle|pahle|maine|kri\s+thi|kiya\s+tha)\b/i.test(u);
  if (/\b(what\s+did\s+i\s+research|my\s+(?:saved\s+)?research|research\s+i\s+did|research\s+activity|revisit\s+(?:my\s+)?research)\b/i.test(u)) {
    return true;
  }
  return historyRef && /\b(research(?:ed|ing)?|pubmed|papers?|literature)\b/i.test(u);
}

export function ruleClassifyTurnIntent(utterance, ctx = {}) {
  const text = String(utterance || "").trim();
  if (isTeachOrExplainRequest(text)) {
    return { intent: "general", topic_source: "none", topic: "", confidence: 0.95, clarify_question: "" };
  }
  if (ctx.active_quiz?.phase === "asking" && /^[A-D]$/i.test(text)) {
    return { intent: "quiz_answer", topic_source: "explicit", topic: text.toUpperCase(), confidence: 1, clarify_question: "" };
  }
  const lower = text.toLowerCase();
  const topics = researchTopicsFromContext(ctx);
  const wantsQuiz = /\b(quiz|mcqs?|test\s+me|multiple\s+choice)\b/i.test(text);
  const historyRef = /\b(previously|earlier|before|last\s+time|what\s+i\s+searched|searched|researched|looked\s+up|pehle|pahle|maine|kri\s+thi|kiya\s+tha)\b/i.test(text);

  if (wantsQuiz && (historyRef || (!extractQuizTopic(text) && topics.length))) {
    return {
      intent: "quiz",
      topic_source: "history",
      topic: extractQuizTopic(text) || "",
      confidence: 0.92,
      clarify_question: "",
    };
  }
  if (wantsQuiz) {
    const topic = extractQuizTopic(text) || "";
    return {
      intent: "quiz",
      topic_source: topic ? "explicit" : "none",
      topic,
      confidence: topic ? 0.88 : 0.75,
      clarify_question: "",
    };
  }

  if (/\b(road\s*map|roadmap|prep\s+plan|study\s+roadmap|plan\s+(?:a\s+)?roadmap|build\s+(?:my\s+)?(?:prep|study)\s+plan)\b/i.test(text)
    || /\bshould\s+you\s+plan\b/i.test(text)) {
    return { intent: "roadmap", topic_source: "none", topic: "", confidence: 0.9, clarify_question: "" };
  }

  if (profileExamFromUtterance(text)) {
    return {
      intent: "profile_update",
      topic_source: "explicit",
      topic: profileExamFromUtterance(text),
      confidence: 0.9,
      clarify_question: "",
    };
  }

  if (/\b(streak|dashboard|saved\s+notes|flashcards?)\b/i.test(text) && /\b(how\s+am\s+i|my\s+progress|stats?)\b/i.test(text)) {
    return { intent: "progress", topic_source: "none", topic: "", confidence: 0.85, clarify_question: "" };
  }

  if (isResearchHistoryRecall(text)) {
    return { intent: "research", topic_source: "history", topic: "", confidence: 0.8, clarify_question: "" };
  }

  const interaction = classifyResearchInteraction(text, { recent_turns: ctx.recent_turns || ctx.recentTurns });
  if (interaction.mode === InteractionMode.CAPABILITY_QUESTION) {
    return { intent: "general", topic_source: "none", topic: "", confidence: 0.92, clarify_question: "" };
  }
  if (interaction.invoke_research_tools && !isTeachOrExplainRequest(text)) {
    return {
      intent: "research",
      topic_source: "explicit",
      topic: String(interaction.topic || "").slice(0, 120),
      confidence: 0.86,
      clarify_question: "",
      interaction_mode: interaction.mode,
    };
  }

  return { intent: "general", topic_source: "none", topic: "", confidence: 0.4, clarify_question: "" };
}

function llmIntentRoutingEnabled() {
  const flag = String(process.env.STUDENT_AVA_INTENT_LLM ?? "1").trim().toLowerCase();
  return flag !== "0" && flag !== "false" && flag !== "no" && flag !== "off";
}

export async function classifyTurnIntent(utterance, ctx = {}, chatJson = null) {
  if (isTeachOrExplainRequest(utterance) || isStraightforwardStudyQuestion(utterance, ctx)) {
    return { intent: "general", topic_source: "none", topic: "", confidence: 0.95, clarify_question: "" };
  }
  const ruled = ruleClassifyTurnIntent(utterance, ctx);
  if (!llmIntentRoutingEnabled() || !chatJson || ruled.intent === "quiz_answer") {
    return ruled;
  }
  if (/^[A-D]$/i.test(String(utterance || "").trim())) return ruled;
  if (ROUTING_SKIP_LLM.has(ruled.intent) && ruled.confidence >= 0.85) return ruled;

  const system =
    "You route a medical student's latest message. Use recent_turns to infer follow-ups (e.g. " +
    '"yes mechanism", "tell me more", "that one") without asking them to repeat the topic. ' +
    "Return JSON only: " +
    '{"intent":"quiz|roadmap|profile_update|progress|research|general","topic_source":"explicit|history|none","topic":"","confidence":0.0}. ' +
    "Never use clarify and never suggest asking the student what they mean — if ambiguous, intent general (tutor answers). " +
    "Straightforward medical questions -> general with confidence >= 0.85. " +
    "Teaching, symptoms, mechanisms, differentials -> general. " +
    "Quiz without a topic -> quiz, topic_source none. " +
    "research intent only for PubMed/paper/evidence requests or clear research-history recall, not normal study Q&A.";

  try {
    const raw = await chatJson({
      system,
      userContent: JSON.stringify({
        recent_turns: recentTurnLines(ctx.recent_turns || ctx.recentTurns),
        research_topics: researchTopicsFromContext(ctx),
        active_quiz: ctx.active_quiz?.phase === "asking" ? { topic: ctx.active_quiz.topic, index: ctx.active_quiz.current_index } : null,
        utterance,
      }),
      temperature: 0.15,
    });
    const parsed = JSON.parse(String(raw || "{}").replace(/^```json\s*|\s*```$/g, ""));
    let intent = INTENTS.has(parsed.intent) && parsed.intent !== "clarify" ? parsed.intent : ruled.intent;
    if (intent === "research" && parsed.topic_source === "history" && !isResearchHistoryRecall(utterance)) {
      intent = "general";
    }
    if (intent === "clarify" || (intent === "general" && Number(parsed.confidence) < 0.35)) {
      intent = "general";
    }
    return {
      intent,
      topic_source: ["explicit", "history", "none"].includes(parsed.topic_source) ? parsed.topic_source : ruled.topic_source,
      topic: String(parsed.topic || "").trim().slice(0, 120),
      confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || ruled.confidence)),
      clarify_question: "",
    };
  } catch {
    return ruled;
  }
}

function extractQuizTopic(utterance) {
  return (
    utterance.match(/\b(?:quiz|test)\s+me\s+(?:on|about)\s+(.+?)[.?!]?$/i)?.[1]?.trim()
    || utterance.match(/\b(?:generate|create)\s+(?:a\s+)?quiz\s+(?:based\s+on|on|about)\s+(.+?)[.?!]?$/i)?.[1]?.trim()
    || utterance.match(/\b(?:quiz|mcqs?)\s+(?:on|about|for)\s+(.+?)[.?!]?$/i)?.[1]?.trim()
    || null
  );
}

export function profileExamFromUtterance(text) {
  const student = String(text || "").match(/\bi(?:'m| am)\s+(?:a\s+)?(.+?)\s+student\b/i);
  if (student) {
    const phrase = student[1].trim();
    if (/\bneet\b/i.test(phrase)) return "NEET-PG";
    if (/\busmle\b/i.test(phrase)) return phrase.match(/\bstep\s*[12]\b/i)?.[0]?.toUpperCase() || "USMLE";
    if (phrase.length >= 2 && phrase.length <= 80) return phrase;
  }
  const exam = String(text || "").match(/\bmy (?:target )?exams? (?:is|are)\s+([^.!?]{2,80})/i);
  if (exam) return exam[1].trim();
  return "";
}