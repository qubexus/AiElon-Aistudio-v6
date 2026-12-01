import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { loadStripe, Stripe as StripeJs, Appearance } from "@stripe/stripe-js";
import { Elements, PaymentElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CreditCard,
  Loader2,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  Tag,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useApp } from "../context/AppContext";
import { useSubscription } from "../context/SubscriptionContext";
import { useHaptics } from "../hooks/useHaptics";
import {
  fetchStripePaymentConfig,
  validatePromoCode,
  createEmbeddedSubscription,
} from "../services/paymentService";
import { AskElonShieldLogo } from "./AskElonShieldLogo";
import { Locale } from "../types";

interface SubscriptionGateScreenProps {
  onOpenEnglishTerms: () => void;
}

const POLL_INTERVAL_MS = 2000;
const POLL_MAX_DURATION_MS = 30000;

const PLUS_JAKARTA_FONT_CSS =
  "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap";

const LOCALE_OPTIONS: { code: Locale; label: string; short: string }[] = [
  { code: "en", label: "English (UK)", short: "UK" },
  { code: "pl", label: "Polski", short: "PL" },
  { code: "ro", label: "Română", short: "RO" },
];

function clearPaymentQueryParams(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("platnosc");
    url.searchParams.delete("session_id");
    url.searchParams.delete("payment_intent");
    url.searchParams.delete("payment_intent_client_secret");
    url.searchParams.delete("redirect_status");
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
  } catch {
    // Ignore history API errors
  }
}

function buildStripeAppearance(themeMode: "dark" | "light"): Appearance {
  const isDark = themeMode === "dark";

  if (isDark) {
    return {
      theme: "night",
      variables: {
        colorPrimary: "#2DD4BF",
        colorBackground: "#141B23",
        colorText: "#F1F5F9",
        colorTextSecondary: "#94A3B8",
        colorTextPlaceholder: "#94A3B8",
        colorDanger: "#F87171",
        colorIcon: "#94A3B8",
        colorIconTabSelected: "#2DD4BF",
        fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
        fontSizeBase: "14px",
        spacingUnit: "4px",
        borderRadius: "12px",
      },
      rules: {
        ".Input": {
          backgroundColor: "#141B23",
          border: "1px solid #2C3847",
          boxShadow: "none",
          color: "#F1F5F9",
          paddingTop: "11px",
          paddingBottom: "11px",
        },
        ".Input:hover": {
          borderColor: "#3B4B5E",
        },
        ".Input:focus": {
          borderColor: "#2DD4BF",
          boxShadow: "0 0 0 1px #2DD4BF",
        },
        ".Input--invalid": {
          borderColor: "#F87171",
          boxShadow: "none",
        },
        ".Label": {
          color: "#CBD5E1",
          fontSize: "12px",
          fontWeight: "600",
          marginBottom: "6px",
        },
        ".Tab": {
          backgroundColor: "#141B23",
          border: "1px solid #2C3847",
          boxShadow: "none",
          color: "#94A3B8",
        },
        ".Tab:hover": {
          backgroundColor: "#1E2732",
          color: "#F1F5F9",
        },
        ".Tab--selected": {
          backgroundColor: "#1E2732",
          borderColor: "#2DD4BF",
          boxShadow: "none",
          color: "#F1F5F9",
        },
        ".Error": {
          color: "#FCA5A5",
          fontSize: "12px",
        },
      },
    };
  }

  return {
    theme: "stripe",
    variables: {
      colorPrimary: "#0F766E",
      colorBackground: "#F8FAFC",
      colorText: "#1E293B",
      colorTextSecondary: "#64748B",
      colorTextPlaceholder: "#94A3B8",
      colorDanger: "#DC2626",
      colorIcon: "#64748B",
      colorIconTabSelected: "#0F766E",
      fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
      fontSizeBase: "14px",
      spacingUnit: "4px",
      borderRadius: "12px",
    },
    rules: {
      ".Input": {
        backgroundColor: "#F8FAFC",
        border: "1px solid #E2E8F0",
        boxShadow: "none",
        color: "#1E293B",
        paddingTop: "11px",
        paddingBottom: "11px",
      },
      ".Input:hover": {
        borderColor: "#CBD5E1",
      },
      ".Input:focus": {
        borderColor: "#0F766E",
        boxShadow: "0 0 0 1px #0F766E",
      },
      ".Input--invalid": {
        borderColor: "#DC2626",
        boxShadow: "none",
      },
      ".Label": {
        color: "#475569",
        fontSize: "12px",
        fontWeight: "600",
        marginBottom: "6px",
      },
      ".Tab": {
        backgroundColor: "#F8FAFC",
        border: "1px solid #E2E8F0",
        boxShadow: "none",
        color: "#64748B",
      },
      ".Tab:hover": {
        backgroundColor: "#FFFFFF",
        color: "#0F172A",
      },
      ".Tab--selected": {
        backgroundColor: "#FFFFFF",
        borderColor: "#0F766E",
        boxShadow: "none",
        color: "#0F172A",
      },
      ".Error": {
        color: "#B91C1C",
        fontSize: "12px",
      },
    },
  };
}

function formatGbpAmount(amount: number, locale: Locale): string {
  const fixed = amount.toFixed(2);
  if (locale === "pl" || locale === "ro") {
    return `${fixed.replace(".", ",")} GBP`;
  }
  return `${fixed} GBP`;
}

interface EmbeddedPaymentFormProps {
  appearance: Appearance;
  returnBaseUrl: string;
  payLabel: string;
  processingLabel: string;
  amountLabel: string;
  disabledExternal: boolean;
  onPaymentConfirmed: (paymentIntentId?: string) => void;
  onPaymentError: (message: string | null) => void;
}

const EmbeddedPaymentForm: React.FC<EmbeddedPaymentFormProps> = ({
  appearance,
  returnBaseUrl,
  payLabel,
  processingLabel,
  amountLabel,
  disabledExternal,
  onPaymentConfirmed,
  onPaymentError,
}) => {
  const stripe = useStripe();
  const elements = useElements();
  const [elementReady, setElementReady] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);

  // Dynamically update Stripe Payment Element theme whenever light/dark mode switches
  useEffect(() => {
    if (elements) {
      elements.update({ appearance });
    }
  }, [elements, appearance]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements || isConfirming || disabledExternal) {
      return;
    }

    onPaymentError(null);
    setIsConfirming(true);

    try {
      const originFallback =
        typeof window !== "undefined" ? window.location.origin.replace(/\/+$/, "") : "";
      const safeBase = (returnBaseUrl || originFallback).replace(/\/+$/, "");

      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: `${safeBase}/?platnosc=ok`,
        },
        redirect: "if_required",
      });

      if (error) {
        onPaymentError(error.message || "Payment failed. Please check your details and try again.");
        setIsConfirming(false);
        return;
      }

      if (
        paymentIntent &&
        (paymentIntent.status === "succeeded" ||
          paymentIntent.status === "processing" ||
          paymentIntent.status === "requires_capture")
      ) {
        onPaymentConfirmed(paymentIntent.id);
        return;
      }

      onPaymentConfirmed(paymentIntent?.id);
    } catch (err: any) {
      onPaymentError(err?.message || "Unexpected error while confirming payment.");
      setIsConfirming(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="min-h-[168px]">
        <PaymentElement
          onReady={() => setElementReady(true)}
          options={{
            layout: "tabs",
          }}
        />
      </div>

      <button
        type="submit"
        disabled={!stripe || !elements || !elementReady || isConfirming || disabledExternal}
        className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] disabled:opacity-60 text-white dark:text-[#141B23] text-sm font-extrabold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
      >
        {isConfirming ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{processingLabel}</span>
          </>
        ) : (
          <>
            <CreditCard className="w-4 h-4 shrink-0" />
            <span>
              {payLabel} · {amountLabel}
            </span>
          </>
        )}
      </button>
    </form>
  );
};

export const SubscriptionGateScreen: React.FC<SubscriptionGateScreenProps> = ({
  onOpenEnglishTerms,
}) => {
  const { firebaseUser, signOutGoogle } = useAuth();
  const { locale, setLocale, themeMode, toggleThemeMode, logoutAndClearDevice } = useApp();
  const {
    subscriptionActive,
    subscriptionError,
    refreshSubscriptionStatus,
  } = useSubscription();
  const haptics = useHaptics();
  const prefersReducedMotion = useReducedMotion();

  const activeLocale: Locale = locale === "pl" || locale === "ro" ? locale : "en";

  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Payment verification / 3DS return polling state
  const [paymentReturnState, setPaymentReturnState] = useState<
    "idle" | "checking" | "timed_out" | "cancelled"
  >(() => {
    if (typeof window === "undefined") return "idle";
    const params = new URLSearchParams(window.location.search);
    const p = params.get("platnosc");
    const redirectStatus = params.get("redirect_status");
    if (p === "ok" || redirectStatus === "succeeded" || redirectStatus === "processing") {
      return "checking";
    }
    if (p === "anulowano" || redirectStatus === "failed") {
      return "cancelled";
    }
    return "idle";
  });

  const paymentIntentIdRef = useRef<string | undefined>(
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("payment_intent") || undefined
      : undefined
  );
  const sessionIdRef = useRef<string | undefined>(
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("session_id") || undefined
      : undefined
  );

  const [pollElapsedSec, setPollElapsedSec] = useState(0);

  // Stripe Payment Element state
  const [stripePromise, setStripePromise] = useState<Promise<StripeJs | null> | null>(null);
  const [appUrl, setAppUrl] = useState<string>("");
  const [configError, setConfigError] = useState<string | null>(null);
  const [isLoadingStripe, setIsLoadingStripe] = useState<boolean>(true);

  // Subscription clientSecret & amount state
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [amountDue, setAmountDue] = useState<number>(9.99);
  const [isLoadingIntent, setIsLoadingIntent] = useState<boolean>(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Promo code state (plain app text input — zero card inputs!)
  const [promoInput, setPromoInput] = useState<string>("");
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const [appliedPromoAmount, setAppliedPromoAmount] = useState<number | null>(null);
  const [isCheckingPromo, setIsCheckingPromo] = useState<boolean>(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  const intentRequestCounterRef = useRef<number>(0);

  // Build Stripe Appearance dynamically from exact Ask Elon theme tokens
  const stripeAppearance = useMemo(() => buildStripeAppearance(themeMode), [themeMode]);

  // Clean cancelled query param from URL once captured
  useEffect(() => {
    if (paymentReturnState === "cancelled") {
      clearPaymentQueryParams();
    }
  }, [paymentReturnState]);

  // Poll GET /api/payments/status every 2s (max 30s) after confirmation or 3DS redirect return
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
        sessionId: sessionIdRef.current,
        paymentIntentId: paymentIntentIdRef.current,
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

  // Initialize subscription PaymentIntent (called on mount and whenever promo code is applied/cleared)
  const initializeSubscriptionIntent = useCallback(
    async (promoCode?: string | null) => {
      const reqId = ++intentRequestCounterRef.current;
      setIsLoadingIntent(true);
      setPaymentError(null);

      try {
        const res = await createEmbeddedSubscription(promoCode || undefined);
        if (reqId !== intentRequestCounterRef.current) return;

        if (res.alreadyActive) {
          await refreshSubscriptionStatus({ reconcile: true });
          return;
        }

        setClientSecret(res.clientSecret || null);
        setAmountDue(typeof res.amountDue === "number" ? res.amountDue : 9.99);
      } catch (err: any) {
        if (reqId !== intentRequestCounterRef.current) return;
        setPaymentError(err?.message || "Could not prepare Stripe payment form.");
      } finally {
        if (reqId === intentRequestCounterRef.current) {
          setIsLoadingIntent(false);
        }
      }
    },
    [refreshSubscriptionStatus]
  );

  // KROK 1 + 3: Load Stripe publishable key from GET /api/payments/config and initialize Payment Element
  useEffect(() => {
    if (paymentReturnState === "checking") return;
    let cancelled = false;

    const bootStripe = async () => {
      setIsLoadingStripe(true);
      setConfigError(null);
      try {
        const cfg = await fetchStripePaymentConfig();
        if (cancelled) return;
        setAppUrl(cfg.appUrl);
        setStripePromise(loadStripe(cfg.publishableKey));
        await initializeSubscriptionIntent(null);
      } catch (err: any) {
        if (cancelled) return;
        setConfigError(
          err?.message ||
            (activeLocale === "pl"
              ? "Płatności są chwilowo niedostępne. Spróbuj ponownie później."
              : activeLocale === "ro"
              ? "Plățile sunt temporar indisponibile. Încearcă din nou mai târziu."
              : "Payments are temporarily unavailable. Please try again later.")
        );
      } finally {
        if (!cancelled) {
          setIsLoadingStripe(false);
        }
      }
    };

    void bootStripe();

    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, initializeSubscriptionIntent, paymentReturnState]);

  const handleApplyPromo = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = promoInput.trim();
    if (!cleaned) {
      setPromoError(
        activeLocale === "pl"
          ? "Wpisz kod promocyjny."
          : activeLocale === "ro"
          ? "Introdu un cod promoțional."
          : "Enter a promo code."
      );
      return;
    }

    haptics.select();
    setPromoError(null);
    setPaymentError(null);
    setIsCheckingPromo(true);

    try {
      const result = await validatePromoCode(cleaned);
      if (!result.valid || !result.code) {
        setPromoError(
          result.error ||
            (activeLocale === "pl"
              ? "Kod promocyjny jest nieprawidłowy lub wygasł."
              : activeLocale === "ro"
              ? "Codul promoțional este invalid sau a expirat."
              : "Promo code is invalid or expired.")
        );
        return;
      }

      setAppliedPromoCode(result.code);
      setAppliedPromoAmount(
        typeof result.firstAmount === "number" ? result.firstAmount : 4.99
      );
      setPromoInput(result.code);
      await initializeSubscriptionIntent(result.code);
    } catch (err: any) {
      setPromoError(err?.message || "Could not verify promo code.");
    } finally {
      setIsCheckingPromo(false);
    }
  };

  const handleRemovePromo = async () => {
    haptics.select();
    setAppliedPromoCode(null);
    setAppliedPromoAmount(null);
    setPromoInput("");
    setPromoError(null);
    setPaymentError(null);
    await initializeSubscriptionIntent(null);
  };

  const handlePaymentConfirmed = (paymentIntentId?: string) => {
    haptics.success();
    if (paymentIntentId) {
      paymentIntentIdRef.current = paymentIntentId;
    }
    setPollElapsedSec(0);
    setPaymentReturnState("checking");
  };

  const handleManualRetryStatus = () => {
    setPollElapsedSec(0);
    setPaymentReturnState("checking");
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

  const elementsOptions = useMemo(() => {
    if (!clientSecret) return undefined;
    return {
      clientSecret,
      appearance: stripeAppearance,
      fonts: [{ cssSrc: PLUS_JAKARTA_FONT_CSS }],
    };
  }, [clientSecret, stripeAppearance]);

  const formattedDueNow = formatGbpAmount(amountDue, activeLocale);

  const copy = {
    en: {
      eyebrow: "Ask Elon PRO · UK Employment Rights Workspace",
      heroTitle: "Activate Ask Elon PRO to unlock your full UK workplace toolkit.",
      heroSubtitle:
        "Complete your subscription securely inside Ask Elon — no redirects, instant access to AI guidance and formal English HR letters.",
      highlights: [
        {
          title: "01. Unlimited UK employment law chat",
          desc: "Ask Elon in English, Polish, or Romanian with exact ACAS, ERA 1996, and WTR 1998 references.",
        },
        {
          title: "02. Ready-to-send formal English HR letters",
          desc: "Generate Formal Grievances, unpaid wage claims, SSP1 notices, SAR requests, and settlement offers.",
        },
        {
          title: "03. Payslip audits & full cancel control",
          desc: "Audit workplace documents anytime and cancel or manage your plan in one click from Settings.",
        },
      ],
      signedInAs: "Signed in as",
      cardTitle: "Choose a plan",
      planName: "Ask Elon PRO",
      pricePerMonth: "9.99 GBP / month",
      launchNote:
        "Launch offer: 5 GBP off your first month for the first 50 customers (code START50)",
      dueTodayLabel: "Due today",
      promoLabel: "Promo code",
      promoPlaceholder: "e.g. START50",
      applyBtn: "Apply",
      removePromoAria: "Remove promo code",
      promoApplied: (amt: string) => `First month ${amt}`,
      payBtn: "Pay",
      payLoading: "Processing payment…",
      loadingForm: "Preparing secure Stripe payment form…",
      renewalNote: "Renews automatically every month until you cancel",
      termsPrefix: "By subscribing you agree to the ",
      termsLink: "Terms & Conditions (English version applies)",
      signOutBtn: "Sign out",
      securityFooter: "Secured by Stripe Payment Element · Card data never touches Ask Elon",
      checkingTitle: "Checking payment…",
      checkingDesc:
        "Confirming your Ask Elon PRO subscription with Stripe. You will enter the app automatically in a moment.",
      timedOutTitle: "Payment confirmation is taking longer than expected",
      timedOutDesc:
        "If your card was charged, tap Check again below. Otherwise you can return to the payment form.",
      checkAgainBtn: "Check again",
      backToPlanBtn: "Back to plan",
      cancelledBanner:
        "Payment was not completed. Your card was not charged — you can try again below.",
      retryInitBtn: "Retry loading form",
    },
    pl: {
      eyebrow: "Ask Elon PRO · Asystent Prawa Pracy w UK",
      heroTitle: "Aktywuj Ask Elon PRO i odblokuj pełne wsparcie prawa pracy w UK.",
      heroSubtitle:
        "Opłać subskrypcję bezpiecznie bezpośrednio w aplikacji — bez przekierowań, z natychmiastowym dostępem do czatu AI i gotowych pism do HR.",
      highlights: [
        {
          title: "01. Nielimitowany czat prawa pracy UK",
          desc: "Rozmawiaj po polsku, angielsku lub rumuńsku z konkretnymi paragrafami ACAS, ERA 1996 i WTR 1998.",
        },
        {
          title: "02. Gotowe oficjalne pisma po angielsku",
          desc: "Generuj Formal Grievance, wezwania o zaległe wynagrodzenie, wnioski SSP1, SAR i propozycje ugody.",
        },
        {
          title: "03. Audyt payslipów i pełna kontrola planu",
          desc: "Analizuj dokumenty z pracy i anuluj lub zarządzaj subskrypcją jednym kliknięciem w Ustawieniach.",
        },
      ],
      signedInAs: "Zalogowano jako",
      cardTitle: "Wybierz plan",
      planName: "Ask Elon PRO",
      pricePerMonth: "9,99 GBP / miesiąc",
      launchNote:
        "Oferta startowa: 5 GBP zniżki na pierwszy miesiąc dla pierwszych 50 klientów (kod START50)",
      dueTodayLabel: "Do zapłaty dziś",
      promoLabel: "Kod promocyjny",
      promoPlaceholder: "np. START50",
      applyBtn: "Zastosuj",
      removePromoAria: "Usuń kod promocyjny",
      promoApplied: (amt: string) => `Pierwszy miesiąc ${amt}`,
      payBtn: "Zapłać",
      payLoading: "Przetwarzamy płatność…",
      loadingForm: "Ładowanie bezpiecznego formularza Stripe…",
      renewalNote: "Odnawia się automatycznie co miesiąc do momentu anulowania",
      termsPrefix: "Kontynuując, akceptujesz ",
      termsLink: "Regulamin (obowiązuje wyłącznie wersja angielska)",
      signOutBtn: "Wyloguj",
      securityFooter: "Płatność przez Stripe Payment Element · Dane karty trafiają wyłącznie do Stripe",
      checkingTitle: "Sprawdzamy płatność…",
      checkingDesc:
        "Potwierdzamy Twoją subskrypcję Ask Elon PRO w Stripe. Za chwilę automatycznie wejdziesz do aplikacji.",
      timedOutTitle: "Potwierdzenie płatności trwa dłużej niż zwykle",
      timedOutDesc:
        "Jeśli płatność przeszła pomyślnie, kliknij Sprawdź ponownie. W przeciwnym razie wróć do formularza.",
      checkAgainBtn: "Sprawdź ponownie",
      backToPlanBtn: "Wróć do planu",
      cancelledBanner:
        "Płatność nie została dokończona. Karta nie została obciążona — możesz spróbować ponownie poniżej.",
      retryInitBtn: "Spróbuj ponownie",
    },
    ro: {
      eyebrow: "Ask Elon PRO · Asistent Dreptul Muncii UK",
      heroTitle: "Activează Ask Elon PRO pentru acces complet la drepturile tale în UK.",
      heroSubtitle:
        "Finalizează abonamentul în siguranță direct în aplicație — fără redirecționări, cu acces instant la chat AI și scrisori oficiale HR.",
      highlights: [
        {
          title: "01. Chat AI nelimitat pentru munca în UK",
          desc: "Primești ghidare în română, engleză sau polonă cu referințe exacte ACAS, ERA 1996 și WTR 1998.",
        },
        {
          title: "02. Scrisori oficiale în engleză către HR",
          desc: "Redactează Formal Grievance, cereri salariale, formulare SSP1, solicitări SAR și oferte de acord.",
        },
        {
          title: "03. Audit payslip și control total al abonamentului",
          desc: "Analizează documentele de muncă și anulează sau gestionează abonamentul oricând din Setări.",
        },
      ],
      signedInAs: "Conectat ca",
      cardTitle: "Alege planul",
      planName: "Ask Elon PRO",
      pricePerMonth: "9,99 GBP / lună",
      launchNote:
        "Ofertă de lansare: 5 GBP reducere la prima lună pentru primii 50 de clienți (cod START50)",
      dueTodayLabel: "De plată azi",
      promoLabel: "Cod promoțional",
      promoPlaceholder: "ex. START50",
      applyBtn: "Aplică",
      removePromoAria: "Elimină codul promoțional",
      promoApplied: (amt: string) => `Prima lună ${amt}`,
      payBtn: "Plătește",
      payLoading: "Procesăm plata…",
      loadingForm: "Se încarcă formularul securizat Stripe…",
      renewalNote: "Se reînnoiește automat în fiecare lună până la anulare",
      termsPrefix: "Prin abonare accepți ",
      termsLink: "Termenii și condițiile (se aplică doar versiunea în engleză)",
      signOutBtn: "Deconectare",
      securityFooter: "Securizat prin Stripe Payment Element · Datele cardului merg exclusiv la Stripe",
      checkingTitle: "Verificăm plata…",
      checkingDesc:
        "Confirmăm abonamentul tău Ask Elon PRO cu Stripe. Vei intra automat în aplicație în câteva secunde.",
      timedOutTitle: "Confirmarea plății durează mai mult decât de obicei",
      timedOutDesc:
        "Dacă plata a fost finalizată, apasă Verifică din nou. Altfel poți reveni la formularul de plată.",
      checkAgainBtn: "Verifică din nou",
      backToPlanBtn: "Înapoi la plan",
      cancelledBanner:
        "Plata nu a fost finalizată. Cardul nu a fost taxat — poți încerca din nou mai jos.",
      retryInitBtn: "Reîncarcă formularul",
    },
  }[activeLocale];

  const activeError = configError || paymentError || subscriptionError;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#141B23] text-[#1E293B] dark:text-[#F1F5F9] flex flex-col font-sans selection:bg-[#0F766E] selection:text-white transition-colors duration-200">
      {/* Minimal Top Bar — identical to AuthPage.tsx + Sign out */}
      <header className="w-full border-b border-[#E2E8F0] dark:border-[#2C3847] bg-white/90 dark:bg-[#141B23]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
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
                const active = activeLocale === opt.code;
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

            {/* Sign out */}
            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="h-9 px-3 rounded-lg bg-[#F1F5F9] dark:bg-[#1E2732] hover:bg-[#E2E8F0] dark:hover:bg-[#263241] border border-[#E2E8F0] dark:border-[#2C3847] text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer disabled:opacity-60"
            >
              <LogOut className="w-3.5 h-3.5 text-red-600 dark:text-[#F87171]" />
              <span className="hidden sm:inline">{copy.signOutBtn}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content — exact AuthPage.tsx 12-col editorial grid */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex items-center">
        {paymentReturnState === "checking" ? (
          <div className="w-full max-w-md mx-auto rounded-2xl bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] p-6 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0F766E]/10 dark:bg-[#2DD4BF]/15 border border-[#0F766E]/25 dark:border-[#2DD4BF]/35 flex items-center justify-center">
              <Loader2 className="w-7 h-7 text-[#0F766E] dark:text-[#2DD4BF] animate-spin" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl font-extrabold text-[#0F172A] dark:text-[#F8FAFC] tracking-tight">
                {copy.checkingTitle}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                {copy.checkingDesc}
              </p>
            </div>

            <div className="space-y-2">
              <div className="w-full h-2 rounded-full bg-[#F1F5F9] dark:bg-[#141B23] overflow-hidden border border-[#E2E8F0] dark:border-[#2C3847]">
                <div
                  className="h-full bg-[#0F766E] dark:bg-[#2DD4BF] transition-all duration-500"
                  style={{
                    width: `${Math.min(100, Math.max(12, Math.round((pollElapsedSec / 30) * 100)))}%`,
                  }}
                />
              </div>
              <p className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                {pollElapsedSec}s / 30s
              </p>
            </div>
          </div>
        ) : paymentReturnState === "timed_out" ? (
          <div className="w-full max-w-md mx-auto rounded-2xl bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] p-6 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-amber-600 dark:text-amber-400" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl font-extrabold text-[#0F172A] dark:text-[#F8FAFC]">
                {copy.timedOutTitle}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                {copy.timedOutDesc}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleManualRetryStatus}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] text-white dark:text-[#141B23] text-sm font-extrabold transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{copy.checkAgainBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentReturnState("idle")}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] hover:bg-[#E2E8F0] dark:hover:bg-[#263241] border border-[#E2E8F0] dark:border-[#2C3847] text-sm font-bold text-[#1E293B] dark:text-[#E2E8F0] transition-colors cursor-pointer"
              >
                <span>{copy.backToPlanBtn}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Column: Editorial Brand & Plan Context (mirrors AuthPage.tsx) */}
            <motion.section
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 space-y-6 order-2 lg:order-1 lg:pt-4"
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
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] tracking-wide">
                    {copy.eyebrow}
                  </p>
                  <p className="text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] truncate mt-1">
                    {copy.signedInAs}: {firebaseUser?.email || firebaseUser?.displayName || "Account"}
                  </p>
                </div>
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

            {/* Right Column: Embedded Stripe Payment Element Card (mirrors AuthPage.tsx card) */}
            <motion.section
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 w-full max-w-md mx-auto lg:ml-auto lg:mr-0 order-1 lg:order-2"
            >
              <div className="rounded-2xl bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] p-6 sm:p-8 space-y-5">
                {/* Plan Header & Live Amount */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#0F766E] dark:text-[#2DD4BF]">
                        {copy.planName}
                      </p>
                      <h2 className="text-xl font-extrabold text-[#0F172A] dark:text-[#F8FAFC] tracking-tight mt-0.5">
                        {copy.cardTitle}
                      </h2>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                        {copy.dueTodayLabel}
                      </p>
                      <p className="text-lg font-extrabold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                        {formattedDueNow}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] px-3.5 py-2.5 space-y-1">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                      {copy.pricePerMonth}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-snug">
                      {copy.launchNote}
                    </p>
                  </div>
                </div>

                {/* Cancelled Notice */}
                {paymentReturnState === "cancelled" && (
                  <div
                    role="alert"
                    className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-3 flex items-start gap-2.5 text-xs font-medium text-amber-800 dark:text-amber-200"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>{copy.cancelledBanner}</span>
                  </div>
                )}

                {/* Promo Code Input (standard app text input — never a card field) */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="promo-code-input"
                    className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]"
                  >
                    {copy.promoLabel}
                  </label>
                  <form onSubmit={handleApplyPromo} className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Tag className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="promo-code-input"
                        type="text"
                        autoComplete="off"
                        maxLength={64}
                        value={promoInput}
                        disabled={isCheckingPromo || isLoadingIntent || Boolean(configError)}
                        onChange={(e) => {
                          setPromoInput(e.target.value.toUpperCase());
                          if (promoError) setPromoError(null);
                        }}
                        placeholder={copy.promoPlaceholder}
                        className="w-full min-h-[44px] rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF] pl-9 pr-3 py-2.5 text-sm text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none transition-colors disabled:opacity-60"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={
                        isCheckingPromo ||
                        isLoadingIntent ||
                        !promoInput.trim() ||
                        Boolean(configError)
                      }
                      className="min-h-[44px] px-4 rounded-xl bg-[#F1F5F9] dark:bg-[#141B23] hover:bg-[#E2E8F0] dark:hover:bg-[#263241] border border-[#E2E8F0] dark:border-[#2C3847] text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] transition-colors shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                    >
                      {isCheckingPromo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <span>{copy.applyBtn}</span>
                      )}
                    </button>
                  </form>

                  {appliedPromoCode && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-[#0F766E]/10 dark:bg-[#2DD4BF]/15 border border-[#0F766E]/30 dark:border-[#2DD4BF]/35 px-3 py-2 text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                      <span className="inline-flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {appliedPromoCode}:{" "}
                          {copy.promoApplied(
                            formatGbpAmount(appliedPromoAmount ?? amountDue, activeLocale)
                          )}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={handleRemovePromo}
                        disabled={isLoadingIntent}
                        aria-label={copy.removePromoAria}
                        className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {promoError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-red-700 dark:text-[#FCA5A5] flex items-center gap-1.5 pt-0.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-600 dark:text-[#F87171]" />
                      <span>{promoError}</span>
                    </p>
                  )}
                </div>

                {/* Prominent Error Alert */}
                {activeError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-500/10 border border-red-500/40 px-3.5 py-3 flex items-start gap-2.5 text-xs sm:text-sm font-semibold text-red-700 dark:text-[#FCA5A5]"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-[#F87171]" />
                    <div className="space-y-2 flex-1">
                      <p className="leading-snug">{activeError}</p>
                      {!configError && !clientSecret && (
                        <button
                          type="button"
                          onClick={() => void initializeSubscriptionIntent(appliedPromoCode)}
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>{copy.retryInitBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Embedded Stripe Payment Element (iframe only — zero custom card inputs) */}
                <div className="pt-1">
                  {isLoadingStripe || (isLoadingIntent && !clientSecret) ? (
                    <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] px-4 py-8 flex flex-col items-center justify-center gap-2.5 text-center">
                      <Loader2 className="w-5 h-5 text-[#0F766E] dark:text-[#2DD4BF] animate-spin" />
                      <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                        {copy.loadingForm}
                      </p>
                    </div>
                  ) : stripePromise && clientSecret && elementsOptions ? (
                    <div className={isLoadingIntent ? "opacity-60 pointer-events-none transition-opacity" : ""}>
                      <Elements
                        key={clientSecret}
                        stripe={stripePromise}
                        options={elementsOptions}
                      >
                        <EmbeddedPaymentForm
                          appearance={stripeAppearance}
                          returnBaseUrl={appUrl}
                          payLabel={copy.payBtn}
                          processingLabel={copy.payLoading}
                          amountLabel={formattedDueNow}
                          disabledExternal={isLoadingIntent || isCheckingPromo}
                          onPaymentConfirmed={handlePaymentConfirmed}
                          onPaymentError={setPaymentError}
                        />
                      </Elements>
                    </div>
                  ) : null}
                </div>

                {/* Required Auto-Renewal Note & English-Only Terms Link */}
                <div className="space-y-1.5 text-center">
                  <p className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {copy.renewalNote}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {copy.termsPrefix}
                    <button
                      type="button"
                      onClick={onOpenEnglishTerms}
                      className="font-bold text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                    >
                      {copy.termsLink}
                    </button>
                  </p>
                </div>

                {/* Quiet Security Footer + Sign Out */}
                <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#2C3847] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                    <span>{copy.securityFooter}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={isSigningOut}
                    className="inline-flex items-center gap-1 font-bold text-red-600 dark:text-[#F87171] hover:underline cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>{copy.signOutBtn}</span>
                  </button>
                </div>
              </div>
            </motion.section>
          </div>
        )}
      </main>
    </div>
  );
};
