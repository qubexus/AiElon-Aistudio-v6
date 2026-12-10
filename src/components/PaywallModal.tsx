import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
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
  ChevronDown,
  HelpCircle,
  Search,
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
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const [faqQuery, setFaqQuery] = useState("");
  const prefersReducedMotion = useReducedMotion();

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
        ? "9,99 GBP / miesiąc. Oferta startowa: 5 GBP zniżki na pierwszy miesiąc dla pierwszych 50 klientów (kod START50)"
        : locale === "ro"
        ? "9,99 GBP / lună. Ofertă de lansare: 5 GBP reducere la prima lună pentru primii 50 de clienți (cod START50)"
        : "9.99 GBP / month. Launch offer: 5 GBP off your first month for the first 50 customers (code START50)",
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
    securityNote: t("proSecurePayment"),
    recommendedBadge: t("proRecommendedBadge"),
    cancelAnytime: t("proCancelAnytime"),
    faqTitle: t("proFaqTitle"),
    faq1Q: t("proFaq1Q"),
    faq1A: t("proFaq1A"),
    faq2Q: t("proFaq2Q"),
    faq2A: t("proFaq2A"),
    faq3Q: t("proFaq3Q"),
    faq3A: t("proFaq3A"),
    faqSearchPlaceholder: t("proFaqSearchPlaceholder"),
    faqNoResults: t("proFaqNoResults"),
    faqClearSearchAria: t("proFaqClearSearchAria"),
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

  const faqs = [
    { q: copy.faq1Q, a: copy.faq1A, originalIdx: 0 },
    { q: copy.faq2Q, a: copy.faq2A, originalIdx: 1 },
    { q: copy.faq3Q, a: copy.faq3A, originalIdx: 2 },
  ];

  const normalizedFaqQuery = faqQuery.trim().toLowerCase();
  const filteredFaqs = normalizedFaqQuery
    ? faqs.filter(
        (faq) =>
          faq.q.toLowerCase().includes(normalizedFaqQuery) ||
          faq.a.toLowerCase().includes(normalizedFaqQuery)
      )
    : faqs;

  const handleFaqQueryChange = (value: string) => {
    setFaqQuery(value);
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) {
      return;
    }
    const firstMatch = faqs.find(
      (faq) =>
        faq.q.toLowerCase().includes(trimmed) ||
        faq.a.toLowerCase().includes(trimmed)
    );
    setOpenFaqIndex(firstMatch ? firstMatch.originalIdx : null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] rounded-2xl w-full max-w-md lg:max-w-5xl shadow-2xl overflow-hidden p-5 sm:p-8 my-auto text-[#1E293B] dark:text-[#F1F5F9]">
        <button
          type="button"
          onClick={() => setIsPaywallModalOpen(false)}
          aria-label="Close"
          className="absolute top-4 right-4 z-10 p-1.5 rounded-lg bg-[#F1F5F9] dark:bg-[#141B23] hover:bg-[#E2E8F0] dark:hover:bg-[#2C3847] text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Desktop Split Layout (lg: grid 12 cols) */}
        <div className="lg:grid lg:grid-cols-12 lg:gap-8 items-start">
          {/* LEFT Column (~7/12 width): Pricing / Plan Card */}
          <div className="lg:col-span-7 space-y-5">
            <div className="flex flex-col items-center lg:items-start text-center lg:text-left mb-4">
              <div className="flex items-center gap-3 mb-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[#0F766E] dark:bg-[#2DD4BF] flex items-center justify-center text-white dark:text-[#141B23] shadow-lg shrink-0">
                  <ShieldCheck className="w-7 h-7" />
                </div>
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 dark:bg-[#2DD4BF]/15 text-[#0F766E] dark:text-[#2DD4BF] text-[11px] font-extrabold uppercase tracking-wider mb-1">
                    {copy.recommendedBadge}
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-[#F8FAFC]">
                    {copy.title}
                  </h2>
                </div>
              </div>

              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl sm:text-4xl font-extrabold text-[#0F172A] dark:text-white font-mono">
                  £9.99
                </span>
                <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                  / month
                </span>
              </div>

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

            <div className="space-y-2.5 mb-5 bg-[#F8FAFC] dark:bg-[#141B23] p-4 rounded-xl border border-[#E2E8F0] dark:border-[#2C3847]">
              {features.map((feat, idx) => (
                <div key={idx} className="flex items-start gap-2.5">
                  <div className="w-4 h-4 rounded-full bg-[#0F766E]/15 dark:bg-[#2DD4BF]/20 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center shrink-0 mt-0.5">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                  <span className="text-xs sm:text-sm text-[#1E293B] dark:text-[#F1F5F9] leading-relaxed font-medium">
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
                className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] text-white dark:text-[#141B23] font-semibold text-base transition-colors cursor-pointer disabled:opacity-60 focus:ring-2 focus:ring-[#0F766E]"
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
                className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] text-white dark:text-[#141B23] font-semibold text-base transition-colors cursor-pointer disabled:opacity-60 focus:ring-2 focus:ring-[#0F766E]"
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
          </div>

          {/* RIGHT Column (~5/12 width, sticky top on scroll): Information & FAQ */}
          <div className="lg:col-span-5 lg:sticky lg:top-4 mt-6 lg:mt-0 space-y-5 border-t lg:border-t-0 lg:border-l border-[#E2E8F0] dark:border-[#2C3847] pt-6 lg:pt-0 lg:pl-8">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white uppercase tracking-wider flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                <span>{copy.faqTitle}</span>
              </h3>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={faqQuery}
                  onChange={(e) => handleFaqQueryChange(e.target.value)}
                  placeholder={copy.faqSearchPlaceholder}
                  aria-label={copy.faqSearchPlaceholder}
                  className="w-full rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] focus:border-[#0F766E] dark:focus:border-[#2DD4BF] pl-8 pr-8 py-2 text-xs text-[#1E293B] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 dark:focus:ring-[#2DD4BF]/25 transition-colors"
                />
                {faqQuery && (
                  <button
                    type="button"
                    onClick={() => setFaqQuery("")}
                    aria-label={copy.faqClearSearchAria}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {filteredFaqs.length === 0 ? (
                  <p className="rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] px-3.5 py-3 text-xs text-[#64748B] dark:text-[#94A3B8] text-center">
                    {copy.faqNoResults}
                  </p>
                ) : (
                  filteredFaqs.map((faq) => {
                    const isOpen = openFaqIndex === faq.originalIdx;
                    const panelId = `paywall-faq-panel-${faq.originalIdx}`;
                    return (
                      <div
                        key={faq.originalIdx}
                        className="rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] overflow-hidden"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={panelId}
                          onClick={() =>
                            setOpenFaqIndex(isOpen ? null : faq.originalIdx)
                          }
                          className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-2 text-xs font-bold text-[#1E293B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                        >
                          <span>{faq.q}</span>
                          <ChevronDown
                            className={`w-4 h-4 text-[#64748B] shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none ${
                              isOpen ? "rotate-180 text-[#0F766E] dark:text-[#2DD4BF]" : "rotate-0"
                            }`}
                          />
                        </button>
                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              id={panelId}
                              key="content"
                              initial={
                                prefersReducedMotion
                                  ? { opacity: 1, height: "auto" }
                                  : { opacity: 0, height: 0 }
                              }
                              animate={{ opacity: 1, height: "auto" }}
                              exit={
                                prefersReducedMotion
                                  ? { opacity: 0, height: 0 }
                                  : { opacity: 0, height: 0 }
                              }
                              transition={{
                                duration: prefersReducedMotion ? 0 : 0.22,
                                ease: [0.16, 1, 0.3, 1],
                              }}
                              className="overflow-hidden"
                            >
                              <div className="px-3.5 pb-3 text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed border-t border-[#E2E8F0] dark:border-[#2C3847] pt-2.5">
                                {faq.a}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] p-4 space-y-2.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              <div className="flex items-center gap-2 font-semibold text-[#1E293B] dark:text-white">
                <ShieldCheck className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
                <span>{copy.securityNote}</span>
              </div>
              <p className="leading-relaxed">
                {copy.cancelAnytime} · {copy.renewalNote}
              </p>
              <button
                type="button"
                onClick={() => setIsTermsPrivacyModalOpen(true)}
                className="text-[#0F766E] dark:text-[#2DD4BF] underline font-bold hover:opacity-80 cursor-pointer block pt-1"
              >
                {copy.termsLink}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
