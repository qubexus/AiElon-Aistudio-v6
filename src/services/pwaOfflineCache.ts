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

function hasCacheStorage(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      "caches" in window &&
      typeof window.caches?.delete === "function"
    );
  } catch {
    return false;
  }
}

/**
 * User data MUST NOT be stored in Service Worker Cache Storage.
 * Draft persistence stays strictly in localStorage via storageService.ts.
 * Calling this purges any legacy "ask-elon-critical-data" cache if present.
 */
export async function cacheCriticalWorkspaceSnapshot(
  _uid: string,
  _snapshot: {
    profile?: UserProfile;
    cases?: WorkplaceCase[];
    chatMessages?: ChatMessage[];
    recentUnsavedChats?: RecentUnsavedChat[];
  }
): Promise<void> {
  await purgeUserOfflineDataCaches();
}

export async function readCriticalWorkspaceSnapshot(
  _uid: string
): Promise<CriticalWorkspaceSnapshot | null> {
  return null;
}

/**
 * Purges legacy user-data Cache Storage entries while preserving versioned static caches.
 */
export async function purgeUserOfflineDataCaches(): Promise<void> {
  if (!hasCacheStorage()) return;
  try {
    await window.caches.delete(CRITICAL_DATA_CACHE_NAME);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}
