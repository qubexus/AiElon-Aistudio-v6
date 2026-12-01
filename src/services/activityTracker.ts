import { auth } from "../firebase";

export type TrackedPullResource =
  | "documents"
  | "document_open"
  | "notes"
  | "messages"
  | "support_threads"
  | "files"
  | "file_download"
  | "chat_history"
  | "letters"
  | "cases"
  | "profile"
  | "subscription_status"
  | "forum";

export type TrackedPullKind = "initial_load" | "refresh" | "realtime_update";

interface QueuedEvent {
  category: "data_pull" | "action";
  resource?: TrackedPullResource;
  kind?: TrackedPullKind;
  type?: string;
  count: number;
}

const queue: QueuedEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
const sentSessions = new Set<string>();
const hydratedResourcesByUid = new Map<string, Set<TrackedPullResource>>();

async function getAuthHeader(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const token = await user.getIdToken();
    return `Bearer ${token}`;
  } catch {
    return null;
  }
}

export async function trackSessionEvent(
  eventType: "login" | "app_open",
  locale?: "pl" | "en" | "ro",
  displayName?: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const dedupKey = `${uid}:${eventType}`;
  if (sentSessions.has(dedupKey)) return;
  sentSessions.add(dedupKey);

  const authHeader = await getAuthHeader();
  if (!authHeader) return;

  try {
    await fetch("/api/activity/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify({
        eventType,
        locale: locale || "pl",
        displayName: displayName || auth.currentUser?.displayName || "",
      }),
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function flushActivityQueue(): Promise<void> {
  if (flushing || queue.length === 0) return;
  const authHeader = await getAuthHeader();
  if (!authHeader) {
    queue.length = 0;
    return;
  }

  flushing = true;
  const batch = queue.splice(0, 100);
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  try {
    await fetch("/api/activity/pulls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify({ events: batch }),
    });
  } catch {
    // Drop quietly on network outage so user experience is unaffected
  } finally {
    flushing = false;
    if (queue.length > 0) {
      scheduleFlush();
    }
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushActivityQueue();
  }, 2500);
}

/**
 * Tracks a data pull for a resource, automatically distinguishing initial_load vs refresh
 * when kind is omitted, or recording the explicit kind provided.
 */
export function trackDataPull(
  resource: TrackedPullResource,
  explicitKind?: TrackedPullKind,
  count = 1
): void {
  const uid = auth.currentUser?.uid;
  if (!uid) return;

  let kind: TrackedPullKind;
  if (explicitKind) {
    kind = explicitKind;
  } else {
    let seen = hydratedResourcesByUid.get(uid);
    if (!seen) {
      seen = new Set<TrackedPullResource>();
      hydratedResourcesByUid.set(uid, seen);
    }
    if (!seen.has(resource)) {
      seen.add(resource);
      kind = "initial_load";
    } else {
      kind = "refresh";
    }
  }

  const safeCount = Math.max(1, Math.min(Math.round(count), 500));
  const existing = queue.find(
    (e) => e.category === "data_pull" && e.resource === resource && e.kind === kind
  );
  if (existing) {
    existing.count = Math.min(500, existing.count + safeCount);
  } else {
    queue.push({
      category: "data_pull",
      resource,
      kind,
      count: safeCount,
    });
  }

  if (queue.length >= 20) {
    void flushActivityQueue();
  } else {
    scheduleFlush();
  }
}

export function trackUserAction(type: string, count = 1): void {
  if (!auth.currentUser?.uid) return;
  const safeCount = Math.max(1, Math.min(Math.round(count), 100));
  const existing = queue.find(
    (e) => e.category === "action" && e.type === type
  );
  if (existing) {
    existing.count = Math.min(100, existing.count + safeCount);
  } else {
    queue.push({
      category: "action",
      type,
      count: safeCount,
    });
  }

  if (queue.length >= 20) {
    void flushActivityQueue();
  } else {
    scheduleFlush();
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && queue.length > 0) {
      void flushActivityQueue();
    }
  });
}
