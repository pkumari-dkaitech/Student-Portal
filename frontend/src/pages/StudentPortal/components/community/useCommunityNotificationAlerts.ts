import { useCallback, useEffect, useState } from "react";
import { dismissCommunityNotification, fetchCommunityNotifications } from "../../../../api/student";
import type { CommunityNotificationItem } from "../../types";
import { filterCommunityNotificationItems } from "./communityNotifications";
import { rememberDismissedCommunityNotification } from "./communityNotificationDismiss";

const POLL_MS = 15000;

export function useCommunityNotificationAlerts() {
  const [items, setItems] = useState<CommunityNotificationItem[]>([]);

  const refresh = useCallback(() => {
    if (document.hidden) return;
    void fetchCommunityNotifications()
      .then((rows) => {
        const next = filterCommunityNotificationItems(rows);
        setItems((prev) =>
          prev.length === next.length && prev.every((p, i) => p.id === next[i].id) ? prev : next,
        );
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [refresh]);

  const remove = useCallback(
    (notificationId: string) => {
      const id = String(notificationId || "").trim();
      if (!id) return;
      rememberDismissedCommunityNotification(id);
      setItems((prev) => prev.filter((row) => row.id !== id));
      void dismissCommunityNotification(id).catch(() => {
        /* keep local dismissal; server sync retries on next explicit refresh */
      });
    },
    [],
  );

  return { items, count: items.length, refresh, remove };
}