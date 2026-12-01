import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, User as FirebaseUser } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  Timestamp,
  Firestore,
} from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";
import {
  Locale,
  UserProfile,
  WorkplaceCase,
  UserDocument,
  WorkplaceNote,
  SentLetter,
  ChatMessage,
  RecentUnsavedChat,
} from "./types";
import { isValidLocale, resolveSyncedAccountLocale } from "./utils/chatGreeting";

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
        localCache: memoryLocalCache(),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account",
});

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isTransientFirestoreNetworkError(error: unknown): boolean {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code || "").toLowerCase()
      : "";
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error || "").toLowerCase();

  if (
    code === "permission-denied" ||
    msg.includes("missing or insufficient permissions") ||
    msg.includes("permission-denied")
  ) {
    return false;
  }

  return (
    code === "unavailable" ||
    code === "deadline-exceeded" ||
    code === "cancelled" ||
    code === "auth/network-request-failed" ||
    msg.includes("the client is offline") ||
    msg.includes("could not reach cloud firestore backend") ||
    msg.includes("connection failed") ||
    msg.includes("auth/network-request-failed") ||
    msg.includes("network-request-failed") ||
    msg.includes("operation could not be completed") ||
    msg.includes("failed to fetch") ||
    msg.includes("client is currently offline")
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isTransientFirestoreNetworkError(error)) {
    throw error instanceof Error ? error : new Error(String(error));
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Mandatory startup connectivity check against Firestore
async function testConnection() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      // Only flag Firebase configuration if the app server itself is reachable (not a device offline drop)
      if (typeof window !== "undefined" && typeof fetch === "function") {
        try {
          const probe = await fetch("/api/health", { cache: "no-store" });
          if (!probe.ok) return;
        } catch {
          return;
        }
      }
      console.error("Please check your Firebase configuration.");
    }
  }
}
void testConnection();

// Blueprint constraints synchronized verbatim with firebase-blueprint.json & firestore.rules
export const USER_ACCOUNT_LIMITS = {
  UID_MAX: 128,
  UID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  EMAIL_MIN: 3,
  EMAIL_MAX: 254,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 120,
  PHOTO_URL_MAX: 500,
  ACCEPTED_TERMS_MAX: 40,
  LOCALES: ["pl", "en", "ro"] as const,
};

export const BOOTSTRAPPED_ADMIN_EMAILS = ["jocobisun@gmail.com"] as const;

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  const normalized = (email ?? "").trim().toLowerCase();
  return (BOOTSTRAPPED_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export type AuthProviderType = "google" | "password";

export function resolveAuthProvider(
  fbUser: FirebaseUser,
  fallback?: AuthProviderType
): AuthProviderType {
  const providers = fbUser.providerData || [];
  if (providers.some((p) => p.providerId === "google.com")) {
    return "google";
  }
  if (providers.some((p) => p.providerId === "password")) {
    return "password";
  }
  return fallback || "google";
}

export interface FirestoreUserAccount {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  locale: Locale;
  role: "user" | "admin";
  provider: AuthProviderType;
  acceptedTermsAt?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  lastLoginAt?: Timestamp;
}

function sanitizeString(value: string | null | undefined, maxLen: number): string {
  return (value ?? "").trim().slice(0, maxLen);
}

function sanitizeLocale(value?: string | null): Locale {
  if (isValidLocale(value)) {
    return value;
  }
  return "pl";
}

function assertValidUid(uid: string): string {
  const clean = uid.trim();
  if (
    !clean ||
    clean.length > USER_ACCOUNT_LIMITS.UID_MAX ||
    !USER_ACCOUNT_LIMITS.UID_PATTERN.test(clean)
  ) {
    throw new Error("Invalid authenticated user ID format.");
  }
  return clean;
}

/**
 * Verifies that `uid` is valid and strictly matches the currently signed-in Firebase user
 * (`auth.currentUser.uid`), preventing stale or cross-account Firestore reads/writes.
 */
function assertAuthenticatedOwnerUid(uid: string): string {
  const safeUid = assertValidUid(uid);
  const activeUid = auth.currentUser?.uid;
  if (!activeUid || activeUid !== safeUid) {
    throw new Error("Authenticated user mismatch: blocked cross-user Firestore operation.");
  }
  return safeUid;
}

export async function fetchUserAccountDoc(
  uid: string
): Promise<FirestoreUserAccount | null> {
  const safeUid = assertValidUid(uid);
  const path = `users/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, "users", safeUid));
    if (!snap.exists()) return null;
    return snap.data() as FirestoreUserAccount;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface SyncUserAccountOptions {
  preferredDisplayName?: string;
  locale?: Locale;
  forceLocale?: boolean;
  acceptedTermsAt?: string;
  provider?: AuthProviderType;
}

// Per-UID serialization queue so overlapping auth callbacks never race on the same document
const syncQueueByUid = new Map<string, Promise<unknown>>();

async function executeAtomicUserAccountSync(
  fbUser: FirebaseUser,
  options: SyncUserAccountOptions = {}
): Promise<{ account: FirestoreUserAccount; isNewAccount: boolean }> {
  const safeUid = assertValidUid(fbUser.uid);
  const path = `users/${safeUid}`;
  const userRef = doc(db, "users", safeUid);

  let attemptedOp: OperationType = OperationType.WRITE;
  let isNewAccount = false;
  let fallbackAccount: FirestoreUserAccount | null = null;

  try {
    attemptedOp = OperationType.GET;
    const snap = await getDoc(userRef);
    const existing = snap.exists() ? (snap.data() as FirestoreUserAccount) : null;

    const safeEmail = sanitizeString(
      fbUser.email || existing?.email || "user@askelon.app",
      USER_ACCOUNT_LIMITS.EMAIL_MAX
    );
    const validEmail =
      safeEmail.length >= USER_ACCOUNT_LIMITS.EMAIL_MIN
        ? safeEmail
        : existing?.email || "user@askelon.app";
    const fallbackName = validEmail.split("@")[0] || "Ask Elon Member";
    const resolvedName =
      sanitizeString(
        options.preferredDisplayName ||
          fbUser.displayName ||
          existing?.displayName ||
          fallbackName,
        USER_ACCOUNT_LIMITS.DISPLAY_NAME_MAX
      ) || "Ask Elon Member";
    const safePhotoUrl = sanitizeString(
      fbUser.photoURL || existing?.photoUrl || "",
      USER_ACCOUNT_LIMITS.PHOTO_URL_MAX
    );
    const safeLocale = resolveSyncedAccountLocale(
      existing?.locale,
      options.locale,
      Boolean(options.forceLocale)
    );
    const safeTerms = sanitizeString(
      options.acceptedTermsAt || existing?.acceptedTermsAt || "",
      USER_ACCOUNT_LIMITS.ACCEPTED_TERMS_MAX
    );

    const isBootstrappedAdmin = Boolean(
      fbUser.emailVerified && isBootstrappedAdminEmail(validEmail)
    );
    const resolvedProvider = resolveAuthProvider(fbUser, options.provider);

    if (!existing) {
      isNewAccount = true;
      attemptedOp = OperationType.CREATE;
      const resolvedRole: "user" | "admin" = isBootstrappedAdmin ? "admin" : "user";
      const createPayload: Record<string, unknown> = {
        uid: safeUid,
        email: validEmail,
        displayName: resolvedName,
        locale: safeLocale,
        role: resolvedRole,
        provider: resolvedProvider,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      };
      if (safePhotoUrl) {
        createPayload.photoUrl = safePhotoUrl;
      }
      if (safeTerms) {
        createPayload.acceptedTermsAt = safeTerms;
      }
      await setDoc(userRef, createPayload);
      fallbackAccount = {
        uid: safeUid,
        email: validEmail,
        displayName: resolvedName,
        photoUrl: safePhotoUrl || undefined,
        locale: safeLocale,
        role: resolvedRole,
        provider: resolvedProvider,
        acceptedTermsAt: safeTerms || undefined,
      };
    } else {
      isNewAccount = false;
      attemptedOp = OperationType.UPDATE;
      const nextName = options.preferredDisplayName
        ? resolvedName
        : existing.displayName || resolvedName;
      const nextLocale = resolveSyncedAccountLocale(
        existing.locale,
        options.locale,
        Boolean(options.forceLocale)
      );
      const nextRole: "user" | "admin" = isBootstrappedAdmin ? "admin" : existing.role;
      const updatePayload: Record<string, unknown> = {
        email: validEmail,
        displayName: nextName,
        locale: nextLocale,
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      };
      if (isBootstrappedAdmin && existing.role !== "admin") {
        updatePayload.role = "admin";
      }
      if (safePhotoUrl) {
        updatePayload.photoUrl = safePhotoUrl;
      }
      if (safeTerms) {
        updatePayload.acceptedTermsAt = safeTerms;
      }
      await updateDoc(userRef, updatePayload);
      fallbackAccount = {
        ...existing,
        email: validEmail,
        displayName: nextName,
        photoUrl: safePhotoUrl || existing.photoUrl,
        locale: sanitizeLocale(nextLocale),
        role: nextRole,
        acceptedTermsAt: safeTerms || existing.acceptedTermsAt,
      };
    }
  } catch (error) {
    handleFirestoreError(error, attemptedOp, path);
  }

  let freshDoc: FirestoreUserAccount | null = null;
  try {
    freshDoc = await fetchUserAccountDoc(safeUid);
  } catch (error) {
    if (!isTransientFirestoreNetworkError(error)) {
      throw error;
    }
  }
  return {
    account:
      freshDoc ||
      fallbackAccount || {
        uid: safeUid,
        email: fbUser.email || "user@askelon.app",
        displayName: fbUser.displayName || "Ask Elon Member",
        locale: sanitizeLocale(options.locale),
        role: fbUser.emailVerified && isBootstrappedAdminEmail(fbUser.email) ? "admin" : "user",
        provider: resolveAuthProvider(fbUser, options.provider),
      },
    isNewAccount,
  };
}

/**
 * Atomically creates or updates the authenticated user's private profile in `/users/{uid}`
 * strictly matching the schema and timestamp invariants in `firestore.rules`.
 */
export async function syncUserAccountOnAuth(
  fbUser: FirebaseUser,
  options: SyncUserAccountOptions = {}
): Promise<{ account: FirestoreUserAccount; isNewAccount: boolean }> {
  const safeUid = assertValidUid(fbUser.uid);
  const previous = syncQueueByUid.get(safeUid) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => executeAtomicUserAccountSync(fbUser, options));

  syncQueueByUid.set(safeUid, next);
  try {
    return await next;
  } finally {
    if (syncQueueByUid.get(safeUid) === next) {
      syncQueueByUid.delete(safeUid);
    }
  }
}

export async function updateFirestoreUserAccount(
  uid: string,
  updates: {
    displayName?: string;
    locale?: Locale;
    acceptedTermsAt?: string;
  }
): Promise<FirestoreUserAccount | null> {
  const safeUid = assertValidUid(uid);
  const path = `users/${safeUid}`;
  const userRef = doc(db, "users", safeUid);

  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    const cleanName = sanitizeString(updates.displayName, USER_ACCOUNT_LIMITS.DISPLAY_NAME_MAX);
    if (cleanName.length >= USER_ACCOUNT_LIMITS.DISPLAY_NAME_MIN) {
      payload.displayName = cleanName;
    }
  }
  if (updates.locale !== undefined) {
    payload.locale = sanitizeLocale(updates.locale);
  }
  if (updates.acceptedTermsAt !== undefined) {
    const cleanTerms = sanitizeString(updates.acceptedTermsAt, USER_ACCOUNT_LIMITS.ACCEPTED_TERMS_MAX);
    if (cleanTerms) {
      payload.acceptedTermsAt = cleanTerms;
    }
  }

  try {
    await updateDoc(userRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return fetchUserAccountDoc(safeUid);
}

// ============================================================================
// PER-USER ISOLATED WORKSPACE FIRESTORE STORAGE (strictly filtered by userId)
// ============================================================================

function makeSafeDocId(uid: string, rawId: string): string {
  const safeUid = assertValidUid(uid);
  const cleanRaw = rawId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 96) || `item_${Date.now()}`;
  const prefix = safeUid.slice(0, 12);
  const combined = cleanRaw.startsWith(`${prefix}_`) ? cleanRaw : `${prefix}_${cleanRaw}`;
  return combined.slice(0, 128);
}

function sanitizeRecordId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128) || `id_${Date.now()}`;
}

export interface UserWorkspaceSnapshot {
  profile: Partial<UserProfile> | null;
  cases: WorkplaceCase[];
  documents: UserDocument[];
  notes: WorkplaceNote[];
  sentLetters: SentLetter[];
  chatMessages: ChatMessage[];
  recentUnsavedChats: RecentUnsavedChat[];
}

async function fetchUserWorkspaceProfileDoc(
  safeUid: string
): Promise<Partial<UserProfile> | null> {
  const path = `userProfiles/${safeUid}`;
  try {
    const profileSnap = await getDoc(doc(db, "userProfiles", safeUid));
    if (!profileSnap.exists()) return null;
    const data = profileSnap.data();
    if (!data || data.userId !== safeUid) return null;
    return {
      fullName: typeof data.fullName === "string" ? data.fullName : undefined,
      email: typeof data.email === "string" ? data.email : undefined,
      phone: typeof data.phone === "string" ? data.phone : undefined,
      homeAddress: typeof data.homeAddress === "string" ? data.homeAddress : undefined,
      employerName: typeof data.employerName === "string" ? data.employerName : undefined,
      companyNumber: typeof data.companyNumber === "string" ? data.companyNumber : undefined,
      employerAddress: typeof data.employerAddress === "string" ? data.employerAddress : undefined,
      jobTitle: typeof data.jobTitle === "string" ? data.jobTitle : undefined,
      startDate: typeof data.startDate === "string" ? data.startDate : undefined,
      hourlyRate: typeof data.hourlyRate === "number" ? data.hourlyRate : undefined,
      hoursPerWeek: typeof data.hoursPerWeek === "number" ? data.hoursPerWeek : undefined,
      contractType: data.contractType,
      industry: typeof data.industry === "string" ? data.industry : undefined,
      city: typeof data.city === "string" ? data.city : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function queryUserCollectionByUserId<T extends { id?: string; userId?: string }>(
  collectionName: string,
  safeUid: string
): Promise<T[]> {
  try {
    const snap = await getDocs(
      query(collection(db, collectionName), where("userId", "==", safeUid))
    );
    return snap.docs
      .map((d) => d.data() as T)
      .filter((item) => Boolean(item) && item.userId === safeUid && typeof item.id === "string");
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

/**
 * Loads ALL workspace collections strictly scoped to `uid` using `where("userId", "==", uid)`.
 * Records without `userId` or belonging to any other user are strictly rejected.
 */
export async function loadUserWorkspaceFromFirestore(
  uid: string
): Promise<UserWorkspaceSnapshot> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("Client is currently offline.");
  }

  const [
    profile,
    rawCases,
    rawDocuments,
    rawNotes,
    rawSentLetters,
    rawChatMessages,
    rawChatSessions,
  ] = await Promise.all([
    fetchUserWorkspaceProfileDoc(safeUid),
    queryUserCollectionByUserId<WorkplaceCase>("cases", safeUid),
    queryUserCollectionByUserId<UserDocument>("documents", safeUid),
    queryUserCollectionByUserId<WorkplaceNote>("notes", safeUid),
    queryUserCollectionByUserId<SentLetter>("sentLetters", safeUid),
    queryUserCollectionByUserId<ChatMessage>("chatMessages", safeUid),
    queryUserCollectionByUserId<RecentUnsavedChat>("chatSessions", safeUid),
  ]);

  const cases = rawCases.sort((a, b) =>
    (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || "")
  );

  const documents = rawDocuments.sort((a, b) =>
    (b.uploadDate || "").localeCompare(a.uploadDate || "")
  );

  const notes = rawNotes.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const sentLetters = rawSentLetters.sort((a, b) => (b.id || "").localeCompare(a.id || ""));

  const chatMessages = rawChatMessages
    .filter((m) => m.id !== "msg_init")
    .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));

  const recentUnsavedChats = rawChatSessions.sort(
    (a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0)
  );

  return {
    profile,
    cases,
    documents,
    notes,
    sentLetters,
    chatMessages,
    recentUnsavedChats,
  };
}

export async function upsertUserWorkspaceProfile(
  uid: string,
  profile: UserProfile
): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const path = `userProfiles/${safeUid}`;
  const payload: Record<string, unknown> = {
    userId: safeUid,
    updatedAt: new Date().toISOString().slice(0, 40),
  };

  if (profile.fullName) payload.fullName = sanitizeString(profile.fullName, 160);
  if (profile.email) payload.email = sanitizeString(profile.email, 254);
  if (profile.phone) payload.phone = sanitizeString(profile.phone, 60);
  if (profile.homeAddress) payload.homeAddress = sanitizeString(profile.homeAddress, 300);
  if (profile.employerName) payload.employerName = sanitizeString(profile.employerName, 200);
  if (profile.companyNumber) payload.companyNumber = sanitizeString(profile.companyNumber, 40);
  if (profile.employerAddress) payload.employerAddress = sanitizeString(profile.employerAddress, 300);
  if (profile.jobTitle) payload.jobTitle = sanitizeString(profile.jobTitle, 160);
  if (profile.startDate) payload.startDate = sanitizeString(profile.startDate, 40);
  if (typeof profile.hourlyRate === "number" && Number.isFinite(profile.hourlyRate) && profile.hourlyRate >= 0) {
    payload.hourlyRate = Math.min(10000, profile.hourlyRate);
  }
  if (typeof profile.hoursPerWeek === "number" && Number.isFinite(profile.hoursPerWeek) && profile.hoursPerWeek >= 0) {
    payload.hoursPerWeek = Math.min(168, profile.hoursPerWeek);
  }
  if (
    profile.contractType === "permanent" ||
    profile.contractType === "zero_hours" ||
    profile.contractType === "agency" ||
    profile.contractType === "fixed_term"
  ) {
    payload.contractType = profile.contractType;
  }
  if (profile.industry) payload.industry = sanitizeString(profile.industry, 160);
  if (profile.city) payload.city = sanitizeString(profile.city, 120);

  try {
    await setDoc(doc(db, "userProfiles", safeUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertUserCase(uid: string, item: WorkplaceCase): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, item.id);
  const path = `cases/${docId}`;
  const payload: Record<string, unknown> = {
    id: sanitizeRecordId(item.id),
    userId: safeUid,
    title: sanitizeString(item.title, 200) || "Untitled Case",
    description: sanitizeString(item.description, 8000),
    sector: sanitizeString(item.sector, 120),
    employer: sanitizeString(item.employer, 200),
    status: item.status === "resolved" ? "resolved" : "open",
    priority:
      item.priority === "low" || item.priority === "high" ? item.priority : "medium",
    createdAt: sanitizeString(item.createdAt || new Date().toISOString(), 40),
    updatedAt: sanitizeString(item.updatedAt || new Date().toISOString(), 40),
    notes: Array.isArray(item.notes) ? item.notes.slice(0, 100) : [],
  };
  if (item.deadlineDate) payload.deadlineDate = sanitizeString(item.deadlineDate, 40);
  if (item.deadlineLabel) payload.deadlineLabel = sanitizeString(item.deadlineLabel, 160);
  if (Array.isArray(item.pinnedItems)) payload.pinnedItems = item.pinnedItems.slice(0, 100);

  try {
    await setDoc(doc(db, "cases", docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertUserDocument(uid: string, item: UserDocument): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, item.id);
  const path = `documents/${docId}`;
  const payload: Record<string, unknown> = {
    id: sanitizeRecordId(item.id),
    userId: safeUid,
    name: sanitizeString(item.name, 260) || "Document",
    type:
      item.type === "payslip" ||
      item.type === "contract" ||
      item.type === "hr_letter"
        ? item.type
        : "other",
    uploadDate: sanitizeString(item.uploadDate || new Date().toISOString().slice(0, 10), 40),
    fileSize: sanitizeString(item.fileSize || "0 KB", 40),
  };
  if (item.categoryTag) payload.categoryTag = sanitizeString(item.categoryTag, 80);
  if (
    item.uploadSource === "camera" ||
    item.uploadSource === "system" ||
    item.uploadSource === "sample"
  ) {
    payload.uploadSource = item.uploadSource;
  }
  if (item.mimeType) payload.mimeType = sanitizeString(item.mimeType, 120);
  if (item.previewDataUrl && item.previewDataUrl.length <= 400000) {
    payload.previewDataUrl = item.previewDataUrl;
  }
  if (item.detectionMeta && typeof item.detectionMeta === "object") {
    payload.detectionMeta = item.detectionMeta;
  }
  if (item.auditResult && typeof item.auditResult === "object") {
    payload.auditResult = item.auditResult;
  }

  try {
    await setDoc(doc(db, "documents", docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserDocumentFromFirestore(uid: string, itemId: string): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, itemId);
  const path = `documents/${docId}`;
  try {
    await deleteDoc(doc(db, "documents", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertUserNote(uid: string, item: WorkplaceNote): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, item.id);
  const path = `notes/${docId}`;
  const payload: Record<string, unknown> = {
    id: sanitizeRecordId(item.id),
    userId: safeUid,
    title: sanitizeString(item.title, 200) || "Note",
    date: sanitizeString(item.date || new Date().toISOString().slice(0, 10), 40),
    description: sanitizeString(item.description, 8000),
    category: sanitizeString(item.category || "General", 100),
  };
  try {
    await setDoc(doc(db, "notes", docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserNoteFromFirestore(uid: string, itemId: string): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, itemId);
  const path = `notes/${docId}`;
  try {
    await deleteDoc(doc(db, "notes", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertUserSentLetter(uid: string, item: SentLetter): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, item.id);
  const path = `sentLetters/${docId}`;
  const payload: Record<string, unknown> = {
    id: sanitizeRecordId(item.id),
    userId: safeUid,
    templateId: sanitizeString(item.templateId || "custom", 120),
    title: sanitizeString(item.title, 240) || "Formal Letter",
    recipient: sanitizeString(item.recipient || "UK Employer", 240),
    date: sanitizeString(item.date || new Date().toISOString().slice(0, 10), 40),
    content: sanitizeString(item.content, 30000),
  };
  if (item.titlePl) payload.titlePl = sanitizeString(item.titlePl, 240);
  if (item.categoryLabelPl) payload.categoryLabelPl = sanitizeString(item.categoryLabelPl, 120);
  if (item.caseSummaryPl) payload.caseSummaryPl = sanitizeString(item.caseSummaryPl, 1000);
  if (item.primaryTag) payload.primaryTag = sanitizeString(item.primaryTag, 60);
  if (Array.isArray(item.tags)) payload.tags = item.tags.slice(0, 20);
  if (item.statutoryReference) payload.statutoryReference = sanitizeString(item.statutoryReference, 200);

  try {
    await setDoc(doc(db, "sentLetters", docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserSentLetterFromFirestore(uid: string, itemId: string): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, itemId);
  const path = `sentLetters/${docId}`;
  try {
    await deleteDoc(doc(db, "sentLetters", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertUserChatMessage(uid: string, msg: ChatMessage): Promise<void> {
  if (!msg || msg.id === "msg_init") return;
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, msg.id);
  const path = `chatMessages/${docId}`;
  const payload: Record<string, unknown> = {
    id: sanitizeRecordId(msg.id),
    userId: safeUid,
    role: msg.role === "assistant" ? "assistant" : "user",
    text: sanitizeString(msg.text, 40000),
    timestamp: sanitizeString(msg.timestamp || "", 40),
    createdAtMs: typeof msg.createdAtMs === "number" && msg.createdAtMs >= 0 ? msg.createdAtMs : Date.now(),
  };
  if (msg.threadId) payload.threadId = sanitizeString(msg.threadId, 128);
  if (msg.status === "sent" || msg.status === "queued" || msg.status === "sending") {
    payload.status = msg.status;
  }
  if (typeof msg.isSystemBroadcast === "boolean") payload.isSystemBroadcast = msg.isSystemBroadcast;
  if (msg.systemMessageType === "broadcast" || msg.systemMessageType === "direct") {
    payload.systemMessageType = msg.systemMessageType;
  }
  if (msg.senderLabel) payload.senderLabel = sanitizeString(msg.senderLabel, 200);
  if (typeof msg.flaggedAsIncorrect === "boolean") payload.flaggedAsIncorrect = msg.flaggedAsIncorrect;
  if (msg.pinnedToCaseId) payload.pinnedToCaseId = sanitizeString(msg.pinnedToCaseId, 128);

  try {
    await setDoc(doc(db, "chatMessages", docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserChatMessageFromFirestore(uid: string, msgId: string): Promise<void> {
  if (!msgId || msgId === "msg_init") return;
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, msgId);
  const path = `chatMessages/${docId}`;
  try {
    await deleteDoc(doc(db, "chatMessages", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearUserChatMessagesInFirestore(uid: string): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const path = "chatMessages";
  try {
    const snap = await getDocs(
      query(collection(db, "chatMessages"), where("userId", "==", safeUid))
    );
    if (snap.empty) return;
    const BATCH_LIMIT = 450;
    for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + BATCH_LIMIT).forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertUserChatSession(uid: string, session: RecentUnsavedChat): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, session.id);
  const path = `chatSessions/${docId}`;
  const validIconTypes = [
    "wages",
    "grievance",
    "sick_pay",
    "dismissal",
    "contract",
    "settlement",
    "data",
    "general",
  ] as const;
  const iconType = (validIconTypes as readonly string[]).includes(session.iconType)
    ? session.iconType
    : "general";

  const trimmedMessages = (Array.isArray(session.messages) ? session.messages : [])
    .slice(0, 200)
    .map((m) => ({
      id: sanitizeRecordId(m.id),
      userId: safeUid,
      role: m.role === "assistant" ? "assistant" : "user",
      text: sanitizeString(m.text, 4000),
      timestamp: sanitizeString(m.timestamp || "", 40),
      createdAtMs: typeof m.createdAtMs === "number" ? m.createdAtMs : Date.now(),
    }));

  const payload: Record<string, unknown> = {
    id: sanitizeRecordId(session.id),
    userId: safeUid,
    title: sanitizeString(session.title, 200) || "Chat",
    preview: sanitizeString(session.preview, 400),
    dateISO: sanitizeString(session.dateISO || new Date().toISOString().slice(0, 10), 20),
    dateLabel: sanitizeString(session.dateLabel || "", 40),
    updatedAtTime: sanitizeString(session.updatedAtTime || "", 40),
    updatedAtMs: typeof session.updatedAtMs === "number" ? session.updatedAtMs : Date.now(),
    iconType,
    messages: trimmedMessages,
    messageCount: trimmedMessages.length,
  };
  if (Array.isArray(session.tags)) payload.tags = session.tags.slice(0, 20);
  if (typeof session.isArchived === "boolean") payload.isArchived = session.isArchived;
  if (session.archivedAt) payload.archivedAt = sanitizeString(session.archivedAt, 40);

  try {
    await setDoc(doc(db, "chatSessions", docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserChatSessionFromFirestore(uid: string, sessionId: string): Promise<void> {
  const safeUid = assertAuthenticatedOwnerUid(uid);
  const docId = makeSafeDocId(safeUid, sessionId);
  const path = `chatSessions/${docId}`;
  try {
    await deleteDoc(doc(db, "chatSessions", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
