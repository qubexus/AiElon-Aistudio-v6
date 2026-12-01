import { registerSW } from "virtual:pwa-register";
import {
  ChatMessage,
  RecentUnsavedChat,
  UserProfile,
  WorkplaceCase,
} from "../types";

export const CRITICAL_DATA_CACHE_NAME = "ask-elon-critical-data";

export interface CriticalWorkspaceSnapshot {
  uid: string;
  updatedAt: string;
  profile?: UserProfile;
  cases: WorkplaceCase[];
  chatMessages: ChatMessage[];
  recentUnsavedChats: RecentUnsavedChat[];
}

function getCacheUrl(uid: string, resource: "cases" | "chat" | "profile"): string {
  const safeUid = encodeURIComponent(uid.trim());
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://ask-elon.local";
  return `${origin}/api/offline-cache/${safeUid}/${resource}`;
}

function hasCacheStorage(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      "caches" in window &&
      typeof window.caches?.open === "function"
    );
  } catch {
    return false;
  }
}

/**
 * Registers the Workbox-generated service worker with automatic updates
 * and periodic background update checks.
 */
export function registerAskElonServiceWorker(options?: {
  onOfflineReady?: () => void;
  onNeedRefresh?: () => void;
}): () => void {
  try {
    if (typeof window === "undefined" || typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return () => {};
    }

    const swContainer = navigator.serviceWorker;
    if (!swContainer) {
      return () => {};
    }

    // In development, unregister any previously installed dev service worker so refreshes always load fresh code
    if (import.meta.env.DEV) {
      if (typeof swContainer.getRegistrations === "function") {
        void swContainer
          .getRegistrations()
          .then((registrations) => {
            registrations.forEach((registration) => {
              void registration.unregister().catch(() => {});
            });
          })
          .catch(() => {});
      }

      if (hasCacheStorage()) {
        void window.caches
          .keys()
          .then((keys) => {
            keys
              .filter((k) => k.startsWith("workbox-"))
              .forEach((k) => {
                void window.caches.delete(k).catch(() => {});
              });
          })
          .catch(() => {});
      }
      return () => {};
    }

    let updateIntervalId: ReturnType<typeof setInterval> | null = null;
    let reloadingForSwUpdate = false;
    const hadController = Boolean(swContainer.controller);

    const handleControllerChange = () => {
      if (!hadController || reloadingForSwUpdate) return;
      reloadingForSwUpdate = true;
      window.location.reload();
    };

    swContainer.addEventListener("controllerchange", handleControllerChange);

    try {
      registerSW({
        immediate: true,
        onOfflineReady() {
          options?.onOfflineReady?.();
        },
        onNeedRefresh() {
          options?.onNeedRefresh?.();
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          // Immediately check for updated assets on load, then periodically (every 60 min)
          if (typeof navigator !== "undefined" && navigator.onLine) {
            void registration.update().catch(() => {});
          }
          updateIntervalId = setInterval(() => {
            if (typeof navigator !== "undefined" && navigator.onLine) {
              void registration.update().catch(() => {});
            }
          }, 60 * 60 * 1000);
        },
        onRegisterError(error) {
          console.warn("Service worker registration skipped or failed:", error);
        },
      });
    } catch (err) {
      console.warn("Unable to initialize Workbox service worker:", err);
    }

    return () => {
      try {
        swContainer.removeEventListener("controllerchange", handleControllerChange);
      } catch {
        // Ignore cleanup errors in restricted iframe contexts
      }
      if (updateIntervalId !== null) {
        clearInterval(updateIntervalId);
        updateIntervalId = null;
      }
    };
  } catch (err) {
    console.warn("Service worker access blocked in current browser context:", err);
    return () => {};
  }
}

/**
 * Mirrors critical Chat and Cases workspace data into the Workbox-aligned Cache Storage API
 * (`ask-elon-critical-data`) scoped strictly by Firebase UID so core Chat & Cases remain
 * accessible during intermittent connectivity.
 */
export async function cacheCriticalWorkspaceSnapshot(
  uid: string,
  snapshot: {
    profile?: UserProfile;
    cases?: WorkplaceCase[];
    chatMessages?: ChatMessage[];
    recentUnsavedChats?: RecentUnsavedChat[];
  }
): Promise<void> {
  const cleanUid = uid.trim();
  if (!cleanUid || !hasCacheStorage()) return;

  try {
    const cache = await window.caches.open(CRITICAL_DATA_CACHE_NAME);
    const updatedAt = new Date().toISOString();
    const jsonHeaders = {
      "Content-Type": "application/json; charset=utf-8",
      "X-Ask-Elon-Cached-At": updatedAt,
    };

    if (snapshot.cases) {
      const ownedCases = snapshot.cases.filter((c) => c && c.userId === cleanUid);
      await cache.put(
        getCacheUrl(cleanUid, "cases"),
        new Response(
          JSON.stringify({ uid: cleanUid, updatedAt, cases: ownedCases }),
          { status: 200, headers: jsonHeaders }
        )
      );
    }

    if (snapshot.chatMessages || snapshot.recentUnsavedChats) {
      const ownedMessages = (snapshot.chatMessages || []).filter(
        (m) => m && m.id !== "msg_init" && m.userId === cleanUid
      );
      const ownedSessions = (snapshot.recentUnsavedChats || []).filter(
        (s) => s && s.userId === cleanUid
      );
      await cache.put(
        getCacheUrl(cleanUid, "chat"),
        new Response(
          JSON.stringify({
            uid: cleanUid,
            updatedAt,
            chatMessages: ownedMessages,
            recentUnsavedChats: ownedSessions,
          }),
          { status: 200, headers: jsonHeaders }
        )
      );
    }

    if (snapshot.profile && snapshot.profile.id === cleanUid) {
      await cache.put(
        getCacheUrl(cleanUid, "profile"),
        new Response(
          JSON.stringify({ uid: cleanUid, updatedAt, profile: snapshot.profile }),
          { status: 200, headers: jsonHeaders }
        )
      );
    }
  } catch (err) {
    console.warn("Failed to update Cache Storage critical workspace snapshot:", err);
  }
}

/**
 * Restores UID-scoped Chat, Cases, and Profile data from Cache Storage (`ask-elon-critical-data`).
 * Strictly verifies `userId === uid` on every record to prevent cross-account leakage.
 */
export async function readCriticalWorkspaceSnapshot(
  uid: string
): Promise<CriticalWorkspaceSnapshot | null> {
  const cleanUid = uid.trim();
  if (!cleanUid || !hasCacheStorage()) return null;

  try {
    const cache = await window.caches.open(CRITICAL_DATA_CACHE_NAME);
    const [casesResp, chatResp, profileResp] = await Promise.all([
      cache.match(getCacheUrl(cleanUid, "cases")),
      cache.match(getCacheUrl(cleanUid, "chat")),
      cache.match(getCacheUrl(cleanUid, "profile")),
    ]);

    if (!casesResp && !chatResp && !profileResp) {
      return null;
    }

    const casesPayload = casesResp ? await casesResp.json().catch(() => null) : null;
    const chatPayload = chatResp ? await chatResp.json().catch(() => null) : null;
    const profilePayload = profileResp ? await profileResp.json().catch(() => null) : null;

    const cases: WorkplaceCase[] = Array.isArray(casesPayload?.cases)
      ? casesPayload.cases.filter((c: WorkplaceCase) => c && c.userId === cleanUid)
      : [];
    const chatMessages: ChatMessage[] = Array.isArray(chatPayload?.chatMessages)
      ? chatPayload.chatMessages.filter(
          (m: ChatMessage) => m && m.id !== "msg_init" && m.userId === cleanUid
        )
      : [];
    const recentUnsavedChats: RecentUnsavedChat[] = Array.isArray(chatPayload?.recentUnsavedChats)
      ? chatPayload.recentUnsavedChats.filter(
          (s: RecentUnsavedChat) => s && s.userId === cleanUid
        )
      : [];
    const profile: UserProfile | undefined =
      profilePayload?.profile && profilePayload.profile.id === cleanUid
        ? profilePayload.profile
        : undefined;

    return {
      uid: cleanUid,
      updatedAt:
        chatPayload?.updatedAt ||
        casesPayload?.updatedAt ||
        profilePayload?.updatedAt ||
        new Date().toISOString(),
      profile,
      cases,
      chatMessages,
      recentUnsavedChats,
    };
  } catch (err) {
    console.warn("Failed to read Cache Storage critical workspace snapshot:", err);
    return null;
  }
}

/**
 * Purges user-specific critical application data cached in Cache Storage
 * (called on logout and account switches while preserving static Workbox asset caches).
 */
export async function purgeUserOfflineDataCaches(): Promise<void> {
  if (!hasCacheStorage()) return;
  try {
    await window.caches.delete(CRITICAL_DATA_CACHE_NAME);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}
