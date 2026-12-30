import type { CommunityNotificationItem } from "../../types";

export function filterCommunityNotificationItems(rows: CommunityNotificationItem[]) {
  return rows.filter(
    (note) => !(note.kind === "join_request" && note.channel_slug === "general"),
  );
}