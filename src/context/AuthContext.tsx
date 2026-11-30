import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  auth,
  googleProvider,
  FirestoreUserAccount,
  syncUserAccountOnAuth,
  updateFirestoreUserAccount,
  isBootstrappedAdminEmail,
  isTransientFirestoreNetworkError,
} from "../firebase";
import { Locale } from "../types";
import { getCurrentStoredUid, resetLocalSession } from "../services/storageService";

export interface GoogleRegisterOptions {
  displayName?: string;
  locale: Locale;
  acceptedTerms: boolean;
}

export interface GoogleAuthResult {
  success: boolean;
  isNewAccount: boolean;
  account: FirestoreUserAccount | null;
}

interface AuthContextType {
  firebaseUser: FirebaseUser | null;
  accountDoc: FirestoreUserAccount | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: (locale?: Locale) => Promise<GoogleAuthResult>;
  registerWithGoogle: (options: GoogleRegisterOptions) => Promise<GoogleAuthResult>;
  signOutGoogle: () => Promise<void>;
  updateAccountProfile: (updates: {
    displayName?: string;
    locale?: Locale;
    acceptedTermsAt?: string;
  }) => Promise<FirestoreUserAccount | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapFirebaseAuthError(error: unknown, locale: Locale = "en"): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: string }).code || "")
      : "";
  const message = error instanceof Error ? error.message : String(error || "");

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

  return locale === "pl"
    ? "Logowanie przez Google nie powiodło się. Spróbuj ponownie."
    : locale === "ro"
    ? "Conectarea cu Google a eșuat. Te rugăm să încerci din nou."
    : "Google sign-in could not be completed. Please try again.";
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [accountDoc, setAccountDoc] = useState<FirestoreUserAccount | null>(null);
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
      acceptedTermsAt?: string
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
      provider: "google",
      acceptedTermsAt,
    }),
    []
  );

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;

      if (!nextUser) {
        resetLocalSession(null);
        needsRemoteAccountSyncRef.current = false;
        setFirebaseUser(null);
        setAccountDoc(null);
        setAuthReady(true);
        return;
      }

      // If logged-in uid differs from stored ask_elon_current_uid (or wasn't recorded), purge local session first
      if (getCurrentStoredUid() !== nextUser.uid) {
        resetLocalSession(nextUser.uid);
      }

      setFirebaseUser(nextUser);

      // When signInWithGoogle or registerWithGoogle is actively running, let it perform the single authoritative sync
      if (manualAuthInProgressRef.current) {
        setAuthReady(true);
        return;
      }

      // Unblock UI immediately using cached/basic Firebase user info while syncing Firestore in background
      if (active) {
        setAccountDoc((prev) =>
          prev?.uid === nextUser.uid ? prev : buildFallbackAccount(nextUser, "en")
        );
        setAuthReady(true);
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        needsRemoteAccountSyncRef.current = true;
        return;
      }

      try {
        const { account } = await syncUserAccountOnAuth(nextUser);
        needsRemoteAccountSyncRef.current = false;
        if (active) {
          setAccountDoc(account);
        }
      } catch (err) {
        if (isTransientFirestoreNetworkError(err)) {
          needsRemoteAccountSyncRef.current = true;
        } else {
          console.error("Failed to sync user account on auth state change:", err);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [buildFallbackAccount]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;

    const handleOnline = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser || !needsRemoteAccountSyncRef.current || manualAuthInProgressRef.current) {
        return;
      }
      try {
        const { account } = await syncUserAccountOnAuth(currentUser);
        if (active) {
          needsRemoteAccountSyncRef.current = false;
          setAccountDoc(account);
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
        });
        setAccountDoc(account);
        return { success: true, isNewAccount, account };
      } catch (syncError) {
        if (isTransientFirestoreNetworkError(syncError)) {
          needsRemoteAccountSyncRef.current = true;
          const fallback = buildFallbackAccount(credential.user, locale);
          setAccountDoc(fallback);
          return { success: true, isNewAccount: false, account: fallback };
        }
        throw syncError;
      }
    } catch (error) {
      setAuthError(mapFirebaseAuthError(error, locale));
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
        setAuthError(
          locale === "pl"
            ? "Zaakceptuj Regulamin i Politykę Prywatności, aby utworzyć konto."
            : locale === "ro"
            ? "Acceptă Termenii și Politica de Confidențialitate pentru a crea contul."
            : "Please accept the Terms and Privacy Notice to create your account."
        );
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
            acceptedTermsAt,
          });
          setAccountDoc(account);
          return { success: true, isNewAccount, account };
        } catch (syncError) {
          if (isTransientFirestoreNetworkError(syncError)) {
            needsRemoteAccountSyncRef.current = true;
            const fallback = buildFallbackAccount(
              credential.user,
              locale,
              displayName,
              acceptedTermsAt
            );
            setAccountDoc(fallback);
            return { success: true, isNewAccount: true, account: fallback };
          }
          throw syncError;
        }
      } catch (error) {
        setAuthError(mapFirebaseAuthError(error, locale));
        return { success: false, isNewAccount: false, account: null };
      } finally {
        manualAuthInProgressRef.current = false;
        setAuthLoading(false);
      }
    },
    [buildFallbackAccount]
  );

  const signOutGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      resetLocalSession(null);
      await signOut(auth);
      setFirebaseUser(null);
      setAccountDoc(null);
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
        authReady,
        authLoading,
        authError,
        clearAuthError,
        signInWithGoogle,
        registerWithGoogle,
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
