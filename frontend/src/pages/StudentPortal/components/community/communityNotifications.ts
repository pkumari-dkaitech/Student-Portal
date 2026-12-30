import type { CommunityNotificationItem } from "../../types";
import { locallyDismissedCommunityNotificationIds } from "./communityNotificationDismiss";

export function filterCommunityNotificationItems(rows: CommunityNotificationItem[]) {
  const dismissed = locallyDismissedCommunityNotificationIds();
  return rows.filter(
    (note) =>
      !dismissed.has(note.id)
      && !(note.kind === "join_request" && note.channel_slug === "general"),
  );
}