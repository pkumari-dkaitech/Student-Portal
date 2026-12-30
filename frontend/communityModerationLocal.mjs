/** Standalone Render community moderation (account store JSON). */
import crypto from "node:crypto";

export const COMMUNITY_REPORT_REASONS = new Set([
  "abusive_language",
  "bullying_harassment",
  "hate_discrimination",
  "sexual_harassment",
  "threatening_behavior",
  "spam_scams",
  "inappropriate_media",
  "patient_privacy",
  "uncomfortable",
  "other",
]);

export function ensureModerationStoreFields(store) {
  if (!store.moderation_cases) store.moderation_cases = {};
  if (!store.moderation_reports) store.moderation_reports = [];
  if (!store.moderation_preferences) store.moderation_preferences = [];
  if (!store.moderation_appeals) store.moderation_appeals = [];
  return store;
}

export function moderationPreferenceKey(ownerId, kind, targetId) {
  return `${ownerId}:${kind}:${targetId}`;
}

export function moderationHiddenTargets(store, viewerId) {
  const authorIds = new Set();
  const messageIds = new Set();
  for (const row of store.moderation_preferences || []) {
    if (row.owner_id !== viewerId) continue;
    if (row.kind === "hide_message") messageIds.add(row.target_id);
    else if (row.kind === "mute_user" || row.kind === "block_user") authorIds.add(row.target_id);
  }
  for (const entry of store.blocks?.[viewerId] || []) {
    if (entry?.user_id) authorIds.add(entry.user_id);
  }
  return { authorIds, messageIds };
}

export function filterMessagesForModerationPreferences(messages, viewerId, store) {
  const { authorIds, messageIds } = moderationHiddenTargets(store, viewerId);
  if (!authorIds.size && !messageIds.size) return messages;
  return messages.filter((message) => {
    const authorId = message.author?.id || message.author_id;
    if (authorId && authorIds.has(authorId)) return false;
    if (message.id && messageIds.has(message.id)) return false;
    return true;
  });
}

export function listModerationHistoryForUser(store, userId) {
  const casesById = new Map(Object.values(store.moderation_cases || {}).map((row) => [row.id, row]));
  const reports = (store.moderation_reports || [])
    .filter((row) => row.reporter_id === userId)
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, 100)
    .map((row) => {
      const moderationCase = casesById.get(row.case_id);
      return {
        id: row.id,
        case_id: row.case_id,
        channel_slug: moderationCase?.channel_slug ?? null,
        reason: row.reason,
        created_at: row.created_at,
        status: moderationCase?.status ?? "submitted",
        resolution: moderationCase?.resolution ?? null,
      };
    });
  return { reports, violations: [], restrictions: [], active_points: 0 };
}

/**
 * @returns {{ ok: true, report_id: string, status: string } | { ok: false, status: number, detail: string }}
 */
export function submitCommunityReport(store, {
  reporterId,
  channel,
  message,
  messageId,
  reason,
  description,
}) {
  if (!COMMUNITY_REPORT_REASONS.has(reason)) {
    return { ok: false, status: 400, detail: "Invalid report reason." };
  }
  const authorId = message.author?.id || message.author_id;
  if (authorId === reporterId) {
    return { ok: false, status: 400, detail: "You cannot report your own message." };
  }
  const incidentKey = `report:${channel.id}:${messageId}`;
  let moderationCase = store.moderation_cases[incidentKey];
  const now = new Date().toISOString();
  if (!moderationCase) {
    moderationCase = {
      id: crypto.randomUUID(),
      channel_slug: channel.slug,
      message_id: messageId,
      subject_id: authorId,
      incident_key: incidentKey,
      status: "submitted",
      category: reason,
      resolution: null,
      created_at: now,
    };
    store.moderation_cases[incidentKey] = moderationCase;
  } else if (moderationCase.subject_id === reporterId) {
    return { ok: false, status: 403, detail: "You cannot access this report queue." };
  }
  const duplicate = store.moderation_reports.some(
    (row) => row.case_id === moderationCase.id && row.reporter_id === reporterId,
  );
  if (duplicate) {
    return { ok: false, status: 409, detail: "You already reported this message." };
  }
  store.moderation_reports.push({
    id: crypto.randomUUID(),
    case_id: moderationCase.id,
    reporter_id: reporterId,
    reason,
    description: description || null,
    created_at: now,
  });
  if (["resolved", "dismissed", "false_positive", "approved"].includes(moderationCase.status)) {
    moderationCase.status = "under_review";
  }
  return { ok: true, report_id: moderationCase.id, status: moderationCase.status };
}