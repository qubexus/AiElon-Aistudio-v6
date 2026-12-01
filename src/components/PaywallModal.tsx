import React, { useState } from "react";
import { useApp } from "../context/AppContext";
import { useSubscription } from "../context/SubscriptionContext";
import {
  createBillingPortalSession,
  navigateToStripeUrl,
} from "../services/paymentService";
import {
  X,
  ShieldCheck,
  Check,
  Lock,
  ExternalLink,
  AlertTriangle,
  Loader2,
  Tag,
  RefreshCw,
} from "lucide-react";

export const PaywallModal: React.FC = () => {
  const {
    isPaywallModalOpen,
    setIsPaywallModalOpen,
    setIsTermsPrivacyModalOpen,
    locale,
    t,
  } = useApp();
  const { subscriptionActive, paidUntil, hasBillingPortal, refreshSubscriptionStatus } =
    useSubscription();

  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

  if (!isPaywallModalOpen) return null;

  const formattedPaidUntil = (() => {
    if (!paidUntil) return "—";
    try {
      const d = new Date(paidUntil);
      if (Number.isNaN(d.getTime())) return paidUntil;
      return d.toLocaleDateString(
        locale === "pl" ? "pl-PL" : locale === "ro" ? "ro-RO" : "en-GB",
        { day: "2-digit", month: "long", year: "numeric" }
      );
    } catch {
      return paidUntil;
    }
  })();

  const copy = {
    title: "Ask Elon PRO",
    priceAndPromo:
      locale === "pl"
        ? "9,99 GBP / miesiąc. Oferta startowa: pierwszy miesiąc 4,99 GBP dla pierwszych 50 klientów (kod ASKELON50)"
        : locale === "ro"
        ? "9,99 GBP / lună. Ofertă de lansare: prima lună 4,99 GBP pentru primii 50 de clienți (cod ASKELON50)"
        : "9.99 GBP / month. Launch offer: first month 4.99 GBP for the first 50 customers (code ASKELON50)",
    promoHint:
      locale === "pl"
        ? "Płatność odbywa się bezpiecznie wewnątrz aplikacji przez Stripe Payment Element."
        : locale === "ro"
        ? "Plata are loc în siguranță direct în aplicație prin Stripe Payment Element."
        : "Payments are processed securely in-app via Stripe Payment Element.",
    renewalNote:
      locale === "pl"
        ? "Odnawia się automatycznie co miesiąc do momentu anulowania"
        : locale === "ro"
        ? "Se reînnoiește automat în fiecare lună până la anulare"
        : "Renews automatically every month until you cancel",
    statusHeading:
      locale === "pl"
        ? "Status subskrypcji"
        : locale === "ro"
        ? "Status abonament"
        : "Subscription Status",
    statusActive:
      locale === "pl"
        ? `Ask Elon PRO aktywne · ważne do: ${formattedPaidUntil}`
        : locale === "ro"
        ? `Ask Elon PRO activ · valabil până la: ${formattedPaidUntil}`
        : `Ask Elon PRO active · valid until: ${formattedPaidUntil}`,
    statusInactive:
      locale === "pl"
        ? "Wymagana aktywna subskrypcja (£9,99/mies.)"
        : locale === "ro"
        ? "Abonament activ necesar (£9,99/lună)"
        : "Active subscription required (£9.99/mo)",
    badgeActive: locale === "pl" ? "AKTYWNA" : locale === "ro" ? "ACTIV" : "ACTIVE",
    badgeRequired: locale === "pl" ? "WYMAGANA" : locale === "ro" ? "NECESAR" : "REQUIRED",
    refreshBtn:
      locale === "pl"
        ? "Sprawdź status subskrypcji"
        : locale === "ro"
        ? "Verifică statusul abonamentului"
        : "Refresh subscription status",
    manageBtn:
      locale === "pl"
        ? "Zarządzaj subskrypcją"
        : locale === "ro"
        ? "Gestionează abonamentul"
        : "Manage subscription",
    openStripeBtn:
      locale === "pl"
        ? "Otwórz portal Stripe"
        : locale === "ro"
        ? "Deschide portalul Stripe"
        : "Open Stripe Portal",
    termsLink:
      locale === "pl"
        ? "Regulamin (obowiązuje wyłącznie wersja angielska)"
        : locale === "ro"
        ? "Termeni și condiții (se aplică doar versiunea în engleză)"
        : "Terms & Conditions (English version applies)",
    securityNote:
      locale === "pl"
        ? "Płatności Stripe Payment Element (tryb TESTOWY)."
        : locale === "ro"
        ? "Plăți Stripe Payment Element (mod TEST)."
        : "Stripe Payment Element (TEST mode).",
  };

  const handleRefreshStatus = async () => {
    setActionError(null);
    setIsBusy(true);
    try {
      const status = await refreshSubscriptionStatus({ reconcile: true });
      if (!status?.active) {
        setIsPaywallModalOpen(false);
      }
    } catch (err: any) {
      setActionError(err?.message || "Failed to refresh subscription status.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleManagePortal = async () => {
    setActionError(null);
    setFallbackUrl(null);
    setIsBusy(true);
    try {
      const { url } = await createBillingPortalSession();
      const mode = navigateToStripeUrl(url);
      if (mode === "popup" || mode === "blocked") {
        setFallbackUrl(url);
      }
    } catch (err: any) {
      console.error("[Stripe Portal] Modal portal error:", err);
      setActionError(
        err?.message ||
          (locale === "pl"
            ? "Nie udało się otworzyć portalu Stripe."
            : locale === "ro"
            ? "Nu s-a putut deschide portalul Stripe."
            : "Could not open Stripe Billing Portal.")
      );
    } finally {
      setIsBusy(false);
    }
  };

  const features = [
    t("proFeature1"),
    t("proFeature2"),
    t("proFeature3"),
    t("proFeature4"),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden p-5 sm:p-6 my-auto text-[#1E293B] dark:text-[#F1F5F9]">
        <button
          type="button"
          onClick={() => setIsPaywallModalOpen(false)}
          aria-label="Close"
          className="absolute top-4 right-4 z-10 p-1.5 rounded-lg bg-[#F1F5F9] dark:bg-[#141B23] hover:bg-[#E2E8F0] dark:hover:bg-[#2C3847] text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center mb-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0F766E] dark:bg-[#2DD4BF] flex items-center justify-center text-white dark:text-[#141B23] shadow-lg mb-2.5">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-extrabold text-[#0F172A] dark:text-[#F8FAFC]">{copy.title}</h2>
          <p className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] mt-2 leading-relaxed">
            {copy.priceAndPromo}
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] text-[11px] text-[#475569] dark:text-[#94A3B8]">
            <Tag className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
            <span>{copy.promoHint}</span>
          </div>
        </div>

        <div className="mb-4 rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] p-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
              {copy.statusHeading}
            </p>
            <p className="text-xs font-extrabold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5 truncate">
              {subscriptionActive ? copy.statusActive : copy.statusInactive}
            </p>
          </div>
          <span
            className={`text-[10px] font-extrabold px-2.5 py-1 rounded-lg shrink-0 ${
              subscriptionActive
                ? "bg-[#0F766E]/10 dark:bg-[#2DD4BF]/15 text-[#0F766E] dark:text-[#2DD4BF] border border-[#0F766E]/30 dark:border-[#2DD4BF]/35"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35"
            }`}
          >
            {subscriptionActive ? copy.badgeActive : copy.badgeRequired}
          </span>
        </div>

        <div className="space-y-2 mb-4 bg-[#F8FAFC] dark:bg-[#141B23] p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#2C3847]">
          {features.map((feat, idx) => (
            <div key={idx} className="flex items-start gap-2.5">
              <div className="w-4 h-4 rounded-full bg-[#0F766E]/15 dark:bg-[#2DD4BF]/20 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3 h-3 stroke-[3]" />
              </div>
              <span className="text-xs text-[#1E293B] dark:text-[#F1F5F9] leading-relaxed font-medium">
                {feat}
              </span>
            </div>
          ))}
        </div>

        {actionError && (
          <div
            role="alert"
            className="mb-3 rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-[#FCA5A5] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-[#F87171] shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}

        {subscriptionActive ? (
          <button
            type="button"
            onClick={handleManagePortal}
            disabled={isBusy || !hasBillingPortal}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] text-white dark:text-[#141B23] font-extrabold text-sm transition-colors cursor-pointer disabled:opacity-60"
          >
            {isBusy ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <ExternalLink className="w-4 h-4 shrink-0" />
            )}
            <span>{copy.manageBtn}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleRefreshStatus}
            disabled={isBusy}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] text-white dark:text-[#141B23] font-extrabold text-sm transition-colors cursor-pointer disabled:opacity-60"
          >
            {isBusy ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <RefreshCw className="w-4 h-4 shrink-0" />
            )}
            <span>{copy.refreshBtn}</span>
          </button>
        )}

        {fallbackUrl && (
          <div className="mt-3 text-center">
            <a
              href={fallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F766E] dark:text-[#2DD4BF] underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{copy.openStripeBtn}</span>
            </a>
          </div>
        )}

        <div className="mt-3 text-center space-y-1">
          <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#CBD5E1]">
            {copy.renewalNote}
          </p>
          <button
            type="button"
            onClick={() => setIsTermsPrivacyModalOpen(true)}
            className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF] underline font-bold hover:opacity-80 cursor-pointer"
          >
            {copy.termsLink}
          </button>
        </div>

        <div className="flex items-center justify-center gap-1.5 text-[10px] text-[#64748B] dark:text-[#94A3B8] mt-4">
          <Lock className="w-3 h-3 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
          <span>{copy.securityNote}</span>
        </div>
      </div>
    </div>
  );
};
