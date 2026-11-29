import React, { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { AppProvider, useApp } from "./context/AppContext";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useHaptics } from "./hooks/useHaptics";
import { AuthPage } from "./components/AuthPage";
import { AskElonShieldLogo } from "./components/AskElonShieldLogo";
import { Header } from "./components/Header";
import { NavigationTabs } from "./components/NavigationTabs";
import { ChatTab } from "./components/ChatTab";
import { CasesTab } from "./components/CasesTab";
import { TemplatesTab } from "./components/TemplatesTab";
import { ForumTab } from "./components/ForumTab";
import { ProfileTab } from "./components/ProfileTab";
import { NewCaseModal } from "./components/NewCaseModal";
import { NewPostModal } from "./components/NewPostModal";
import { EmployerLookupModal } from "./components/EmployerLookupModal";
import { PaywallModal } from "./components/PaywallModal";
import { MenuDrawer } from "./components/MenuDrawer";
import { AdminModal } from "./components/AdminModal";
import { MessagesModal } from "./components/MessagesModal";
import { SentLettersModal } from "./components/SentLettersModal";
import { VoicePreferencesModal } from "./components/VoicePreferencesModal";
import { LegalDictionaryModal } from "./components/LegalDictionaryModal";
import { QuickSearchModal } from "./components/QuickSearchModal";
import { TermsPrivacyModal } from "./components/TermsPrivacyModal";
import { RegisterModal } from "./components/RegisterModal";
import { Toast } from "./components/Toast";

const AppContent: React.FC = () => {
  const { activeTab, lastNonChatTab, t, user, updateUser } = useApp();
  const { firebaseUser, accountDoc, authReady } = useAuth();
  const backgroundTab = activeTab === "chat" ? lastNonChatTab : activeTab;

  useHaptics({ bindGlobal: true });

  // Synchronize authenticated Google account & Firestore profile into workspace UserProfile
  useEffect(() => {
    if (!firebaseUser) return;

    const syncedName =
      accountDoc?.displayName ||
      firebaseUser.displayName ||
      firebaseUser.email?.split("@")[0] ||
      user.fullName;
    const syncedEmail = accountDoc?.email || firebaseUser.email || user.email;
    const syncedPhoto = accountDoc?.photoUrl || firebaseUser.photoURL || undefined;
    const syncedAccountId = `AE-${firebaseUser.uid.slice(0, 8).toUpperCase()}`;
    const syncedRole: "user" | "admin" = accountDoc?.role === "admin" ? "admin" : user.role;
    const syncedTermsAt = accountDoc?.acceptedTermsAt || user.acceptedTermsAt;

    const needsSync =
      user.id !== firebaseUser.uid ||
      user.email !== syncedEmail ||
      (syncedName && user.fullName !== syncedName) ||
      user.photoUrl !== syncedPhoto ||
      user.accountId !== syncedAccountId ||
      user.authProvider !== "google" ||
      user.role !== syncedRole ||
      (syncedTermsAt && user.acceptedTermsAt !== syncedTermsAt) ||
      !user.onboarded;

    if (needsSync) {
      updateUser({
        id: firebaseUser.uid,
        accountId: syncedAccountId,
        fullName: syncedName || user.fullName,
        email: syncedEmail,
        photoUrl: syncedPhoto,
        authProvider: "google",
        role: syncedRole,
        onboarded: true,
        acceptedTermsAt: syncedTermsAt,
      });
    }
  }, [
    firebaseUser,
    accountDoc,
    user.id,
    user.email,
    user.fullName,
    user.photoUrl,
    user.accountId,
    user.authProvider,
    user.role,
    user.acceptedTermsAt,
    user.onboarded,
    updateUser,
  ]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#141B23] text-[#1E293B] dark:text-[#F1F5F9] flex flex-col items-center justify-center gap-4 p-6">
        <AskElonShieldLogo className="w-12 h-12" />
        <div className="flex items-center gap-2 text-sm font-semibold text-[#64748B] dark:text-[#94A3B8]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0F766E] dark:text-[#2DD4BF]" />
          <span>Loading Ask Elon...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <>
        <AuthPage />
        <TermsPrivacyModal />
        <Toast />
      </>
    );
  }

  return (
    <div className="min-h-screen pb-28 sm:pb-32 bg-[#F8FAFC] dark:bg-[#141B23] text-[#1E293B] dark:text-[#F1F5F9] flex flex-col font-sans selection:bg-[#2E6F57] selection:text-white transition-colors duration-200">
      {/* Top gradient banner above header (80px / 88px tablet + safe-area-top), dark side on right */}
      <div className="top-ad-banner-strip" aria-hidden="true">
        <div className="top-ad-banner-col">
          <span className="top-ad-banner-title">{t("topBannerTitle")}</span>
          <span className="top-ad-banner-rule" />
          <span className="top-ad-banner-line">{t("topBannerLine")}</span>
        </div>
      </div>

      {/* Top Header */}
      <Header />

      {/* Main Content Area (non-chat views live here cleanly underneath full-screen chat) */}
      <main className="flex-1 w-full mx-auto max-w-5xl">
        {backgroundTab === "cases" && <CasesTab />}
        {backgroundTab === "templates" && <TemplatesTab />}
        {backgroundTab === "forum" && <ForumTab />}
        {backgroundTab === "profile" && <ProfileTab />}
      </main>

      {/* Bottom Navigation */}
      <NavigationTabs />

      {/* Full-Screen Chat View covering header & bottom bar */}
      {activeTab === "chat" && <ChatTab />}

      {/* Modals & Overlays */}
      <NewCaseModal />
      <NewPostModal />
      <EmployerLookupModal />
      <PaywallModal />
      <MenuDrawer />
      <AdminModal />
      <MessagesModal />
      <SentLettersModal />
      <VoicePreferencesModal />
      <LegalDictionaryModal />
      <QuickSearchModal />
      <TermsPrivacyModal />
      <RegisterModal />
      <Toast />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppProvider>
          <AppContent />
        </AppProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
