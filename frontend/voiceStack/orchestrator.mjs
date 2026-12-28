import { buildVoiceContext, composerStyle, routerBrief } from "./contextBuilder.mjs";
import { routeVoiceTurn } from "./router.mjs";
import { createVoiceAgents, runAgentsParallel } from "./agents.mjs";
import { verifyAgentOutputs } from "./verifier.mjs";
import { composeSpokenScript } from "./composer.mjs";

export function voiceOrchestratorEnabled() {
  const flag = (process.env.STUDENT_VOICE_ORCHESTRATOR ?? "true").trim().toLowerCase();
  return flag !== "0" && flag !== "false" && flag !== "no" && flag !== "off";
}

function legacyLearningState(store, userId) {
  if (!store.voice_learning) store.voice_learning = {};
  if (!store.voice_learning[userId]) store.voice_learning[userId] = { topics: {}, cards: [], active_quiz: null };
  return store.voice_learning[userId];
}

function parseEvaluation(text) {
  const match = String(text || "").match(/\{[\s\S]*\}/);
  try {
    const row = JSON.parse(match?.[0] || "{}");
    return { correct: Boolean(row.correct), feedback: String(row.feedback || "").trim() };
  } catch {
    return { correct: false, feedback: "Let’s review that concept once more." };
  }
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

function isResearchHistoryRecall(utterance) {
  const text = String(utterance || "");
  const mentionsResearch = /\b(research(?:ed)?|search(?:ed)?|looked up|papers?|literature|study|studied)\b/i.test(text);
  const refersToPast = /\b(previously|earlier|before|last time|in the past|pehle|pahle|maine|ki thi|kiya tha|dekha tha)\b/i.test(text);
  return mentionsResearch && refersToPast;
}

function researchHistoryReply(ctx) {
  const activityTopics = (ctx.activities || [])
    .filter((row) => row.source === "medical_research" && row.topic_text)
    .map((row) => String(row.topic_text).trim());
  const topics = [...new Set([...activityTopics, ...(ctx.recent_research || [])].filter(Boolean))].slice(0, 3);
  if (!topics.length) {
    return "I can’t verify that from your saved research activity. If it was in another chat or was not saved, tell me the topic and I’ll continue without pretending I remember it.";
  }
  return `Yes — your saved research activity includes ${topics.join(", ")}. What would you like to revisit about it?`;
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
}) {
  const learning = typeof deps.loadAvaLearning === "function"
    ? await deps.loadAvaLearning(user.user_id)
    : legacyLearningState(store, user.user_id);
  const ctx = buildVoiceContext(store, user, utterance, { language, activeFiles, conversationContext, learningState: learning });
  if (isResearchHistoryRecall(utterance)) {
    return {
      text: researchHistoryReply(ctx),
      citations: [],
      tools_used: ["orchestrator", "activity-history"],
      metrics: { claims_checked: 1, abstain: false },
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
  const looksLikeCommand = /\b(quiz|test me|revise|flashcard|briefing|explain|what|why|how|stop|cancel)\b/i.test(utterance);
  if (learning.active_quiz && !looksLikeCommand) {
    const active = learning.active_quiz;
    const raw = await deps.llmReply(
      `Judge this medical-student answer. Question: ${active.question}\nStudent answer: ${utterance}\nReturn JSON only: {"correct":boolean,"feedback":"one short teaching sentence"}.`,
      user, language, [],
    );
    const result = parseEvaluation(raw);
    updateMastery(learning, active.topic, result.correct);
    learning.active_quiz = null;
    if (typeof deps.saveAvaLearning === "function") await deps.saveAvaLearning(user.user_id, learning);
    else deps.writeStore?.(store);
    return {
      text: `${result.correct ? "Correct." : "Not quite."} ${result.feedback} Say “quiz me” for the next question.`,
      citations: [],
      tools_used: ["orchestrator", "quiz", "mastery", "spaced-repetition", "verifier"],
      metrics: { claims_checked: 1, abstain: false },
      agents: [],
      learning: { weak_topics: Object.entries(learning.topics).sort((a, b) => a[1].mastery - b[1].mastery).slice(0, 3).map(([topic]) => topic) },
    };
  }
  const plan = await routeVoiceTurn(utterance, routerBrief(ctx), chatJson);
  ctx.streak_days = deps.streakDays ?? 0;

  const agentRegistry = createVoiceAgents(deps);
  let outputs = await runAgentsParallel(plan, ctx, plan.agents, agentRegistry);
  const documentOutput = outputs.find((row) => row.agent === "document");
  const mcpOutputs = outputs.filter((row) => row.mcpUsed);

  let sourceMatches = [...outputs.map((row) => row.text).join("\n").matchAll(/\[(\d+)\]\s+([^:\n]+):\s+(https?:\/\/\S+)/g)];
  if (!sourceMatches.length && !documentOutput && plan.agents.some((name) => name === "tutor" || name === "drug")) {
    try {
      const evidence = await deps.buildResearchBrief(plan.topic || plan.resolved_utterance, "synthesis");
      const sourceLines = (evidence?.brief?.sources || []).slice(0, 3)
        .map((source, index) => `[${index + 1}] ${source.title}: ${source.url}`);
      if (sourceLines.length && outputs[0]) outputs[0].text += `\n\nSources:\n${sourceLines.join("\n")}`;
      sourceMatches = [...outputs.map((row) => row.text).join("\n").matchAll(/\[(\d+)\]\s+([^:\n]+):\s+(https?:\/\/\S+)/g)];
    } catch {
      // The verifier still returns the answer; the UI will clearly show that no source was retrieved.
    }
  }

  const outputCitations = outputs.flatMap((row) => row.citations || []);
  const citations = outputCitations.length
    ? outputCitations.slice(0, 5)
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
    : sourceMatches.slice(0, 3).map((match) => ({ title: match[2].trim(), url: match[3].trim() }));
  outputs = outputs.map((row) => ({ ...row, text: row.text.replace(/\n\nSources:\n[\s\S]*$/i, "").trim() }));

  const { verified, metrics } = verifyAgentOutputs(outputs, plan);
  const spoken = composeSpokenScript(verified, composerStyle(ctx));
  if (plan.agents.includes("quiz") && verified[0]?.text) {
    learning.active_quiz = { topic: plan.topic || ctx.weak_topics?.[0] || "general medicine", question: verified[0].text, asked_at: new Date().toISOString() };
    if (typeof deps.saveAvaLearning === "function") await deps.saveAvaLearning(user.user_id, learning);
    else deps.writeStore?.(store);
  }

  return {
    text: spoken,
    citations,
    tools_used: [
      "orchestrator",
      "router",
      ...verified.map((v) => v.agent),
      ...(mcpOutputs.length ? ["mcp"] : []),
      ...(mcpOutputs.some((row) => row.agent === "research") ? ["pubmed"] : []),
      ...(mcpOutputs.some((row) => row.agent === "drug") ? ["openfda", "rxnorm"] : []),
      "composer",
      "verifier",
    ],
    plan,
    metrics,
    agents: verified,
    learning: { weak_topics: Object.entries(learning.topics).sort((a, b) => a[1].mastery - b[1].mastery).slice(0, 3).map(([topic]) => topic) },
  };
}
