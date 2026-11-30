import React, { useState, useEffect, useRef } from "react";
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tag,
  AlertTriangle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useApp } from "../context/AppContext";
import { useSubscription } from "../context/SubscriptionContext";
import {
  createStripeCheckoutSession,
  navigateToStripeUrl,
} from "../services/paymentService";
import { AskElonShieldLogo } from "./AskElonShieldLogo";
import { Locale } from "../types";

interface SubscriptionGateScreenProps {
  onOpenEnglishTerms: () => void;
}

const POLL_INTERVAL_MS = 2000;
const POLL_MAX_DURATION_MS = 30000;

function clearPaymentQueryParams(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("platnosc");
    url.searchParams.delete("session_id");
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
  } catch {
    // Ignore history API errors
  }
}

export const SubscriptionGateScreen: React.FC<SubscriptionGateScreenProps> = ({
  onOpenEnglishTerms,
}) => {
  const { firebaseUser, signOutGoogle } = useAuth();
  const { locale, setLocale, logoutAndClearDevice } = useApp();
  const {
    subscriptionActive,
    stripeConfigured,
    subscriptionError,
    refreshSubscriptionStatus,
  } = useSubscription();

  // Default display language is EN (primary), while respecting PL / RO selection
  const activeLocale: Locale = locale === "pl" || locale === "ro" ? locale : "en";

  const [paymentReturnState, setPaymentReturnState] = useState<
    "idle" | "checking" | "timed_out" | "cancelled"
  >(() => {
    if (typeof window === "undefined") return "idle";
    const p = new URLSearchParams(window.location.search).get("platnosc");
    if (p === "ok") return "checking";
    if (p === "anulowano") return "cancelled";
    return "idle";
  });

  const sessionIdFromUrlRef = useRef<string | undefined>(
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("session_id") || undefined
      : undefined
  );

  const [pollElapsedSec, setPollElapsedSec] = useState(0);
  const [isStartingCheckout, setIsStartingCheckout] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [manualStripeUrl, setManualStripeUrl] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Clean ?platnosc=anulowano from address bar once captured in state
  useEffect(() => {
    if (paymentReturnState === "cancelled") {
      clearPaymentQueryParams();
    }
  }, [paymentReturnState]);

  // Poll GET /api/payments/status every 2s (max 30s) when returning from ?platnosc=ok
  useEffect(() => {
    if (paymentReturnState !== "checking") return;
    if (subscriptionActive) {
      clearPaymentQueryParams();
      return;
    }

    let stopped = false;
    const startedAt = Date.now();

    const runCheck = async () => {
      if (stopped) return;
      const elapsed = Date.now() - startedAt;
      setPollElapsedSec(Math.min(30, Math.floor(elapsed / 1000)));

      const result = await refreshSubscriptionStatus({
        sessionId: sessionIdFromUrlRef.current,
        reconcile: true,
      });

      if (stopped) return;
      if (result?.active) {
        clearPaymentQueryParams();
        return;
      }

      if (Date.now() - startedAt >= POLL_MAX_DURATION_MS) {
        setPaymentReturnState("timed_out");
        clearPaymentQueryParams();
        return;
      }

      timerId = window.setTimeout(runCheck, POLL_INTERVAL_MS);
    };

    let timerId = window.setTimeout(runCheck, 400);

    return () => {
      stopped = true;
      window.clearTimeout(timerId);
    };
  }, [paymentReturnState, subscriptionActive, refreshSubscriptionStatus]);

  const [redirectMode, setRedirectMode] = useState<"popup" | "blocked" | null>(null);

  const handleStartCheckout = async () => {
    setCheckoutError(null);
    setManualStripeUrl(null);
    setRedirectMode(null);
    setIsStartingCheckout(true);
    try {
      const { url } = await createStripeCheckoutSession();
      const mode = navigateToStripeUrl(url);
      if (mode === "popup" || mode === "blocked") {
        setManualStripeUrl(url);
        setRedirectMode(mode);
      }
    } catch (err: any) {
      console.error("[Stripe Checkout] Button click failed:", err);
      setCheckoutError(
        err?.message ||
          (activeLocale === "pl"
            ? "Nie udało się rozpocząć płatności"
            : activeLocale === "ro"
            ? "Nu s-a putut iniția plata"
            : "Failed to start payment")
      );
    } finally {
      setIsStartingCheckout(false);
    }
  };

  const handleManualRetryStatus = async () => {
    setPaymentReturnState("checking");
    setPollElapsedSec(0);
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      logoutAndClearDevice();
      await signOutGoogle();
    } finally {
      setIsSigningOut(false);
    }
  };

  const copy = {
    en: {
      screenTitle: "Choose a plan",
      screenSubtitle: "Activate Ask Elon PRO to unlock your UK employment law workspace.",
      planBadge: "ASK ELON PRO",
      planTitle: "Ask Elon PRO Subscription",
      priceAndPromo:
        "9.99 GBP / month. Launch offer: first month 4.99 GBP for the first 50 customers (code ASKELON50)",
      promoHint: "Enter promo code ASKELON50 at Stripe Checkout to get your first month for 4.99 GBP.",
      features: [
        "Unlimited AI UK employment law chat (EN, PL, RO)",
        "Ready-to-send formal English HR letters (ACAS, ERA 1996, SSP, SAR)",
        "Payslip & workplace document audits and case organizer",
        "Cancel or resume anytime in Stripe Billing Portal",
      ],
      payBtn: "Pay",
      payLoading: "Redirecting to payment…",
      continueStripeBtn: "Open Stripe Checkout",
      iframePopupHint:
        "Stripe Checkout opened in a new browser tab. After paying, return here or click below to check status.",
      iframeBlockedHint:
        "Your browser blocked the new tab. Click below to open Stripe Checkout directly.",
      renewalNote: "Renews automatically every month until you cancel",
      termsPrefix: "By subscribing you agree to the ",
      termsLink: "Terms & Conditions (English version applies)",
      signOutBtn: "Sign out",
      signedInAs: "Signed in as",
      checkingTitle: "Checking payment…",
      checkingDesc:
        "Confirming your Ask Elon PRO subscription with Stripe. You will enter the app automatically in a moment.",
      timedOutTitle: "Payment confirmation is taking longer than expected",
      timedOutDesc:
        "If your card was charged, tap Check again below. Otherwise, you can retry checkout.",
      checkAgainBtn: "Check again",
      backToPlanBtn: "Back to plan",
      cancelledBanner:
        "Payment was cancelled. Your card was not charged — you can subscribe whenever you are ready.",
      testModeNotice: "Stripe TEST mode only — test cards only.",
      notConfiguredNotice:
        "Stripe TEST mode keys are not yet configured in the server environment.",
    },
    pl: {
      screenTitle: "Wybierz plan",
      screenSubtitle:
        "Aktywuj subskrypcję Ask Elon PRO, aby odblokować czat i wszystkie narzędzia prawa pracy UK.",
      planBadge: "ASK ELON PRO",
      planTitle: "Subskrypcja Ask Elon PRO",
      priceAndPromo:
        "9,99 GBP / miesiąc. Oferta startowa: pierwszy miesiąc 4,99 GBP dla pierwszych 50 klientów (kod ASKELON50)",
      promoHint:
        "Wpisz kod ASKELON50 na stronie płatności Stripe, aby zapłacić 4,99 GBP za pierwszy miesiąc.",
      features: [
        "Nielimitowany czat AI z brytyjskiego prawa pracy (PL, EN, RO)",
        "Gotowe oficjalne pisma po angielsku do HR (ACAS, ERA 1996, SSP, SAR)",
        "Audyt payslipów, analiza dokumentów i teczka spraw pracowniczych",
        "Anulowanie lub wznowienie w dowolnym momencie w panelu Stripe",
      ],
      payBtn: "Zapłać",
      payLoading: "Przekierowujemy do płatności…",
      continueStripeBtn: "Otwórz płatność Stripe",
      iframePopupHint:
        "Stripe Checkout otworzył się w nowej karcie. Po opłaceniu wróć tutaj lub kliknij poniżej, aby sprawdzić status.",
      iframeBlockedHint:
        "Przeglądarka zablokowała nowe okno. Kliknij przycisk poniżej, aby otworzyć Stripe Checkout.",
      renewalNote: "Odnawia się automatycznie co miesiąc do momentu anulowania",
      termsPrefix: "Kontynuując, akceptujesz ",
      termsLink: "Regulamin (obowiązuje wyłącznie wersja angielska)",
      signOutBtn: "Wyloguj",
      signedInAs: "Zalogowano jako",
      checkingTitle: "Sprawdzamy płatność…",
      checkingDesc:
        "Potwierdzamy Twoją subskrypcję Ask Elon PRO w Stripe. Za chwilę automatycznie wejdziesz do aplikacji.",
      timedOutTitle: "Potwierdzenie płatności trwa dłużej niż zwykle",
      timedOutDesc:
        "Jeśli płatność przeszła pomyślnie, kliknij Sprawdź ponownie. W przeciwnym razie możesz wrócić do ekranu planu.",
      checkAgainBtn: "Sprawdź ponownie",
      backToPlanBtn: "Wróć do planu",
      cancelledBanner:
        "Płatność została anulowana. Karta nie została obciążona — możesz spróbować ponownie w dowolnej chwili.",
      testModeNotice: "Tryb TESTOWY Stripe — wyłącznie karty testowe.",
      notConfiguredNotice:
        "Klucze trybu testowego Stripe nie są jeszcze skonfigurowane w zmiennych serwera.",
    },
    ro: {
      screenTitle: "Alege planul",
      screenSubtitle:
        "Activează abonamentul Ask Elon PRO pentru a debloca chat-ul și toate instrumentele de dreptul muncii UK.",
      planBadge: "ASK ELON PRO",
      planTitle: "Abonament Ask Elon PRO",
      priceAndPromo:
        "9,99 GBP / lună. Ofertă de lansare: prima lună 4,99 GBP pentru primii 50 de clienți (cod ASKELON50)",
      promoHint:
        "Introdu codul ASKELON50 în pagina Stripe Checkout pentru prima lună la 4,99 GBP.",
      features: [
        "Chat AI nelimitat pentru dreptul muncii în UK (RO, EN, PL)",
        "Scrisori oficiale în engleză către HR (ACAS, ERA 1996, SSP, SAR)",
        "Audit payslip, analiză documente și gestionare cazuri",
        "Anulare sau reluare oricând din portalul Stripe",
      ],
      payBtn: "Plătește",
      payLoading: "Redirecționăm către plată…",
      continueStripeBtn: "Deschide Stripe Checkout",
      iframePopupHint:
        "Stripe Checkout s-a deschis într-o filă nouă. După plată, revino aici sau verifică statusul mai jos.",
      iframeBlockedHint:
        "Browserul a blocat fila nouă. Apasă mai jos pentru a deschide Stripe Checkout direct.",
      renewalNote: "Se reînnoiește automat în fiecare lună până la anulare",
      termsPrefix: "Prin abonare accepți ",
      termsLink: "Termenii și condițiile (se aplică doar versiunea în engleză)",
      signOutBtn: "Deconectare",
      signedInAs: "Conectat ca",
      checkingTitle: "Verificăm plata…",
      checkingDesc:
        "Confirmăm abonamentul tău Ask Elon PRO cu Stripe. Vei intra automat în aplicație în câteva secunde.",
      timedOutTitle: "Confirmarea plății durează mai mult decât de obicei",
      timedOutDesc:
        "Dacă plata a fost finalizată, apasă Verifică din nou. Altfel poți reveni la pagina planului.",
      checkAgainBtn: "Verifică din nou",
      backToPlanBtn: "Înapoi la plan",
      cancelledBanner:
        "Plata a fost anulată. Cardul tău nu a fost taxat — poți încerca din nou oricând.",
      testModeNotice: "Exclusiv mod TEST Stripe — doar carduri de test.",
      notConfiguredNotice:
        "Cheile Stripe în mod TEST nu sunt încă configurate pe server.",
    },
  }[activeLocale];

  return (
    <div className="min-h-screen bg-[#141B23] text-[#F1F5F9] flex flex-col font-sans">
      {/* Top Bar */}
      <header className="w-full max-w-2xl mx-auto px-4 pt-5 pb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <AskElonShieldLogo className="w-9 h-9 shrink-0" isActive={true} />
          <div className="min-w-0">
            <p className="text-sm font-black tracking-tight text-[#F1F5F9] leading-none">
              Ask Elon
            </p>
            <p className="text-[11px] font-semibold text-[#94A3B8] truncate mt-0.5">
              {copy.signedInAs}: {firebaseUser?.email || firebaseUser?.displayName || "Account"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Language switcher: EN (primary), PL, RO */}
          <div className="inline-flex items-center rounded-xl bg-[#1E2732] border border-[#2C3847] p-0.5">
            {(["en", "pl", "ro"] as Locale[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLocale(code)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold uppercase transition-colors cursor-pointer ${
                  activeLocale === code
                    ? "bg-[#D97724] text-[#0B0F17]"
                    : "text-[#94A3B8] hover:text-white"
                }`}
              >
                {code}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1E2732] hover:bg-[#2C3847] border border-[#2C3847] text-xs font-bold text-[#E2E8F0] transition-colors cursor-pointer disabled:opacity-60"
          >
            <LogOut className="w-3.5 h-3.5 text-[#F87171]" />
            <span>{copy.signOutBtn}</span>
          </button>
        </div>
      </header>

      {/* Main Centered Gate Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div className="w-full max-w-xl">
          {paymentReturnState === "checking" ? (
            <div className="rounded-3xl bg-[#1E2732] border border-[#2C3847] shadow-2xl p-7 sm:p-9 text-center space-y-5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-[#0F766E]/20 border border-[#2DD4BF]/35 flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-[#2DD4BF] animate-spin" />
              </div>

              <div className="space-y-2">
                <h1 className="text-2xl font-black text-white tracking-tight">
                  {copy.checkingTitle}
                </h1>
                <p className="text-sm text-[#94A3B8] leading-relaxed max-w-md mx-auto">
                  {copy.checkingDesc}
                </p>
              </div>

              <div className="max-w-xs mx-auto space-y-2">
                <div className="w-full h-2 rounded-full bg-[#141B23] overflow-hidden border border-[#2C3847]">
                  <div
                    className="h-full bg-gradient-to-r from-[#0F766E] via-[#2DD4BF] to-[#D97724] transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(12, Math.round((pollElapsedSec / 30) * 100)))}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
                  {pollElapsedSec}s / 30s
                </p>
              </div>
            </div>
          ) : paymentReturnState === "timed_out" ? (
            <div className="rounded-3xl bg-[#1E2732] border border-[#2C3847] shadow-2xl p-7 sm:p-9 text-center space-y-5">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#D97724]/15 border border-[#D97724]/40 flex items-center justify-center">
                <AlertTriangle className="w-7 h-7 text-[#FBBF24]" />
              </div>

              <div className="space-y-2">
                <h1 className="text-xl font-black text-white">{copy.timedOutTitle}</h1>
                <p className="text-sm text-[#94A3B8] leading-relaxed">{copy.timedOutDesc}</p>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleManualRetryStatus}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] text-white text-sm font-extrabold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{copy.checkAgainBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentReturnState("idle")}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#141B23] hover:bg-[#2C3847] border border-[#2C3847] text-sm font-bold text-[#E2E8F0] transition-colors cursor-pointer"
                >
                  <span>{copy.backToPlanBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Heading */}
              <div className="text-center space-y-1.5">
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                  {copy.screenTitle}
                </h1>
                <p className="text-sm text-[#94A3B8] max-w-md mx-auto">
                  {copy.screenSubtitle}
                </p>
              </div>

              {/* Cancelled Payment Banner (?platnosc=anulowano) */}
              {paymentReturnState === "cancelled" && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#D97724]/15 border border-[#D97724]/45 px-4 py-3 flex items-start gap-3 text-xs sm:text-sm text-[#FDE68A]"
                >
                  <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
                  <span>{copy.cancelledBanner}</span>
                </div>
              )}

              {/* Plan Card */}
              <div className="rounded-3xl bg-[#1E2732] border border-[#2C3847] shadow-2xl overflow-hidden">
                <div className="px-6 py-5 bg-gradient-to-r from-[#0F766E]/25 via-[#1E2732] to-[#D97724]/20 border-b border-[#2C3847]">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#D97724]/20 border border-[#D97724]/45 text-[11px] font-black tracking-wider text-[#FBBF24]">
                      <Sparkles className="w-3.5 h-3.5" />
                      {copy.planBadge}
                    </span>
                    <span className="text-xs font-mono font-bold text-[#2DD4BF]">
                      £9.99 / mo
                    </span>
                  </div>

                  <h2 className="text-lg sm:text-xl font-black text-white">
                    {copy.planTitle}
                  </h2>

                  {/* Exact required price + launch promo line */}
                  <p className="mt-2.5 text-sm font-bold text-[#F8FAFC] leading-relaxed">
                    {copy.priceAndPromo}
                  </p>

                  <div className="mt-3 rounded-xl bg-[#141B23]/80 border border-[#D97724]/35 px-3.5 py-2.5 flex items-start gap-2.5">
                    <Tag className="w-4 h-4 text-[#D97724] shrink-0 mt-0.5" />
                    <p className="text-xs text-[#E2E8F0] leading-relaxed">
                      {copy.promoHint}
                    </p>
                  </div>
                </div>

                <div className="p-6 space-y-5">
                  {/* Features */}
                  <ul className="space-y-2.5">
                    {copy.features.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-sm text-[#E2E8F0]">
                        <CheckCircle2 className="w-4 h-4 text-[#2DD4BF] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

                  {/* Prominent Server / Checkout Error Alert */}
                  {(checkoutError || (!stripeConfigured && !checkoutError) || subscriptionError) && (
                    <div
                      role="alert"
                      className="rounded-2xl bg-red-500/15 border-2 border-red-500/60 px-4 py-3.5 text-sm font-bold text-red-100 flex items-start gap-3 shadow-lg"
                    >
                      <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                      <span className="leading-snug">
                        {checkoutError || subscriptionError || copy.notConfiguredNotice}
                      </span>
                    </div>
                  )}

                  {/* Primary Pay Button */}
                  <div className="space-y-3 pt-1">
                    <button
                      type="button"
                      onClick={handleStartCheckout}
                      disabled={isStartingCheckout}
                      className="w-full py-3.5 px-5 rounded-2xl bg-[#D97724] hover:bg-[#C2651A] text-white font-black text-base shadow-lg shadow-[#D97724]/25 flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-60"
                    >
                      {isStartingCheckout ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>{copy.payLoading}</span>
                        </>
                      ) : (
                        <>
                          <CreditCard className="w-5 h-5" />
                          <span>{copy.payBtn}</span>
                        </>
                      )}
                    </button>

                    {/* Direct link + status check when opened in a new tab or popup blocked inside preview iframe */}
                    {manualStripeUrl && (
                      <div className="rounded-2xl bg-[#0F766E]/20 border border-[#2DD4BF]/45 p-4 text-center space-y-3">
                        <p className="text-xs sm:text-sm font-semibold text-[#E2E8F0]">
                          {redirectMode === "blocked" ? copy.iframeBlockedHint : copy.iframePopupHint}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                          <a
                            href={manualStripeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] text-white text-xs font-extrabold transition-colors"
                          >
                            <ExternalLink className="w-4 h-4" />
                            <span>{copy.continueStripeBtn}</span>
                          </a>
                          <button
                            type="button"
                            onClick={handleManualRetryStatus}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#141B23] hover:bg-[#2C3847] border border-[#2C3847] text-xs font-bold text-[#E2E8F0] transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-[#2DD4BF]" />
                            <span>{copy.checkAgainBtn}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Exact required auto-renewal note & English-only Terms link */}
                    <div className="space-y-1.5 text-center pt-1">
                      <p className="text-xs font-semibold text-[#CBD5E1]">
                        {copy.renewalNote}
                      </p>
                      <p className="text-xs text-[#94A3B8]">
                        {copy.termsPrefix}
                        <button
                          type="button"
                          onClick={onOpenEnglishTerms}
                          className="text-[#2DD4BF] hover:text-[#5EEAD4] underline font-bold cursor-pointer"
                        >
                          {copy.termsLink}
                        </button>
                      </p>
                    </div>
                  </div>

                  {/* Secondary Actions: Refresh status + Sign out */}
                  <div className="pt-3 border-t border-[#2C3847] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[#94A3B8]">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#2DD4BF]" />
                      <span>{copy.testModeNotice}</span>
                    </span>

                    <button
                      type="button"
                      onClick={handleSignOut}
                      disabled={isSigningOut}
                      className="inline-flex items-center gap-1.5 font-bold text-[#F87171] hover:text-red-300 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{copy.signOutBtn}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
