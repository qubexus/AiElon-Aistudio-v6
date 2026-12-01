import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  Loader2,
  Moon,
  Sun,
  User,
  ArrowRight,
  Lock,
  Check,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useApp } from "../context/AppContext";
import { useHaptics } from "../hooks/useHaptics";
import { Locale } from "../types";
import { AskElonShieldLogo } from "./AskElonShieldLogo";
import { SocialXLink } from "./SocialXLink";
import { USER_ACCOUNT_LIMITS } from "../firebase";

type AuthMode = "login" | "register";
type ActiveAuthAction = "google" | "email" | "reset" | null;

interface EmailFormErrors {
  email?: string;
  password?: string;
  confirmPassword?: string;
  terms?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD_LENGTH = 8;

const GoogleIcon: React.FC<{ className?: string }> = ({ className = "w-5 h-5 shrink-0" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
    />
  </svg>
);

const LOCALE_OPTIONS: { code: Locale; label: string; short: string }[] = [
  { code: "en", label: "English (UK)", short: "UK" },
  { code: "pl", label: "Polski", short: "PL" },
  { code: "ro", label: "Română", short: "RO" },
];

export const AuthPage: React.FC = () => {
  const {
    signInWithGoogle,
    registerWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    authLoading,
    authError,
    clearAuthError,
  } = useAuth();
  const {
    locale,
    setLocale,
    themeMode,
    toggleThemeMode,
    setIsTermsPrivacyModalOpen,
    showToast,
    t,
  } = useApp();
  const haptics = useHaptics();
  const prefersReducedMotion = useReducedMotion();

  const [mode, setMode] = useState<AuthMode>("login");
  const [displayName, setDisplayName] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  // Email/password form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<EmailFormErrors>({});
  const [resetSentNotice, setResetSentNotice] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<ActiveAuthAction>(null);

  const copy = {
    eyebrow:
      locale === "pl"
        ? "Asystent Prawa Pracy w UK · ACAS · ERA 1996"
        : locale === "ro"
        ? "Asistent Dreptul Muncii UK · ACAS · ERA 1996"
        : "UK Employment Rights Workspace · ACAS · ERA 1996",
    heroTitle:
      locale === "pl"
        ? "Twoje sprawy pracownicze i pisma do HR w jednym prywatnym miejscu."
        : locale === "ro"
        ? "Cazurile tale de muncă și scrisorile oficiale HR într-un singur loc privat."
        : "Your UK workplace rights, cases, and formal letters in one private workspace.",
    heroSubtitle:
      locale === "pl"
        ? "Zaloguj się przez Google, aby bezpiecznie przechowywać swój profil, analizować dokumenty pracownicze i generować gotowe pisma po angielsku."
        : locale === "ro"
        ? "Conectează-te cu Google pentru a-ți păstra profilul sincronizat, a analiza documente și a redacta scrisori oficiale în engleză."
        : "Sign in with your Google account to sync your profile, analyze payslips and contracts, and generate statutory UK letters.",
    highlights:
      locale === "pl"
        ? [
            {
              title: "01. Natychmiastowe porady prawne UK",
              desc: "Oparte na Employment Rights Act 1996, kodeksie ACAS i przepisach o czasie pracy.",
            },
            {
              title: "02. Pisma po angielsku gotowe do wysłania",
              desc: "Formal Grievance, wezwania o zaległe nadgodziny, wnioski SAR i propozycje ugody.",
            },
            {
              title: "03. Prywatne konto chronione przez Google",
              desc: "Szybkie logowanie bez zapamiętywania haseł i pełna izolacja danych profilu.",
            },
          ]
        : locale === "ro"
        ? [
            {
              title: "01. Ghidare juridică pentru munca în UK",
              desc: "Bazată pe Employment Rights Act 1996, codul ACAS și regulile privind concediul.",
            },
            {
              title: "02. Scrisori oficiale gata de trimis la HR",
              desc: "Formal Grievance, cereri pentru ore neplătite, solicitări SAR și oferte de acord.",
            },
            {
              title: "03. Cont privat securizat prin Google",
              desc: "Autentificare rapidă fără parole suplimentare și profil protejat pe contul tău.",
            },
          ]
        : [
            {
              title: "01. Grounded UK employment guidance",
              desc: "Built around the Employment Rights Act 1996, ACAS Code of Practice, and WTR 1998.",
            },
            {
              title: "02. Ready-to-send formal UK letters",
              desc: "Generate grievances, unpaid wages notices, SAR requests, and settlement proposals.",
            },
            {
              title: "03. Private account secured by Google",
              desc: "Passwordless sign-in with verified identity and owner-only profile protection.",
            },
          ],
    loginTab:
      locale === "pl" ? "Logowanie" : locale === "ro" ? "Conectare" : "Sign In",
    registerTab:
      locale === "pl" ? "Rejestracja" : locale === "ro" ? "Înregistrare" : "Register",
    loginHeading:
      locale === "pl"
        ? "Zaloguj się do Ask Elon"
        : locale === "ro"
        ? "Conectează-te la Ask Elon"
        : "Sign in to Ask Elon",
    loginSub:
      locale === "pl"
        ? "Użyj swojego konta Google, aby wrócić do zapisanych spraw i rozmów."
        : locale === "ro"
        ? "Folosește contul tău Google pentru a reveni la cazurile și conversațiile tale."
        : "Use your Google account to continue to your cases, letters, and chat.",
    registerHeading:
      locale === "pl"
        ? "Utwórz konto przez Google"
        : locale === "ro"
        ? "Creează cont cu Google"
        : "Create your account with Google",
    registerSub:
      locale === "pl"
        ? "Skonfiguruj preferowany język i zaakceptuj regulamin, a następnie zarejestruj się jednym kliknięciem przez Google."
        : locale === "ro"
        ? "Alege limba preferată, acceptă termenii și înregistrează-te rapid cu contul Google."
        : "Choose your preferred language, accept the terms, and register in one step with Google.",
    googleSignInBtn:
      locale === "pl"
        ? "Zaloguj się przez Google"
        : locale === "ro"
        ? "Continuă cu Google"
        : "Continue with Google",
    googleRegisterBtn:
      locale === "pl"
        ? "Zarejestruj się przez Google"
        : locale === "ro"
        ? "Înregistrează-te cu Google"
        : "Register with Google",
    signingInLabel:
      locale === "pl"
        ? "Łączenie z Google..."
        : locale === "ro"
        ? "Se conectează cu Google..."
        : "Connecting to Google...",
    displayNameLabel:
      locale === "pl"
        ? "Imię i nazwisko do pism (opcjonalnie)"
        : locale === "ro"
        ? "Nume afișat pe scrisori (opțional)"
        : "Display name for letters (optional)",
    displayNamePlaceholder:
      locale === "pl"
        ? "Pozostaw puste, aby użyć nazwy z Google"
        : locale === "ro"
        ? "Lasă gol pentru a folosi numele din Google"
        : "Leave blank to use your Google name",
    languageLabel:
      locale === "pl"
        ? "Preferowany język interfejsu"
        : locale === "ro"
        ? "Limba preferată a interfeței"
        : "Preferred workspace language",
    acceptTermsLabel:
      locale === "pl"
        ? "Akceptuję Regulamin i Politykę Prywatności Ask Elon"
        : locale === "ro"
        ? "Accept Termenii și Politica de Confidențialitate Ask Elon"
        : "I accept the Ask Elon Terms and Privacy Notice",
    readTermsLink:
      locale === "pl"
        ? "Przeczytaj Regulamin i Politykę Prywatności"
        : locale === "ro"
        ? "Citește Termenii și Confidențialitatea"
        : "Read Terms & Privacy Notice",
    switchToRegisterPrompt:
      locale === "pl"
        ? "Nie masz jeszcze konta?"
        : locale === "ro"
        ? "Nu ai încă un cont?"
        : "New to Ask Elon?",
    switchToRegisterCta:
      locale === "pl"
        ? "Zarejestruj się przez Google"
        : locale === "ro"
        ? "Înregistrează-te cu Google"
        : "Register with Google",
    switchToLoginPrompt:
      locale === "pl"
        ? "Masz już konto?"
        : locale === "ro"
        ? "Ai deja un cont?"
        : "Already have an account?",
    switchToLoginCta:
      locale === "pl"
        ? "Przejdź do logowania"
        : locale === "ro"
        ? "Conectează-te"
        : "Sign in instead",
    securityNote:
      locale === "pl"
        ? "Uwierzytelnianie Google OAuth 2.0 · Zgodność z UK GDPR · Brak udostępniania danych pracodawcy"
        : locale === "ro"
        ? "Autentificare Google OAuth 2.0 · Conform UK GDPR · Datele nu sunt partajate cu angajatorul"
        : "Google OAuth 2.0 authentication · UK GDPR aligned · Never shared with your employer",
  };

  const isValidEmailAddress = (value: string): boolean => {
    const trimmed = value.trim();
    return trimmed.length >= USER_ACCOUNT_LIMITS.EMAIL_MIN &&
      trimmed.length <= USER_ACCOUNT_LIMITS.EMAIL_MAX &&
      EMAIL_REGEX.test(trimmed);
  };

  const handleSwitchMode = (nextMode: AuthMode) => {
    haptics.select();
    clearAuthError();
    setFieldErrors({});
    setResetSentNotice(null);
    setMode(nextMode);
  };

  const handleGoogleLogin = async () => {
    haptics.medium();
    setFieldErrors({});
    setResetSentNotice(null);
    setActiveAction("google");
    try {
      const res = await signInWithGoogle(locale);
      if (res.success) {
        haptics.success();
        const effectiveLocale = res.account?.locale || locale;
        showToast(
          res.isNewAccount
            ? effectiveLocale === "pl"
              ? "Witamy w Ask Elon! Utworzono Twoje konto Google."
              : effectiveLocale === "ro"
              ? "Bun venit în Ask Elon! Contul tău Google a fost creat."
              : "Welcome to Ask Elon! Your Google account is ready."
            : effectiveLocale === "pl"
            ? "Zalogowano pomyślnie przez Google."
            : effectiveLocale === "ro"
            ? "Conectare reușită cu Google."
            : "Signed in with Google."
        );
      } else {
        haptics.error();
      }
    } finally {
      setActiveAction(null);
    }
  };

  const handleGoogleRegister = async () => {
    haptics.medium();
    setFieldErrors({});
    setResetSentNotice(null);
    setActiveAction("google");
    try {
      const res = await registerWithGoogle({
        displayName: displayName.slice(0, USER_ACCOUNT_LIMITS.DISPLAY_NAME_MAX),
        locale,
        acceptedTerms,
      });
      if (res.success) {
        haptics.success();
        showToast(
          locale === "pl"
            ? "Rejestracja przez Google zakończona pomyślnie!"
            : locale === "ro"
            ? "Înregistrarea cu Google a fost finalizată!"
            : "Registration with Google complete!"
        );
      } else {
        haptics.error();
      }
    } finally {
      setActiveAction(null);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    setResetSentNotice(null);

    const nextErrors: EmailFormErrors = {};
    if (!isValidEmailAddress(email)) {
      nextErrors.email = t("authValidationInvalidEmail");
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = t("authValidationPasswordMin");
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      haptics.error();
      return;
    }

    setFieldErrors({});
    haptics.medium();
    setActiveAction("email");
    try {
      const res = await signInWithEmail({
        email: email.trim(),
        password,
        locale,
      });
      if (res.success) {
        haptics.success();
        showToast(t("authEmailSignedInToast"));
      } else {
        haptics.error();
      }
    } finally {
      setActiveAction(null);
    }
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    setResetSentNotice(null);

    const nextErrors: EmailFormErrors = {};
    if (!isValidEmailAddress(email)) {
      nextErrors.email = t("authValidationInvalidEmail");
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = t("authValidationPasswordMin");
    }
    if (confirmPassword !== password || confirmPassword.length === 0) {
      nextErrors.confirmPassword = t("authValidationPasswordMismatch");
    }
    if (!acceptedTerms) {
      nextErrors.terms = t("authValidationAcceptTerms");
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      haptics.error();
      return;
    }

    setFieldErrors({});
    haptics.medium();
    setActiveAction("email");
    try {
      const res = await registerWithEmail({
        email: email.trim(),
        password,
        displayName: displayName.slice(0, USER_ACCOUNT_LIMITS.DISPLAY_NAME_MAX),
        locale,
        acceptedTerms,
      });
      if (res.success) {
        haptics.success();
        showToast(t("authEmailRegisteredToast"));
      } else {
        haptics.error();
      }
    } finally {
      setActiveAction(null);
    }
  };

  const handleForgotPassword = async () => {
    clearAuthError();
    setResetSentNotice(null);

    if (!isValidEmailAddress(email)) {
      setFieldErrors((prev) => ({
        ...prev,
        email: t("authValidationInvalidEmail"),
      }));
      haptics.error();
      return;
    }

    setFieldErrors((prev) => ({ ...prev, email: undefined }));
    haptics.medium();
    setActiveAction("reset");
    try {
      const res = await sendPasswordReset(email.trim(), locale);
      if (res.success) {
        haptics.success();
        const notice = t("authPasswordResetSent");
        setResetSentNotice(notice);
        showToast(notice);
      } else {
        haptics.error();
      }
    } finally {
      setActiveAction(null);
    }
  };

  const isGoogleLoading = authLoading && activeAction === "google";
  const isEmailLoading = authLoading && activeAction === "email";
  const isResetLoading = authLoading && activeAction === "reset";

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#141B23] text-[#1E293B] dark:text-[#F1F5F9] flex flex-col font-sans selection:bg-[#0F766E] selection:text-white transition-colors duration-200">
      {/* Minimal Top Bar */}
      <header className="w-full border-b border-[#E2E8F0] dark:border-[#2C3847] bg-white/90 dark:bg-[#141B23]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <AskElonShieldLogo className="w-8 h-8 shrink-0" />
            <span className="logo-ask-elon text-lg whitespace-nowrap">
              <span className="part-ask">ask</span>
              <span className="part-elon">Elon</span>
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Language Switcher */}
            <div
              role="group"
              aria-label="Language"
              className="flex items-center p-0.5 rounded-lg bg-[#F1F5F9] dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847]"
            >
              {LOCALE_OPTIONS.map((opt) => {
                const active = locale === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      setLocale(opt.code);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? "bg-white dark:bg-[#2DD4BF] text-[#0F766E] dark:text-[#141B23] shadow-2xs"
                        : "text-[#64748B] dark:text-[#94A3B8] hover:text-[#1E293B] dark:hover:text-[#F1F5F9]"
                    }`}
                  >
                    {opt.short}
                  </button>
                );
              })}
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => {
                haptics.select();
                toggleThemeMode();
              }}
              aria-label="Toggle theme"
              className="h-9 px-2.5 rounded-lg bg-[#F1F5F9] dark:bg-[#1E2732] hover:bg-[#E2E8F0] dark:hover:bg-[#263241] border border-[#E2E8F0] dark:border-[#2C3847] text-[#475569] dark:text-[#CBD5E1] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              {themeMode === "dark" ? (
                <Sun className="w-4 h-4 text-[#D97724]" />
              ) : (
                <Moon className="w-4 h-4 text-[#0F766E]" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Two-Column Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 lg:py-16 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column: Editorial Brand Context */}
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 space-y-6 order-2 lg:order-1"
          >
            <div className="flex items-center gap-4">
              {!logoLoadFailed ? (
                <img
                  src="/brand/logo-mark.png?v=2"
                  alt="Ask Elon mascot"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoLoadFailed(true)}
                  className="w-16 h-16 sm:w-20 sm:h-20 object-contain shrink-0 select-none"
                />
              ) : (
                <AskElonShieldLogo className="w-14 h-14 shrink-0" />
              )}
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] tracking-wide">
                {copy.eyebrow}
              </p>
            </div>

            <div className="space-y-3">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#0F172A] dark:text-[#F8FAFC] leading-[1.15] text-balance">
                {copy.heroTitle}
              </h1>
              <p className="text-sm sm:text-base text-[#475569] dark:text-[#94A3B8] leading-relaxed max-w-xl">
                {copy.heroSubtitle}
              </p>
            </div>

            <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#2C3847] space-y-4">
              {copy.highlights.map((item) => (
                <div key={item.title} className="space-y-0.5">
                  <h2 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                    {item.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </motion.section>

          {/* Right Column: Login & Registration Card */}
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 w-full max-w-md mx-auto lg:ml-auto lg:mr-0 order-1 lg:order-2"
          >
            <div className="rounded-2xl bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] p-6 sm:p-8 space-y-6">
              {/* Segmented Sign In / Register Switcher */}
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "login"}
                  onClick={() => handleSwitchMode("login")}
                  className={`py-2.5 px-3 rounded-lg text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === "login"
                      ? "bg-white dark:bg-[#2DD4BF] text-[#0F172A] dark:text-[#141B23] shadow-xs"
                      : "text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                  }`}
                >
                  {copy.loginTab}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "register"}
                  onClick={() => handleSwitchMode("register")}
                  className={`py-2.5 px-3 rounded-lg text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === "register"
                      ? "bg-white dark:bg-[#2DD4BF] text-[#0F172A] dark:text-[#141B23] shadow-xs"
                      : "text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                  }`}
                >
                  {copy.registerTab}
                </button>
              </div>

              {/* Inline Error Banner (Icon + Explicit Message) */}
              {authError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-3 flex items-start gap-2.5 text-xs font-medium text-red-700 dark:text-[#FCA5A5]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-[#F87171]" />
                  <span>{authError}</span>
                </div>
              )}

              {/* Password Reset Success Notice */}
              {resetSentNotice && !authError && (
                <div
                  role="status"
                  className="rounded-xl bg-[#0F766E]/10 dark:bg-[#2DD4BF]/10 border border-[#0F766E]/30 dark:border-[#2DD4BF]/30 px-3.5 py-3 flex items-start gap-2.5 text-xs font-medium text-[#0F766E] dark:text-[#5EEAD4]"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <span>{resetSentNotice}</span>
                </div>
              )}

              {mode === "login" ? (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-extrabold text-[#0F172A] dark:text-[#F8FAFC] tracking-tight">
                      {copy.loginHeading}
                    </h2>
                    <p className="text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                      {copy.loginSub}
                    </p>
                  </div>

                  {/* Existing Google Sign-In Button (unchanged OAuth flow) */}
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={handleGoogleLogin}
                    className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] disabled:opacity-60 text-white dark:text-[#141B23] text-sm font-extrabold flex items-center justify-center gap-3 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isGoogleLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>{copy.signingInLabel}</span>
                      </>
                    ) : (
                      <>
                        <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
                          <GoogleIcon className="w-4 h-4" />
                        </span>
                        <span>{copy.googleSignInBtn}</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </>
                    )}
                  </button>

                  {/* Thin Separator "lub" */}
                  <div className="flex items-center gap-3" aria-hidden="true">
                    <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#2C3847]" />
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                      {t("authOrDivider")}
                    </span>
                    <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#2C3847]" />
                  </div>

                  {/* Email & Password Login Form */}
                  <form onSubmit={handleEmailLogin} noValidate className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="login-email"
                        className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5"
                      >
                        {t("authEmailLabel")}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-email"
                          type="email"
                          autoComplete="email"
                          inputMode="email"
                          maxLength={USER_ACCOUNT_LIMITS.EMAIL_MAX}
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (fieldErrors.email) {
                              setFieldErrors((prev) => ({ ...prev, email: undefined }));
                            }
                            if (authError) clearAuthError();
                            if (resetSentNotice) setResetSentNotice(null);
                          }}
                          placeholder={t("authEmailPlaceholder")}
                          aria-invalid={Boolean(fieldErrors.email)}
                          className={`w-full min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border pl-9 pr-3 py-2.5 text-sm text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none transition-colors ${
                            fieldErrors.email
                              ? "border-red-500/70 focus:border-red-500"
                              : "border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF]"
                          }`}
                        />
                      </div>
                      {fieldErrors.email && (
                        <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-[#FCA5A5]">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="login-password"
                          className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]"
                        >
                          {t("authPasswordLabel")}
                        </label>
                        <button
                          type="button"
                          disabled={authLoading}
                          onClick={handleForgotPassword}
                          className="text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:underline disabled:opacity-60 cursor-pointer"
                        >
                          {isResetLoading ? t("authSendingResetLabel") : t("authForgotPasswordLink")}
                        </button>
                      </div>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (fieldErrors.password) {
                              setFieldErrors((prev) => ({ ...prev, password: undefined }));
                            }
                            if (authError) clearAuthError();
                          }}
                          placeholder={t("authPasswordPlaceholder")}
                          aria-invalid={Boolean(fieldErrors.password)}
                          className={`w-full min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border pl-9 pr-10 py-2.5 text-sm text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none transition-colors ${
                            fieldErrors.password
                              ? "border-red-500/70 focus:border-red-500"
                              : "border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF]"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? t("authHidePasswordAria") : t("authShowPasswordAria")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#94A3B8] hover:text-[#1E293B] dark:hover:text-[#F1F5F9] cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-[#FCA5A5]">
                          {fieldErrors.password}
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] dark:bg-[#141B23] dark:hover:bg-[#192330] border border-[#CBD5E1] dark:border-[#2C3847] hover:border-[#0F766E]/60 dark:hover:border-[#2DD4BF]/60 disabled:opacity-60 text-[#0F172A] dark:text-[#F8FAFC] text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isEmailLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                          <span>{t("authEmailSigningInLabel")}</span>
                        </>
                      ) : (
                        <>
                          <span>{t("authEmailSignInBtn")}</span>
                          <ArrowRight className="w-4 h-4 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                        </>
                      )}
                    </button>
                  </form>

                  <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#2C3847] flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#64748B] dark:text-[#94A3B8]">
                      {copy.switchToRegisterPrompt}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode("register")}
                      className="font-bold text-[#0F766E] dark:text-[#2DD4BF] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      {copy.switchToRegisterCta}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-extrabold text-[#0F172A] dark:text-[#F8FAFC] tracking-tight">
                      {copy.registerHeading}
                    </h2>
                    <p className="text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                      {copy.registerSub}
                    </p>
                  </div>

                  {/* Optional Display Name */}
                  <div>
                    <label
                      htmlFor="register-display-name"
                      className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5"
                    >
                      {copy.displayNameLabel}
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="register-display-name"
                        type="text"
                        maxLength={USER_ACCOUNT_LIMITS.DISPLAY_NAME_MAX}
                        value={displayName}
                        onChange={(e) => {
                          setDisplayName(e.target.value);
                          if (authError) clearAuthError();
                        }}
                        placeholder={copy.displayNamePlaceholder}
                        className="w-full min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF] pl-9 pr-3 py-2.5 text-sm text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none transition-colors"
                      />
                    </div>
                  </div>

                  {/* Workspace Language Selection */}
                  <div>
                    <span className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5">
                      {copy.languageLabel}
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {LOCALE_OPTIONS.map((opt) => {
                        const selected = locale === opt.code;
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => {
                              haptics.select();
                              setLocale(opt.code);
                            }}
                            className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                              selected
                                ? "bg-[#0F766E]/10 dark:bg-[#2DD4BF]/15 border-[#0F766E] dark:border-[#2DD4BF] text-[#0F766E] dark:text-[#2DD4BF]"
                                : "bg-[#F8FAFC] dark:bg-[#141B23] border-[#E2E8F0] dark:border-[#2C3847] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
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
                  <div className="pt-1 space-y-1.5">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => {
                          setAcceptedTerms(e.target.checked);
                          if (fieldErrors.terms) {
                            setFieldErrors((prev) => ({ ...prev, terms: undefined }));
                          }
                          if (authError) clearAuthError();
                        }}
                        className="mt-0.5 w-4 h-4 rounded border-[#CBD5E1] dark:border-[#2C3847] accent-[#0F766E] dark:accent-[#2DD4BF] cursor-pointer shrink-0"
                      />
                      <span className="text-xs font-medium text-[#1E293B] dark:text-[#E2E8F0] leading-snug">
                        {copy.acceptTermsLabel}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsTermsPrivacyModalOpen(true)}
                      className="ml-6 text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer text-left"
                    >
                      {copy.readTermsLink}
                    </button>
                    {fieldErrors.terms && (
                      <p className="ml-6 text-xs font-medium text-red-600 dark:text-[#FCA5A5]">
                        {fieldErrors.terms}
                      </p>
                    )}
                  </div>

                  {/* Existing Google Register Button (unchanged OAuth flow) */}
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={handleGoogleRegister}
                    className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] disabled:opacity-60 text-white dark:text-[#141B23] text-sm font-extrabold flex items-center justify-center gap-3 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isGoogleLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>{copy.signingInLabel}</span>
                      </>
                    ) : (
                      <>
                        <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
                          <GoogleIcon className="w-4 h-4" />
                        </span>
                        <span>{copy.googleRegisterBtn}</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </>
                    )}
                  </button>

                  {/* Thin Separator "lub" */}
                  <div className="flex items-center gap-3" aria-hidden="true">
                    <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#2C3847]" />
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                      {t("authOrDivider")}
                    </span>
                    <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-[#2C3847]" />
                  </div>

                  {/* Email & Password Registration Form */}
                  <form onSubmit={handleEmailRegister} noValidate className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="register-email"
                        className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5"
                      >
                        {t("authEmailLabel")}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="register-email"
                          type="email"
                          autoComplete="email"
                          inputMode="email"
                          maxLength={USER_ACCOUNT_LIMITS.EMAIL_MAX}
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (fieldErrors.email) {
                              setFieldErrors((prev) => ({ ...prev, email: undefined }));
                            }
                            if (authError) clearAuthError();
                          }}
                          placeholder={t("authEmailPlaceholder")}
                          aria-invalid={Boolean(fieldErrors.email)}
                          className={`w-full min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border pl-9 pr-3 py-2.5 text-sm text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none transition-colors ${
                            fieldErrors.email
                              ? "border-red-500/70 focus:border-red-500"
                              : "border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF]"
                          }`}
                        />
                      </div>
                      {fieldErrors.email && (
                        <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-[#FCA5A5]">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="register-password"
                        className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5"
                      >
                        {t("authPasswordLabel")}
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="register-password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (fieldErrors.password) {
                              setFieldErrors((prev) => ({ ...prev, password: undefined }));
                            }
                            if (authError) clearAuthError();
                          }}
                          placeholder={t("authPasswordPlaceholder")}
                          aria-invalid={Boolean(fieldErrors.password)}
                          className={`w-full min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border pl-9 pr-10 py-2.5 text-sm text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none transition-colors ${
                            fieldErrors.password
                              ? "border-red-500/70 focus:border-red-500"
                              : "border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF]"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? t("authHidePasswordAria") : t("authShowPasswordAria")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#94A3B8] hover:text-[#1E293B] dark:hover:text-[#F1F5F9] cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-[#FCA5A5]">
                          {fieldErrors.password}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="register-confirm-password"
                        className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1.5"
                      >
                        {t("authConfirmPasswordLabel")}
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="register-confirm-password"
                          type={showConfirmPassword ? "text" : "password"}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (fieldErrors.confirmPassword) {
                              setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                            }
                            if (authError) clearAuthError();
                          }}
                          placeholder={t("authConfirmPasswordPlaceholder")}
                          aria-invalid={Boolean(fieldErrors.confirmPassword)}
                          className={`w-full min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border pl-9 pr-10 py-2.5 text-sm text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none transition-colors ${
                            fieldErrors.confirmPassword
                              ? "border-red-500/70 focus:border-red-500"
                              : "border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF]"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={
                            showConfirmPassword ? t("authHidePasswordAria") : t("authShowPasswordAria")
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#94A3B8] hover:text-[#1E293B] dark:hover:text-[#F1F5F9] cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.confirmPassword && (
                        <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-[#FCA5A5]">
                          {fieldErrors.confirmPassword}
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] dark:bg-[#141B23] dark:hover:bg-[#192330] border border-[#CBD5E1] dark:border-[#2C3847] hover:border-[#0F766E]/60 dark:hover:border-[#2DD4BF]/60 disabled:opacity-60 text-[#0F172A] dark:text-[#F8FAFC] text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isEmailLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                          <span>{t("authEmailRegisteringLabel")}</span>
                        </>
                      ) : (
                        <>
                          <span>{t("authEmailRegisterBtn")}</span>
                          <ArrowRight className="w-4 h-4 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                        </>
                      )}
                    </button>
                  </form>

                  <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#2C3847] flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#64748B] dark:text-[#94A3B8]">
                      {copy.switchToLoginPrompt}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode("login")}
                      className="font-bold text-[#0F766E] dark:text-[#2DD4BF] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      {copy.switchToLoginCta}
                    </button>
                  </div>
                </div>
              )}

              {/* Quiet Security Footer */}
              <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#2C3847] flex items-center justify-between gap-3 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-3.5 h-3.5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <span>{copy.securityNote}</span>
                </div>
                <SocialXLink />
              </div>
            </div>
          </motion.section>
        </div>
      </main>
    </div>
  );
};
