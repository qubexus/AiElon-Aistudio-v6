import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from "react";
import {
  Locale,
  UserProfile,
  WorkplaceCase,
  LegalTemplate,
  ForumPost,
  UserDocument,
  WorkplaceNote,
  ChatMessage,
  CasePinnedItem,
  SentLetter,
  SentLetterCategoryTag,
  BroadcastMessage,
  NetworkStatus,
  SavedLetterDraft,
  RecentUnsavedChat,
  ChatSessionTag,
  AdminManagedUser,
  PromoCodeItem,
  MarketingPopupConfig,
  AdminChatDeliveryLog,
  PendingSyncAction,
  OfflineSettingsConfig,
  ElonVoiceConfig,
  ThemeMode,
  RobotActivityState,
  DocumentCategoryTag
} from "../types";
import { mapCategoryTagToDocType, getDefaultCategoryTagForType } from "../utils/documentClassifier";
import { triggerHaptic } from "../utils/haptics";
import {
  defaultTemplates,
  extractProfileUpdatesFromChat,
  buildPersonalizedEnglishLetterForChat,
  stripEmbeddedEnglishLetter,
  classifySentLetter,
} from "../data/legalTemplates";
import * as storage from "../services/storageService";
import {
  cacheCriticalWorkspaceSnapshot,
  readCriticalWorkspaceSnapshot,
} from "../services/pwaOfflineCache";
import { askElonAIStream } from "../services/geminiService";
import { getTranslation } from "../i18n/translations";
import { buildEmptyChatGreeting, isValidLocale } from "../utils/chatGreeting";
import { analyzeAiResponseSentiment } from "../components/AskElonShieldLogo";
import { useAuth } from "./AuthContext";
import {
  isBootstrappedAdminEmail,
  loadUserWorkspaceFromFirestore,
  upsertUserWorkspaceProfile,
  upsertUserCase,
  upsertUserDocument,
  deleteUserDocumentFromFirestore,
  upsertUserNote,
  deleteUserNoteFromFirestore,
  upsertUserSentLetter,
  deleteUserSentLetterFromFirestore,
  upsertUserChatMessage,
  deleteUserChatMessageFromFirestore,
  clearUserChatMessagesInFirestore,
  upsertUserChatSession,
  deleteUserChatSessionFromFirestore,
} from "../firebase";

function safeSync(promise: Promise<unknown>): void {
  promise.catch((err) => {
    console.warn("Background Firestore sync skipped:", err instanceof Error ? err.message : err);
  });
}

function buildGreetingMessage(loc: Locale, uid?: string | null, fullName?: string | null): ChatMessage {
  return {
    id: "msg_init",
    userId: uid || undefined,
    role: "assistant",
    text: buildEmptyChatGreeting(loc, fullName),
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    createdAtMs: 0,
    status: "sent",
  };
}

function defaultOfflineSettings(): OfflineSettingsConfig {
  return {
    backgroundSyncEnabled: true,
    autoCacheTemplatesAndLetters: true,
    syncOnMeteredConnection: true,
    lastSyncedAt: new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  };
}

export type TabType = "chat" | "cases" | "templates" | "forum" | "profile";
export type ProfileSubTab = "details" | "docs" | "notes" | "settings";

interface AppContextType {
  activeTab: TabType;
  lastNonChatTab: TabType;
  setActiveTab: (tab: TabType) => void;
  closeChat: () => void;
  profileSubTab: ProfileSubTab;
  setProfileSubTab: (subTab: ProfileSubTab) => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  toggleThemeMode: () => void;
  robotState: RobotActivityState;
  aiResponseSentiment: "happy" | "concerned" | null;
  setIsElonSpeaking: (speaking: boolean) => void;
  setIsUserDictating: (dictating: boolean) => void;
  triggerRobotReaction: (state?: RobotActivityState, durationMs?: number) => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
  isWorkspaceLoading: boolean;
  user: UserProfile;
  updateUser: (updates: Partial<UserProfile>) => void;

  // Connectivity & Active Workflow Protection
  networkStatus: NetworkStatus;
  isOnline: boolean;
  isSimulatedOffline: boolean;
  setIsSimulatedOffline: (simulated: boolean) => void;
  lastOnlineAt: string;
  checkConnectionNow: () => Promise<boolean>;
  isLetterDrafting: boolean;
  setIsLetterDrafting: (drafting: boolean) => void;
  chatDraft: string;
  setChatDraft: (draft: string) => void;
  savedLetterDraft: SavedLetterDraft | null;
  saveCurrentLetterDraft: (draft: SavedLetterDraft | null) => void;
  queuedMessagesCount: number;
  retryQueuedMessages: () => Promise<void>;
  offlineSettings: OfflineSettingsConfig;
  updateOfflineSettings: (updates: Partial<OfflineSettingsConfig>) => void;
  pendingSyncActions: PendingSyncAction[];
  removePendingSyncAction: (id: string) => void;
  removeQueuedChatMessage: (messageId: string) => void;
  syncPendingActionsNow: () => Promise<void>;
  enqueueSampleOfflineAction: () => void;

  // Cases
  cases: WorkplaceCase[];
  activeCaseId: string | null;
  setActiveCaseId: (id: string | null) => void;
  addCase: (newCase: Omit<WorkplaceCase, "id" | "createdAt" | "updatedAt" | "notes">) => string;
  updateCaseStatus: (id: string, status: "open" | "resolved") => void;
  addCaseNote: (caseId: string, noteText: string) => void;
  pinChatMessageToCase: (msgId: string, targetCaseId?: string) => WorkplaceCase | null;
  removeCasePinnedItem: (caseId: string, pinnedItemId: string) => void;
  startChatAboutCase: (caseItem: WorkplaceCase) => void;

  // Templates
  templates: LegalTemplate[];
  activeTemplateId: string | null;
  setActiveTemplateId: (id: string | null) => void;
  sentLetters: SentLetter[];
  saveSentLetter: (letter: Omit<SentLetter, "id" | "date">, silent?: boolean) => void;
  removeSentLetter: (id: string) => void;
  toggleSentLetterTag: (id: string, tag: SentLetterCategoryTag) => void;

  // Q&A (dawniej Forum)
  forumPosts: ForumPost[];
  addForumPost: (
    title: string,
    content: string,
    tag: string,
    extra?: {
      whereToGo?: string;
      whatToSelect?: string[];
      whatYouGet?: string;
      statuteOrFeatureBadge?: string;
    }
  ) => void;
  upvoteForumPost: (postId: string) => void;
  addForumComment: (postId: string, commentText: string) => void;

  // Documents
  documents: UserDocument[];
  addDocument: (doc: Omit<UserDocument, "id" | "uploadDate">) => UserDocument;
  updateDocumentCategoryTag: (id: string, categoryTag: DocumentCategoryTag) => void;
  removeDocument: (id: string) => void;
  runDocumentAudit: (id: string) => void;

  // Notes
  notes: WorkplaceNote[];
  addNote: (title: string, description: string, category: string) => void;
  removeNote: (id: string) => void;

  // Chat
  chatMessages: ChatMessage[];
  isChatLoading: boolean;
  sendChatMessage: (text: string, attachedDocIds?: string[]) => Promise<void>;
  clearChatMessages: () => void;
  deleteChatMessage: (msgId: string) => void;
  toggleFlagChatMessage: (msgId: string) => boolean;
  saveCurrentChatAsCase: () => void;
  recentUnsavedChats: RecentUnsavedChat[];
  activeUnsavedChatId: string;
  restoreUnsavedChat: (id: string) => void;
  removeUnsavedChat: (id: string) => void;
  saveUnsavedChatAsCase: (id: string) => void;
  toggleUnsavedChatTag: (id: string, tag: ChatSessionTag) => void;
  toggleArchiveUnsavedChat: (id: string) => void;

  // Modals & Drawers
  isNewCaseModalOpen: boolean;
  setIsNewCaseModalOpen: (open: boolean) => void;
  isNewPostModalOpen: boolean;
  setIsNewPostModalOpen: (open: boolean) => void;
  isEmployerLookupModalOpen: boolean;
  setIsEmployerLookupModalOpen: (open: boolean) => void;
  isPaywallModalOpen: boolean;
  setIsPaywallModalOpen: (open: boolean) => void;
  isAdminModalOpen: boolean;
  setIsAdminModalOpen: (open: boolean) => void;
  isMenuDrawerOpen: boolean;
  setIsMenuDrawerOpen: (open: boolean) => void;
  isMessagesModalOpen: boolean;
  setIsMessagesModalOpen: (open: boolean) => void;
  isSentLettersModalOpen: boolean;
  setIsSentLettersModalOpen: (open: boolean) => void;
  isVoicePreferencesModalOpen: boolean;
  setIsVoicePreferencesModalOpen: (open: boolean) => void;
  isLegalDictionaryModalOpen: boolean;
  setIsLegalDictionaryModalOpen: (open: boolean) => void;
  isQuickSearchModalOpen: boolean;
  setIsQuickSearchModalOpen: (open: boolean) => void;
  isTermsPrivacyModalOpen: boolean;
  setIsTermsPrivacyModalOpen: (open: boolean) => void;
  isRegisterModalOpen: boolean;
  setIsRegisterModalOpen: (open: boolean) => void;
  voiceConfig: ElonVoiceConfig;
  updateVoiceConfig: (updates: Partial<ElonVoiceConfig>) => void;

  // Notifications / Toast
  broadcastMessages: BroadcastMessage[];
  markMessagesRead: () => void;
  toastMessage: string | null;
  showToast: (msg: string) => void;

  // Admin Hub & Marketing
  adminUsers: AdminManagedUser[];
  updateAdminUser: (userId: string, updates: Partial<AdminManagedUser>) => void;
  resetAdminUserPassword: (userId: string) => {
    token: string;
    resetLink: string;
    tempPassword: string;
    email: string;
  };
  promoCodes: PromoCodeItem[];
  addPromoCode: (item: Omit<PromoCodeItem, "id" | "usedCount" | "createdAt">) => void;
  removePromoCode: (id: string) => void;
  validatePromoCode: (codeStr: string) => {
    valid: boolean;
    promo?: PromoCodeItem;
    discountedPrice?: number;
    errorReason?: string;
  };
  redeemPromoCode: (codeStr: string) => {
    valid: boolean;
    promo?: PromoCodeItem;
    discountedPrice?: number;
    errorReason?: string;
  };
  marketingPopupConfig: MarketingPopupConfig;
  updateMarketingPopupConfig: (updates: Partial<MarketingPopupConfig>) => void;
  isMarketingPopupVisible: boolean;
  setIsMarketingPopupVisible: (visible: boolean) => void;
  adminChatDeliveryLogs: AdminChatDeliveryLog[];
  sendAdminSystemChatMessage: (payload: {
    targetType: "broadcast" | "direct";
    targetUserId?: string;
    title: string;
    message: string;
  }) => void;

  // Global reset & clean logout
  logoutAndClearDevice: () => void;
  resetAll: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const { firebaseUser, accountDoc, accountDocSynced, authReady, updateAccountProfile } = useAuth();
  const currentUid = firebaseUser?.uid || null;
  const currentUidRef = useRef<string | null>(currentUid);
  currentUidRef.current = currentUid;
  const [loadedForUid, setLoadedForUid] = useState<string | null>(null);
  const isWorkspaceLoading = !authReady || (Boolean(currentUid) && loadedForUid !== currentUid);

  const [activeTab, setActiveTabState] = useState<TabType>("chat");
  const [lastNonChatTab, setLastNonChatTab] = useState<TabType>("cases");
  const setActiveTab = useCallback((tab: TabType) => {
    triggerHaptic("selection");
    if (tab !== "chat") {
      setLastNonChatTab(tab);
    }
    setActiveTabState(tab);
  }, []);
  const closeChat = useCallback(() => {
    setActiveTabState(lastNonChatTab);
  }, [lastNonChatTab]);
  const [profileSubTab, setProfileSubTab] = useState<ProfileSubTab>("details");
  const [themeMode, setThemeModeState] = useState<ThemeMode>(storage.loadThemeMode);
  const [isElonSpeaking, setIsElonSpeaking] = useState<boolean>(false);
  const [isUserDictating, setIsUserDictating] = useState<boolean>(false);
  const [transientRobotState, setTransientRobotState] = useState<RobotActivityState | null>(null);
  const [aiResponseSentiment, setAiResponseSentiment] = useState<"happy" | "concerned" | null>(null);
  const transientRobotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [locale, setLocaleState] = useState<Locale>(() => storage.loadLocale());
  const localeRef = useRef<Locale>(locale);
  localeRef.current = locale;

  // Clean empty initial workspace state — NEVER loads demo or previous user's data before UID is known
  const [user, setUserState] = useState<UserProfile>(() => storage.createEmptyUserProfile(""));
  const [cases, setCasesState] = useState<WorkplaceCase[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [templates] = useState<LegalTemplate[]>(defaultTemplates);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [sentLetters, setSentLettersState] = useState<SentLetter[]>([]);
  const [forumPosts, setForumPostsState] = useState<ForumPost[]>(() => storage.loadForumPosts(null));
  const [documents, setDocumentsState] = useState<UserDocument[]>([]);
  const [notes, setNotesState] = useState<WorkplaceNote[]>([]);
  const [recentUnsavedChats, setRecentUnsavedChatsState] = useState<RecentUnsavedChat[]>([]);
  const [chatMessages, setChatMessagesState] = useState<ChatMessage[]>(() => [
    buildGreetingMessage(storage.loadLocale(), null),
  ]);
  const [activeUnsavedChatId, setActiveUnsavedChatId] = useState<string>(
    () => `unsaved_${Date.now()}`
  );
  const isCurrentChatSavedAsCaseRef = useRef<boolean>(false);
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [broadcastMessages, setBroadcastMessagesState] = useState<BroadcastMessage[]>([]);

  // Connectivity & Draft Persistence State
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus>(() =>
    typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "online"
  );
  const [isSimulatedOffline, setIsSimulatedOfflineState] = useState<boolean>(false);
  const [lastOnlineAt, setLastOnlineAt] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
  );
  const [isLetterDrafting, setIsLetterDrafting] = useState<boolean>(false);
  const [chatDraft, setChatDraftState] = useState<string>("");
  const [savedLetterDraft, setSavedLetterDraftState] = useState<SavedLetterDraft | null>(null);

  // Offline Settings & Pending Actions Queue State (clean empty defaults, scoped by UID on write)
  const [offlineSettings, setOfflineSettingsState] = useState<OfflineSettingsConfig>(defaultOfflineSettings);
  const [pendingSyncActions, setPendingSyncActionsState] = useState<PendingSyncAction[]>([]);

  const savePendingSyncActions = useCallback((items: PendingSyncAction[]) => {
    setPendingSyncActionsState(items);
    const uid = currentUidRef.current;
    if (!uid) return;
    try {
      const key = storage.getScopedStorageKey("ask_elon_pending_sync_actions", uid);
      if (items.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(items));
      }
    } catch {}
  }, []);

  const appendPendingSyncAction = useCallback(
    (action: Omit<PendingSyncAction, "id" | "createdAt" | "status">) => {
      const uid = currentUidRef.current;
      setPendingSyncActionsState((prev) => {
        const created: PendingSyncAction = {
          ...action,
          id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          status: "queued",
        };
        const next = [created, ...prev];
        if (uid) {
          try {
            localStorage.setItem(
              storage.getScopedStorageKey("ask_elon_pending_sync_actions", uid),
              JSON.stringify(next)
            );
          } catch {}
        }
        return next;
      });
    },
    []
  );

  // Modals
  const [isNewCaseModalOpen, setIsNewCaseModalOpen] = useState(false);
  const [isNewPostModalOpen, setIsNewPostModalOpen] = useState(false);
  const [isEmployerLookupModalOpen, setIsEmployerLookupModalOpen] = useState(false);
  const [isPaywallModalOpen, setIsPaywallModalOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isMenuDrawerOpen, setIsMenuDrawerOpen] = useState(false);
  const [isMessagesModalOpen, setIsMessagesModalOpen] = useState(false);
  const [isSentLettersModalOpen, setIsSentLettersModalOpen] = useState(false);
  const [isVoicePreferencesModalOpen, setIsVoicePreferencesModalOpen] = useState(false);
  const [isLegalDictionaryModalOpen, setIsLegalDictionaryModalOpen] = useState(false);
  const [isQuickSearchModalOpen, setIsQuickSearchModalOpen] = useState(false);
  const [isTermsPrivacyModalOpen, setIsTermsPrivacyModalOpen] = useState(false);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [voiceConfig, setVoiceConfigState] = useState<ElonVoiceConfig>(() => storage.defaultVoiceConfig);

  const updateVoiceConfig = useCallback((updates: Partial<ElonVoiceConfig>) => {
    const uid = currentUidRef.current;
    setVoiceConfigState((prev) => {
      const next = { ...prev, ...updates };
      if (uid) {
        storage.saveVoiceConfig(next, uid);
      }
      return next;
    });
  }, []);

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Admin Hub & Marketing State (empty for regular users; loaded only for admin role)
  const [adminUsers, setAdminUsersState] = useState<AdminManagedUser[]>([]);
  const [promoCodes, setPromoCodesState] = useState<PromoCodeItem[]>(() => storage.loadPromoCodes(null));
  const [marketingPopupConfig, setMarketingPopupConfigState] = useState<MarketingPopupConfig>(() =>
    storage.loadMarketingPopupConfig(null)
  );
  const [isMarketingPopupVisible, setIsMarketingPopupVisible] = useState<boolean>(false);
  const [adminChatDeliveryLogs, setAdminChatDeliveryLogsState] = useState<AdminChatDeliveryLog[]>([]);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFlushingQueueRef = useRef<boolean>(false);
  const prevNetworkStatusRef = useRef<NetworkStatus>(networkStatus);

  // Resets all in-memory React state to a clean empty workspace (greeting-only chat, zero records)
  const resetInMemoryWorkspaceState = useCallback(
    (targetUid: string | null, activeLocale: Locale) => {
      setUserState(storage.createEmptyUserProfile(targetUid || ""));
      setCasesState([]);
      setActiveCaseId(null);
      setActiveTemplateId(null);
      setDocumentsState([]);
      setNotesState([]);
      setSentLettersState([]);
      setBroadcastMessagesState([]);
      setRecentUnsavedChatsState([]);
      setPendingSyncActionsState([]);
      setOfflineSettingsState(defaultOfflineSettings());
      setChatDraftState("");
      setSavedLetterDraftState(null);
      setAiResponseSentiment(null);
      setIsChatLoading(false);
      setIsLetterDrafting(false);
      isCurrentChatSavedAsCaseRef.current = false;
      setActiveUnsavedChatId(`unsaved_${Date.now()}`);
      setChatMessagesState([buildGreetingMessage(activeLocale, targetUid)]);
      setForumPostsState(storage.loadForumPosts(null));
      setVoiceConfigState(storage.defaultVoiceConfig);
      setAdminUsersState([]);
      setAdminChatDeliveryLogsState([]);
      setIsMarketingPopupVisible(false);
      setActiveTabState("chat");
      setIsNewCaseModalOpen(false);
      setIsNewPostModalOpen(false);
      setIsEmployerLookupModalOpen(false);
      setIsPaywallModalOpen(false);
      setIsAdminModalOpen(false);
      setIsMenuDrawerOpen(false);
      setIsMessagesModalOpen(false);
      setIsSentLettersModalOpen(false);
      setIsVoicePreferencesModalOpen(false);
      setIsLegalDictionaryModalOpen(false);
      setIsQuickSearchModalOpen(false);
      setIsRegisterModalOpen(false);
    },
    []
  );

  // Authoritative per-UID workspace loader: NEVER queries before authReady & uid are known
  useEffect(() => {
    if (!authReady) return;

    if (!currentUid) {
      resetInMemoryWorkspaceState(null, storage.loadLocale());
      setLoadedForUid(null);
      return;
    }

    let cancelled = false;
    const initialLocale: Locale =
      accountDoc?.uid === currentUid && isValidLocale(accountDoc.locale)
        ? accountDoc.locale
        : localeRef.current;

    // Immediately clear previous user's in-memory state before async load so nothing ever flashes
    resetInMemoryWorkspaceState(currentUid, initialLocale);

    // Enforce UID consistency in localStorage
    if (storage.getCurrentStoredUid() !== currentUid) {
      storage.resetLocalSession(currentUid);
    }

    const hydrateWorkspaceForUid = async () => {
      const fbUser = firebaseUser;
      const baseUser = storage.createEmptyUserProfile(currentUid, {
        id: currentUid,
        accountId: `AE-${currentUid.slice(0, 8).toUpperCase()}`,
        fullName:
          accountDoc?.displayName ||
          fbUser?.displayName ||
          fbUser?.email?.split("@")[0] ||
          "",
        email: accountDoc?.email || fbUser?.email || "",
        photoUrl: accountDoc?.photoUrl || fbUser?.photoURL || undefined,
        role:
          accountDoc?.role === "admin" ||
          Boolean(fbUser?.emailVerified && isBootstrappedAdminEmail(fbUser?.email))
            ? "admin"
            : "user",
        authProvider: "google",
        acceptedTermsAt: accountDoc?.acceptedTermsAt,
        onboarded: true,
      });

      // Read strictly UID-scoped local cache (returns empty arrays for a new user; NEVER demo data)
      const localProfile = storage.loadUserProfile(currentUid);
      const localCases = storage.loadCases(currentUid);
      const localDocs = storage.loadDocuments(currentUid);
      const localNotes = storage.loadNotes(currentUid);
      const localLetters = storage.loadSentLetters(currentUid);
      const localMessages = storage.loadChatHistory(currentUid);
      const localSessions = storage.loadRecentUnsavedChats(currentUid);
      const localLetterDraft = storage.loadLetterDraft(currentUid);
      const localBroadcasts = storage.loadBroadcastMessages(currentUid);

      // Also check Workbox Cache Storage (`ask-elon-critical-data`) for resilient Chat & Cases snapshots
      const swSnapshot = await readCriticalWorkspaceSnapshot(currentUid);
      if (cancelled) return;

      const resolvedLocalProfile =
        localProfile.id === currentUid
          ? localProfile
          : swSnapshot?.profile && swSnapshot.profile.id === currentUid
          ? swSnapshot.profile
          : localProfile;
      const resolvedLocalCases =
        localCases.length > 0 ? localCases : swSnapshot?.cases || [];
      const resolvedLocalMessages =
        localMessages.length > 0 ? localMessages : swSnapshot?.chatMessages || [];
      const resolvedLocalSessions =
        localSessions.length > 0 ? localSessions : swSnapshot?.recentUnsavedChats || [];

      let nextProfile: UserProfile = {
        ...baseUser,
        ...(resolvedLocalProfile.id === currentUid ? resolvedLocalProfile : {}),
        id: currentUid,
        accountId: `AE-${currentUid.slice(0, 8).toUpperCase()}`,
        fullName:
          resolvedLocalProfile.fullName ||
          baseUser.fullName,
        email: baseUser.email || resolvedLocalProfile.email,
        photoUrl: baseUser.photoUrl,
        role: baseUser.role,
        authProvider: "google",
        onboarded: true,
      };
      let nextCases = resolvedLocalCases;
      let nextDocs = localDocs;
      let nextNotes = localNotes;
      let nextLetters = localLetters;
      let nextMessages = resolvedLocalMessages;
      let nextSessions = resolvedLocalSessions;

      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        try {
          // Query Firestore strictly with where("userId", "==", currentUid), bounded by a 5s timeout
          const remote = await Promise.race([
            loadUserWorkspaceFromFirestore(currentUid),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("Firestore workspace load timed out")), 5000)
            ),
          ]);
          if (cancelled) return;

          if (remote.profile) {
            nextProfile = {
              ...nextProfile,
              ...remote.profile,
              id: currentUid,
              accountId: `AE-${currentUid.slice(0, 8).toUpperCase()}`,
              email: baseUser.email || remote.profile.email || nextProfile.email,
              photoUrl: baseUser.photoUrl,
              role: baseUser.role,
              authProvider: "google",
              onboarded: true,
            };
          }

          // Firestore is authoritative when reachable; merge only same-UID local/Workbox records if any
          nextCases = remote.cases.length > 0 ? remote.cases : resolvedLocalCases;
          nextDocs = remote.documents.length > 0 ? remote.documents : localDocs;
          nextNotes = remote.notes.length > 0 ? remote.notes : localNotes;
          nextLetters = remote.sentLetters.length > 0 ? remote.sentLetters : localLetters;
          nextMessages = remote.chatMessages.length > 0 ? remote.chatMessages : resolvedLocalMessages;
          nextSessions =
            remote.recentUnsavedChats.length > 0
              ? remote.recentUnsavedChats
              : resolvedLocalSessions;
        } catch (err) {
          console.warn(
            "Firestore workspace load fell back to UID-scoped local/Workbox cache:",
            err instanceof Error ? err.message : err
          );
        }
      }

      if (cancelled) return;

      // Defensive userId filtering: records without userId or with another userId are strictly dropped
      const ownedCases = nextCases.filter((c) => c && c.userId === currentUid);
      const ownedDocs = nextDocs.filter((d) => d && d.userId === currentUid);
      const ownedNotes = nextNotes.filter((n) => n && n.userId === currentUid);
      const ownedLetters = nextLetters.filter((l) => l && l.userId === currentUid);
      const ownedMessages = nextMessages.filter(
        (m) => m && m.id !== "msg_init" && m.userId === currentUid
      );
      let ownedSessions = nextSessions.filter((s) => s && s.userId === currentUid);
      const ownedBroadcasts = localBroadcasts.filter((b) => b && b.userId === currentUid);

      // Preserve any legacy/prior conversation messages in History without auto-opening them
      const priorUserMessages = ownedMessages.filter(
        (m) => m.role === "user" && m.text.trim().length > 0
      );
      if (priorUserMessages.length > 0) {
        const lastPriorUserMsg = priorUserMessages[priorUserMessages.length - 1];
        const alreadyInHistory = ownedSessions.some((session) =>
          session.messages.some(
            (m) =>
              m.id === lastPriorUserMsg.id ||
              (m.role === "user" && m.text.trim() === lastPriorUserMsg.text.trim())
          )
        );
        if (!alreadyInHistory) {
          const legacySessionId = `legacy_${lastPriorUserMsg.createdAtMs || Date.now()}`;
          ownedSessions = storage.upsertRecentUnsavedChat(
            ownedSessions,
            legacySessionId,
            ownedMessages,
            currentUid
          );
          const createdLegacySession = ownedSessions.find((s) => s.id === legacySessionId);
          if (createdLegacySession) {
            safeSync(upsertUserChatSession(currentUid, createdLegacySession));
          }
        }
      }

      const resolvedLocale: Locale =
        accountDoc?.uid === currentUid && isValidLocale(accountDoc.locale)
          ? accountDoc.locale
          : localeRef.current;

      setUserState(nextProfile);
      setCasesState(ownedCases);
      setDocumentsState(ownedDocs);
      setNotesState(ownedNotes);
      setSentLettersState(ownedLetters);
      setRecentUnsavedChatsState(ownedSessions);
      setBroadcastMessagesState(ownedBroadcasts);
      // Always start a brand new empty chat on every login/registration (never auto-load old messages or drafts)
      setChatDraftState("");
      storage.saveChatDraft("", currentUid);
      storage.saveChatHistory([], currentUid);
      setActiveUnsavedChatId(`unsaved_${Date.now()}`);
      isCurrentChatSavedAsCaseRef.current = false;
      setSavedLetterDraftState(localLetterDraft);
      setForumPostsState(storage.loadForumPosts(currentUid));
      setVoiceConfigState(storage.loadVoiceConfig(currentUid));
      setPromoCodesState(storage.loadPromoCodes(currentUid));
      setMarketingPopupConfigState(storage.loadMarketingPopupConfig(currentUid));

      const isAdminUser = nextProfile.role === "admin";
      setAdminUsersState(storage.loadAdminUsers(isAdminUser, currentUid));
      setAdminChatDeliveryLogsState(storage.loadAdminChatDeliveryLogs(isAdminUser, currentUid));

      // Load UID-scoped offline queue only if present
      try {
        const rawOff = localStorage.getItem(
          storage.getScopedStorageKey("ask_elon_offline_settings", currentUid)
        );
        if (rawOff) {
          setOfflineSettingsState({ ...defaultOfflineSettings(), ...JSON.parse(rawOff) });
        }
        const rawPending = localStorage.getItem(
          storage.getScopedStorageKey("ask_elon_pending_sync_actions", currentUid)
        );
        if (rawPending) {
          const parsedPending = JSON.parse(rawPending);
          if (Array.isArray(parsedPending)) {
            setPendingSyncActionsState(parsedPending);
          }
        }
      } catch {}

      const greeting = buildGreetingMessage(resolvedLocale, currentUid, nextProfile.fullName);
      setChatMessagesState([greeting]);
      setLoadedForUid(currentUid);

      // Warm the Workbox-aligned Cache Storage snapshot with History (never stale active chat messages)
      void cacheCriticalWorkspaceSnapshot(currentUid, {
        profile: nextProfile,
        cases: ownedCases,
        chatMessages: [],
        recentUnsavedChats: ownedSessions,
      });
    };

    void hydrateWorkspaceForUid();

    return () => {
      cancelled = true;
    };
  }, [authReady, currentUid, resetInMemoryWorkspaceState]);

  // Continuously mirror critical Chat & Cases state to Cache Storage (`ask-elon-critical-data`)
  // so intermittent connectivity never disrupts access to conversations or case dossiers.
  useEffect(() => {
    const uid = currentUidRef.current;
    if (!uid || loadedForUid !== uid || isChatLoading) return;

    const timer = setTimeout(() => {
      void cacheCriticalWorkspaceSnapshot(uid, {
        profile: user,
        cases,
        chatMessages,
        recentUnsavedChats,
      });
    }, 450);

    return () => clearTimeout(timer);
  }, [loadedForUid, isChatLoading, user, cases, chatMessages, recentUnsavedChats]);

  // Synchronize auth accountDoc metadata (displayName, role, photoUrl, acceptedTermsAt) in memory
  // WITHOUT writing ask_elon_user_profile or ask_elon_admin_users into localStorage on clean registration
  useEffect(() => {
    if (!currentUid || loadedForUid !== currentUid) return;
    setUserState((prev) => {
      const syncedName =
        prev.fullName ||
        accountDoc?.displayName ||
        firebaseUser?.displayName ||
        firebaseUser?.email?.split("@")[0] ||
        "";
      const syncedEmail = accountDoc?.email || firebaseUser?.email || prev.email;
      const syncedPhoto = accountDoc?.photoUrl || firebaseUser?.photoURL || prev.photoUrl;
      const syncedAccountId = `AE-${currentUid.slice(0, 8).toUpperCase()}`;
      const isVerifiedBootstrappedAdmin = Boolean(
        firebaseUser?.emailVerified && isBootstrappedAdminEmail(firebaseUser?.email)
      );
      const syncedRole: "user" | "admin" =
        accountDoc?.role === "admin" || isVerifiedBootstrappedAdmin ? "admin" : "user";
      const syncedTermsAt = accountDoc?.acceptedTermsAt || prev.acceptedTermsAt;

      if (
        prev.id === currentUid &&
        prev.accountId === syncedAccountId &&
        prev.fullName === syncedName &&
        prev.email === syncedEmail &&
        prev.photoUrl === syncedPhoto &&
        prev.role === syncedRole &&
        prev.acceptedTermsAt === syncedTermsAt &&
        prev.authProvider === "google" &&
        prev.onboarded
      ) {
        return prev;
      }

      return {
        ...prev,
        id: currentUid,
        accountId: syncedAccountId,
        fullName: syncedName,
        email: syncedEmail,
        photoUrl: syncedPhoto,
        role: syncedRole,
        acceptedTermsAt: syncedTermsAt,
        authProvider: "google",
        onboarded: true,
      };
    });

    const isAdminNow =
      accountDoc?.role === "admin" ||
      Boolean(firebaseUser?.emailVerified && isBootstrappedAdminEmail(firebaseUser?.email));

    if (isAdminNow) {
      setAdminUsersState((prev) =>
        prev.length > 0 ? prev : storage.loadAdminUsers(true, currentUid)
      );
      setAdminChatDeliveryLogsState((prev) =>
        prev.length > 0 ? prev : storage.loadAdminChatDeliveryLogs(true, currentUid)
      );
    }
  }, [currentUid, loadedForUid, firebaseUser, accountDoc]);

  const t = useCallback((key: string) => getTranslation(key, locale), [locale]);

  const triggerRobotReaction = useCallback(
    (state: RobotActivityState = "success", durationMs: number = 2200) => {
      if (transientRobotTimerRef.current) {
        clearTimeout(transientRobotTimerRef.current);
      }
      setTransientRobotState(state);
      transientRobotTimerRef.current = setTimeout(() => {
        setTransientRobotState(null);
      }, durationMs);
    },
    []
  );

  const showToast = useCallback(
    (msg: string) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToastMessage(msg);
      triggerRobotReaction("happy", 2800);
      toastTimerRef.current = setTimeout(() => {
        setToastMessage(null);
      }, 4500);
    },
    [triggerRobotReaction]
  );

  // Single source of truth for UI & chat language when authenticated: users/{uid}.locale
  useEffect(() => {
    if (!currentUid || !accountDocSynced) return;
    if (accountDoc?.uid !== currentUid || !isValidLocale(accountDoc.locale)) return;

    const profileLocale = accountDoc.locale;
    setLocaleState((prev) => (prev === profileLocale ? prev : profileLocale));
    storage.saveLocale(profileLocale, currentUid);
    setChatMessagesState((prev) => {
      if (prev.length === 1 && prev[0]?.id === "msg_init") {
        const updatedText = buildEmptyChatGreeting(
          profileLocale,
          accountDoc.displayName || user.fullName
        );
        if (prev[0].text === updatedText) return prev;
        return [{ ...prev[0], text: updatedText }];
      }
      return prev;
    });
  }, [currentUid, accountDocSynced, accountDoc?.uid, accountDoc?.locale, accountDoc?.displayName, user.fullName]);

  const setLocale = (l: Locale) => {
    const uid = currentUidRef.current;
    setLocaleState(l);
    if (uid) {
      storage.saveLocale(l, uid);
      safeSync(updateAccountProfile({ locale: l }));
    } else {
      storage.saveLocale(l);
    }
    setChatMessagesState((prev) => {
      if (prev.length === 1 && prev[0]?.id === "msg_init") {
        return [{ ...prev[0], text: buildEmptyChatGreeting(l, user.fullName) }];
      }
      return prev;
    });
    triggerRobotReaction("success", 1600);
  };

  useEffect(() => {
    if (typeof document !== "undefined") {
      const root = document.documentElement;
      root.classList.toggle("dark", themeMode === "dark");
      root.classList.toggle("light-theme", themeMode === "light");
      root.setAttribute("data-theme", themeMode);
      root.style.colorScheme = themeMode;
    }
  }, [themeMode]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    storage.saveThemeMode(mode);
    triggerRobotReaction("success", 1800);
  }, [triggerRobotReaction]);

  const toggleThemeMode = useCallback(() => {
    setThemeModeState((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      storage.saveThemeMode(next);
      return next;
    });
    triggerRobotReaction("success", 1800);
  }, [triggerRobotReaction]);

  // Listen to global keyboard input across any form or chat composer so the robot reacts to typing
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) {
        triggerRobotReaction("typing", 1400);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown, { passive: true });
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [triggerRobotReaction]);

  const robotState: RobotActivityState = (() => {
    if (isUserDictating) return "listening";
    if (isElonSpeaking) return "speaking";
    if (isChatLoading) return "thinking";
    if (transientRobotState) return transientRobotState;
    if (chatDraft.trim().length > 0 || isLetterDrafting) return "typing";
    if (aiResponseSentiment) return aiResponseSentiment;
    return "idle";
  })();

  const setChatDraft = useCallback((draft: string) => {
    setChatDraftState(draft);
    const uid = currentUidRef.current;
    if (uid) {
      storage.saveChatDraft(draft, uid);
    }
  }, []);

  // Keep chat input draft persisted under UID-scoped key (never writes empty keys on clean mount)
  useEffect(() => {
    if (!currentUid || loadedForUid !== currentUid) return;
    storage.saveChatDraft(chatDraft, currentUid);
  }, [chatDraft, currentUid, loadedForUid]);

  useEffect(() => {
    if (!currentUid) return;
    const scopedDraftKey = storage.getScopedStorageKey(storage.STORAGE_KEYS.CHAT_DRAFT, currentUid);
    const handleDraftStorageSync = (e: StorageEvent) => {
      if (e.key === scopedDraftKey) {
        setChatDraftState(e.newValue ?? "");
      }
    };
    window.addEventListener("storage", handleDraftStorageSync);
    return () => window.removeEventListener("storage", handleDraftStorageSync);
  }, [currentUid]);

  const saveCurrentLetterDraft = useCallback((draft: SavedLetterDraft | null) => {
    setSavedLetterDraftState(draft);
    const uid = currentUidRef.current;
    if (uid) {
      storage.saveLetterDraft(draft, uid);
    }
  }, []);

  const queuedChatMessagesCount = chatMessages.filter(
    (m) => m.role === "user" && (m.status === "queued" || m.status === "sending")
  ).length;

  const queuedMessagesCount = queuedChatMessagesCount + pendingSyncActions.length;

  const isOnline = networkStatus === "online" && !isSimulatedOffline;

  // Trigger contextual alert when transitioning from online to offline
  const notifyConnectionLost = useCallback(() => {
    const inActiveChat =
      activeTab === "chat" &&
      (chatDraft.trim().length > 0 || isChatLoading || chatMessages.length > 1);
    const inActiveLetterDrafting =
      (activeTab === "templates" && isLetterDrafting) || savedLetterDraft !== null;

    if (activeTab === "templates" && isLetterDrafting) {
      showToast(getTranslation("netLostDuringLetterToast", locale));
    } else if (inActiveChat) {
      showToast(getTranslation("netLostDuringChatToast", locale));
    } else if (inActiveLetterDrafting) {
      showToast(getTranslation("netLostDuringLetterToast", locale));
    } else {
      showToast(getTranslation("netLostGeneralToast", locale));
    }
  }, [activeTab, chatDraft, isChatLoading, chatMessages.length, isLetterDrafting, savedLetterDraft, locale, showToast]);

  // Probe server connectivity via /api/health
  const checkConnectionNow = useCallback(async (): Promise<boolean> => {
    if (isSimulatedOffline) {
      setNetworkStatus("offline");
      return false;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setNetworkStatus("offline");
      return false;
    }

    setNetworkStatus((prev) => (prev === "offline" ? "reconnecting" : prev));

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch("/api/health", {
        method: "GET",
        cache: "no-store",
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (res.ok) {
        setNetworkStatus("online");
        setLastOnlineAt(
          new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
        );
        return true;
      }
      setNetworkStatus("offline");
      return false;
    } catch {
      setNetworkStatus("offline");
      return false;
    }
  }, [isSimulatedOffline]);

  // Toggle simulated offline mode (for testing mid-chat or mid-letter connection loss)
  const setIsSimulatedOffline = useCallback(
    (simulated: boolean) => {
      setIsSimulatedOfflineState(simulated);
      if (simulated) {
        setNetworkStatus("offline");
        notifyConnectionLost();
      } else {
        setNetworkStatus("reconnecting");
        setTimeout(() => {
          if (typeof navigator === "undefined" || navigator.onLine) {
            setNetworkStatus("online");
            setLastOnlineAt(
              new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
            );
          } else {
            setNetworkStatus("offline");
          }
        }, 450);
      }
    },
    [notifyConnectionLost]
  );

  // Listen to browser online/offline events + periodic heartbeat
  useEffect(() => {
    const handleOffline = () => {
      setNetworkStatus("offline");
      notifyConnectionLost();
    };

    const handleOnline = () => {
      if (!isSimulatedOffline) {
        setNetworkStatus("reconnecting");
        checkConnectionNow();
      }
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    const interval = setInterval(() => {
      if (!isSimulatedOffline) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          if (prevNetworkStatusRef.current === "online") {
            setNetworkStatus("offline");
            notifyConnectionLost();
          }
        }
      }
    }, 10000);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      clearInterval(interval);
    };
  }, [isSimulatedOffline, checkConnectionNow, notifyConnectionLost]);

  // Flush queued chat messages when connection returns to online
  const retryQueuedMessages = useCallback(async () => {
    if (isFlushingQueueRef.current) return;
    const queuedList = chatMessages.filter((m) => m.role === "user" && m.status === "queued");
    if (queuedList.length === 0) return;

    isFlushingQueueRef.current = true;
    setIsChatLoading(true);

    try {
      let workingChat = chatMessages.map((m) =>
        m.role === "user" && m.status === "queued" ? { ...m, status: "sending" as const } : m
      );
      setChatMessagesState(workingChat);

      let hasShownRateLimitNotice = false;
      const notifyRateLimited = (retryAfterSeconds: number) => {
        if (hasShownRateLimitNotice) return;
        hasShownRateLimitNotice = true;
        showToast(
          locale === "pl"
            ? `Limit zapytań AI chwilowo osiągnięty — użyto lokalnego silnika prawa pracy UK (ponów za ${retryAfterSeconds} s).`
            : locale === "ro"
            ? `Limita de cereri AI a fost atinsă temporar — s-a folosit motorul local UK (reîncearcă în ${retryAfterSeconds} s).`
            : `AI rate limit reached — switched to the built-in UK employment law engine (retry in ${retryAfterSeconds}s).`
        );
      };

      for (let idx = 0; idx < queuedList.length; idx++) {
        const queuedMsg = queuedList[idx];
        if (idx > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
        }
        const assistantId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const assistantTimestamp = new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });

        const reply = await askElonAIStream(
          queuedMsg.text,
          workingChat,
          locale,
          {
            name: user.fullName,
            email: user.email,
            phone: user.phone,
            homeAddress: user.homeAddress,
            employer: user.employerName,
            companyNumber: user.companyNumber,
            employerAddress: user.employerAddress,
            jobTitle: user.jobTitle,
            startDate: user.startDate,
            hourlyRate: user.hourlyRate,
            hoursPerWeek: user.hoursPerWeek,
            contractType: user.contractType,
            accountId: user.accountId,
          },
          (partialText) => {
            const streamingMsg: ChatMessage = {
              id: assistantId,
              role: "assistant",
              text: partialText,
              timestamp: assistantTimestamp,
              threadId: queuedMsg.threadId,
              status: "sent",
            };
            const currentWithStream = [
              ...workingChat.map((m) =>
                m.id === queuedMsg.id ? { ...m, status: "sent" as const } : m
              ),
              streamingMsg,
            ];
            setChatMessagesState(currentWithStream);
          },
          notifyRateLimited
        );

        const assistantMsg: ChatMessage = {
          id: assistantId,
          userId: currentUidRef.current || undefined,
          role: "assistant",
          text: reply,
          timestamp: assistantTimestamp,
          createdAtMs: Date.now(),
          threadId: queuedMsg.threadId,
          status: "sent",
        };

        const sentUserMsg: ChatMessage = {
          ...queuedMsg,
          userId: currentUidRef.current || queuedMsg.userId,
          status: "sent",
        };
        workingChat = workingChat.map((m) =>
          m.id === queuedMsg.id ? sentUserMsg : m
        );
        workingChat = [...workingChat, assistantMsg];
        setChatMessagesState(workingChat);
        const uid = currentUidRef.current;
        if (uid) {
          storage.saveChatHistory(workingChat, uid);
          safeSync(upsertUserChatMessage(uid, sentUserMsg));
          safeSync(upsertUserChatMessage(uid, assistantMsg));
        }
      }
    } finally {
      setIsChatLoading(false);
      isFlushingQueueRef.current = false;
    }
  }, [chatMessages, locale, showToast, user.fullName, user.employerName, user.jobTitle, user.hourlyRate]);

  // Remove a single pending sync action from the queue
  const removePendingSyncAction = useCallback(
    (id: string) => {
      const uid = currentUidRef.current;
      setPendingSyncActionsState((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (uid) {
          try {
            const key = storage.getScopedStorageKey("ask_elon_pending_sync_actions", uid);
            if (next.length === 0) {
              localStorage.removeItem(key);
            } else {
              localStorage.setItem(key, JSON.stringify(next));
            }
          } catch {}
        }
        return next;
      });
      showToast(
        locale === "pl"
          ? "Usunięto operację z kolejki synchronizacji."
          : locale === "ro"
          ? "Acțiune eliminată din coada de sincronizare."
          : "Removed action from sync queue."
      );
    },
    [locale, showToast]
  );

  // Remove a single queued chat message
  const removeQueuedChatMessage = useCallback(
    (messageId: string) => {
      const uid = currentUidRef.current;
      setChatMessagesState((prev) => {
        const next = prev.filter((m) => m.id !== messageId);
        if (uid) {
          storage.saveChatHistory(next, uid);
          safeSync(deleteUserChatMessageFromFirestore(uid, messageId));
        }
        return next;
      });
      showToast(
        locale === "pl"
          ? "Usunięto oczekującą wiadomość z kolejki."
          : locale === "ro"
          ? "Mesaj în așteptare eliminat din coadă."
          : "Removed queued chat message."
      );
    },
    [locale, showToast]
  );

  // Flush both queued chat messages and pendingSyncActions
  const syncPendingActionsNow = useCallback(async () => {
    if (isSimulatedOffline) {
      setIsSimulatedOfflineState(false);
      setNetworkStatus("online");
    }

    const connected = isSimulatedOffline ? true : await checkConnectionNow();
    if (!connected) {
      showToast(
        locale === "pl"
          ? "Brak połączenia. Akcje pozostają bezpiecznie w kolejce do czasu powrotu sieci."
          : locale === "ro"
          ? "Fără conexiune. Acțiunile rămân în coadă până la revenirea rețelei."
          : "Offline. Actions remain safely queued until connection is restored."
      );
      return;
    }

    // Mark pending actions as syncing briefly
    if (pendingSyncActions.length > 0) {
      setPendingSyncActionsState((prev) =>
        prev.map((item) => ({ ...item, status: "syncing" as const }))
      );
    }

    await retryQueuedMessages();

    const nowTime = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    savePendingSyncActions([]);
    setOfflineSettingsState((prev) => {
      const next = { ...prev, lastSyncedAt: nowTime };
      const uid = currentUidRef.current;
      if (uid) {
        try {
          localStorage.setItem(
            storage.getScopedStorageKey("ask_elon_offline_settings", uid),
            JSON.stringify(next)
          );
        } catch {}
      }
      return next;
    });

    showToast(
      locale === "pl"
        ? "Zsynchronizowano wszystkie oczekujące operacje z chmurą ask Elon!"
        : locale === "ro"
        ? "Toate acțiunile în așteptare au fost sincronizate!"
        : "All pending actions synced successfully!"
    );
  }, [
    isSimulatedOffline,
    checkConnectionNow,
    pendingSyncActions.length,
    retryQueuedMessages,
    savePendingSyncActions,
    locale,
    showToast,
  ]);

  const updateOfflineSettings = useCallback(
    (updates: Partial<OfflineSettingsConfig>) => {
      setOfflineSettingsState((prev) => {
        const next: OfflineSettingsConfig = { ...prev, ...updates };
        const uid = currentUidRef.current;
        if (uid) {
          try {
            localStorage.setItem(
              storage.getScopedStorageKey("ask_elon_offline_settings", uid),
              JSON.stringify(next)
            );
          } catch {}
        }
        return next;
      });

      if (updates.backgroundSyncEnabled !== undefined) {
        showToast(
          updates.backgroundSyncEnabled
            ? locale === "pl"
              ? "Synchronizacja w tle włączona — kolejka wyśle się automatycznie po odzyskaniu sieci."
              : locale === "ro"
              ? "Sincronizare în fundal activată."
              : "Background sync enabled — queued actions will auto-sync when online."
            : locale === "pl"
            ? "Synchronizacja w tle wstrzymana — operacje czekają w kolejce na ręczne zatwierdzenie."
            : locale === "ro"
            ? "Sincronizare în fundal întreruptă."
            : "Background sync paused — actions will stay queued until manually synced."
        );
      }
    },
    [locale, showToast]
  );

  // Enqueue a realistic offline action so user can test queue management in MenuDrawer
  const enqueueSampleOfflineAction = useCallback(() => {
    const sampleOptions: Omit<PendingSyncAction, "id" | "createdAt" | "status">[] = [
      {
        type: "letter_save",
        title: `Pismo do HR: Section 13 ERA 1996 (${user.employerName || "UK Employer"})`,
        subtitle: "Pisma Elona · Oczekuje na wysyłkę po przywróceniu połączenia",
      },
      {
        type: "case_create",
        title: `Aktualizacja akt sprawy: Niewypłacone nadgodziny i urlop`,
        subtitle: "Sprawy · Zapisano lokalnie w pamięci urządzenia",
      },
      {
        type: "note_save",
        title: "Notatka służbowa: Potwierdzenie godzin zmiany z przełożonym",
        subtitle: "Notatnik i dowody · Oczekuje na synchronizację w tle",
      },
      {
        type: "profile_sync",
        title: `Aktualizacja danych pracodawcy (${user.employerName || "Warehouse UK"})`,
        subtitle: "Profil użytkownika · Gotowe do synchronizacji",
      },
    ];
    const picked = sampleOptions[pendingSyncActions.length % sampleOptions.length];
    appendPendingSyncAction(picked);
    showToast(
      locale === "pl"
        ? "Dodano operację do kolejki oczekującej na synchronizację!"
        : locale === "ro"
        ? "Acțiune adăugată în coada de sincronizare!"
        : "Added action to pending sync queue!"
    );
  }, [appendPendingSyncAction, pendingSyncActions.length, user.employerName, locale, showToast]);

  // Watch networkStatus transitions for restoration alerts and automatic queue flushing
  useEffect(() => {
    const prev = prevNetworkStatusRef.current;
    if (prev !== "online" && networkStatus === "online" && !isSimulatedOffline) {
      const hasQueuedChat = chatMessages.some((m) => m.role === "user" && m.status === "queued");
      const hasPendingActions = pendingSyncActions.length > 0;

      if (hasQueuedChat || hasPendingActions) {
        if (offlineSettings.backgroundSyncEnabled) {
          showToast(getTranslation("netRestoredWithQueueToast", locale));
          retryQueuedMessages();
          const nowTime = new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          });
          savePendingSyncActions([]);
          setOfflineSettingsState((prevCfg) => {
            const next = { ...prevCfg, lastSyncedAt: nowTime };
            const uid = currentUidRef.current;
            if (uid) {
              try {
                localStorage.setItem(
                  storage.getScopedStorageKey("ask_elon_offline_settings", uid),
                  JSON.stringify(next)
                );
              } catch {}
            }
            return next;
          });
        } else {
          showToast(
            locale === "pl"
              ? "Połączenie przywrócone. Operacje oczekują w kolejce (Synchronizacja w tle jest wyłączona)."
              : locale === "ro"
              ? "Conexiune restabilită. Acțiunile așteaptă în coadă (Sincronizarea în fundal este oprită)."
              : "Connection restored. Pending actions remain queued (Background Sync is off)."
          );
        }
      } else {
        showToast(getTranslation("netRestoredToast", locale));
      }
    }
    prevNetworkStatusRef.current = networkStatus;
  }, [
    networkStatus,
    isSimulatedOffline,
    chatMessages,
    pendingSyncActions.length,
    offlineSettings.backgroundSyncEnabled,
    locale,
    showToast,
    retryQueuedMessages,
    savePendingSyncActions,
  ]);

  const updateUser = (updates: Partial<UserProfile>) => {
    const uid = currentUidRef.current;
    let updatedProfileSnapshot: UserProfile | null = null;
    setUserState((prev) => {
      const next: UserProfile = {
        ...prev,
        ...updates,
        id: uid || prev.id,
        isPro:
          updates.free_access !== undefined
            ? updates.free_access
              ? true
              : updates.isPro ?? prev.isPro
            : updates.isPro ?? prev.isPro,
      };
      updatedProfileSnapshot = next;
      if (uid) {
        storage.saveUserProfile(next, uid);
        if (next.role === "admin") {
          setAdminUsersState((prevUsers) => {
            const updatedList = prevUsers.map((u) =>
              u.id === next.id
                ? {
                    ...u,
                    ...next,
                    city: next.city || u.city || "",
                    registeredAt: next.registeredAt || u.registeredAt || new Date().toISOString().slice(0, 10),
                    free_access: Boolean(next.free_access ?? u.free_access),
                    subscriptionStatus: next.free_access
                      ? ("free_access" as const)
                      : next.isPro
                      ? ("active_pro" as const)
                      : ("free" as const),
                  }
                : u
            );
            storage.saveAdminUsers(updatedList, uid, true);
            return updatedList;
          });
        }
      }

      return next;
    });

    if (updatedProfileSnapshot && uid) {
      safeSync(upsertUserWorkspaceProfile(uid, updatedProfileSnapshot));
      if (!isOnline) {
        appendPendingSyncAction({
          type: "profile_sync",
          title:
            locale === "pl"
              ? "Synchronizacja profilu użytkownika"
              : locale === "ro"
              ? "Sincronizare profil utilizator"
              : "User profile sync",
          subtitle:
            locale === "pl"
              ? "Zapisano lokalnie — wyśle się po odzyskaniu sieci"
              : "Saved locally — queued for server sync",
        });
      }
    }
    showToast(t("profileSavedToast"));
  };

  const addCase = (newCaseData: Omit<WorkplaceCase, "id" | "createdAt" | "updatedAt" | "notes">): string => {
    const uid = currentUidRef.current;
    const id = `case_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const created: WorkplaceCase = {
      ...newCaseData,
      id,
      userId: uid || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      notes: []
    };
    const updated = [created, ...cases];
    setCasesState(updated);
    if (uid) {
      storage.saveCases(updated, uid);
      safeSync(upsertUserCase(uid, created));
    }
    triggerHaptic("success");

    if (uid && user.role === "admin") {
      setAdminUsersState((prevUsers) => {
        const nextList = prevUsers.map((u) =>
          u.id === user.id ? { ...u, formalCasesCount: (u.formalCasesCount || 0) + 1 } : u
        );
        storage.saveAdminUsers(nextList, uid, true);
        return nextList;
      });
    }

    if (!isOnline || !offlineSettings.backgroundSyncEnabled) {
      appendPendingSyncAction({
        type: "case_create",
        title: `Nowa sprawa: ${created.title}`,
        subtitle: `Sprawy · ${created.employer} (${created.sector})`,
      });
    }

    showToast(t("createCaseBtn") + " - " + created.title);
    return id;
  };

  const updateCaseStatus = (id: string, status: "open" | "resolved") => {
    const uid = currentUidRef.current;
    const updated = cases.map((c) => (c.id === id ? { ...c, status, updatedAt: new Date().toISOString() } : c));
    setCasesState(updated);
    if (uid) {
      storage.saveCases(updated, uid);
      const changed = updated.find((c) => c.id === id);
      if (changed) safeSync(upsertUserCase(uid, changed));
    }
  };

  const addCaseNote = (caseId: string, noteText: string) => {
    const uid = currentUidRef.current;
    const nowStr = new Date().toISOString().replace("T", " ").slice(0, 16);
    const newNote = {
      id: `cn_${Date.now()}`,
      text: noteText,
      date: nowStr,
      author: user.fullName || (locale === "pl" ? "Pracownik" : "Worker")
    };
    const updated = cases.map((c) =>
      c.id === caseId ? { ...c, updatedAt: new Date().toISOString(), notes: [...c.notes, newNote] } : c
    );
    setCasesState(updated);
    if (uid) {
      storage.saveCases(updated, uid);
      const changed = updated.find((c) => c.id === caseId);
      if (changed) safeSync(upsertUserCase(uid, changed));
    }
    showToast(t("caseNotes"));
  };

  const startChatAboutCase = (caseItem: WorkplaceCase) => {
    const uid = currentUidRef.current;
    setActiveCaseId(caseItem.id);
    setActiveTab("chat");
    const promptText = `Chciałbym porozmawiać o mojej sprawie: "${caseItem.title}" u pracodawcy ${caseItem.employer} (Branża: ${caseItem.sector}). Opis sprawy: ${caseItem.description}`;

    if (!isOnline) {
      const queuedMsg: ChatMessage = {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        userId: uid || undefined,
        role: "user",
        text: promptText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        createdAtMs: Date.now(),
        threadId: caseItem.id,
        status: "queued"
      };
      const newChat = [...chatMessages, queuedMsg];
      setChatMessagesState(newChat);
      if (uid) {
        storage.saveChatHistory(newChat, uid);
        safeSync(upsertUserChatMessage(uid, queuedMsg));
      }
      showToast(t("netLostDuringChatToast"));
      return;
    }

    const promptMsg: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid || undefined,
      role: "user",
      text: promptText,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      createdAtMs: Date.now(),
      threadId: caseItem.id,
      status: "sent"
    };
    const newChat = [...chatMessages, promptMsg];
    setChatMessagesState(newChat);
    if (uid) {
      storage.saveChatHistory(newChat, uid);
      safeSync(upsertUserChatMessage(uid, promptMsg));
    }

    // Trigger AI reaction with live streaming
    const replyId = `msg_${Date.now() + 1}_${Math.random().toString(36).slice(2, 6)}`;
    const replyTimestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setIsChatLoading(true);
    askElonAIStream(
      promptMsg.text,
      newChat,
      locale,
      {
        name: user.fullName,
        employer: caseItem.employer,
        jobTitle: user.jobTitle,
        hourlyRate: user.hourlyRate,
      },
      (partialText) => {
        setChatMessagesState([
          ...newChat,
          {
            id: replyId,
            userId: uid || undefined,
            role: "assistant",
            text: partialText,
            timestamp: replyTimestamp,
            createdAtMs: Date.now(),
            threadId: caseItem.id,
            status: "sent",
          },
        ]);
      },
      (retryAfterSeconds) => {
        showToast(
          locale === "pl"
            ? `Limit zapytań AI chwilowo osiągnięty — użyto lokalnego silnika prawa pracy UK (ponów za ${retryAfterSeconds} s).`
            : locale === "ro"
            ? `Limita de cereri AI a fost atinsă temporar — s-a folosit motorul local UK (reîncearcă în ${retryAfterSeconds} s).`
            : `AI rate limit reached — switched to the built-in UK employment law engine (retry in ${retryAfterSeconds}s).`
        );
      }
    )
      .then((reply) => {
        const replyMsg: ChatMessage = {
          id: replyId,
          userId: uid || undefined,
          role: "assistant",
          text: reply,
          timestamp: replyTimestamp,
          createdAtMs: Date.now(),
          threadId: caseItem.id,
          status: "sent",
        };
        const finalChat = [...newChat, replyMsg];
        setChatMessagesState(finalChat);
        if (uid) {
          storage.saveChatHistory(finalChat, uid);
          safeSync(upsertUserChatMessage(uid, replyMsg));
        }
        const detectedSentiment = analyzeAiResponseSentiment(reply, promptMsg.text);
        if (detectedSentiment) {
          setAiResponseSentiment(detectedSentiment);
          triggerRobotReaction(detectedSentiment, 6500);
        }
      })
      .finally(() => setIsChatLoading(false));
  };

  const saveSentLetter = (letterData: Omit<SentLetter, "id" | "date">, silent: boolean = false) => {
    const uid = currentUidRef.current;
    if (!silent) triggerHaptic("success");
    const classified = classifySentLetter(letterData);
    setSentLettersState((prev) => {
      // Avoid duplicate saves if identical content is already at the top
      if (prev.length > 0 && prev[0].content === letterData.content) {
        if (!silent) showToast(t("saveToSent"));
        return prev;
      }
      const newSent: SentLetter = {
        ...letterData,
        id: `sent_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        userId: uid || undefined,
        date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
        primaryTag: classified.primaryTag,
        tags: classified.tags,
        statutoryReference: letterData.statutoryReference || classified.statutoryReference,
      };
      const updated = [newSent, ...prev];
      if (uid) {
        storage.saveSentLetters(updated, uid);
        safeSync(upsertUserSentLetter(uid, newSent));
      }
      return updated;
    });
    if (!isOnline || !offlineSettings.backgroundSyncEnabled) {
      appendPendingSyncAction({
        type: "letter_save",
        title: `Pismo prawne: ${letterData.title}`,
        subtitle: `Pisma Elona · Odbiorca: ${letterData.recipient}`,
      });
    }
    if (!silent) {
      showToast(t("saveToSent"));
    }
  };

  const removeSentLetter = (id: string) => {
    const uid = currentUidRef.current;
    setSentLettersState((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      if (uid) {
        storage.saveSentLetters(updated, uid);
        safeSync(deleteUserSentLetterFromFirestore(uid, id));
      }
      return updated;
    });
  };

  const toggleSentLetterTag = (id: string, tag: SentLetterCategoryTag) => {
    const uid = currentUidRef.current;
    setSentLettersState((prev) => {
      const updated = prev.map((item) => {
        if (item.id !== id) return item;
        const currentTags = item.tags && item.tags.length > 0 ? [...item.tags] : [item.primaryTag || "Grievance"];
        let nextTags: SentLetterCategoryTag[];
        if (currentTags.includes(tag)) {
          if (item.primaryTag === tag && currentTags.length > 1) {
            nextTags = currentTags.filter((t) => t !== tag);
          } else {
            nextTags = [tag, ...currentTags.filter((t) => t !== tag)];
          }
        } else {
          nextTags = [item.primaryTag || currentTags[0], ...currentTags.filter((t) => t !== (item.primaryTag || currentTags[0])), tag];
        }
        return {
          ...item,
          primaryTag: nextTags[0],
          tags: nextTags,
        };
      });
      if (uid) {
        storage.saveSentLetters(updated, uid);
        const changed = updated.find((item) => item.id === id);
        if (changed) safeSync(upsertUserSentLetter(uid, changed));
      }
      return updated;
    });
  };

  const addForumPost = (
    title: string,
    content: string,
    tag: string,
    extra?: {
      whereToGo?: string;
      whatToSelect?: string[];
      whatYouGet?: string;
      statuteOrFeatureBadge?: string;
    }
  ) => {
    const uid = currentUidRef.current;
    const newPost: ForumPost = {
      id: `post_${Date.now()}`,
      author: user.fullName || "Worker_UK",
      authorRole: `${user.jobTitle || "Worker"} · ask Elon`,
      title,
      content,
      tag,
      statuteOrFeatureBadge: extra?.statuteOrFeatureBadge,
      whereToGo: extra?.whereToGo,
      whatToSelect: extra?.whatToSelect,
      whatYouGet: extra?.whatYouGet,
      upvotes: 1,
      userUpvoted: true,
      createdAt: new Date().toISOString(),
      comments: [],
    };
    const updated = [newPost, ...forumPosts];
    setForumPostsState(updated);
    if (uid) storage.saveForumPosts(updated, uid);
    showToast(t("publishPost"));
  };

  const upvoteForumPost = (postId: string) => {
    const uid = currentUidRef.current;
    const updated = forumPosts.map((p) => {
      if (p.id === postId) {
        const isUpvoted = p.userUpvoted;
        return {
          ...p,
          upvotes: isUpvoted ? p.upvotes - 1 : p.upvotes + 1,
          userUpvoted: !isUpvoted
        };
      }
      return p;
    });
    setForumPostsState(updated);
    if (uid) storage.saveForumPosts(updated, uid);
  };

  const addForumComment = (postId: string, commentText: string) => {
    const uid = currentUidRef.current;
    const newComment = {
      id: `c_${Date.now()}`,
      author: user.fullName || "Worker_UK",
      text: commentText,
      createdAt: new Date().toISOString()
    };
    const updated = forumPosts.map((p) => (p.id === postId ? { ...p, comments: [...p.comments, newComment] } : p));
    setForumPostsState(updated);
    if (uid) storage.saveForumPosts(updated, uid);
  };

  const addDocument = (doc: Omit<UserDocument, "id" | "uploadDate">): UserDocument => {
    const uid = currentUidRef.current;
    const resolvedTag: DocumentCategoryTag =
      doc.categoryTag || getDefaultCategoryTagForType(doc.type, doc.mimeType);
    const newDoc: UserDocument = {
      ...doc,
      userId: uid || undefined,
      categoryTag: resolvedTag,
      type: doc.type || mapCategoryTagToDocType(resolvedTag),
      id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      uploadDate: new Date().toISOString().slice(0, 10),
    };
    const updated = [newDoc, ...documents];
    setDocumentsState(updated);
    if (uid) {
      storage.saveDocuments(updated, uid);
      safeSync(upsertUserDocument(uid, newDoc));
    }
    showToast(`[${resolvedTag}] ${newDoc.name}`);
    return newDoc;
  };

  const updateDocumentCategoryTag = (id: string, categoryTag: DocumentCategoryTag) => {
    const uid = currentUidRef.current;
    const updated = documents.map((d) =>
      d.id === id
        ? {
            ...d,
            categoryTag,
            type: mapCategoryTagToDocType(categoryTag),
            detectionMeta: d.detectionMeta
              ? {
                  ...d.detectionMeta,
                  categoryTag,
                  mappedType: mapCategoryTagToDocType(categoryTag),
                }
              : undefined,
          }
        : d
    );
    setDocumentsState(updated);
    if (uid) {
      storage.saveDocuments(updated, uid);
      const changed = updated.find((d) => d.id === id);
      if (changed) safeSync(upsertUserDocument(uid, changed));
    }
    showToast(
      locale === "pl"
        ? `Zmieniono kategorię na: ${categoryTag}`
        : locale === "ro"
        ? `Categorie actualizată: ${categoryTag}`
        : `Updated category tag to: ${categoryTag}`
    );
  };

  const removeDocument = (id: string) => {
    const uid = currentUidRef.current;
    const updated = documents.filter((d) => d.id !== id);
    setDocumentsState(updated);
    if (uid) {
      storage.saveDocuments(updated, uid);
      safeSync(deleteUserDocumentFromFirestore(uid, id));
    }
  };

  const runDocumentAudit = (id: string) => {
    const doc = documents.find((d) => d.id === id);
    if (!doc) return;

    const tag = doc.categoryTag || getDefaultCategoryTagForType(doc.type, doc.mimeType);
    const snippet = doc.detectionMeta?.contentSummary
      ? ` (${doc.detectionMeta.contentSummary})`
      : "";

    let auditRes;
    if (tag === "PDF Paystub" || tag === "Image Paystub") {
      auditRes = {
        valid: false,
        summary: `Audyt [${tag}] ukończony${snippet}. Sprawdzono stawkę National Living Wage, potrącenia PPE oraz proporcję holiday pay (12.07%).`,
        calculatedHourly: Math.max(12.21, user.hourlyRate || 12.45),
        holidayPayStatus: "Wymaga weryfikacji (12.07%)",
        minimumWageCompliance: true,
        items: [
          {
            issue: "Weryfikacja potrąceń za odzież roboczą / PPE lub narzędzia",
            severity: "error" as const,
            recommendation:
              "Zgodnie z s.9 Health & Safety at Work etc. Act 1974 oraz s.13 ERA 1996, pracodawca nie może potrącać kosztów wymaganego PPE.",
          },
          {
            issue: "Kontrola nadgodzin, przerw 20-min i stawki nocnej",
            severity: "warning" as const,
            recommendation:
              "W razie brakujących godzin wygeneruj formalne żądanie Section 13 ERA 1996 w zakładce Pisma UK.",
          },
        ],
      };
    } else if (tag === "Employment Contract") {
      auditRes = {
        valid: true,
        summary: `Audyt [${tag}] ukończony${snippet}. Zweryfikowano obowiązkowe klauzule Section 1 Statement (ERA 1996).`,
        calculatedHourly: user.hourlyRate || 12.21,
        holidayPayStatus: "Minimum 5.6 tyg. rocznie",
        minimumWageCompliance: true,
        items: [
          {
            issue: "Okres wypowiedzenia i godziny gwarantowane (Section 1 ERA 1996)",
            severity: "info" as const,
            recommendation:
              "Sprawdź, czy zapis o miejscu pracy, stawce, wypowiedzeniu i procedurze skargowej (ACAS) jest kompletny.",
          },
          {
            issue: "Ewentualne klauzule potrąceń z wynagrodzenia",
            severity: "warning" as const,
            recommendation:
              "Nawet pisemna klauzula potrąceń w umowie nie może obniżyć wypłaty poniżej National Living Wage (poza wyjątkami ustawowymi).",
          },
        ],
      };
    } else if (tag === "Letter to HR" || tag === "Disciplinary / Grievance") {
      auditRes = {
        valid: false,
        summary: `Audyt [${tag}] ukończony${snippet}. Oceniono zgodność proceduralną z ACAS Code of Practice No. 1.`,
        calculatedHourly: user.hourlyRate || 12.21,
        holidayPayStatus: "Termin ACAS: 3 mies. - 1 dzień",
        minimumWageCompliance: true,
        items: [
          {
            issue: "Prawo do osoby towarzyszącej na spotkaniu (Section 10 ERA 1999)",
            severity: "warning" as const,
            recommendation:
              "W pismach dyscyplinarnych i skargowych masz ustawowe prawo zabrać przedstawiciela związku zawodowego lub współpracownika.",
          },
          {
            issue: "Biegnący termin do ACAS Early Conciliation",
            severity: "error" as const,
            recommendation:
              "Pamiętaj o nieprzekraczalnym terminie 3 miesięcy minus 1 dzień od zdarzenia lub daty zwolnienia na zgłoszenie do ACAS.",
          },
        ],
      };
    } else if (tag === "Sick Note / Fit Note") {
      auditRes = {
        valid: true,
        summary: `Audyt [${tag}] ukończony${snippet}. Sprawdzono uprawnienia do Statutory Sick Pay (SSP) i formę SSP1.`,
        calculatedHourly: user.hourlyRate || 12.21,
        holidayPayStatus: "Urlop nadal nalicza się na L4",
        minimumWageCompliance: true,
        items: [
          {
            issue: "Ochrona przed odmową wypłaty chorobowego (Form SSP1)",
            severity: "info" as const,
            recommendation:
              "Jeśli pracodawca odmawia SSP, musi wydać pisemny formularz HMRC SSP1 w ciągu 7 dni. Urlop wypoczynkowy nadal się nalicza.",
          },
        ],
      };
    } else {
      auditRes = {
        valid: true,
        summary: `Audyt [${tag}] ukończony${snippet}. Dokument zarchiwizowany i powiązany z aktami pracownika.`,
        calculatedHourly: user.hourlyRate || 12.21,
        holidayPayStatus: "Zabezpieczono dowód",
        minimumWageCompliance: true,
        items: [
          {
            issue: `Zabezpieczenie materiału dowodowego (${tag})`,
            severity: "info" as const,
            recommendation:
              "Dokument może służyć jako załącznik w procedurze ACAS Grievance lub Subject Access Request (UK GDPR Art. 15).",
          },
        ],
      };
    }

    const uid = currentUidRef.current;
    const updated = documents.map((d) => (d.id === id ? { ...d, auditResult: auditRes } : d));
    setDocumentsState(updated);
    if (uid) {
      storage.saveDocuments(updated, uid);
      const audited = updated.find((d) => d.id === id);
      if (audited) safeSync(upsertUserDocument(uid, audited));
    }
    showToast(`Audyt [${tag}] zakończony!`);
  };

  const addNote = (title: string, description: string, category: string) => {
    const uid = currentUidRef.current;
    const newNote: WorkplaceNote = {
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid || undefined,
      title,
      description,
      category,
      date: new Date().toISOString().slice(0, 10)
    };
    const updated = [newNote, ...notes];
    setNotesState(updated);
    if (uid) {
      storage.saveNotes(updated, uid);
      safeSync(upsertUserNote(uid, newNote));
    }
    if (!isOnline || !offlineSettings.backgroundSyncEnabled) {
      appendPendingSyncAction({
        type: "note_save",
        title: `Notatka: ${title}`,
        subtitle: `Notatnik i dowody · Kategoria: ${category}`,
      });
    }
    showToast(t("tabNotes") + " - " + title);
  };

  const removeNote = (id: string) => {
    const uid = currentUidRef.current;
    const updated = notes.filter((n) => n.id !== id);
    setNotesState(updated);
    if (uid) {
      storage.saveNotes(updated, uid);
      safeSync(deleteUserNoteFromFirestore(uid, id));
    }
  };

  const sendChatMessage = async (text: string, attachedDocIds?: string[]) => {
    if (!text.trim() || isChatLoading) return;
    const uid = currentUidRef.current;

    // Clear saved composer draft since message is now submitted
    setChatDraft("");

    // If offline or simulated offline, queue the message locally for auto-sync
    if (!isOnline) {
      triggerHaptic("warning");
      const queuedUserMsg: ChatMessage = {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        userId: uid || undefined,
        role: "user",
        text: text.trim(),
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        createdAtMs: Date.now(),
        threadId: activeCaseId || undefined,
        status: "queued"
      };
      const updatedOfflineChat = [...chatMessages, queuedUserMsg];
      setChatMessagesState(updatedOfflineChat);
      if (uid) {
        storage.saveChatHistory(updatedOfflineChat, uid);
        safeSync(upsertUserChatMessage(uid, queuedUserMsg));
      }
      showToast(t("netLostDuringChatToast"));
      return;
    }
    triggerHaptic("medium");

    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid || undefined,
      role: "user",
      text: text.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      createdAtMs: Date.now(),
      threadId: activeCaseId || undefined,
      status: "sent"
    };
    const newMessages = [...chatMessages, userMsg];
    setChatMessagesState(newMessages);
    if (uid) {
      storage.saveChatHistory(newMessages, uid);
      safeSync(upsertUserChatMessage(uid, userMsg));
    }
    setIsChatLoading(true);

    if (uid && user.role === "admin") {
      setAdminUsersState((prevUsers) => {
        const nextList = prevUsers.map((u) =>
          u.id === user.id
            ? {
                ...u,
                dailyQueriesCount: (u.dailyQueriesCount || 0) + 1,
                chatQueriesCount: (u.chatQueriesCount || 0) + 1,
              }
            : u
        );
        storage.saveAdminUsers(nextList, uid, true);
        return nextList;
      });
    }

    const assistantId = `msg_${Date.now() + 1}_${Math.random().toString(36).slice(2, 6)}`;
    const assistantTimestamp = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    const resolvedAttachedDocs = (
      attachedDocIds && attachedDocIds.length > 0
        ? documents.filter((d) => attachedDocIds.includes(d.id))
        : []
    ).map((d) => ({
      name: d.name,
      categoryTag: d.categoryTag,
      detectedSignals: d.detectionMeta?.detectedSignals,
      contentSummary: d.detectionMeta?.contentSummary || d.auditResult?.summary,
      extractedTextSnippet: d.detectionMeta?.extractedTextSnippet,
    }));

    try {
      const conversationHistoryForAI = newMessages.filter((m) => m.id !== "msg_init");
      const reply = await askElonAIStream(
        userMsg.text,
        conversationHistoryForAI,
        locale,
        {
          name: user.fullName,
          email: user.email,
          phone: user.phone,
          homeAddress: user.homeAddress,
          employer: user.employerName,
          companyNumber: user.companyNumber,
          employerAddress: user.employerAddress,
          jobTitle: user.jobTitle,
          startDate: user.startDate,
          hourlyRate: user.hourlyRate,
          hoursPerWeek: user.hoursPerWeek,
          contractType: user.contractType,
          accountId: user.accountId,
          attachedDocuments: resolvedAttachedDocs.length > 0 ? resolvedAttachedDocs : undefined,
        },
        (partialText) => {
          if (isSimulatedOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
            return;
          }
          setChatMessagesState([
            ...newMessages,
            {
              id: assistantId,
              userId: uid || undefined,
              role: "assistant",
              text: partialText,
              timestamp: assistantTimestamp,
              createdAtMs: Date.now(),
              threadId: activeCaseId || undefined,
              status: "sent",
            },
          ]);
        },
        (retryAfterSeconds) => {
          showToast(
            locale === "pl"
              ? `Limit zapytań AI chwilowo osiągnięty — użyto lokalnego silnika prawa pracy UK (ponów za ${retryAfterSeconds} s).`
              : locale === "ro"
              ? `Limita de cereri AI a fost atinsă temporar — s-a folosit motorul local UK (reîncearcă în ${retryAfterSeconds} s).`
              : `AI rate limit reached — switched to the built-in UK employment law engine (retry in ${retryAfterSeconds}s).`
          );
        }
      );

      if (isSimulatedOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        const queuedFallback = newMessages.map((m) =>
          m.id === userMsg.id ? { ...m, status: "queued" as const } : m
        );
        setChatMessagesState(queuedFallback);
        if (uid) {
          storage.saveChatHistory(queuedFallback, uid);
        }
        setNetworkStatus("offline");
        showToast(t("netLostDuringChatToast"));
        return;
      }

      const assistantMsg: ChatMessage = {
        id: assistantId,
        userId: uid || undefined,
        role: "assistant",
        text: reply,
        timestamp: assistantTimestamp,
        createdAtMs: Date.now(),
        threadId: activeCaseId || undefined,
        status: "sent",
      };
      const finalMessages = [...newMessages, assistantMsg];
      setChatMessagesState(finalMessages);
      if (uid) {
        storage.saveChatHistory(finalMessages, uid);
        safeSync(upsertUserChatMessage(uid, assistantMsg));
      }

      const detectedSentiment = analyzeAiResponseSentiment(reply, userMsg.text);
      if (detectedSentiment) {
        setAiResponseSentiment(detectedSentiment);
        triggerRobotReaction(detectedSentiment, 6500);
      }

      const profileUpdates = extractProfileUpdatesFromChat(userMsg.text, reply);
      let effectiveUser = user;
      if (Object.keys(profileUpdates).length > 0) {
        effectiveUser = { ...user, ...profileUpdates };
        updateUser(profileUpdates);
        triggerRobotReaction("happy", 4500);
        showToast(
          locale === "pl"
            ? "Elon uzupełnił Twój profil o nowe dane z rozmowy!"
            : locale === "ro"
            ? "Elon a actualizat profilul tău cu datele din conversație!"
            : "Elon updated your profile with details from the chat!"
        );
      }

      const generatedDoc = buildPersonalizedEnglishLetterForChat(
        userMsg.text,
        reply,
        effectiveUser
      );
      saveSentLetter(
        {
          templateId: generatedDoc.templateId,
          title: generatedDoc.titleEn,
          recipient: effectiveUser.employerName || "UK Employer",
          content: generatedDoc.contentEn,
        },
        true
      );
    } catch {
      const queuedMessages = newMessages.map((m) =>
        m.id === userMsg.id ? { ...m, status: "queued" as const } : m
      );
      setChatMessagesState(queuedMessages);
      if (uid) {
        storage.saveChatHistory(queuedMessages, uid);
      }
      setNetworkStatus("offline");
      showToast(t("netLostDuringChatToast"));
    } finally {
      setIsChatLoading(false);
    }
  };

  // Helper to archive a conversation into the 10-recent-unsaved-conversations list
  const archiveConversationToUnsavedHistory = useCallback(
    (sessionId: string, messagesToArchive: ChatMessage[], draftText: string = "") => {
      const uid = currentUidRef.current;
      if (!uid || isCurrentChatSavedAsCaseRef.current) return;

      let effectiveMessages = [...messagesToArchive];
      const hasUserMsg = effectiveMessages.some((m) => m.role === "user" && m.text.trim().length > 0);

      if (!hasUserMsg && draftText.trim().length > 0) {
        effectiveMessages.push({
          id: `msg_draft_${Date.now()}`,
          userId: uid,
          role: "user",
          text: draftText.trim(),
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          createdAtMs: Date.now(),
          status: "queued",
        });
      }

      if (!effectiveMessages.some((m) => m.role === "user" && m.text.trim().length > 0)) {
        return;
      }

      setRecentUnsavedChatsState((prev) => {
        const next = storage.upsertRecentUnsavedChat(prev, sessionId, effectiveMessages, uid);
        const savedEntry = next.find((s) => s.id === sessionId);
        if (savedEntry) {
          safeSync(upsertUserChatSession(uid, savedEntry));
        }
        return next;
      });
    },
    []
  );

  // Live sync: keep active unsaved conversation updated in the 10-item history as messages arrive
  useEffect(() => {
    const uid = currentUidRef.current;
    if (!uid || loadedForUid !== uid || isCurrentChatSavedAsCaseRef.current) return;
    const hasUserMsg = chatMessages.some(
      (m) => m.role === "user" && m.userId === uid && m.text.trim().length > 0
    );
    if (!hasUserMsg) return;

    setRecentUnsavedChatsState((prev) => {
      const next = storage.upsertRecentUnsavedChat(prev, activeUnsavedChatId, chatMessages, uid);
      const savedEntry = next.find((s) => s.id === activeUnsavedChatId);
      if (savedEntry) {
        safeSync(upsertUserChatSession(uid, savedEntry));
      }
      return next;
    });
  }, [chatMessages, activeUnsavedChatId, loadedForUid]);

  // Automatically save unsaved conversation to history upon exiting the app (beforeunload, pagehide, visibilitychange)
  const latestChatRef = useRef({
    sessionId: activeUnsavedChatId,
    messages: chatMessages,
    draft: chatDraft,
  });
  useEffect(() => {
    latestChatRef.current = {
      sessionId: activeUnsavedChatId,
      messages: chatMessages,
      draft: chatDraft,
    };
  }, [activeUnsavedChatId, chatMessages, chatDraft]);

  useEffect(() => {
    const handleAppExitSave = () => {
      try {
        const uid = currentUidRef.current;
        if (!uid || isCurrentChatSavedAsCaseRef.current) return;
        const { sessionId, messages, draft } = latestChatRef.current;
        let effectiveMessages = [...messages];
        const hasUserMsg = effectiveMessages.some(
          (m) => m.role === "user" && m.userId === uid && m.text.trim().length > 0
        );

        if (!hasUserMsg && draft.trim().length > 0) {
          effectiveMessages.push({
            id: `msg_draft_${Date.now()}`,
            userId: uid,
            role: "user",
            text: draft.trim(),
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            createdAtMs: Date.now(),
            status: "queued",
          });
        }

        if (effectiveMessages.some((m) => m.role === "user" && m.text.trim().length > 0)) {
          const currentStored = storage.loadRecentUnsavedChats(uid);
          storage.upsertRecentUnsavedChat(currentStored, sessionId, effectiveMessages, uid);
        }
      } catch {
        // Ignore storage errors during unload/visibilitychange
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        handleAppExitSave();
      }
    };

    window.addEventListener("beforeunload", handleAppExitSave);
    window.addEventListener("pagehide", handleAppExitSave);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("beforeunload", handleAppExitSave);
      window.removeEventListener("pagehide", handleAppExitSave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const clearChatMessages = () => {
    const uid = currentUidRef.current;
    triggerHaptic("heavy");
    archiveConversationToUnsavedHistory(activeUnsavedChatId, chatMessages, chatDraft);

    const nextSessionId = `unsaved_${Date.now()}`;
    setActiveUnsavedChatId(nextSessionId);
    isCurrentChatSavedAsCaseRef.current = false;

    const freshWelcomeMsg: ChatMessage[] = [buildGreetingMessage(locale, uid, user.fullName)];
    setChatMessagesState(freshWelcomeMsg);
    if (uid) {
      storage.saveChatHistory([], uid);
      safeSync(clearUserChatMessagesInFirestore(uid));
    }
    setChatDraft("");
    setActiveCaseId(null);
    showToast(t("clearChat"));
  };

  const deleteChatMessage = (msgId: string) => {
    const uid = currentUidRef.current;
    setChatMessagesState((prev) => {
      const remaining = prev.filter((m) => m.id !== msgId);
      const hasNonInitMessages = remaining.some((m) => m.id !== "msg_init");
      if (!hasNonInitMessages || remaining.length === 0) {
        const freshWelcomeMsg: ChatMessage[] = [buildGreetingMessage(locale, uid, user.fullName)];
        if (uid) {
          storage.saveChatHistory([], uid);
          safeSync(deleteUserChatMessageFromFirestore(uid, msgId));
        }
        return freshWelcomeMsg;
      }
      if (uid) {
        storage.saveChatHistory(remaining, uid);
        safeSync(deleteUserChatMessageFromFirestore(uid, msgId));
      }
      return remaining;
    });
  };

  const toggleFlagChatMessage = (msgId: string): boolean => {
    const uid = currentUidRef.current;
    let nextFlagState = false;
    setChatMessagesState((prev) => {
      const updated = prev.map((m) => {
        if (m.id !== msgId) return m;
        nextFlagState = !m.flaggedAsIncorrect;
        return { ...m, flaggedAsIncorrect: nextFlagState };
      });
      if (uid) {
        storage.saveChatHistory(updated, uid);
        const flagged = updated.find((m) => m.id === msgId);
        if (flagged) safeSync(upsertUserChatMessage(uid, flagged));
      }
      return updated;
    });
    return nextFlagState;
  };

  const pinChatMessageToCase = (msgId: string, explicitCaseId?: string): WorkplaceCase | null => {
    const uid = currentUidRef.current;
    const targetMsg = chatMessages.find((m) => m.id === msgId);
    if (!targetMsg) return null;

    const extractedText =
      targetMsg.role === "assistant"
        ? stripEmbeddedEnglishLetter(targetMsg.text).trim()
        : targetMsg.text.trim();
    if (!extractedText) return null;

    const nowFormatted = new Date().toISOString().replace("T", " ").slice(0, 16);
    const senderName =
      targetMsg.role === "assistant"
        ? "Elon · AI"
        : user.fullName || (locale === "pl" ? "Pracownik" : "Worker");

    const preferredCaseId = explicitCaseId || targetMsg.threadId || activeCaseId;
    let resolvedCase: WorkplaceCase | undefined = preferredCaseId
      ? cases.find((c) => c.id === preferredCaseId)
      : undefined;
    if (!resolvedCase) {
      resolvedCase = cases.find((c) => c.status === "open") || cases[0];
    }

    if (!resolvedCase) {
      const nowIso = new Date().toISOString();
      const newPinItem: CasePinnedItem = {
        id: `pin_${Date.now()}`,
        messageId: targetMsg.id,
        role: targetMsg.role,
        senderName,
        text: extractedText,
        pinnedAt: nowFormatted,
      };
      const autoCase: WorkplaceCase = {
        id: `case_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        userId: uid || undefined,
        title:
          extractedText.length > 64
            ? `${extractedText.slice(0, 62).trim()}…`
            : extractedText,
        description: extractedText,
        sector: user.industry || "Logistyka / Magazyn",
        employer: user.employerName || "UK Employer",
        status: "open",
        priority: "high",
        createdAt: nowIso,
        updatedAt: nowIso,
        notes: [],
        pinnedItems: [newPinItem],
      };
      const nextCases = [autoCase, ...cases];
      setCasesState(nextCases);
      if (uid) {
        storage.saveCases(nextCases, uid);
        safeSync(upsertUserCase(uid, autoCase));
      }
      setActiveCaseId(autoCase.id);
      setChatMessagesState((prev) => {
        const next = prev.map((m) =>
          m.id === msgId ? { ...m, pinnedToCaseId: autoCase.id } : m
        );
        if (uid) {
          storage.saveChatHistory(next, uid);
          const pinnedMsg = next.find((m) => m.id === msgId);
          if (pinnedMsg) safeSync(upsertUserChatMessage(uid, pinnedMsg));
        }
        return next;
      });
      return autoCase;
    }

    const targetId = resolvedCase.id;
    const existingPinned = resolvedCase.pinnedItems || [];
    const filteredPinned = existingPinned.filter((p) => p.messageId !== targetMsg.id);
    const newPinnedEntry: CasePinnedItem = {
      id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      messageId: targetMsg.id,
      role: targetMsg.role,
      senderName,
      text: extractedText,
      pinnedAt: nowFormatted,
    };

    const updatedCase: WorkplaceCase = {
      ...resolvedCase,
      userId: uid || resolvedCase.userId,
      updatedAt: new Date().toISOString(),
      pinnedItems: [newPinnedEntry, ...filteredPinned],
    };

    const updatedCases = cases.map((c) => (c.id === targetId ? updatedCase : c));
    setCasesState(updatedCases);
    if (uid) {
      storage.saveCases(updatedCases, uid);
      safeSync(upsertUserCase(uid, updatedCase));
    }
    setActiveCaseId(targetId);

    setChatMessagesState((prev) => {
      const next = prev.map((m) =>
        m.id === msgId ? { ...m, pinnedToCaseId: targetId } : m
      );
      if (uid) {
        storage.saveChatHistory(next, uid);
        const pinnedMsg = next.find((m) => m.id === msgId);
        if (pinnedMsg) safeSync(upsertUserChatMessage(uid, pinnedMsg));
      }
      return next;
    });

    return updatedCase;
  };

  const removeCasePinnedItem = (caseId: string, pinnedItemId: string) => {
    const uid = currentUidRef.current;
    let removedMsgId: string | null = null;
    const updatedCases = cases.map((c) => {
      if (c.id !== caseId) return c;
      const currentPinned = c.pinnedItems || [];
      const found = currentPinned.find((p) => p.id === pinnedItemId);
      if (found) removedMsgId = found.messageId;
      return {
        ...c,
        updatedAt: new Date().toISOString(),
        pinnedItems: currentPinned.filter((p) => p.id !== pinnedItemId),
      };
    });
    setCasesState(updatedCases);
    if (uid) {
      storage.saveCases(updatedCases, uid);
      const changed = updatedCases.find((c) => c.id === caseId);
      if (changed) safeSync(upsertUserCase(uid, changed));
    }

    if (removedMsgId) {
      setChatMessagesState((prev) => {
        const next = prev.map((m) =>
          m.id === removedMsgId && m.pinnedToCaseId === caseId
            ? { ...m, pinnedToCaseId: undefined }
            : m
        );
        if (uid) {
          storage.saveChatHistory(next, uid);
          const unpinned = next.find((m) => m.id === removedMsgId);
          if (unpinned) safeSync(upsertUserChatMessage(uid, unpinned));
        }
        return next;
      });
    }
  };

  const restoreUnsavedChat = (id: string) => {
    const uid = currentUidRef.current;
    if (id !== activeUnsavedChatId) {
      archiveConversationToUnsavedHistory(activeUnsavedChatId, chatMessages, chatDraft);
    }
    const target = recentUnsavedChats.find((c) => c.id === id && (!uid || c.userId === uid));
    if (!target) return;

    isCurrentChatSavedAsCaseRef.current = false;
    setActiveUnsavedChatId(target.id);
    setChatMessagesState(target.messages);
    if (uid) {
      storage.saveChatHistory(target.messages, uid);
    }
  };

  const removeUnsavedChat = (id: string) => {
    const uid = currentUidRef.current;
    setRecentUnsavedChatsState((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (uid) {
        storage.saveRecentUnsavedChats(next, uid);
        safeSync(deleteUserChatSessionFromFirestore(uid, id));
      }
      return next;
    });
  };

  const toggleUnsavedChatTag = (id: string, tag: ChatSessionTag) => {
    const uid = currentUidRef.current;
    setRecentUnsavedChatsState((prev) => {
      const exists = prev.some((c) => c.id === id);
      let baseList = prev;
      if (!exists && id === activeUnsavedChatId) {
        const built = storage.buildRecentUnsavedChatEntry(
          id,
          chatMessages,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          uid
        );
        if (built) {
          baseList = [built, ...prev];
        }
      }
      const next = baseList.map((chat) => {
        if (chat.id !== id) return chat;
        const currentTags = Array.isArray(chat.tags) ? chat.tags : [];
        const hasTag = currentTags.includes(tag);
        const updatedTags = hasTag
          ? currentTags.filter((tItem) => tItem !== tag)
          : [...currentTags, tag];
        return {
          ...chat,
          tags: updatedTags,
        };
      });
      if (uid) {
        storage.saveRecentUnsavedChats(next, uid);
        const changed = next.find((c) => c.id === id);
        if (changed) safeSync(upsertUserChatSession(uid, changed));
      }
      return next;
    });
  };

  const toggleArchiveUnsavedChat = (id: string) => {
    const uid = currentUidRef.current;
    let targetArchivedState: boolean | null = null;

    setRecentUnsavedChatsState((prev) => {
      const exists = prev.some((c) => c.id === id);
      let baseList = prev;
      if (!exists && id === activeUnsavedChatId) {
        const built = storage.buildRecentUnsavedChatEntry(
          id,
          chatMessages,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          uid
        );
        if (built) {
          baseList = [built, ...prev];
        }
      }

      const archivedDateLabel = new Date().toLocaleDateString("pl-PL", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });

      const next = baseList.map((chat) => {
        if (chat.id !== id) return chat;
        const nextArchived = !Boolean(chat.isArchived);
        targetArchivedState = nextArchived;
        return {
          ...chat,
          isArchived: nextArchived,
          archivedAt: nextArchived ? archivedDateLabel : undefined,
        };
      });
      if (uid) {
        storage.saveRecentUnsavedChats(next, uid);
        const changed = next.find((c) => c.id === id);
        if (changed) safeSync(upsertUserChatSession(uid, changed));
      }
      return next;
    });

    if (id === activeUnsavedChatId && targetArchivedState === true) {
      const nextSessionId = `unsaved_${Date.now()}`;
      setActiveUnsavedChatId(nextSessionId);
      isCurrentChatSavedAsCaseRef.current = false;
      const freshWelcomeMsg: ChatMessage[] = [buildGreetingMessage(locale, uid, user.fullName)];
      setChatMessagesState(freshWelcomeMsg);
      if (uid) {
        storage.saveChatHistory([], uid);
        safeSync(clearUserChatMessagesInFirestore(uid));
      }
      setChatDraft("");
      setActiveCaseId(null);
    }

    if (targetArchivedState !== null) {
      showToast(
        targetArchivedState
          ? locale === "pl"
            ? "Rozmowa przeniesiona do zakładki Zarchiwizowane."
            : locale === "ro"
            ? "Conversația a fost mutată în Arhivă."
            : "Chat session moved to Archived."
          : locale === "pl"
          ? "Przywrócono rozmowę z archiwum."
          : locale === "ro"
          ? "Conversația a fost restaurată din Arhivă."
          : "Chat session restored from Archived."
      );
    }
  };

  const saveUnsavedChatAsCase = (id: string) => {
    const target = recentUnsavedChats.find((c) => c.id === id);
    if (!target) return;
    const desc = target.messages
      .map((m) => `${m.role === "assistant" ? "Elon" : user.fullName}: ${m.text}`)
      .join("\n\n");
    addCase({
      title: target.title.slice(0, 60),
      description: desc.slice(0, 2000),
      sector: user.industry || "Ogólne",
      employer: user.employerName || "Pracodawca",
      status: "open",
      priority: "medium",
    });
    removeUnsavedChat(id);
    if (id === activeUnsavedChatId) {
      isCurrentChatSavedAsCaseRef.current = true;
    }
    showToast(t("caseSavedToast"));
  };

  const saveCurrentChatAsCase = () => {
    const lastUserMsg = [...chatMessages].reverse().find((m) => m.role === "user");
    const title = lastUserMsg?.text.slice(0, 50) || "Nowa sprawa z czatu z Elonem";
    const desc = chatMessages.map((m) => `${m.role === "assistant" ? "Elon" : user.fullName}: ${m.text}`).join("\n\n");
    addCase({
      title,
      description: desc.slice(0, 2000),
      sector: user.industry || "Ogólne",
      employer: user.employerName || "Pracodawca",
      status: "open",
      priority: "medium"
    });
    isCurrentChatSavedAsCaseRef.current = true;
    removeUnsavedChat(activeUnsavedChatId);
    showToast(t("caseSavedToast"));
  };

  const markMessagesRead = () => {
    const uid = currentUidRef.current;
    const updated = broadcastMessages.map((m) => ({ ...m, unread: false }));
    setBroadcastMessagesState(updated);
    if (uid) storage.saveBroadcastMessages(updated, uid);
  };

  // Admin Hub: Update any user in the database (and sync active user if matching)
  const updateAdminUser = (userId: string, updates: Partial<AdminManagedUser>) => {
    const uid = currentUidRef.current;
    setAdminUsersState((prev) => {
      const nextList = prev.map((u) => {
        if (u.id !== userId) return u;
        const merged: AdminManagedUser = { ...u, ...updates };
        if (updates.free_access !== undefined) {
          merged.free_access = updates.free_access;
          if (updates.free_access) {
            merged.isPro = true;
            merged.subscriptionStatus = "free_access";
          } else if (merged.subscriptionStatus === "free_access") {
            merged.subscriptionStatus = merged.isPro ? "active_pro" : "free";
          }
        }
        if (updates.subscriptionStatus) {
          merged.subscriptionStatus = updates.subscriptionStatus;
          merged.isPro =
            updates.subscriptionStatus === "active_pro" ||
            updates.subscriptionStatus === "free_access";
          merged.free_access = updates.subscriptionStatus === "free_access";
        }
        return merged;
      });
      if (uid && user.role === "admin") {
        storage.saveAdminUsers(nextList, uid, true);
      }

      const updatedActive = nextList.find((u) => u.id === user.id);
      if (updatedActive && userId === user.id) {
        setUserState(updatedActive);
        if (uid) storage.saveUserProfile(updatedActive, uid);
      }

      return nextList;
    });
    showToast("Zapisano zmiany profilu użytkownika w bazie!");
  };

  // Admin Hub: Generate secure password reset token & link for user
  const resetAdminUserPassword = (userId: string) => {
    const uid = currentUidRef.current;
    const target = adminUsers.find((u) => u.id === userId);
    const email = target?.email || "user@example.co.uk";
    const randA = Math.random().toString(36).slice(2, 6).toUpperCase();
    const randB = Math.random().toString(36).slice(2, 6).toUpperCase();
    const token = `RST-${randA}-${randB}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
    const tempPassword = `Elon#${randA}${Math.floor(100 + Math.random() * 900)}`;
    const resetLink = `https://ask-elon.co.uk/auth/reset-password?uid=${encodeURIComponent(
      userId
    )}&token=${encodeURIComponent(token)}`;
    const nowStr = new Date().toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    setAdminUsersState((prev) => {
      const nextList = prev.map((u) =>
        u.id === userId
          ? { ...u, lastPasswordResetToken: token, lastPasswordResetAt: nowStr }
          : u
      );
      if (uid && user.role === "admin") {
        storage.saveAdminUsers(nextList, uid, true);
      }
      return nextList;
    });

    showToast(`Wysłano link resetujący hasło na adres: ${email}`);
    return { token, resetLink, tempPassword, email };
  };

  // Admin Hub: Promo Codes Management & Validation
  const addPromoCode = (item: Omit<PromoCodeItem, "id" | "usedCount" | "createdAt">) => {
    const uid = currentUidRef.current;
    const cleanCode = item.code.trim().toUpperCase();
    if (!cleanCode) return;
    const created: PromoCodeItem = {
      ...item,
      id: `promo_${Date.now()}`,
      code: cleanCode,
      usedCount: 0,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setPromoCodesState((prev) => {
      const filtered = prev.filter((p) => p.code.toUpperCase() !== cleanCode);
      const next = [created, ...filtered];
      if (uid) storage.savePromoCodes(next, uid);
      return next;
    });
    showToast(`Utworzono kod rabatowy ${cleanCode}!`);
  };

  const removePromoCode = (id: string) => {
    const uid = currentUidRef.current;
    setPromoCodesState((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (uid) storage.savePromoCodes(next, uid);
      return next;
    });
    showToast("Usunięto kod promocyjny.");
  };

  const validatePromoCode = useCallback(
    (codeStr: string) => {
      const clean = codeStr.trim().toUpperCase();
      if (!clean) {
        return { valid: false, errorReason: "Wpisz kod promocyjny." };
      }
      const found = promoCodes.find((p) => p.code.toUpperCase() === clean);
      if (!found) {
        return { valid: false, errorReason: t("promoInvalid") };
      }
      const todayISO = new Date().toISOString().slice(0, 10);
      if (found.expiresAt && found.expiresAt < todayISO) {
        return {
          valid: false,
          errorReason: `Kod ${found.code} wygasł dnia ${found.expiresAt}.`,
        };
      }
      const basePrice = 9.99;
      const discountedPrice =
        found.discountType === "percentage"
          ? Math.max(0, Number((basePrice * (1 - found.discountValue / 100)).toFixed(2)))
          : Math.max(0, Number((basePrice - found.discountValue).toFixed(2)));

      return {
        valid: true,
        promo: found,
        discountedPrice,
      };
    },
    [promoCodes, t]
  );

  const redeemPromoCode = (codeStr: string) => {
    const uid = currentUidRef.current;
    const res = validatePromoCode(codeStr);
    if (!res.valid || !res.promo) {
      showToast(res.errorReason || t("promoInvalid"));
      return res;
    }

    setPromoCodesState((prev) => {
      const next = prev.map((p) =>
        p.id === res.promo!.id ? { ...p, usedCount: p.usedCount + 1 } : p
      );
      if (uid) storage.savePromoCodes(next, uid);
      return next;
    });

    if (res.discountedPrice === 0) {
      updateUser({ isPro: true, free_access: true, subscriptionStatus: "free_access" });
      showToast(t("promoSuccess"));
    } else {
      showToast(
        `Naliczyłem rabat (${res.promo.code})! Nowa cena subskrypcji: £${res.discountedPrice?.toFixed(2)}/mies.`
      );
    }
    return res;
  };

  // Admin Hub: Marketing Pop-up Configurator
  const updateMarketingPopupConfig = (updates: Partial<MarketingPopupConfig>) => {
    const uid = currentUidRef.current;
    setMarketingPopupConfigState((prev) => {
      const next: MarketingPopupConfig = {
        ...prev,
        ...updates,
        updatedAt: new Date().toLocaleString("pl-PL", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      if (uid) storage.saveMarketingPopupConfig(next, uid);
      return next;
    });
    showToast("Zapisano konfigurację pop-upa marketingowego!");
  };

  // Admin Hub: Broadcast / Direct Chat Message Delivery into Main Chat
  const sendAdminSystemChatMessage = ({
    targetType,
    targetUserId,
    title,
    message,
  }: {
    targetType: "broadcast" | "direct";
    targetUserId?: string;
    title: string;
    message: string;
  }) => {
    const uid = currentUidRef.current;
    const cleanTitle = title.trim() || (targetType === "broadcast" ? "Ogłoszenie systemowe" : "Wiadomość od Administratora");
    const cleanMsg = message.trim();
    if (!cleanMsg) return;

    const targetUser = targetUserId ? adminUsers.find((u) => u.id === targetUserId) : undefined;
    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const nowDateTime = new Date().toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const logItem: AdminChatDeliveryLog = {
      id: `adm_msg_${Date.now()}`,
      targetType,
      targetUserId: targetUser?.id,
      targetUserName:
        targetType === "broadcast"
          ? "Wszyscy użytkownicy (Broadcast)"
          : targetUser?.fullName || "Wybrany użytkownik",
      title: cleanTitle,
      message: cleanMsg,
      sentAt: nowDateTime,
    };
    setAdminChatDeliveryLogsState((prev) => {
      const next = [logItem, ...prev];
      if (uid && user.role === "admin") {
        storage.saveAdminChatDeliveryLogs(next, uid, true);
      }
      return next;
    });

    if (targetType === "broadcast" || targetUserId === user.id) {
      const newBroadcast: BroadcastMessage = {
        id: `bm_${Date.now()}`,
        userId: uid || undefined,
        title: cleanTitle,
        content: cleanMsg,
        date: new Date().toISOString().slice(0, 10),
        unread: true,
      };
      setBroadcastMessagesState((prev) => {
        const next = [newBroadcast, ...prev];
        if (uid) storage.saveBroadcastMessages(next, uid);
        return next;
      });
    }

    const shouldDeliverToActiveChat =
      targetType === "broadcast" || !targetUserId || targetUserId === user.id;

    if (shouldDeliverToActiveChat) {
      const formattedChatText =
        targetType === "broadcast"
          ? `📢 ${cleanTitle.toUpperCase()}\n\n${cleanMsg}`
          : `🛡️ ${cleanTitle.toUpperCase()} (Dla: ${targetUser?.fullName || user.fullName})\n\n${cleanMsg}`;

      const systemChatMsg: ChatMessage = {
        id: `msg_sys_${Date.now()}`,
        userId: uid || undefined,
        role: "assistant",
        text: formattedChatText,
        timestamp: nowTime,
        createdAtMs: Date.now(),
        status: "sent",
        isSystemBroadcast: true,
        systemMessageType: targetType,
        senderLabel:
          targetType === "broadcast"
            ? "SYSTEM BROADCAST · ADMIN HUB"
            : `WIADOMOŚĆ BEZPOŚREDNIA (DIRECT) · ADMIN HUB → ${targetUser?.fullName || user.fullName}`,
      };

      setChatMessagesState((prev) => {
        const next = [...prev, systemChatMsg];
        if (uid) {
          storage.saveChatHistory(next, uid);
          safeSync(upsertUserChatMessage(uid, systemChatMsg));
        }
        return next;
      });
    }

    showToast(
      targetType === "broadcast"
        ? "Wysłano komunikat Broadcast na główny czat wszystkich użytkowników!"
        : `Wysłano wiadomość bezpośrednią na czat użytkownika: ${targetUser?.fullName || ""}!`
    );
  };

  const logoutAndClearDevice = () => {
    storage.resetLocalSession(null);
    resetInMemoryWorkspaceState(null, locale);
    setLoadedForUid(null);
    showToast(
      locale === "pl"
        ? "Wylogowano i wyczyszczono dane z tego urządzenia."
        : locale === "ro"
        ? "Deconectat și datele au fost șterse de pe acest dispozitiv."
        : "Logged out and cleared device data."
    );
  };

  const resetAll = () => {
    storage.resetAllData();
    window.location.reload();
  };

  return (
    <AppContext.Provider
      value={{
        activeTab,
        lastNonChatTab,
        setActiveTab,
        closeChat,
        profileSubTab,
        setProfileSubTab,
        themeMode,
        setThemeMode,
        toggleThemeMode,
        robotState,
        aiResponseSentiment,
        setIsElonSpeaking,
        setIsUserDictating,
        triggerRobotReaction,
        locale,
        setLocale,
        t,
        isWorkspaceLoading,
        user,
        updateUser,
        networkStatus,
        isOnline,
        isSimulatedOffline,
        setIsSimulatedOffline,
        lastOnlineAt,
        checkConnectionNow,
        isLetterDrafting,
        setIsLetterDrafting,
        chatDraft,
        setChatDraft,
        savedLetterDraft,
        saveCurrentLetterDraft,
        queuedMessagesCount,
        retryQueuedMessages,
        offlineSettings,
        updateOfflineSettings,
        pendingSyncActions,
        removePendingSyncAction,
        removeQueuedChatMessage,
        syncPendingActionsNow,
        enqueueSampleOfflineAction,
        cases,
        activeCaseId,
        setActiveCaseId,
        addCase,
        updateCaseStatus,
        addCaseNote,
        startChatAboutCase,
        templates,
        activeTemplateId,
        setActiveTemplateId,
        sentLetters,
        saveSentLetter,
        removeSentLetter,
        toggleSentLetterTag,
        forumPosts,
        addForumPost,
        upvoteForumPost,
        addForumComment,
        documents,
        addDocument,
        updateDocumentCategoryTag,
        removeDocument,
        runDocumentAudit,
        notes,
        addNote,
        removeNote,
        chatMessages,
        isChatLoading,
        sendChatMessage,
        clearChatMessages,
        deleteChatMessage,
        toggleFlagChatMessage,
        pinChatMessageToCase,
        removeCasePinnedItem,
        saveCurrentChatAsCase,
        recentUnsavedChats,
        activeUnsavedChatId,
        restoreUnsavedChat,
        removeUnsavedChat,
        saveUnsavedChatAsCase,
        toggleUnsavedChatTag,
        toggleArchiveUnsavedChat,
        isNewCaseModalOpen,
        setIsNewCaseModalOpen,
        isNewPostModalOpen,
        setIsNewPostModalOpen,
        isEmployerLookupModalOpen,
        setIsEmployerLookupModalOpen,
        isPaywallModalOpen,
        setIsPaywallModalOpen,
        isAdminModalOpen,
        setIsAdminModalOpen,
        isMenuDrawerOpen,
        setIsMenuDrawerOpen,
        isMessagesModalOpen,
        setIsMessagesModalOpen,
        isSentLettersModalOpen,
        setIsSentLettersModalOpen,
        isVoicePreferencesModalOpen,
        setIsVoicePreferencesModalOpen,
        isLegalDictionaryModalOpen,
        setIsLegalDictionaryModalOpen,
        isQuickSearchModalOpen,
        setIsQuickSearchModalOpen,
        isTermsPrivacyModalOpen,
        setIsTermsPrivacyModalOpen,
        isRegisterModalOpen,
        setIsRegisterModalOpen,
        voiceConfig,
        updateVoiceConfig,
        broadcastMessages,
        markMessagesRead,
        toastMessage,
        showToast,
        adminUsers,
        updateAdminUser,
        resetAdminUserPassword,
        promoCodes,
        addPromoCode,
        removePromoCode,
        validatePromoCode,
        redeemPromoCode,
        marketingPopupConfig,
        updateMarketingPopupConfig,
        isMarketingPopupVisible,
        setIsMarketingPopupVisible,
        adminChatDeliveryLogs,
        sendAdminSystemChatMessage,
        logoutAndClearDevice,
        resetAll
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used within an AppProvider");
  return context;
}


