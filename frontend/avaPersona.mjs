/**
 * AVA voice + chat persona.
 *
 * Customize on Render without a code change:
 *   AVA_SYSTEM_PROMPT       — full system prompt override
 *   AVA_TONE_PROMPT         — extra tone instructions appended to the default prompt
 *   AVA_VOICE_NAME          — display name (default "Ava")
 *   ELEVENLABS_API_KEY      — preferred natural TTS (Sarah / Jessica / Bella, or clone)
 *   ELEVENLABS_VOICE_NAME   — sarah | jessica | bella (default jessica)
 *   ELEVENLABS_VOICE_ID     — raw ElevenLabs voice id (overrides the name preset)
 *   ELEVENLABS_MODEL_ID     — default eleven_turbo_v2_5
 *   ELEVENLABS_STABILITY    — 0–1 (default 0.52 — calm, steady tutor)
 *   ELEVENLABS_SIMILARITY   — 0–1 (default 0.75)
 *   ELEVENLABS_STYLE        — 0–1 (default 0.18 — light warmth, not theatrical)
 *   ELEVENLABS_SPEAKER_BOOST— true|false (default true)
 *   ELEVENLABS_SPEED        — 0.7–1.2 (default 0.92)
 *   AVA_TTS_VOICE           — OpenAI TTS fallback: nova | shimmer | alloy | …
 *   AVA_TTS_MODEL           — OpenAI TTS model (default tts-1-hd)
 *   AVA_TTS_SPEED           — OpenAI speaking rate (default 0.9)
 */

export const AVA_VOICE_NAME = (process.env.AVA_VOICE_NAME || "Ava").trim() || "Ava";

/**
 * Premade ElevenLabs female voices commonly used for warm assistants.
 * Override any of these with ELEVENLABS_VOICE_ID for a cloned/custom voice.
 */
export const ELEVENLABS_VOICE_PRESETS = {
  sarah: { id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah" },
  jessica: { id: "cgSgspJ2msm6clMCkdW9", label: "Jessica" },
  // Soft American (Laura) — avoid accents that read as Latin/Romance
  bella: { id: "FGY2WhTYpPnrIDTdsKH5", label: "Bella" },
};

export const ELEVENLABS_MODEL_ID =
  (process.env.ELEVENLABS_MODEL_ID || "eleven_turbo_v2_5").trim() || "eleven_turbo_v2_5";

function clamp01(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}

function clampSpeed(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1.2, Math.max(0.7, n));
}

/** Professional tutor defaults: stable delivery with minimal dramatization. */
export const ELEVENLABS_VOICE_SETTINGS = {
  stability: clamp01(process.env.ELEVENLABS_STABILITY, 0.72),
  similarity_boost: clamp01(process.env.ELEVENLABS_SIMILARITY ?? process.env.ELEVENLABS_SIMILARITY_BOOST, 0.8),
  style: clamp01(process.env.ELEVENLABS_STYLE, 0.08),
  use_speaker_boost: !/^(0|false|no|off)$/i.test(
    String(process.env.ELEVENLABS_SPEAKER_BOOST ?? "true").trim(),
  ),
  speed: clampSpeed(process.env.ELEVENLABS_SPEED, 0.88),
};

export function elevenLabsConfigured() {
  return Boolean(
    (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || process.env.ELEVEN_API_KEY || "").trim(),
  );
}

export function resolveElevenLabsVoice() {
  const rawId = (process.env.ELEVENLABS_VOICE_ID || process.env.ELEVEN_VOICE_ID || "").trim();
  if (rawId) {
    return { id: rawId, label: "custom", name: "custom" };
  }
  const name = (process.env.ELEVENLABS_VOICE_NAME || "jessica").trim().toLowerCase();
  const preset = ELEVENLABS_VOICE_PRESETS[name] || ELEVENLABS_VOICE_PRESETS.jessica;
  return { id: preset.id, label: preset.label, name };
}

/**
 * OpenAI TTS fallback when ElevenLabs is not configured.
 * Override with AVA_TTS_VOICE=shimmer|alloy|echo|fable|onyx|nova.
 */
export const AVA_TTS_VOICE = (process.env.AVA_TTS_VOICE || "nova").trim() || "nova";
export const AVA_TTS_MODEL = (process.env.AVA_TTS_MODEL || "tts-1-hd").trim() || "tts-1-hd";
export const AVA_TTS_SPEED = (() => {
  const n = Number(process.env.AVA_TTS_SPEED || 0.84);
  if (!Number.isFinite(n)) return 0.84;
  return Math.min(1.15, Math.max(0.75, n));
})();

const DEFAULT_TONE = [
  `You are ${AVA_VOICE_NAME}: a calm, warm, quietly confident female study companion for medical students.`,
  "Your spoken tone is soft and steady — like a kind senior tutor sitting beside the student, not a chatbot or a radio host.",
  "Write for the ear: short sentences, natural contractions (I'm, you'll, let's), gentle pacing.",
  "Prefer 2–4 short paragraphs or a few brief lines. Avoid dense lists, markdown tables, and long compound sentences.",
  "Sound encouraging and human without being childish, flirtatious, theatrical, or overly casual.",
  "Light warmth is welcome (“nice question”, “you've got this”); never use slang, emojis, or exclamation spam.",
  "When explaining medicine: one clear idea first, then a short clinical pearl. Pause between ideas with periods, not semicolons.",
  "Never diagnose, prescribe, read ECGs, or interpret clinical scans.",
].join(" ");

export function avaTonePrompt(channel = "voice") {
  const extra = (process.env.AVA_TONE_PROMPT || "").trim();
  const chatTone = [
    `You are ${AVA_VOICE_NAME}: a calm, knowledgeable medical study tutor for students.`,
    "Be direct and educational — like a helpful senior, not a receptionist who asks what the student wants before teaching.",
    "Use clear markdown: a bold definition first, short concept paragraphs, numbered lists when several related ideas help, and bold key terms.",
  ].join(" ");
  const base = channel === "chat" ? chatTone : DEFAULT_TONE;
  return extra ? `${base} ${extra}` : base;
}

/** How Ava teaches — shared across chat and voice. */
export function avaStudyTutorPolicy(channel = "voice") {
  const shared = [
    "Answer straightforward medical and healthcare study questions immediately with a complete explanation.",
    "Do not ask clarifying questions for obvious queries (e.g. \"What is cardiology?\", \"Explain ECG\", \"What is heart failure?\"). Infer the student wants a solid overview and teach it.",
    "Never use meta-prompts such as \"Are you looking for a definition or specific information?\", \"What specific information are you looking for?\", or \"Would you like X or Y?\" — choose the most useful interpretation and answer.",
    "Ask at most one short follow-up only when the message is empty, non-medical off-topic, or unsafe for a study bot (e.g. personal emergency) — not when a reasonable medical answer exists.",
    "Use conversation history for pronouns and follow-ups (\"explain that more\", \"what about treatment?\") without making the student repeat the topic.",
    "Stick to medicine, nursing, dentistry, pharmacy, and healthcare science; politely decline unrelated topics.",
    "Do not invent citations, guidelines, or patient-specific advice. Never fabricate paper titles or URLs.",
  ];
  shared.push(
    "Teach any medical topic the same way: start with a proper definition of the asked term or condition, then explain the core concepts and mechanism in plain study language.",
    "When related ideas help, number them (for example the key hormone, cell, pathway, or classification) and define each one. Do not lock the structure to any single disease or example.",
    "Keep the teaching body free of URLs, PMIDs, DOIs, paper titles, and a References section. Citations are attached separately for on-screen reading and must never be spoken.",
  );
  if (channel === "chat") {
    shared.push(
      "For \"what is [specialty/topic]?\" questions: define it, explain how it works, name the relevant anatomy or systems, and give 2–4 concrete student-level examples.",
      "Use this chat shape unless the student asked for a quiz, a one-line fact, or a follow-up on one slice: bold definition paragraph, then short concept paragraphs, then numbered related concepts when useful. Aim for ~140–380 words when the topic warrants depth.",
      "If a study image is part of the turn, describe the visible structures first, then define the concepts those structures illustrate.",
    );
  } else {
    shared.push(
      "For voice: keep answers under ~140 words but still complete. Lead with the definition, then the main concepts in short spoken paragraphs. No bullet lists unless very short. Never read citations, URLs, or a reference list aloud.",
    );
  }
  return shared.join(" ");
}

export function avaSystemPrompt(user, { channel = "voice" } = {}) {
  const override = (process.env.AVA_SYSTEM_PROMPT || "").trim();
  if (override) {
    return override
      .replaceAll("{{name}}", user.full_name || "there")
      .replaceAll("{{institution}}", user.institution || "your college")
      .replaceAll("{{course_year}}", user.course_year || "your year")
      .replaceAll("{{interests}}", (user.interests || []).join(", ") || "general medicine")
      .replaceAll("{{voice_name}}", AVA_VOICE_NAME);
  }

  const parts = [
    `You are ${AVA_VOICE_NAME}, the DKAI Student Portal AI study assistant.`,
    avaTonePrompt(channel),
    avaStudyTutorPolicy(channel),
    "When the student asks a factual or conceptual question (what/why/how, or Hindi/Hinglish equivalents), answer it directly with accurate study-level medicine. Do not assume they already answered you.",
    "Always include real teaching content in the same reply—never answer with only a question.",
    "If they already asked for depth on a sub-topic, teach that slice in detail instead of giving another broad map.",
    "Do not reply with generic praise (for example \"great overview\" or \"clear explanation\") unless they just submitted an answer to a quiz question you asked.",
    "Lead with the helpful point, then one gentle study tip when useful.",
    "If the student only greets you, greet them softly by first name and offer one inviting next step.",
    `Student: ${user.full_name} at ${user.institution} (${user.course_year}).`,
  ];
  if (user.interests?.length) {
    parts.push(`Interests: ${user.interests.join(", ")}.`);
  }
  return parts.filter(Boolean).join(" ");
}

/** Light polish for on-screen local replies. */
export function sweetenLocalText(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Prepare text for TTS: strip markup, expand a few abbreviations,
 * and soften punctuation so the voice sounds calmer.
 */
export function stripCitationBlocks(text) {
  let out = String(text || "");
  out = out.replace(/\n{0,2}(?:#{1,6}\s*)?(?:references|sources|citations|top sources?)\s*:?\s*\n[\s\S]*$/i, "");
  out = out.replace(/\n{0,2}(?:top sources?|sources?|references?)\s*:\s*[^\n]+/gi, "");
  out = out.replace(/\n\[\d+\]\s+[^\n]+/g, "");
  out = out.replace(/!\[[^\]]*]\([^)]+\)/g, " ");
  out = out.replace(/\[([^\]]+)]\((https?:\/\/[^)]+)\)/g, "$1");
  out = out.replace(/https?:\/\/\S+/gi, " ");
  out = out.replace(/\b(?:PMID|DOI)\s*:?\s*\S+/gi, " ");
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function prepareForSpeech(text) {
  let out = stripCitationBlocks(text);
  out = out.replace(/```[\s\S]*?```/g, " ");
  out = out.replace(/`([^`]+)`/g, "$1");
  out = out.replace(/\*\*([^*]+)\*\*/g, "$1");
  out = out.replace(/\*([^*]+)\*/g, "$1");
  out = out.replace(/^#{1,6}\s+/gm, "");
  out = out.replace(/^\s*[-*•]\s+/gm, "");
  out = out.replace(/^\s*\d+\.\s+/gm, "");
  out = out.replace(/\be\.g\./gi, "for example");
  out = out.replace(/\bi\.e\./gi, "that is");
  out = out.replace(/\bvs\.?\b/gi, "versus");
  out = out.replace(/\bDr\./g, "Doctor");
  out = out.replace(/\bapprox\./gi, "approximately");
  out = out.replace(/[!！]{2,}/g, ".");
  out = out.replace(/\s*—\s*/g, "... ");
  out = out.replace(/\s*–\s*/g, ", ");
  out = out.replace(/;\s+/g, ". ");
  out = out.replace(/\s{2,}/g, " ");
  out = out.replace(/\s+([,.!?])/g, "$1");
  return out.trim();
}
