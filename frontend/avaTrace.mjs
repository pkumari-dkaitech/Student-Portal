/** Structured AVA turn tracing (AVA_TRACE=1). Never log raw user text or document bodies. */

export function avaTraceEnabled() {
  return String(process.env.AVA_TRACE || "").trim() === "1";
}

function byteLen(value) {
  return Buffer.byteLength(String(value || ""), "utf8");
}

export function layerSizesFromPrompt({ contextualSystem, history, userTurn, conversationContext, bindDocuments }) {
  const layers = {
    persona_and_guards: 0,
    doc_excerpt: 0,
    memories: 0,
    activities: 0,
    global_digest: 0,
    session_summary: 0,
    recent_turns: 0,
    user_turn: byteLen(userTurn),
  };
  const sys = String(contextualSystem || "");
  layers.persona_and_guards = byteLen(sys);
  if (bindDocuments) {
    const mat = conversationContext?.studyMaterial;
    layers.doc_excerpt = byteLen(mat?.extractedText || "");
    if (mat?.summary) layers.doc_excerpt += byteLen(mat.summary);
  }
  layers.memories = byteLen(
    (conversationContext?.memories || []).map((r) => r.content?.value || "").join("|"),
  );
  layers.activities = byteLen(
    (conversationContext?.activities || []).map((r) => r.topic_text || r.outcome || "").join("|"),
  );
  layers.global_digest = byteLen(conversationContext?.globalSessionContext || "");
  layers.session_summary = byteLen(conversationContext?.summary || "");
  layers.recent_turns = byteLen(
    (conversationContext?.recentTurns || []).map((r) => r.content || "").join("|"),
  );
  return layers;
}

export function logAvaTrace(entry) {
  if (!avaTraceEnabled()) return;
  console.info("[ava-trace]", JSON.stringify(entry));
}