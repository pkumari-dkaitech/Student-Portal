import { useCallback, useEffect, useState } from "react";
import { fetchCommunityNotifications } from "../../../../api/student";
import type { CommunityNotificationItem } from "../../types";
import { filterCommunityNotificationItems } from "./communityNotifications";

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

  return { items, count: items.length, refresh };
}