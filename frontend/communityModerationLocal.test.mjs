import assert from "node:assert/strict";
import {
  COMMUNITY_REPORT_REASONS,
  ensureModerationStoreFields,
  filterMessagesForModerationPreferences,
  listModerationHistoryForUser,
  submitCommunityReport,
} from "./communityModerationLocal.mjs";

const store = ensureModerationStoreFields({
  channels: { general: { id: "ch-general", slug: "general", name: "Lounge" } },
  channel_messages: {},
  moderation_cases: {},
  moderation_reports: [],
  moderation_preferences: [],
});

const message = {
  id: "msg-1",
  body: "hello",
  author: { id: "user-a", full_name: "A" },
};

const result = submitCommunityReport(store, {
  reporterId: "user-b",
  channel: store.channels.general,
  message,
  messageId: "msg-1",
  reason: "spam_scams",
  description: "looks like spam",
});
assert.equal(result.ok, true);
assert.ok(result.report_id);

const history = listModerationHistoryForUser(store, "user-b");
assert.equal(history.reports.length, 1);
assert.equal(history.reports[0].reason, "spam_scams");
assert.equal(history.reports[0].channel_slug, "general");

const dup = submitCommunityReport(store, {
  reporterId: "user-b",
  channel: store.channels.general,
  message,
  messageId: "msg-1",
  reason: "spam_scams",
});
assert.equal(dup.ok, false);
assert.equal(dup.status, 409);

assert.equal(
  submitCommunityReport(store, {
    reporterId: "user-a",
    channel: store.channels.general,
    message,
    messageId: "msg-1",
    reason: "other",
  }).status,
  400,
);

store.moderation_preferences.push({
  owner_id: "viewer",
  kind: "mute_user",
  target_id: "user-a",
  created_at: new Date().toISOString(),
});
const filtered = filterMessagesForModerationPreferences(
  [message, { id: "msg-2", body: "ok", author: { id: "user-c" } }],
  "viewer",
  store,
);
assert.equal(filtered.length, 1);
assert.equal(filtered[0].id, "msg-2");

assert.ok(COMMUNITY_REPORT_REASONS.has("patient_privacy"));
console.log("communityModerationLocal.test.mjs: ok");