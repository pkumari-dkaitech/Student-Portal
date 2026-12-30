const STORAGE_KEY = "student_portal_community_notification_dismissals";

function readIds(): Set<string> {
  if (typeof sessionStorage === "undefined") return new Set();
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map((id) => String(id)).filter(Boolean));
  } catch {
    return new Set();
  }
}

function writeIds(ids: Set<string>) {
  if (typeof sessionStorage === "undefined") return;
  const list = [...ids].slice(-400);
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function rememberDismissedCommunityNotification(id: string) {
  const key = String(id || "").trim();
  if (!key) return;
  const ids = readIds();
  ids.add(key);
  writeIds(ids);
}

export function locallyDismissedCommunityNotificationIds(): Set<string> {
  return readIds();
}