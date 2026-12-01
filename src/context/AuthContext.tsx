import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
} from "firebase/auth";
import {
  auth,
  googleProvider,
  FirestoreUserAccount,
  AuthProviderType,
  resolveAuthProvider,
  syncUserAccountOnAuth,
  updateFirestoreUserAccount,
  isBootstrappedAdminEmail,
  isTransientFirestoreNetworkError,
} from "../firebase";
import { Locale } from "../types";
import { getTranslation } from "../i18n/translations";
import { getCurrentStoredUid, loadLocale, resetLocalSession } from "../services/storageService";
import { trackSessionEvent } from "../services/activityTracker";

export interface GoogleRegisterOptions {
  displayName?: string;
  locale: Locale;
  acceptedTerms: boolean;
}

export interface EmailRegisterOptions {
  email: string;
  password: string;
  displayName?: string;
  locale: Locale;
  acceptedTerms: boolean;
}

export interface EmailLoginOptions {
  email: string;
  password: string;
  locale?: Locale;
}

export interface GoogleAuthResult {
  success: boolean;
  isNewAccount: boolean;
  account: FirestoreUserAccount | null;
}

export interface PasswordResetResult {
  success: boolean;
  error?: string;
}

interface AuthContextType {
  firebaseUser: FirebaseUser | null;
  accountDoc: FirestoreUserAccount | null;
  accountDocSynced: boolean;
  serverIsAdmin: boolean;
  adminChecked: boolean;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: (locale?: Locale) => Promise<GoogleAuthResult>;
  registerWithGoogle: (options: GoogleRegisterOptions) => Promise<GoogleAuthResult>;
  signInWithEmail: (options: EmailLoginOptions) => Promise<GoogleAuthResult>;
  registerWithEmail: (options: EmailRegisterOptions) => Promise<GoogleAuthResult>;
  sendPasswordReset: (email: string, locale?: Locale) => Promise<PasswordResetResult>;
  signOutGoogle: () => Promise<void>;
  updateAccountProfile: (updates: {
    displayName?: string;
    locale?: Locale;
    acceptedTermsAt?: string;
  }) => Promise<FirestoreUserAccount | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapFirebaseAuthError(
  error: unknown,
  locale: Locale = "pl",
  flow: "google" | "email" = "google"
): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: string }).code || "")
      : "";
  const message = error instanceof Error ? error.message : String(error || "");

  if (code === "auth/operation-not-allowed") {
    return getTranslation("authErrOperationNotAllowed", locale);
  }
  if (code === "auth/email-already-in-use") {
    return getTranslation("authErrEmailAlreadyInUse", locale);
  }
  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found" ||
    code === "auth/invalid-login-credentials"
  ) {
    return getTranslation("authErrInvalidCredentials", locale);
  }
  if (code === "auth/invalid-email") {
    return getTranslation("authValidationInvalidEmail", locale);
  }
  if (code === "auth/weak-password") {
    return getTranslation("authErrWeakPassword", locale);
  }
  if (code === "auth/too-many-requests") {
    return getTranslation("authErrTooManyRequests", locale);
  }
  if (code === "auth/user-disabled") {
    return getTranslation("authErrUserDisabled", locale);
  }
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return locale === "pl"
      ? "Okno logowania Google zostało zamknięte przed ukończeniem."
      : locale === "ro"
      ? "Fereastra de conectare Google a fost închisă înainte de finalizare."
      : "The Google sign-in window was closed before completing.";
  }
  if (code === "auth/popup-blocked") {
    return locale === "pl"
      ? "Przeglądarka zablokowała okno Google. Zezwól na wyskakujące okna i spróbuj ponownie."
      : locale === "ro"
      ? "Browserul a blocat fereastra Google. Permite ferestrele pop-up și încearcă din nou."
      : "Your browser blocked the Google sign-in popup. Please allow popups and try again.";
  }
  if (code === "auth/network-request-failed") {
    if (flow === "email") {
      return getTranslation("authErrNetwork", locale);
    }
    return locale === "pl"
      ? "Brak połączenia z serwerem Google. Sprawdź internet i spróbuj ponownie."
      : locale === "ro"
      ? "Eroare de rețea. Verifică conexiunea la internet și încearcă din nou."
      : "Network error connecting to Google. Check your connection and try again.";
  }
  if (code === "auth/unauthorized-domain") {
    return locale === "pl"
      ? "Ta domena wymaga autoryzacji w konsoli Firebase Authentication."
      : locale === "ro"
      ? "Acest domeniu trebuie autorizat în Firebase Authentication."
      : "This domain is not yet authorized in Firebase Authentication settings.";
  }
  if (message.includes("Missing or insufficient permissions")) {
    return locale === "pl"
      ? "Brak uprawnień do synchronizacji profilu konta. Spróbuj zalogować się ponownie."
      : locale === "ro"
      ? "Permisiuni insuficiente pentru sincronizarea profilului."
      : "Could not sync your account profile permissions. Please sign in again.";
  }

  if (flow === "email") {
    return getTranslation("authErrGenericEmail", locale);
  }

  return locale === "pl"
    ? "Logowanie przez Google nie powiodło się. Spróbuj ponownie."
    : locale === "ro"
    ? "Conectarea cu Google a eșuat. Te rugăm să încerci din nou."
    : "Google sign-in could not be completed. Please try again.";
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [accountDoc, setAccountDoc] = useState<FirestoreUserAccount | null>(null);
  const [accountDocSynced, setAccountDocSynced] = useState(false);
  const [serverIsAdmin, setServerIsAdmin] = useState(false);
  const [adminChecked, setAdminChecked] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const manualAuthInProgressRef = useRef(false);
  const needsRemoteAccountSyncRef = useRef(false);

  const buildFallbackAccount = useCallback(
    (
      fbUser: FirebaseUser,
      locale: Locale,
      displayName?: string,
      acceptedTermsAt?: string,
      providerFallback?: AuthProviderType
    ): FirestoreUserAccount => ({
      uid: fbUser.uid,
      email: fbUser.email || "user@askelon.app",
      displayName:
        displayName?.trim() ||
        fbUser.displayName ||
        fbUser.email?.split("@")[0] ||
        "Ask Elon Member",
      photoUrl: fbUser.photoURL || undefined,
      locale,
      role: fbUser.emailVerified && isBootstrappedAdminEmail(fbUser.email) ? "admin" : "user",
      provider: resolveAuthProvider(fbUser, providerFallback),
      acceptedTermsAt,
    }),
    []
  );

  useEffect(() => {
    let active = true;
    let settled = false;
    const readySafetyTimer = window.setTimeout(() => {
      if (active && !settled) {
        setAuthReady(true);
      }
    }, 5000);

    const unsubscribe = onAuthStateChanged(
      auth,
      async (nextUser) => {
        settled = true;
        window.clearTimeout(readySafetyTimer);
        if (!active) return;

        if (!nextUser) {
          resetLocalSession(null);
          needsRemoteAccountSyncRef.current = false;
          setFirebaseUser(null);
          setAccountDoc(null);
          setAccountDocSynced(false);
          setAuthReady(true);
          return;
        }

        // If logged-in uid differs from stored ask_elon_current_uid (or wasn't recorded), purge local session first
        if (getCurrentStoredUid() !== nextUser.uid) {
          resetLocalSession(nextUser.uid);
        }

        setFirebaseUser(nextUser);

        // When a manual sign-in/register flow is actively running, let it perform the single authoritative sync
        if (manualAuthInProgressRef.current) {
          setAuthReady(true);
          return;
        }

        const fallbackUiLocale = loadLocale();

        // Unblock UI immediately using cached/basic Firebase user info while syncing Firestore in background
        if (active) {
          setAccountDocSynced(false);
          setAccountDoc((prev) =>
            prev?.uid === nextUser.uid ? prev : buildFallbackAccount(nextUser, fallbackUiLocale)
          );
          setAuthReady(true);
        }

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          needsRemoteAccountSyncRef.current = true;
          return;
        }

        try {
          const { account } = await syncUserAccountOnAuth(nextUser, {
            locale: fallbackUiLocale,
          });
          needsRemoteAccountSyncRef.current = false;
          if (active) {
            setAccountDoc(account);
            setAccountDocSynced(true);
          }
        } catch (err) {
          if (isTransientFirestoreNetworkError(err)) {
            needsRemoteAccountSyncRef.current = true;
          } else {
            console.error("Failed to sync user account on auth state change:", err);
          }
        }
      },
      (err) => {
        settled = true;
        window.clearTimeout(readySafetyTimer);
        console.warn("Firebase Auth state listener error:", err);
        if (active) {
          setAuthReady(true);
        }
      }
    );

    return () => {
      active = false;
      window.clearTimeout(readySafetyTimer);
      unsubscribe();
    };
  }, [buildFallbackAccount]);

  // Step 3.2: On login, verify admin status with server (/api/admin/me triggers setCustomUserClaims admin=true for jocobisun@gmail.com)
  // and refresh Firebase ID token so the new custom claim is active immediately.
  useEffect(() => {
    if (!firebaseUser) {
      setServerIsAdmin(false);
      setAdminChecked(true);
      return;
    }

    let cancelled = false;
    setAdminChecked(false);

    (async () => {
      try {
        const idToken = await firebaseUser.getIdToken();
        const resp = await fetch("/api/admin/me", {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: "no-store",
        });

        if (resp.status === 403) {
          const errData = await resp.json().catch(() => ({}));
          if (errData?.error === "ACCOUNT_DISABLED") {
            if (!cancelled) {
              setServerIsAdmin(false);
              setAdminChecked(true);
              setAuthError(getTranslation("authErrUserDisabled", loadLocale()));
            }
            await signOut(auth).catch(() => {});
            return;
          }
        }

        const data = await resp.json().catch(() => ({ isAdmin: false }));
        const isAdmin = Boolean(data?.isAdmin);
        if (!cancelled) {
          setServerIsAdmin(isAdmin);
          setAdminChecked(true);
        }

        if (isAdmin) {
          const tokenResult = await firebaseUser.getIdTokenResult();
          if (tokenResult?.claims?.admin !== true) {
            await firebaseUser.getIdToken(true);
          }
        }

        // Step 3.9: Record session/login activity with UK time, IP, city, device
        void trackSessionEvent(
          "login",
          loadLocale(),
          firebaseUser.displayName || ""
        );
      } catch {
        if (!cancelled) {
          setServerIsAdmin(false);
          setAdminChecked(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;

    const handleOnline = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser || !needsRemoteAccountSyncRef.current || manualAuthInProgressRef.current) {
        return;
      }
      try {
        const { account } = await syncUserAccountOnAuth(currentUser, {
          locale: loadLocale(),
        });
        if (active) {
          needsRemoteAccountSyncRef.current = false;
          setAccountDoc(account);
          setAccountDocSynced(true);
        }
      } catch (err) {
        if (!isTransientFirestoreNetworkError(err)) {
          console.error("Failed to sync user account after reconnect:", err);
        }
      }
    };

    window.addEventListener("online", handleOnline);
    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithGoogle = useCallback(async (locale: Locale = "en"): Promise<GoogleAuthResult> => {
    setAuthError(null);
    setAuthLoading(true);
    manualAuthInProgressRef.current = true;
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      // Clear local session before saving/loading the authenticated account and record new ask_elon_current_uid
      resetLocalSession(credential.user.uid);
      setFirebaseUser(credential.user);
      try {
        const { account, isNewAccount } = await syncUserAccountOnAuth(credential.user, {
          locale,
          provider: "google",
        });
        setAccountDoc(account);
        setAccountDocSynced(true);
        return { success: true, isNewAccount, account };
      } catch (syncError) {
        if (isTransientFirestoreNetworkError(syncError)) {
          needsRemoteAccountSyncRef.current = true;
          const fallback = buildFallbackAccount(credential.user, locale, undefined, undefined, "google");
          setAccountDoc(fallback);
          setAccountDocSynced(true);
          return { success: true, isNewAccount: false, account: fallback };
        }
        throw syncError;
      }
    } catch (error) {
      setAuthError(mapFirebaseAuthError(error, locale, "google"));
      return { success: false, isNewAccount: false, account: null };
    } finally {
      manualAuthInProgressRef.current = false;
      setAuthLoading(false);
    }
  }, [buildFallbackAccount]);

  const registerWithGoogle = useCallback(
    async ({ displayName, locale, acceptedTerms }: GoogleRegisterOptions): Promise<GoogleAuthResult> => {
      setAuthError(null);
      if (!acceptedTerms) {
        setAuthError(getTranslation("authValidationAcceptTerms", locale));
        return { success: false, isNewAccount: false, account: null };
      }

      setAuthLoading(true);
      manualAuthInProgressRef.current = true;
      try {
        const credential = await signInWithPopup(auth, googleProvider);
        // Clear all local app keys before saving the newly registered user and store ask_elon_current_uid
        resetLocalSession(credential.user.uid);
        setFirebaseUser(credential.user);
        const acceptedTermsAt = new Date().toISOString();
        try {
          const { account, isNewAccount } = await syncUserAccountOnAuth(credential.user, {
            preferredDisplayName: displayName?.trim() || undefined,
            locale,
            forceLocale: true,
            acceptedTermsAt,
            provider: "google",
          });
          setAccountDoc(account);
          setAccountDocSynced(true);
          return { success: true, isNewAccount, account };
        } catch (syncError) {
          if (isTransientFirestoreNetworkError(syncError)) {
            needsRemoteAccountSyncRef.current = true;
            const fallback = buildFallbackAccount(
              credential.user,
              locale,
              displayName,
              acceptedTermsAt,
              "google"
            );
            setAccountDoc(fallback);
            setAccountDocSynced(true);
            return { success: true, isNewAccount: true, account: fallback };
          }
          throw syncError;
        }
      } catch (error) {
        setAuthError(mapFirebaseAuthError(error, locale, "google"));
        return { success: false, isNewAccount: false, account: null };
      } finally {
        manualAuthInProgressRef.current = false;
        setAuthLoading(false);
      }
    },
    [buildFallbackAccount]
  );

  const signInWithEmail = useCallback(
    async ({ email, password, locale = "pl" }: EmailLoginOptions): Promise<GoogleAuthResult> => {
      setAuthError(null);
      setAuthLoading(true);
      manualAuthInProgressRef.current = true;
      try {
        const normalizedEmail = email.trim();
        const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
        resetLocalSession(credential.user.uid);
        setFirebaseUser(credential.user);
        try {
          const { account, isNewAccount } = await syncUserAccountOnAuth(credential.user, {
            locale,
            provider: "password",
          });
          setAccountDoc(account);
          setAccountDocSynced(true);
          return { success: true, isNewAccount, account };
        } catch (syncError) {
          if (isTransientFirestoreNetworkError(syncError)) {
            needsRemoteAccountSyncRef.current = true;
            const fallback = buildFallbackAccount(
              credential.user,
              locale,
              undefined,
              undefined,
              "password"
            );
            setAccountDoc(fallback);
            setAccountDocSynced(true);
            return { success: true, isNewAccount: false, account: fallback };
          }
          throw syncError;
        }
      } catch (error) {
        setAuthError(mapFirebaseAuthError(error, locale, "email"));
        return { success: false, isNewAccount: false, account: null };
      } finally {
        manualAuthInProgressRef.current = false;
        setAuthLoading(false);
      }
    },
    [buildFallbackAccount]
  );

  const registerWithEmail = useCallback(
    async ({
      email,
      password,
      displayName,
      locale,
      acceptedTerms,
    }: EmailRegisterOptions): Promise<GoogleAuthResult> => {
      setAuthError(null);
      if (!acceptedTerms) {
        setAuthError(getTranslation("authValidationAcceptTerms", locale));
        return { success: false, isNewAccount: false, account: null };
      }

      setAuthLoading(true);
      manualAuthInProgressRef.current = true;
      try {
        const normalizedEmail = email.trim();
        const trimmedName = displayName?.trim() || "";
        const credential = await createUserWithEmailAndPassword(auth, normalizedEmail, password);

        if (trimmedName) {
          try {
            await updateProfile(credential.user, { displayName: trimmedName });
          } catch {
            // Non-blocking: displayName is also stored authoritatively in users/{uid}
          }
        }

        try {
          auth.languageCode = locale;
          await sendEmailVerification(credential.user);
        } catch (verifyErr) {
          console.warn("Failed to send verification email:", verifyErr);
        }

        resetLocalSession(credential.user.uid);
        setFirebaseUser(credential.user);
        const acceptedTermsAt = new Date().toISOString();

        try {
          const { account, isNewAccount } = await syncUserAccountOnAuth(credential.user, {
            preferredDisplayName: trimmedName || undefined,
            locale,
            forceLocale: true,
            acceptedTermsAt,
            provider: "password",
          });
          setAccountDoc(account);
          setAccountDocSynced(true);
          return { success: true, isNewAccount, account };
        } catch (syncError) {
          if (isTransientFirestoreNetworkError(syncError)) {
            needsRemoteAccountSyncRef.current = true;
            const fallback = buildFallbackAccount(
              credential.user,
              locale,
              trimmedName || undefined,
              acceptedTermsAt,
              "password"
            );
            setAccountDoc(fallback);
            setAccountDocSynced(true);
            return { success: true, isNewAccount: true, account: fallback };
          }
          throw syncError;
        }
      } catch (error) {
        setAuthError(mapFirebaseAuthError(error, locale, "email"));
        return { success: false, isNewAccount: false, account: null };
      } finally {
        manualAuthInProgressRef.current = false;
        setAuthLoading(false);
      }
    },
    [buildFallbackAccount]
  );

  const sendPasswordReset = useCallback(
    async (email: string, locale: Locale = "pl"): Promise<PasswordResetResult> => {
      setAuthError(null);
      setAuthLoading(true);
      try {
        auth.languageCode = locale;
        await sendPasswordResetEmail(auth, email.trim());
        return { success: true };
      } catch (error) {
        const mapped = mapFirebaseAuthError(error, locale, "email");
        setAuthError(mapped);
        return { success: false, error: mapped };
      } finally {
        setAuthLoading(false);
      }
    },
    []
  );

  const signOutGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      resetLocalSession(null);
      await signOut(auth);
      setFirebaseUser(null);
      setAccountDoc(null);
      setAccountDocSynced(false);
    } catch (error) {
      console.error("Failed to sign out:", error);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const updateAccountProfile = useCallback(
    async (updates: { displayName?: string; locale?: Locale; acceptedTermsAt?: string }) => {
      if (!auth.currentUser) return null;
      const updated = await updateFirestoreUserAccount(auth.currentUser.uid, updates);
      if (updated) {
        setAccountDoc(updated);
        setAccountDocSynced(true);
      }
      return updated;
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        accountDoc,
        accountDocSynced,
        serverIsAdmin,
        adminChecked,
        authReady,
        authLoading,
        authError,
        clearAuthError,
        signInWithGoogle,
        registerWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendPasswordReset,
        signOutGoogle,
        updateAccountProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
