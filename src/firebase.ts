import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, User as FirebaseUser } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  getDocFromServer,
  updateDoc,
  runTransaction,
  serverTimestamp,
  Timestamp,
  Firestore,
} from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";
import { Locale } from "./types";

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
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
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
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

export interface FirestoreUserAccount {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  locale: Locale;
  role: "user" | "admin";
  provider: "google";
  acceptedTermsAt?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  lastLoginAt?: Timestamp;
}

function sanitizeString(value: string | null | undefined, maxLen: number): string {
  return (value ?? "").trim().slice(0, maxLen);
}

function sanitizeLocale(value?: string | null): Locale {
  if (value === "pl" || value === "en" || value === "ro") {
    return value;
  }
  return "en";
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
  acceptedTermsAt?: string;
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
    await runTransaction(db, async (tx) => {
      attemptedOp = OperationType.GET;
      const snap = await tx.get(userRef);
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
      const safeLocale = sanitizeLocale(options.locale || existing?.locale || "en");
      const safeTerms = sanitizeString(
        options.acceptedTermsAt || existing?.acceptedTermsAt || "",
        USER_ACCOUNT_LIMITS.ACCEPTED_TERMS_MAX
      );

      if (!existing) {
        isNewAccount = true;
        attemptedOp = OperationType.CREATE;
        const createPayload: Record<string, unknown> = {
          uid: safeUid,
          email: validEmail,
          displayName: resolvedName,
          locale: safeLocale,
          role: "user",
          provider: "google",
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
        tx.set(userRef, createPayload);
        fallbackAccount = {
          uid: safeUid,
          email: validEmail,
          displayName: resolvedName,
          photoUrl: safePhotoUrl || undefined,
          locale: safeLocale,
          role: "user",
          provider: "google",
          acceptedTermsAt: safeTerms || undefined,
        };
      } else {
        isNewAccount = false;
        attemptedOp = OperationType.UPDATE;
        const nextName = options.preferredDisplayName
          ? resolvedName
          : existing.displayName || resolvedName;
        const nextLocale = options.locale ? safeLocale : existing.locale;
        const updatePayload: Record<string, unknown> = {
          email: validEmail,
          displayName: nextName,
          locale: nextLocale,
          updatedAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        };
        if (safePhotoUrl) {
          updatePayload.photoUrl = safePhotoUrl;
        }
        if (safeTerms) {
          updatePayload.acceptedTermsAt = safeTerms;
        }
        tx.update(userRef, updatePayload);
        fallbackAccount = {
          ...existing,
          email: validEmail,
          displayName: nextName,
          photoUrl: safePhotoUrl || existing.photoUrl,
          locale: sanitizeLocale(nextLocale),
          acceptedTermsAt: safeTerms || existing.acceptedTermsAt,
        };
      }
    });
  } catch (error) {
    handleFirestoreError(error, attemptedOp, path);
  }

  const freshDoc = await fetchUserAccountDoc(safeUid);
  return {
    account:
      freshDoc ||
      fallbackAccount || {
        uid: safeUid,
        email: fbUser.email || "user@askelon.app",
        displayName: fbUser.displayName || "Ask Elon Member",
        locale: sanitizeLocale(options.locale),
        role: "user",
        provider: "google",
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
