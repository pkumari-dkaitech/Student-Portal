import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { dismissCommunityNotification, fetchCommunityNotifications } from "../../../../api/student";
import type { CommunityNotificationItem } from "../../types";
import { filterCommunityNotificationItems } from "./communityNotifications";
import { rememberDismissedCommunityNotification } from "./communityNotificationDismiss";

const POLL_MS = 15000;

type CommunityNotificationContextValue = {
  items: CommunityNotificationItem[];
  count: number;
  refresh: () => void;
  remove: (notificationId: string) => void;
  markSeen: (notificationId: string) => void;
  markAllSeen: (ids?: string[]) => void;
};

const CommunityNotificationContext = createContext<CommunityNotificationContextValue | null>(null);

function useCommunityNotificationStore(): CommunityNotificationContextValue {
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

  const remove = useCallback((notificationId: string) => {
    const id = String(notificationId || "").trim();
    if (!id) return;
    rememberDismissedCommunityNotification(id);
    setItems((prev) => prev.filter((row) => row.id !== id));
    void dismissCommunityNotification(id).catch(() => {
      /* keep local dismissal; server sync retries on next refresh */
    });
  }, []);

  const markSeen = remove;

  const markAllSeen = useCallback((ids?: string[]) => {
    setItems((prev) => {
      const unique = [
        ...new Set(
          (ids?.length ? ids : prev.map((row) => row.id))
            .map((id) => String(id).trim())
            .filter(Boolean),
        ),
      ];
      if (!unique.length) return prev;
      unique.forEach((id) => rememberDismissedCommunityNotification(id));
      unique.forEach((id) => {
        void dismissCommunityNotification(id).catch(() => {});
      });
      return prev.filter((row) => !unique.includes(row.id));
    });
  }, []);

  return useMemo(
    () => ({ items, count: items.length, refresh, remove, markSeen, markAllSeen }),
    [items, refresh, remove, markSeen, markAllSeen],
  );
}

export function CommunityNotificationProvider({ children }: { children: React.ReactNode }) {
  const value = useCommunityNotificationStore();
  return <CommunityNotificationContext.Provider value={value}>{children}</CommunityNotificationContext.Provider>;
}

export function useCommunityNotificationAlerts(): CommunityNotificationContextValue {
  const ctx = useContext(CommunityNotificationContext);
  if (!ctx) {
    throw new Error("useCommunityNotificationAlerts must be used within CommunityNotificationProvider");
  }
  return ctx;
}