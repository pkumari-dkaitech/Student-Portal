import { buildVoiceContext, composerStyle, routerBrief } from "./contextBuilder.mjs";
import { routeVoiceTurn } from "./router.mjs";
import { createVoiceAgents, runAgentsParallel } from "./agents.mjs";
import { verifyAgentOutputs, validateWorkflowReply } from "./verifier.mjs";
import { composeChatScript, composeSpokenScript } from "./composer.mjs";
import { detectWorkflow, extractQuizTopic, parseQuizAnswer, publicQuizSession } from "./workflow.mjs";
import {
  classifyTurnIntent,
  enrichUtteranceWithRecentContext,
  isTeachOrExplainRequest,
  researchTopicsFromContext,
  shouldAnswerImmediately,
} from "./turnIntent.mjs";
import { DOCUMENT_UNAVAILABLE } from "../documentGrounding.mjs";
import { expandDocumentFollowUp, shouldAutoRouteLectureToDocument, shouldBindToUploadedDocuments } from "../studyMaterial.mjs";
import { topPublicCitations } from "../medicalSearch.mjs";
import {
  formatQuizFeedback,
  formatQuizIntro,
  formatQuestionBlock,
  generateQuizQuestions,
  gradeQuizAnswer,
  startQuizSession,
} from "./quizSession.mjs";

export function voiceOrchestratorEnabled() {
  const flag = (process.env.STUDENT_VOICE_ORCHESTRATOR ?? "true").trim().toLowerCase();
  return flag !== "0" && flag !== "false" && flag !== "no" && flag !== "off";
}

function legacyLearningState(store, userId) {
  if (!store.voice_learning) store.voice_learning = {};
  if (!store.voice_learning[userId]) store.voice_learning[userId] = { topics: {}, cards: [], active_quiz: null };
  return store.voice_learning[userId];
}

function updateMastery(learning, topic, correct) {
  const current = learning.topics[topic] || { attempts: 0, correct: 0, mastery: 0 };
  current.attempts += 1;
  if (correct) current.correct += 1;
  current.mastery = Math.round((current.correct / current.attempts) * 100);
  current.updated_at = new Date().toISOString();
  learning.topics[topic] = current;
  const intervalDays = correct ? Math.min(30, Math.max(2, (current.interval_days || 1) * 2)) : 1;
  current.interval_days = intervalDays;
  current.next_review_at = new Date(Date.now() + intervalDays * 86400000).toISOString();
}

function researchHistoryReply(ctx) {
  const topics = researchTopicsFromContext(ctx).slice(0, 3);
  if (!topics.length) {
    return "I can’t verify that from your saved research activity. If it was in another chat or was not saved, tell me the topic and I’ll continue without pretending I remember it.";
  }
  return `Your saved research topics: ${topics.join(", ")}. Say “quiz me on [topic]” or ask me to explain one directly.`;
}

function roadmapKickoffText(ctx, examHint = "") {
  const fromMemory = (ctx.memories || []).find((row) => row.kind === "goal" && /exam/i.test(row.subject))?.content?.value;
  const exam = examHint || fromMemory || "your exam";
  return (
    `Yes — I can build a ${exam} study roadmap with you. ` +
    `Share (1) exam date or months left, (2) daily study hours, and (3) two or three weak subjects. ` +
    `Then I’ll outline a week-by-week plan and we can quiz those weak areas.`
  );
}

async function startQuizForTopic(topic, { learning, user, store, chatJson, deps, workflowId = "quiz_start" }) {
  const questions = await generateQuizQuestions(topic, chatJson);
  if (!questions?.length) {
    return {
      text: "I could not build structured MCQs right now. Try a narrower topic.",
      citations: [],
      tools_used: ["orchestrator", "quiz"],
      workflow: workflowId,
      metrics: { claims_checked: 0, abstain: true },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  learning.active_quiz = startQuizSession(topic, questions);
  if (typeof deps.saveAvaLearning === "function") await deps.saveAvaLearning(user.user_id, learning);
  else deps.writeStore?.(store);
  return {
    text: `${formatQuizIntro(learning.active_quiz)}\n\n${formatQuestionBlock(learning.active_quiz, 0)}`,
    citations: [],
    quiz_session: publicQuizSession(learning.active_quiz),
    tools_used: ["orchestrator", "quiz", "intent"],
    workflow: workflowId,
    metrics: { claims_checked: questions.length, abstain: false },
    agents: [{ agent: "quiz", text: formatQuestionBlock(learning.active_quiz, 0) }],
    learning: { weak_topics: [] },
  };
}

async function handleQuizIntent(intent, ctx, utterance, { learning, user, store, chatJson, deps }) {
  let topic = intent.topic;
  if (intent.topic_source === "history" || (!topic && intent.intent === "quiz")) {
    const topics = researchTopicsFromContext(ctx);
    if (topics.length === 1) {
      topic = topics[0];
    } else if (topics.length > 1) {
      return {
        text: `I can quiz you on your recent research topics: ${topics.slice(0, 3).map((t, i) => `${i + 1}) ${t}`).join("; ")}. Reply with a number, a topic name, or say “mix” for a blended quiz.`,
        citations: [],
        tools_used: ["orchestrator", "quiz", "intent-clarify"],
        workflow: "quiz_start",
        metrics: { claims_checked: 0, abstain: false },
        agents: [],
        learning: { weak_topics: [] },
      };
    } else if (!topic) {
      topic = ctx.weak_topics?.[0] || ctx.gap_topics?.[0] || "general medicine";
    }
  }
  if (!topic) {
    topic = planTopicFromUtterance(utterance) || ctx.weak_topics?.[0] || "general medicine";
  }
  return startQuizForTopic(topic, { learning, user, store, chatJson, deps });
}

async function gradeActiveQuizAnswer(utterance, { learning, user, store, deps }) {
  if (learning.active_quiz?.phase !== "asking") return null;
  const session = learning.active_quiz;
  const question = session.questions?.[session.current_index || 0];
  const chosen = parseQuizAnswer(utterance, question);
  if (chosen == null) return null;
  const graded = gradeQuizAnswer(session, chosen);
  updateMastery(learning, session.topic, graded.feedback.correct);
  await deps.logQuizAnswer?.(session.topic, graded.feedback.correct);
  if (graded.done) {
    learning.active_quiz = null;
  } else {
    learning.active_quiz = graded.session;
  }
  if (typeof deps.saveAvaLearning === "function") await deps.saveAvaLearning(user.user_id, learning);
  else deps.writeStore?.(store);
  const text = graded.summary
    ? `${formatQuizFeedback(graded.feedback, null)}\n\n${graded.summary}`
    : formatQuizFeedback(graded.feedback, graded.session);
  return {
    text,
    citations: [],
    quiz_session: publicQuizSession(learning.active_quiz),
    tools_used: ["orchestrator", "quiz", "mastery"],
    workflow: "quiz_answer",
    metrics: { claims_checked: 1, abstain: false },
    agents: [{ agent: "quiz", text }],
    learning: {
      weak_topics: Object.entries(learning.topics)
        .sort((a, b) => a[1].mastery - b[1].mastery)
        .slice(0, 3)
        .map(([topic]) => topic),
    },
  };
}

/**
 * Orchestrator: Router -> parallel agents -> Verifier -> Composer
 * (matches the architecture diagram; voice gateway supplies text turns.)
 */
export async function handleOrchestratedTurn({
  utterance,
  user,
  store,
  language,
  activeFiles,
  conversationContext,
  chatJson,
  deps,
  channel = "voice",
}) {
  const learning = typeof deps.loadAvaLearning === "function"
    ? await deps.loadAvaLearning(user.user_id)
    : legacyLearningState(store, user.user_id);
  utterance = expandDocumentFollowUp(utterance, conversationContext?.studyMaterial);
  const gradedEarly = await gradeActiveQuizAnswer(utterance, { learning, user, store, deps });
  if (gradedEarly) return gradedEarly;

  const ctx = buildVoiceContext(store, user, utterance, {
    language,
    activeFiles,
    conversationContext,
    learningState: learning,
    channel,
  });
  const priorTopics = researchTopicsFromContext(ctx).slice(0, 3);
  const numbered = String(utterance || "").trim().match(/^([1-3])$/);
  if (numbered && priorTopics[Number(numbered[1]) - 1]) {
    return startQuizForTopic(priorTopics[Number(numbered[1]) - 1], { learning, user, store, chatJson, deps });
  }
  if (/^\s*mix\s*$/i.test(String(utterance || "")) && priorTopics.length) {
    return startQuizForTopic(priorTopics.join(" — "), { learning, user, store, chatJson, deps });
  }

  const preWorkflow = detectWorkflow(utterance, {
    activeQuiz: learning.active_quiz,
    recentTurns: conversationContext?.recent_turns || conversationContext?.recentTurns,
  });
  const profileQuestion = /\b(?:what are my interests|who am i|what is my profile|my profile)\b/i.test(utterance);
  const recentTurns = conversationContext?.recentTurns || conversationContext?.recent_turns || [];
  const tutorCtx = { ...ctx, active_quiz: learning.active_quiz };
  if (
    !profileQuestion
    && preWorkflow.id !== "research"
    && preWorkflow.id !== "drug"
    && preWorkflow.id !== "quiz_start"
    && !shouldAutoRouteLectureToDocument(utterance, activeFiles, recentTurns)
    && (shouldAnswerImmediately(utterance, tutorCtx) || preWorkflow.id === "explain")
  ) {
    const agentRegistry = createVoiceAgents(deps);
    const tutorUtterance = enrichUtteranceWithRecentContext(utterance, ctx.recent_turns);
    const text = await agentRegistry.tutor(tutorUtterance, ctx);
    return {
      text,
      citations: [],
      tools_used: ["orchestrator", "tutor", "explain"],
      workflow: "explain",
      metrics: { claims_checked: 0, abstain: false },
      agents: [{ agent: "tutor", text }],
      learning: { weak_topics: [] },
    };
  }

  const turnIntent = await classifyTurnIntent(utterance, {
    ...ctx,
    recent_turns: ctx.recent_turns,
    recent_research: ctx.recent_research,
    activities: ctx.activities,
    active_quiz: learning.active_quiz,
  }, chatJson);

  if (turnIntent.intent === "quiz_answer") {
    const graded = await gradeActiveQuizAnswer(utterance, { learning, user, store, deps });
    if (graded) return graded;
    return {
      text: "Pick A, B, C, or D for the current question, or say “cancel quiz” to switch tasks.",
      citations: [],
      quiz_session: publicQuizSession(learning.active_quiz),
      tools_used: ["orchestrator", "quiz"],
      workflow: "quiz_answer",
      metrics: { claims_checked: 0, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  if (turnIntent.intent === "quiz" && learning.active_quiz?.phase === "asking") {
    return {
      text: "You’re already in a quiz — pick A, B, C, or D for the current question, or say “cancel quiz”.",
      citations: [],
      quiz_session: publicQuizSession(learning.active_quiz),
      tools_used: ["orchestrator", "quiz"],
      workflow: "quiz_answer",
      metrics: { claims_checked: 0, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  if (turnIntent.intent === "quiz") {
    return handleQuizIntent(turnIntent, ctx, utterance, { learning, user, store, chatJson, deps });
  }
  if (turnIntent.intent === "profile_update" && turnIntent.topic) {
    const saved = typeof deps.saveExamGoal === "function" ? await deps.saveExamGoal(turnIntent.topic) : null;
    const exam = saved?.content?.value || turnIntent.topic;
    return {
      text: `Got it — you’re preparing for ${exam}. I saved that to your profile. Want a study roadmap, or say “quiz me on …”?`,
      citations: [],
      tools_used: ["orchestrator", "profile_update"],
      metrics: { claims_checked: 1, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  if (turnIntent.intent === "roadmap") {
    return {
      text: roadmapKickoffText(ctx, turnIntent.topic),
      citations: [],
      tools_used: ["orchestrator", "roadmap"],
      metrics: { claims_checked: 1, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  if (turnIntent.intent === "research" && turnIntent.topic_source === "history" && !isTeachOrExplainRequest(utterance)) {
    return {
      text: researchHistoryReply(ctx),
      citations: [],
      tools_used: ["orchestrator", "activity-history"],
      metrics: { claims_checked: 1, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  if (turnIntent.intent === "progress") {
    ctx.streak_days = deps.streakDays ?? 0;
    const agentRegistry = createVoiceAgents(deps);
    const plannerText = await agentRegistry.planner(utterance, ctx);
    return {
      text: plannerText,
      citations: [],
      tools_used: ["orchestrator", "progress"],
      metrics: { claims_checked: 1, abstain: false },
      agents: [{ agent: "planner", text: plannerText }],
      learning: { weak_topics: [] },
    };
  }
  if (/\b(?:what\s+(?:do\s+)?you\s+remember|what\s+u\s+remember|my\s+memories)\b/i.test(utterance) && /\b(?:about\s+me|memories?)\b/i.test(utterance)) {
    const rows = ctx.memories || [];
    const text = rows.length
      ? `Here’s what I remember:\n${rows.slice(0, 12).map((row) => `- ${row.subject}: ${row.content?.value || ""}`).join("\n")}`
      : "I don’t have any long-term memories saved about you yet. Say “My target exam is …” or use Settings to confirm long-term memory is on.";
  return {
      text,
      citations: [],
      tools_used: ["orchestrator", "memory-profile"],
      metrics: { claims_checked: rows.length, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  if (/\b(?:what are my interests|my interests|what do i study|what is my profile|who am i)\b/i.test(utterance)) {
    const interests = (user.interests || []).map((item) => String(item).trim()).filter(Boolean);
    const profile = /\b(?:what is my profile|who am i)\b/i.test(utterance)
      ? `You are ${user.full_name || "a student"}${user.course_year ? `, ${user.course_year}` : ""}${user.institution ? ` at ${user.institution}` : ""}. `
      : "";
    return {
      text: `${profile}${interests.length ? `Your saved academic interests are: ${interests.join(", ")}.` : "You have not saved any academic interests yet."}`,
      citations: [],
      tools_used: ["orchestrator", "student-profile"],
      metrics: { claims_checked: 1, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }
  const workflow = detectWorkflow(utterance, {
    activeQuiz: learning.active_quiz,
    recentTurns: conversationContext?.recent_turns || conversationContext?.recentTurns,
  });
  if (workflow.clearQuiz && learning.active_quiz) {
    learning.active_quiz = null;
    if (typeof deps.saveAvaLearning === "function") await deps.saveAvaLearning(user.user_id, learning);
    else deps.writeStore?.(store);
  }

  if (workflow.id === "quiz_answer" && learning.active_quiz?.phase === "asking") {
    const graded = await gradeActiveQuizAnswer(utterance, { learning, user, store, deps });
    if (graded) return graded;
    return {
      text: "Pick A, B, C, or D for the current question, or say “cancel quiz” to switch tasks.",
      citations: [],
      quiz_session: publicQuizSession(learning.active_quiz),
      tools_used: ["orchestrator", "quiz"],
      workflow: workflow.id,
      metrics: { claims_checked: 0, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }

  if (workflow.id === "quiz_start") {
    const topic =
      workflow.topic ||
      extractQuizTopic(utterance) ||
      ctx.gap_topics?.[0] ||
      ctx.weak_topics?.[0] ||
      planTopicFromUtterance(utterance) ||
      "general pathology";
    return startQuizForTopic(topic, { learning, user, store, chatJson, deps, workflowId: workflow.id });
  }
  if (workflow.id === "roadmap") {
    return {
      text: roadmapKickoffText(ctx),
      citations: [],
      tools_used: ["orchestrator", "roadmap"],
      workflow: workflow.id,
      metrics: { claims_checked: 1, abstain: false },
      agents: [],
      learning: { weak_topics: [] },
    };
  }

  const plan = await routeVoiceTurn(utterance, routerBrief(ctx), chatJson);
  if (workflow.exclusive && workflow.agents?.length) {
    plan.agents = workflow.agents;
    plan.intent = workflow.id;
  }
  ctx.streak_days = deps.streakDays ?? 0;

  const agentRegistry = createVoiceAgents(deps);
  let outputs = await runAgentsParallel(plan, ctx, plan.agents, agentRegistry);
  let documentOutput = outputs.find((row) => row.agent === "document");
  const docBoundTurn =
    shouldBindToUploadedDocuments(utterance, ctx.activeFiles, ctx.recent_turns || recentTurns) &&
    plan.agents.includes("document");
  if (docBoundTurn) {
    if (documentOutput?.text) {
      outputs = outputs.filter((row) => row.agent === "document");
      documentOutput = outputs[0];
    } else {
      return {
        text: DOCUMENT_UNAVAILABLE,
        citations: [],
        tools_used: ["orchestrator", "document"],
        metrics: { claims_checked: 0, abstain: true },
        agents: [],
        learning: { weak_topics: [] },
      };
    }
  }
  const mcpOutputs = outputs.filter((row) => row.mcpUsed);

  let evidenceCitations = [];
  const outputCitations = outputs.flatMap((row) => row.citations || []);
  if (!outputCitations.length && !documentOutput && plan.agents.some((name) => name === "tutor" || name === "drug")) {
    try {
      const evidence = await deps.buildResearchBrief(plan.topic || plan.resolved_utterance, "synthesis");
      evidenceCitations = topPublicCitations(evidence?.brief?.sources);
    } catch {
      // The verifier still returns the answer; citations stay empty when retrieval fails.
    }
  }

  const citations = outputCitations.length
    ? topPublicCitations(outputCitations)
    : documentOutput
    ? [
        {
          title:
            documentOutput.materialTitle ||
            ctx.activeFiles?.[0] ||
            ctx.documents?.[0]?.title ||
            "Uploaded study material",
          url: null,
        },
      ]
    : evidenceCitations;
  outputs = outputs.map((row) => ({
    ...row,
    text: row.text
      .replace(/\n\nSources:\n[\s\S]*$/i, "")
      .replace(/\n\[\d+\]\s+[^\n]+:\s+https?:\/\/\S+/g, "")
      .trim(),
  }));

  const { verified, metrics } = verifyAgentOutputs(outputs, plan);
  const validated = validateWorkflowReply(workflow.id || plan.intent, verified, citations);
  const style = composerStyle(ctx);
  const composed =
    channel === "chat" ? composeChatScript(validated, style) : composeSpokenScript(validated, style);

  return {
    text: composed,
    citations,
    workflow: workflow.id !== "general" ? workflow.id : plan.intent,
    quiz_session: publicQuizSession(learning.active_quiz),
    tools_used: [
      "orchestrator",
      "router",
      ...validated.map((v) => v.agent),
      ...(mcpOutputs.length ? ["mcp"] : []),
      ...(mcpOutputs.some((row) => row.agent === "research") ? ["pubmed"] : []),
      ...(mcpOutputs.some((row) => row.agent === "drug") ? ["openfda", "rxnorm"] : []),
      "composer",
      "verifier",
    ],
    plan,
    metrics,
    agents: validated,
    learning: { weak_topics: Object.entries(learning.topics).sort((a, b) => a[1].mastery - b[1].mastery).slice(0, 3).map(([topic]) => topic) },
  };
}

function planTopicFromUtterance(utterance) {
  return String(utterance || "")
    .replace(/\b(generate|create|quiz|mcq|test|based on|about|please)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}
