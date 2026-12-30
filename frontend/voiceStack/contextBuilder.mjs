/** Build StudentContext-style brief from the JSON portal store (no Postgres required). */

export function buildVoiceContext(
  store,
  user,
  utterance,
  { language = "en", activeFiles = [], conversationContext = null, learningState = null, channel = "voice" } = {},
) {
  const docs = Object.values(store.documents || {}).filter((d) => d.user_id === user.user_id);
  const notes = Object.values(store.lecture_notes || {}).filter((n) => n.user_id === user.user_id);
  const decks = Object.values(store.study_decks || {}).filter((d) => d.user_id === user.user_id);
  const cases = Object.values(store.cases || {}).filter((c) => c.user_id === user.user_id);
  const pins = (store.message_pins?.[user.user_id] || []).length;
  const interests = user.interests || [];
  const learning = learningState || store.ava_learning?.[user.user_id] || store.voice_learning?.[user.user_id] || {};
  const weakTopics = Object.entries(learning.topics || {})
    .sort((a, b) => (a[1]?.mastery || 0) - (b[1]?.mastery || 0))
    .map(([topic]) => topic)
    .slice(0, 3);

  const briefList = Object.values(store.research_briefs || {})
    .filter((b) => b && (b.user_id === user.user_id || b.author_id === user.user_id))
    .slice(-5);

  return {
    user,
    language,
    activeFiles,
    channel,
    utterance,
    name: user.full_name,
    course_year: user.course_year,
    institution: user.institution,
    interests,
    documents: docs.slice(-5).map((d) => ({ id: d.id, title: d.filename || d.title })),
    lecture_notes: notes.slice(-5).map((n) => ({ filename: n.filename, title: n.title })),
    study_decks: decks.slice(-5).map((d) => ({ id: d.id, title: d.title || d.topic })),
    recent_cases: cases.slice(-3).map((c) => ({ id: c.id, title: c.title || c.topic })),
    saved_notes_count: pins,
    recent_research: briefList.map((b) => b.question || b.title).filter(Boolean).slice(-5),
    weak_topics: weakTopics,
    gap_topics: (conversationContext?.gaps || []).map((row) => row.topic),
    quiz: {},
    days_to_exam: null,
    verbosity: "brief",
    conversationContext,
    conversation_summary: conversationContext?.summary || "",
    recent_turns: conversationContext?.recentTurns || [],
    memories: conversationContext?.memories || [],
    activities: conversationContext?.activities || [],
    studyMaterial: conversationContext?.studyMaterial || null,
    activeStudyRefs: conversationContext?.activeStudyRefs || [],
    cross_session_context: conversationContext?.globalSessionContext || "",
  };
}

export function routerBrief(ctx) {
  return {
    name: ctx.name,
    course: ctx.course_year,
    interests: ctx.interests,
    active_files: ctx.activeFiles,
    documents: ctx.documents,
    lecture_notes: ctx.lecture_notes,
    study_decks: ctx.study_decks,
    recent_cases: ctx.recent_cases,
    saved_notes_count: ctx.saved_notes_count,
    recent_research: ctx.recent_research,
    weak_topics: ctx.weak_topics,
    utterance: ctx.utterance,
    conversation_summary: ctx.conversation_summary,
    recent_turns: ctx.recent_turns.slice(-6),
    memories: ctx.memories.slice(0, 6).map((row) => ({ kind: row.kind, subject: row.subject, value: row.content?.value })),
    activities: ctx.activities.slice(0, 6).map((row) => ({ source: row.source, event_type: row.event_type, topic: row.topic_text })),
  };
}

export function composerStyle(ctx) {
  return {
    language: ctx.language,
    verbosity: ctx.verbosity,
    name: ctx.name,
    channel: ctx.channel || "voice",
  };
}
