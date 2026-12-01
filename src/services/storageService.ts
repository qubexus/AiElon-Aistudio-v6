import {
  UserProfile,
  WorkplaceCase,
  ForumPost,
  UserDocument,
  WorkplaceNote,
  ChatMessage,
  SentLetter,
  Locale,
  BroadcastMessage,
  SavedLetterDraft,
  RecentUnsavedChat,
  UnsavedChatIconType,
  ChatSessionTag,
  AdminManagedUser,
  PromoCodeItem,
  MarketingPopupConfig,
  AdminChatDeliveryLog,
  ElonVoiceConfig,
  ThemeMode
} from "../types";
import {
  initialUserProfile,
  initialCases,
  initialForumPosts,
  initialDocuments,
  initialNotes,
  initialBroadcastMessages,
  initialSentLetters,
  initialAdminUsers,
  initialPromoCodes,
  initialMarketingPopupConfig
} from "../data/mockData";
import { ensureSentLetterTagged } from "../data/legalTemplates";
import { CASE_BOX_DOCS_STORAGE_KEY } from "../utils/caseBoxStorage";
import { MANUAL_CASE_DOCS_STORAGE_KEY } from "../utils/caseProgress";
import { purgeUserOfflineDataCaches } from "./pwaOfflineCache";

export const STORAGE_KEYS = {
  CURRENT_UID: "ask_elon_current_uid",
  USER: "ask_elon_user_profile",
  USER_ADMIN_MIGRATED: "ask_elon_admin_role_migrated_v2",
  NOTES_SPEC_MIGRATED: "ask_elon_notes_spec_migrated_v2",
  LOCALE: "ask_elon_locale",
  CASES: "ask_elon_cases",
  FORUM: "ask_elon_qa_v2",
  DOCS: "ask_elon_docs",
  NOTES: "ask_elon_notes",
  CHAT: "ask_elon_chat_history",
  SENT_LETTERS: "ask_elon_sent_letters",
  MESSAGES: "ask_elon_messages",
  CHAT_DRAFT: "ask_elon_chat_draft",
  LETTER_DRAFT: "ask_elon_letter_draft",
  RECENT_UNSAVED_CHATS: "ask_elon_recent_unsaved_chats",
  ADMIN_USERS: "ask_elon_admin_users",
  PROMO_CODES: "ask_elon_promo_codes",
  MARKETING_POPUP: "ask_elon_marketing_popup",
  ADMIN_CHAT_LOGS: "ask_elon_admin_chat_logs",
  VOICE_CONFIG: "ask_elon_voice_config",
  THEME: "ask_elon_theme_mode"
} as const;

const EXTRA_APP_STORAGE_KEYS = [
  CASE_BOX_DOCS_STORAGE_KEY,
  MANUAL_CASE_DOCS_STORAGE_KEY,
  "ask_elon_offline_settings",
  "ask_elon_pending_sync_actions",
  "ask_elon_ai_doc_access",
] as const;

// Device-level settings preserved across account switches and logouts
const PRESERVED_DEVICE_KEYS = new Set<string>([
  STORAGE_KEYS.LOCALE,
  STORAGE_KEYS.THEME,
]);

export const MAX_RECENT_UNSAVED_CHATS = 30;

export function getCurrentStoredUid(): string | null {
  try {
    const val = localStorage.getItem(STORAGE_KEYS.CURRENT_UID);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setCurrentStoredUid(uid: string | null): void {
  try {
    if (uid && uid.trim().length > 0) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_UID, uid.trim());
    } else {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_UID);
    }
  } catch {}
}

export function getScopedStorageKey(baseKey: string, uid?: string | null): string {
  const cleanUid = uid?.trim();
  if (!cleanUid) return baseKey;
  const suffix = baseKey.startsWith("ask_elon_") ? baseKey.slice("ask_elon_".length) : baseKey;
  return `ask_elon_${cleanUid}_${suffix}`;
}

function removeKeyFromStorage(store: Storage | undefined, key: string): void {
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {}
}

function purgeStorageArea(store: Storage | undefined): void {
  if (!store) return;
  try {
    // 1. Explicitly remove every known STORAGE_KEYS entry except device settings (locale & theme)
    Object.values(STORAGE_KEYS).forEach((key) => {
      if (!PRESERVED_DEVICE_KEYS.has(key)) {
        removeKeyFromStorage(store, key);
      }
    });

    // 2. Explicitly remove extra module keys (caseBoxStorage, caseProgress, offline, AI toggle)
    EXTRA_APP_STORAGE_KEYS.forEach((key) => {
      removeKeyFromStorage(store, key);
    });

    // 3. Sweep any remaining ask_elon_* keys (including previous user's ask_elon_<uid>_* keys)
    const keysToDelete: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith("ask_elon_") && !PRESERVED_DEVICE_KEYS.has(k)) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach((k) => removeKeyFromStorage(store, k));
  } catch {}
}

async function purgeAppIndexedDb(): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const idb = window.indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (typeof idb.databases === "function") {
      const dbs = await idb.databases();
      for (const dbInfo of dbs) {
        const name = dbInfo?.name || "";
        // Only delete Ask Elon app-owned IndexedDB databases; never touch Firebase Auth internal DBs
        if (/^ask[_-]elon/i.test(name)) {
          try {
            idb.deleteDatabase(name);
          } catch {}
        }
      }
    }
  } catch {
    // Ignore IndexedDB enumeration errors in restricted browsers
  }
}

/**
 * Clears all localStorage, sessionStorage, Cache Storage, and app IndexedDB data
 * (including legacy keys, migration keys, case box/manual docs keys, and per-user cached keys),
 * keeping ONLY device theme (`ask_elon_theme_mode`) and pre-login selector (`ask_elon_locale`).
 * When `nextUid` is provided, writes `ask_elon_current_uid` after clearing.
 */
export function resetLocalSession(nextUid?: string | null): void {
  if (typeof window !== "undefined") {
    try {
      purgeStorageArea(window.localStorage);
    } catch {}
    try {
      purgeStorageArea(window.sessionStorage);
    } catch {}
    void purgeUserOfflineDataCaches();
    void purgeAppIndexedDb();
  } else {
    try {
      purgeStorageArea(typeof localStorage !== "undefined" ? localStorage : undefined);
      purgeStorageArea(typeof sessionStorage !== "undefined" ? sessionStorage : undefined);
    } catch {}
  }

  if (nextUid && nextUid.trim().length > 0) {
    setCurrentStoredUid(nextUid.trim());
  } else {
    setCurrentStoredUid(null);
  }
}

export function createEmptyUserProfile(
  uid: string = "",
  overrides: Partial<UserProfile> = {}
): UserProfile {
  const cleanUid = uid.trim();
  return {
    id: cleanUid,
    accountId: cleanUid ? `AE-${cleanUid.slice(0, 8).toUpperCase()}` : "",
    fullName: "",
    email: "",
    phone: "",
    homeAddress: "",
    employerName: "",
    companyNumber: "",
    employerAddress: "",
    jobTitle: "",
    startDate: "",
    hourlyRate: 0,
    hoursPerWeek: 0,
    contractType: "permanent",
    industry: "",
    isPro: false,
    free_access: false,
    subscriptionStatus: "free",
    role: "user",
    onboarded: Boolean(cleanUid),
    ...overrides,
  };
}

export function loadUserProfile(
  uid?: string | null,
  options: { demoMode?: boolean } = {}
): UserProfile {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.USER, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw) as UserProfile;
        if (parsed && parsed.id === cleanUid) {
          return {
            ...createEmptyUserProfile(cleanUid),
            ...parsed,
            id: cleanUid,
          };
        }
      }
    } catch {}
    return createEmptyUserProfile(cleanUid);
  }

  if (options.demoMode) {
    return { ...initialUserProfile };
  }
  return createEmptyUserProfile("");
}

export function saveUserProfile(user: UserProfile, uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid || user.id !== cleanUid) return;
  try {
    localStorage.setItem(
      getScopedStorageKey(STORAGE_KEYS.USER, cleanUid),
      JSON.stringify({ ...user, id: cleanUid })
    );
  } catch {}
}

export function loadLocale(uid?: string | null): Locale {
  try {
    const cleanUid = uid?.trim();
    if (cleanUid) {
      const scoped = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.LOCALE, cleanUid));
      if (scoped === "pl" || scoped === "en" || scoped === "ro") return scoped;
    }
    const raw = localStorage.getItem(STORAGE_KEYS.LOCALE);
    if (raw === "pl" || raw === "en" || raw === "ro") return raw;
  } catch {}
  return "pl";
}

export function saveLocale(locale: Locale, uid?: string | null): void {
  try {
    const cleanUid = uid?.trim();
    if (cleanUid) {
      localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.LOCALE, cleanUid), locale);
    } else {
      localStorage.setItem(STORAGE_KEYS.LOCALE, locale);
    }
  } catch {}
}

export function loadCases(
  uid?: string | null,
  options: { demoMode?: boolean } = {}
): WorkplaceCase[] {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.CASES, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item: WorkplaceCase) => item && typeof item.id === "string" && item.userId === cleanUid
          );
        }
      }
    } catch {}
    return [];
  }
  return options.demoMode ? initialCases : [];
}

export function saveCases(cases: WorkplaceCase[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.CASES, cleanUid);
  try {
    const owned = cases.filter((c) => c && c.userId === cleanUid);
    if (owned.length === 0) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(owned));
    }
  } catch {}
}

export function loadForumPosts(uid?: string | null): ForumPost[] {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.FORUM, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
  }
  return initialForumPosts;
}

export function saveForumPosts(posts: ForumPost[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  try {
    localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.FORUM, cleanUid), JSON.stringify(posts));
  } catch {}
}

export function loadDocuments(
  uid?: string | null,
  options: { demoMode?: boolean } = {}
): UserDocument[] {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.DOCS, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item: UserDocument) => item && typeof item.id === "string" && item.userId === cleanUid
          );
        }
      }
    } catch {}
    return [];
  }
  return options.demoMode ? initialDocuments : [];
}

export function saveDocuments(docs: UserDocument[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.DOCS, cleanUid);
  try {
    const owned = docs.filter((d) => d && d.userId === cleanUid);
    if (owned.length === 0) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(owned));
    }
  } catch {}
}

export function loadNotes(
  uid?: string | null,
  options: { demoMode?: boolean } = {}
): WorkplaceNote[] {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.NOTES, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item: WorkplaceNote) => item && typeof item.id === "string" && item.userId === cleanUid
          );
        }
      }
    } catch {}
    return [];
  }
  return options.demoMode ? initialNotes : [];
}

export function saveNotes(notes: WorkplaceNote[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.NOTES, cleanUid);
  try {
    const owned = notes.filter((n) => n && n.userId === cleanUid);
    if (owned.length === 0) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(owned));
    }
  } catch {}
}

export function loadChatHistory(uid?: string | null): ChatMessage[] {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return [];
  try {
    const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.CHAT, cleanUid));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item: ChatMessage) => item && typeof item.id === "string" && item.userId === cleanUid
        );
      }
    }
  } catch {}
  return [];
}

export function saveChatHistory(chat: ChatMessage[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.CHAT, cleanUid);
  try {
    const owned = chat.filter((m) => m && m.id !== "msg_init" && m.userId === cleanUid);
    if (owned.length === 0) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(owned));
    }
  } catch {}
}

export function loadChatDraft(uid?: string | null): string {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return "";
  try {
    return localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.CHAT_DRAFT, cleanUid)) || "";
  } catch {
    return "";
  }
}

export function saveChatDraft(draft: string, uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.CHAT_DRAFT, cleanUid);
  try {
    if (!draft) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, draft);
    }
  } catch {}
}

export function loadLetterDraft(uid?: string | null): SavedLetterDraft | null {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return null;
  try {
    const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.LETTER_DRAFT, cleanUid));
    if (raw) return JSON.parse(raw);
  } catch {}
  return null;
}

export function saveLetterDraft(draft: SavedLetterDraft | null, uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.LETTER_DRAFT, cleanUid);
  try {
    if (!draft) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(draft));
    }
  } catch {}
}

export function loadSentLetters(
  uid?: string | null,
  options: { demoMode?: boolean } = {}
): SentLetter[] {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.SENT_LETTERS, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((item: SentLetter) => item && typeof item.id === "string" && item.userId === cleanUid)
            .map((item: SentLetter) => ensureSentLetterTagged(item));
        }
      }
    } catch {}
    return [];
  }
  return options.demoMode ? initialSentLetters.map((item) => ensureSentLetterTagged(item)) : [];
}

export function saveSentLetters(letters: SentLetter[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.SENT_LETTERS, cleanUid);
  try {
    const owned = letters.filter((l) => l && l.userId === cleanUid);
    if (owned.length === 0) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(owned));
    }
  } catch {}
}

export function loadBroadcastMessages(
  uid?: string | null,
  options: { demoMode?: boolean } = {}
): BroadcastMessage[] {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.MESSAGES, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item: BroadcastMessage) => item && typeof item.id === "string" && item.userId === cleanUid
          );
        }
      }
    } catch {}
    return [];
  }
  return options.demoMode ? initialBroadcastMessages : [];
}

export function saveBroadcastMessages(msgs: BroadcastMessage[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.MESSAGES, cleanUid);
  try {
    const owned = msgs.filter((m) => m && m.userId === cleanUid);
    if (owned.length === 0) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(owned));
    }
  } catch {}
}

/**
 * Classifies a conversation's messages into a topic icon and concise title/preview
 */
export function getDefaultTagsForIconType(iconType: UnsavedChatIconType): ChatSessionTag[] {
  switch (iconType) {
    case "wages":
      return ["Pay Dispute"];
    case "grievance":
      return ["Grievance"];
    case "contract":
      return ["Contract"];
    case "dismissal":
      return ["Dismissal"];
    case "sick_pay":
      return ["Sick Pay"];
    case "settlement":
      return ["Settlement"];
    case "data":
      return ["GDPR"];
    default:
      return [];
  }
}

export function buildRecentUnsavedChatEntry(
  sessionId: string,
  messages: ChatMessage[],
  existingDateISO?: string,
  existingDateLabel?: string,
  existingTags?: ChatSessionTag[],
  existingIsArchived?: boolean,
  existingArchivedAt?: string,
  uid?: string | null
): RecentUnsavedChat | null {
  const cleanUid = uid?.trim() || undefined;
  const scopedMessages = cleanUid
    ? messages.filter((m) => m.id === "msg_init" || m.userId === cleanUid)
    : messages;
  const userMessages = scopedMessages.filter((m) => m.role === "user" && m.text.trim().length > 0);
  if (userMessages.length === 0) return null;

  const firstUserText = userMessages[0].text.trim();
  const lastMsg = scopedMessages[scopedMessages.length - 1];
  const combined = scopedMessages.map((m) => m.text).join(" ").toLowerCase();

  let iconType: UnsavedChatIconType = "general";
  if (/\b(ugod\w*|porozumieni\w*|settlement|section 111a|rekompensat\w*|early conciliation)\b/i.test(combined)) {
    iconType = "settlement";
  } else if (/\b(nadgodzin\w*|wypłat\w*|pensj\w*|payslip\w*|wage\w*|pay|potrąc\w*|deduct\w*|overtime|minimum wage|section 13|funt\w*)\b/i.test(combined)) {
    iconType = "wages";
  } else if (/\b(ssp|ssp1|choro\w*|zasił\w*|sick\w*|lekarz\w*|fit note|zwolnieni\w* lekarsk\w*|wypad\w*)\b/i.test(combined)) {
    iconType = "sick_pay";
  } else if (/\b(zwolni\w*|wyrzuc\w*|wypowiedzeni\w*|dismiss\w*|fired|sacked|redundant|dyscyplin\w*|section 95|section 98)\b/i.test(combined)) {
    iconType = "dismissal";
  } else if (/\b(skarg\w*|grievance|mobbing\w*|bullying|harassment|traktow\w*|bhp|health and safety)\b/i.test(combined)) {
    iconType = "grievance";
  } else if (/\b(sar|rodo|gdpr|dane|data|bramk\w*|clock\w*|akt\w* osobow\w*|records)\b/i.test(combined)) {
    iconType = "data";
  } else if (/\b(umow\w*|contract\w*|grafik\w*|zmian\w*|godzin\w*|urlop\w*|holiday|przerw\w*|break|zero-hours)\b/i.test(combined)) {
    iconType = "contract";
  }

  const now = new Date();
  const dateISO = existingDateISO || now.toISOString().slice(0, 10);
  const dateLabel =
    existingDateLabel ||
    now.toLocaleDateString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  const updatedAtTime =
    lastMsg?.timestamp ||
    now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const cleanTitle =
    firstUserText.length > 54 ? `${firstUserText.slice(0, 52).trim()}…` : firstUserText;
  const rawPreview = (lastMsg?.text || firstUserText).replace(/\[ENGLISH_LETTER_START\][\s\S]*/i, "").trim();
  const cleanPreview =
    rawPreview.length > 76 ? `${rawPreview.slice(0, 74).trim()}…` : rawPreview;

  return {
    id: sessionId,
    userId: cleanUid,
    title: cleanTitle,
    preview: cleanPreview,
    dateISO,
    dateLabel,
    updatedAtTime,
    updatedAtMs: Date.now(),
    iconType,
    tags: existingTags !== undefined ? existingTags : getDefaultTagsForIconType(iconType),
    isArchived: Boolean(existingIsArchived),
    archivedAt: existingArchivedAt,
    messages: scopedMessages,
    messageCount: scopedMessages.length,
  };
}

export function loadRecentUnsavedChats(uid?: string | null): RecentUnsavedChat[] {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return [];
  try {
    const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.RECENT_UNSAVED_CHATS, cleanUid));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (item: RecentUnsavedChat) =>
              item &&
              typeof item.id === "string" &&
              !item.id.startsWith("unsaved_seed_") &&
              item.userId === cleanUid
          )
          .slice(0, MAX_RECENT_UNSAVED_CHATS)
          .map((item: RecentUnsavedChat) => ({
            ...item,
            tags: Array.isArray(item.tags) ? item.tags : getDefaultTagsForIconType(item.iconType),
            isArchived: Boolean(item.isArchived),
          }));
      }
    }
  } catch {}
  return [];
}

export function saveRecentUnsavedChats(chats: RecentUnsavedChat[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  const scopedKey = getScopedStorageKey(STORAGE_KEYS.RECENT_UNSAVED_CHATS, cleanUid);
  try {
    const owned = chats
      .filter((c) => c && c.userId === cleanUid)
      .slice(0, MAX_RECENT_UNSAVED_CHATS);
    if (owned.length === 0) {
      localStorage.removeItem(scopedKey);
    } else {
      localStorage.setItem(scopedKey, JSON.stringify(owned));
    }
  } catch {}
}

/**
 * Inserts or updates an unsaved conversation in the history list, keeping up to 10 active chats and preserving archived cases
 */
export function upsertRecentUnsavedChat(
  currentList: RecentUnsavedChat[],
  sessionId: string,
  messages: ChatMessage[],
  uid?: string | null
): RecentUnsavedChat[] {
  const cleanUid = uid?.trim() || null;
  const existing = currentList.find((c) => c.id === sessionId);
  const entry = buildRecentUnsavedChatEntry(
    sessionId,
    messages,
    existing?.dateISO,
    existing?.dateLabel,
    existing?.tags,
    existing?.isArchived,
    existing?.archivedAt,
    cleanUid
  );
  if (!entry) return currentList;

  const filtered = currentList.filter((c) => c.id !== sessionId);
  const merged = [entry, ...filtered];
  const activeItems = merged.filter((c) => !c.isArchived).slice(0, 10);
  const archivedItems = merged.filter((c) => c.isArchived).slice(0, 20);
  const next = [...activeItems, ...archivedItems].slice(0, MAX_RECENT_UNSAVED_CHATS);
  if (cleanUid) {
    saveRecentUnsavedChats(next, cleanUid);
  }
  return next;
}

export function loadAdminUsers(isAdmin: boolean = false, uid?: string | null): AdminManagedUser[] {
  if (!isAdmin) return [];
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.ADMIN_USERS, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
  }
  return initialAdminUsers;
}

export function saveAdminUsers(users: AdminManagedUser[], uid?: string | null, isAdmin: boolean = false): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid || !isAdmin) return;
  try {
    localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.ADMIN_USERS, cleanUid), JSON.stringify(users));
  } catch {}
}

export function loadPromoCodes(uid?: string | null): PromoCodeItem[] {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.PROMO_CODES, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
  }
  return initialPromoCodes;
}

export function savePromoCodes(codes: PromoCodeItem[], uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  try {
    localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.PROMO_CODES, cleanUid), JSON.stringify(codes));
  } catch {}
}

export function loadMarketingPopupConfig(uid?: string | null): MarketingPopupConfig {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.MARKETING_POPUP, cleanUid));
      if (raw) {
        return { ...initialMarketingPopupConfig, ...JSON.parse(raw) };
      }
    } catch {}
  }
  return initialMarketingPopupConfig;
}

export function saveMarketingPopupConfig(config: MarketingPopupConfig, uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  try {
    localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.MARKETING_POPUP, cleanUid), JSON.stringify(config));
  } catch {}
}

export function loadAdminChatDeliveryLogs(isAdmin: boolean = false, uid?: string | null): AdminChatDeliveryLog[] {
  if (!isAdmin) return [];
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return [];
  try {
    const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.ADMIN_CHAT_LOGS, cleanUid));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveAdminChatDeliveryLogs(logs: AdminChatDeliveryLog[], uid?: string | null, isAdmin: boolean = false): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid || !isAdmin) return;
  try {
    localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.ADMIN_CHAT_LOGS, cleanUid), JSON.stringify(logs));
  } catch {}
}

export const defaultVoiceConfig: ElonVoiceConfig = {
  preset: "young_professional",
  pitch: 0.98,
  speed: 1.0,
  autoReadAloud: true,
};

export function loadVoiceConfig(uid?: string | null): ElonVoiceConfig {
  const cleanUid = uid?.trim() || null;
  if (cleanUid) {
    try {
      const raw = localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.VOICE_CONFIG, cleanUid));
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...defaultVoiceConfig, ...parsed };
      }
    } catch {}
  }
  return defaultVoiceConfig;
}

export function saveVoiceConfig(config: ElonVoiceConfig, uid?: string | null): void {
  const cleanUid = uid?.trim() || null;
  if (!cleanUid) return;
  try {
    localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.VOICE_CONFIG, cleanUid), JSON.stringify(config));
  } catch {}
}

export function loadThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.THEME);
    if (raw === "light" || raw === "dark") return raw;
  } catch {}
  return "dark";
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, mode);
  } catch {}
}

export function resetAllData(): void {
  resetLocalSession(null);
  try {
    localStorage.removeItem(STORAGE_KEYS.LOCALE);
    localStorage.removeItem(STORAGE_KEYS.THEME);
  } catch {}
}

export function clearUserSessionOnLogout(): void {
  resetLocalSession(null);
}
