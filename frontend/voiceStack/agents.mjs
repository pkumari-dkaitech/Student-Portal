/** Specialist agents — each returns plain text (composer turns it into spoken script). */

import { DOCUMENT_UNAVAILABLE } from "../documentGrounding.mjs";
import {
  briefToSpokenSummary,
  resolveResearchQuery,
  topPublicCitations,
} from "../medicalSearch.mjs";
import { mergeNoticeAndBody } from "../ava/researchPresentation.mjs";
import { drugFactsViaMcp, mcpToolsEnabled } from "../mcp/mcpClient.mjs";
import { isNonMedicalStudyMaterial, NON_MEDICAL_UPLOAD, resolveStudyMaterial } from "../studyMaterial.mjs";

function pickStudyMaterial(store, userId, ctx) {
  if (ctx?.studyMaterial?.extractedText) return ctx.studyMaterial;
  const refs = [...(ctx?.activeStudyRefs || []), ...(Array.isArray(ctx?.activeFiles) ? ctx.activeFiles : [])];
  return resolveStudyMaterial(store, userId, refs);
}

export function createVoiceAgents(deps) {
  const { llmReply, buildResearchBrief, groundedAnswer, readStore, ensurePlatformChannels } = deps;
  const mcpDrugFacts = deps.mcpDrugFacts || drugFactsViaMcp;
  const mcpEnabled = deps.mcpEnabled || mcpToolsEnabled;

  return {
    async tutor(utterance, ctx) {
      const text = await llmReply(
        utterance,
        ctx.user,
        ctx.language,
        ctx.activeFiles,
        ctx.conversationContext,
        { channel: ctx.channel || "voice" },
      );
      return text || "I could not generate a tutor answer. Try rephrasing your question.";
    },

    async quiz() {
      return "Say “generate a quiz on …” for structured multiple-choice questions.";
    },

    async revision(utterance, ctx) {
      const topic = ctx.gap_topics?.[0] || ctx.weak_topics?.[0] || ctx.topic || utterance;
      return (
        (await llmReply(
          `Give 3 bullet revision facts a medical student should remember about: ${topic}. Very concise. ` +
            `End by asking if they want a deeper dive on one of those points.`,
          ctx.user,
          ctx.language,
          [],
        )) || `Revision: review your notes on ${topic}, then say "quiz me" to test recall.`
      );
    },

    async drug(utterance, ctx) {
      let toolContext = "";
      let mcpUsed = false;
      let citations = [];
      const drugGuess =
        utterance.match(/\b(?:about|for)\s+([a-z0-9][a-z0-9\-]{1,40})/i)?.[1]?.trim() ||
        utterance.match(/\b(metformin|lisinopril|aspirin|amoxicillin|atorvastatin|amlodipine|omeprazole|warfarin|heparin|insulin|[a-z]+(?:mab|nib|olol|pril|sartan|statin|mycin|cillin))\b/i)?.[1];
      if (mcpEnabled() && drugGuess) {
        try {
          const facts = await mcpDrugFacts(drugGuess);
          const fdaHit = facts.openfda?.hits?.[0];
          const rx = facts.rxnorm?.concepts?.[0];
          const chunks = [];
          if (rx?.name) chunks.push(`RxNorm: ${rx.name} (RxCUI ${rx.rxcui})`);
          if (fdaHit?.indications) chunks.push(`FDA label indications (excerpt): ${fdaHit.indications.slice(0, 600)}`);
          if (fdaHit?.warnings) chunks.push(`FDA warnings (excerpt): ${fdaHit.warnings.slice(0, 400)}`);
          if (chunks.length) {
            mcpUsed = true;
            toolContext = `\n\nRetrieved drug references (openFDA + RxNorm):\n${chunks.join("\n")}`;
            citations = [
              ...(rx?.rxcui ? [{ title: `RxNorm: ${rx.name}`, url: `https://rxnav.nlm.nih.gov/REST/rxcui/${rx.rxcui}/allrelated.json` }] : []),
              ...(fdaHit ? [{ title: `openFDA label: ${fdaHit.brand || drugGuess}`, url: `https://api.fda.gov/drug/label.json?search=openfda.generic_name:${encodeURIComponent(drugGuess)}` }] : []),
            ];
          }
        } catch (err) {
          console.error("drug mcp tools failed", err.message);
        }
      }
      const text = await llmReply(
          `${utterance}${toolContext}\n\nAnswer with mechanism, indications, key contraindications, and always say to verify with official formularies — not prescribing advice. ` +
            `Do not list numbered references or URLs in your reply; top source links are shown separately.`,
          ctx.user,
          ctx.language,
          [],
        );
      const fallback = toolContext
        ? `${toolContext.trim()}\n\nEducational information only. Verify with an official formulary; this is not prescribing advice.`
        : "Drug information needs a specific name, or no matching openFDA/RxNorm record was found.";
      return { text: text || fallback, mcpUsed, citations };
    },

    async research(utterance, ctx) {
      if (typeof buildResearchBrief === "function") {
        try {
          const conv = ctx.conversationContext || { recent_turns: ctx.recent_turns };
          const query = resolveResearchQuery(utterance, conv);
          const result = await buildResearchBrief(query, "synthesis", { conversationContext: conv });
          const brief = result?.brief;
          if (brief?.sources?.length) {
            const citations = topPublicCitations(brief.sources, Math.min(8, brief.sources.length));
            const body = result.response_text || briefToSpokenSummary(brief);
            const text = mergeNoticeAndBody(result.notice, body);
            return {
              text,
              mcpUsed: result?.retrieval?.pubmedVia === "mcp",
              citations,
              researchUsed: true,
            };
          }
          if (result?.accepted) {
            return result.notice || "PubMed returned no matching papers. Try a narrower topic or one of the suggested research areas.";
          }
          return result?.notice || "I could not run PubMed for that phrasing. Name a health-sciences topic or ask for recent papers on it.";
        } catch (err) {
          console.error("research agent failed", err.message);
          return "PubMed retrieval failed before papers could be returned. Please try again in a moment.";
        }
      }
      return "PubMed retrieval is not configured on this server.";
    },

    async case(utterance, ctx) {
      const recent = ctx.recent_cases?.[0];
      const prompt = recent
        ? `Continue clinical case ${recent.title || recent.id}: ${utterance}`
        : `Start a short interactive case vignette for: ${utterance}. Present presentation only, no diagnosis yet.`;
      return (
        (await llmReply(prompt, ctx.user, ctx.language, [])) ||
        "Open Clinical Cases in the portal for a full simulator. Here, tell me a specialty and chief complaint."
      );
    },

    async planner(utterance, ctx) {
      const streak =
        typeof ctx.streak_days === "number" && ctx.streak_days > 0
          ? `Your study streak is ${ctx.streak_days} day${ctx.streak_days === 1 ? "" : "s"}.`
          : "Build a streak by posting, chatting, or uploading documents today.";
      const parts = [
        streak,
        `Open the day streak tile on your dashboard for calendar reminders.`,
        ctx.saved_notes_count
          ? `You have ${ctx.saved_notes_count} saved study notes bookmarked from chat.`
          : "Bookmark community posts to build saved notes.",
      ];
      if (ctx.study_decks?.length) parts.push(`Recent study deck: ${ctx.study_decks[ctx.study_decks.length - 1].title}.`);
      return parts.join(" ");
    },

    async document(utterance, ctx, plan) {
      if (typeof groundedAnswer !== "function") return null;
      const store = ensurePlatformChannels(readStore());
      const material = pickStudyMaterial(store, ctx.user.user_id, ctx);
      if (!material?.extractedText) {
        return { text: DOCUMENT_UNAVAILABLE, materialTitle: ctx.activeFiles?.[0] || "Uploaded study material", groundedMiss: true };
      }
      if (isNonMedicalStudyMaterial(material.extractedText)) {
        return { text: NON_MEDICAL_UPLOAD, materialTitle: material.title || "Uploaded file", groundedMiss: true };
      }
      try {
        const result = await groundedAnswer({
          kind: material.kind || "pdf",
          question: plan?.resolved_utterance || utterance,
          extractedText: material.extractedText,
        });
        const text =
          typeof result === "string"
            ? result.trim()
            : result?.claims?.map((c) => c.text).join("\n") || result?.answer || "";
        if (!text) return null;
        return { text, materialTitle: material.title || "Uploaded study material" };
      } catch {
        return null;
      }
    },
  };
}

export async function runAgentsParallel(plan, ctx, agentNames, agentRegistry) {
  const names = agentNames.filter((name) => agentRegistry[name]);
  const results = await Promise.all(
    names.map(async (name) => {
      const raw = await agentRegistry[name](plan.resolved_utterance, { ...ctx, topic: plan.topic }, plan);
      const text = typeof raw === "string" ? raw : String(raw?.text || "").trim();
      const materialTitle = typeof raw === "object" && raw?.materialTitle ? raw.materialTitle : undefined;
      const mcpUsed = Boolean(typeof raw === "object" && raw?.mcpUsed);
      const citations = typeof raw === "object" && Array.isArray(raw?.citations) ? raw.citations : [];
      const researchUsed = Boolean(typeof raw === "object" && raw?.researchUsed);
      return { agent: name, text: text.trim(), materialTitle, mcpUsed, citations, researchUsed };
    }),
  );
  return results.filter((row) => row.text);
}
