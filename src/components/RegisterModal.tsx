import React, { useState, useEffect } from "react";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { USER_ACCOUNT_LIMITS } from "../firebase";
import { X, UserCheck, Mail, User, AlertCircle, AlertTriangle, Loader2, LogOut } from "lucide-react";

export const RegisterModal: React.FC = () => {
  const {
    isRegisterModalOpen,
    setIsRegisterModalOpen,
    setIsTermsPrivacyModalOpen,
    user,
    updateUser,
    locale,
    showToast,
    logoutAndClearDevice,
    t,
  } = useApp();
  const {
    firebaseUser,
    authLoading,
    signInWithGoogle,
    updateAccountProfile,
    signOutGoogle,
  } = useAuth();

  const [fullName, setFullName] = useState(user.fullName || "");
  const [acceptedTerms, setAcceptedTerms] = useState(Boolean(user.acceptedTermsAt));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isRegisterModalOpen) {
      setFullName(user.fullName || firebaseUser?.displayName || "");
      setAcceptedTerms(Boolean(user.acceptedTermsAt));
      setErrorMsg(null);
    }
  }, [isRegisterModalOpen, user.fullName, user.acceptedTermsAt, firebaseUser?.displayName]);

  if (!isRegisterModalOpen) return null;

  const copy = {
    title:
      locale === "pl"
        ? "Konto Google · Ask Elon"
        : locale === "ro"
        ? "Cont Google · Ask Elon"
        : "Google Account · Ask Elon",
    subtitle:
      locale === "pl"
        ? "Twoje konto jest połączone i chronione przez Google Sign-In"
        : locale === "ro"
        ? "Contul tău este conectat și securizat prin Google Sign-In"
        : "Your workspace profile is synced with Google Sign-In",
    nameLabel:
      locale === "pl"
        ? "Imię i nazwisko"
        : locale === "ro"
        ? "Nume și prenume"
        : "Display Name",
    emailLabel:
      locale === "pl"
        ? "Zweryfikowany adres Google"
        : locale === "ro"
        ? "Email Google verificat"
        : "Verified Google Email",
    acceptLabel:
      locale === "pl"
        ? "Akceptuję Regulamin i Politykę Prywatności"
        : locale === "ro"
        ? "Accept Termenii și Politica de Confidențialitate"
        : "I accept the Terms and Privacy Notice",
    readTermsLink:
      locale === "pl"
        ? "Czytaj Regulamin i Politykę Prywatności"
        : locale === "ro"
        ? "Citește Termenii și Confidențialitatea"
        : "Read Terms & Privacy Notice",
    submitBtn:
      locale === "pl"
        ? "Zapisz dane konta"
        : locale === "ro"
        ? "Salvează datele contului"
        : "Save Account Details",
    switchGoogleBtn:
      locale === "pl"
        ? "Przełącz konto Google"
        : locale === "ro"
        ? "Schimbă contul Google"
        : "Switch Google Account",
    signOutBtn:
      locale === "pl"
        ? "Wyloguj się"
        : locale === "ro"
        ? "Deconectare"
        : "Sign Out",
    errorRequiredTerms:
      locale === "pl"
        ? "Musisz zaakceptować Regulamin i Politykę Prywatności."
        : locale === "ro"
        ? "Trebuie să accepți Termenii și Politica de Confidențialitate."
        : "You must accept the Terms and Privacy Notice to continue.",
    errorFields:
      locale === "pl"
        ? "Podaj imię i nazwisko (1–120 znaków)."
        : locale === "ro"
        ? "Completează numele (1–120 caractere)."
        : "Please enter your display name (1–120 characters).",
    successToast:
      locale === "pl"
        ? "Dane konta zostały zsynchronizowane."
        : locale === "ro"
        ? "Datele contului au fost sincronizate."
        : "Account profile synced.",
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = fullName.trim();
    if (!trimmedName || trimmedName.length > USER_ACCOUNT_LIMITS.DISPLAY_NAME_MAX) {
      setErrorMsg(copy.errorFields);
      return;
    }

    if (!acceptedTerms) {
      setErrorMsg(copy.errorRequiredTerms);
      return;
    }

    setIsSaving(true);
    try {
      const termsIso = user.acceptedTermsAt || new Date().toISOString();
      if (firebaseUser) {
        await updateAccountProfile({
          displayName: trimmedName,
          locale,
          acceptedTermsAt: termsIso,
        });
      }
      updateUser({
        fullName: trimmedName,
        onboarded: true,
        acceptedTermsAt: termsIso,
      });
      setIsRegisterModalOpen(false);
      showToast(copy.successToast);
    } catch {
      setErrorMsg(
        locale === "pl"
          ? "Nie udało się zapisać zmian profilu."
          : locale === "ro"
          ? "Nu s-au putut salva modificările."
          : "Could not save account updates."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSwitchGoogle = async () => {
    setErrorMsg(null);
    const res = await signInWithGoogle(locale);
    if (res.success) {
      setIsRegisterModalOpen(false);
      showToast(copy.successToast);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-modal-title"
      onClick={() => setIsRegisterModalOpen(false)}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] rounded-2xl shadow-2xl overflow-hidden p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {user.photoUrl ? (
              <img
                src={user.photoUrl}
                alt={user.fullName || "Google account"}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-[#0D9488]/40 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-[#0F766E]/15 dark:bg-[#2DD4BF]/15 border border-[#0D9488]/30 dark:border-[#2DD4BF]/30 flex items-center justify-center text-[#0F766E] dark:text-[#2DD4BF] shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h2
                id="register-modal-title"
                className="text-base font-extrabold text-[#1E293B] dark:text-[#F1F5F9]"
              >
                {copy.title}
              </h2>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                {copy.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsRegisterModalOpen(false)}
            aria-label="Close"
            className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#141B23] hover:bg-slate-200 dark:hover:bg-[#2C3847] text-[#64748B] dark:text-[#94A3B8] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] mb-1">
              {copy.emailLabel}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                readOnly
                value={firebaseUser?.email || user.email || ""}
                className="w-full rounded-xl bg-slate-100 dark:bg-[#141B23]/70 border border-[#E2E8F0] dark:border-[#2C3847] pl-9 pr-3 py-2.5 text-xs text-[#64748B] dark:text-[#94A3B8] focus:outline-none cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] mb-1">
              {copy.nameLabel}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                maxLength={USER_ACCOUNT_LIMITS.DISPLAY_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jan Kowalski"
                className="w-full rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0D9488] dark:focus:border-[#2DD4BF] pl-9 pr-3 py-2.5 text-xs text-[#1E293B] dark:text-[#F1F5F9] focus:outline-none"
              />
            </div>
          </div>

          {/* Prominent Test Version Disclaimer Notice */}
          <div
            role="note"
            className="w-full rounded-xl p-3.5 bg-[#FF7A18]/[0.12] border-[1.5px] border-[#FF7A18] flex items-start gap-3 text-sm leading-relaxed text-[#1E293B] dark:text-[#F8FAFC]"
          >
            <AlertTriangle
              className="w-5 h-5 text-[#FF7A18] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="min-w-0 break-words">
              <strong className="font-bold">
                {t("termsTestVersionPrefix")}
              </strong>{" "}
              {t("termsTestVersionBody")}
            </p>
          </div>

          {/* Required Terms & Privacy Checkbox */}
          <div className="rounded-xl p-3 bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] space-y-2">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => {
                  setAcceptedTerms(e.target.checked);
                  if (errorMsg) setErrorMsg(null);
                }}
                required
                className="mt-0.5 w-4 h-4 rounded border-[#CBD5E1] dark:border-[#2C3847] accent-[#0F766E] dark:accent-[#2DD4BF] cursor-pointer shrink-0"
              />
              <span className="text-xs font-semibold text-[#1E293B] dark:text-[#F1F5F9] leading-snug">
                {copy.acceptLabel}
              </span>
            </label>

            <button
              type="button"
              onClick={() => setIsTermsPrivacyModalOpen(true)}
              className="ml-6 text-[11px] font-bold text-[#0F766E] dark:text-[#2DD4BF] underline hover:opacity-80 cursor-pointer text-left"
            >
              {copy.readTermsLink} →
            </button>
          </div>

          {errorMsg && (
            <p className="text-[11px] font-semibold text-[#EF4444] flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={isSaving || authLoading}
            className="w-full py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] text-white dark:text-[#141B23] text-xs font-extrabold transition-colors shadow-md cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{copy.submitBtn}</span>
          </button>

          <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#2C3847] grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={authLoading}
              onClick={handleSwitchGoogle}
              className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-[#141B23] hover:bg-slate-200 dark:hover:bg-[#263241] border border-[#E2E8F0] dark:border-[#2C3847] text-xs font-semibold text-[#1E293B] dark:text-[#F1F5F9] transition-colors cursor-pointer whitespace-nowrap"
            >
              {copy.switchGoogleBtn}
            </button>
            <button
              type="button"
              disabled={authLoading}
              onClick={async () => {
                setIsRegisterModalOpen(false);
                logoutAndClearDevice();
                await signOutGoogle();
              }}
              className="py-2.5 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-semibold text-red-600 dark:text-[#F87171] transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>{copy.signOutBtn}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
