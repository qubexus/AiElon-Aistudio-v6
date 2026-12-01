import React, { useState } from "react";
import { Download, Share, X } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";
import { Locale } from "../types";

interface PWAInstallButtonProps {
  locale?: Locale;
  compact?: boolean;
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  locale = "pl",
  compact = false,
  onInstalled,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const installLabel =
    locale === "pl"
      ? "Zainstaluj aplikację"
      : locale === "ro"
      ? "Instalează aplicația"
      : "Install App";

  const installShortLabel =
    locale === "pl" ? "Instaluj" : locale === "ro" ? "Instalează" : "Install";

  const iosLabel =
    locale === "pl"
      ? "Zainstaluj na iOS"
      : locale === "ro"
      ? "Instalează pe iOS"
      : "Install on iOS";

  const handleInstallClick = async () => {
    const accepted = await install();
    if (accepted) {
      onInstalled?.();
    }
  };

  if (isInstallable) {
    return compact ? (
      <button
        type="button"
        onClick={handleInstallClick}
        className="h-8 min-[380px]:h-9 px-2 min-[380px]:px-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] dark:bg-[#2DD4BF] dark:hover:bg-[#14B8A6] text-white dark:text-[#141B23] flex items-center gap-1.5 text-[11px] font-bold transition-colors shrink-0 cursor-pointer"
        aria-label={installLabel}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline whitespace-nowrap">{installShortLabel}</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleInstallClick}
        className="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl text-left bg-[#0F766E]/15 hover:bg-[#0F766E]/25 border border-[#2DD4BF]/30 transition-all cursor-pointer"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <Download className="w-5 h-5 text-[#2DD4BF] shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#F1F5F9] truncate">{installLabel}</p>
            <p className="text-xs text-[#8EA4BA] truncate mt-0.5">
              {locale === "pl"
                ? "Szybki dostęp offline do czatu i spraw"
                : locale === "ro"
                ? "Acces rapid offline la chat și cazuri"
                : "Fast offline access to Chat & Cases"}
            </p>
          </div>
        </div>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {compact ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="h-8 min-[380px]:h-9 px-2 min-[380px]:px-2.5 rounded-xl bg-slate-100 dark:bg-[#131B2E] hover:bg-slate-200/80 dark:hover:bg-[#1A243B] border border-slate-200/80 dark:border-white/10 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
            aria-label={iosLabel}
          >
            <Download className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
            <span className="hidden sm:inline whitespace-nowrap">{installShortLabel}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl text-left hover:bg-white/5 border border-white/10 transition-all cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <Download className="w-5 h-5 text-[#2DD4BF] shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#F1F5F9] truncate">{iosLabel}</p>
                <p className="text-xs text-[#8EA4BA] truncate mt-0.5">
                  {locale === "pl"
                    ? "Dodaj do ekranu początkowego Safari"
                    : locale === "ro"
                    ? "Adaugă pe ecranul principal Safari"
                    : "Add to Home Screen in Safari"}
                </p>
              </div>
            </div>
          </button>
        )}

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141B23] border border-slate-200 dark:border-white/15 p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {locale === "pl"
                    ? "Zainstaluj na iPhone / iPad"
                    : locale === "ro"
                    ? "Instalează pe iPhone / iPad"
                    : "Install on iPhone / iPad"}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-sm text-slate-600 dark:text-[#CBD5E1] leading-relaxed">
                <p className="flex items-start gap-2">
                  <span className="font-bold text-[#0F766E] dark:text-[#2DD4BF]">1.</span>
                  <span>
                    {locale === "pl" ? (
                      <>
                        Stuknij ikonę <strong>Udostępnij</strong>{" "}
                        <Share className="inline w-3.5 h-3.5 mx-0.5 -mt-0.5" /> na pasku Safari.
                      </>
                    ) : locale === "ro" ? (
                      <>
                        Apasă butonul <strong>Share</strong>{" "}
                        <Share className="inline w-3.5 h-3.5 mx-0.5 -mt-0.5" /> din bara Safari.
                      </>
                    ) : (
                      <>
                        Tap the <strong>Share</strong>{" "}
                        <Share className="inline w-3.5 h-3.5 mx-0.5 -mt-0.5" /> button in the Safari toolbar.
                      </>
                    )}
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="font-bold text-[#0F766E] dark:text-[#2DD4BF]">2.</span>
                  <span>
                    {locale === "pl" ? (
                      <>
                        Przewiń w dół i wybierz <strong>Do ekranu początkowego</strong>.
                      </>
                    ) : locale === "ro" ? (
                      <>
                        Derulează și apasă <strong>Add to Home Screen</strong>.
                      </>
                    ) : (
                      <>
                        Scroll down and tap <strong>Add to Home Screen</strong>.
                      </>
                    )}
                  </span>
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl bg-[#0F766E] hover:bg-[#0D655E] dark:bg-[#2DD4BF] dark:text-[#141B23] py-2.5 text-sm font-bold text-white transition-colors cursor-pointer"
              >
                {locale === "pl" ? "Zamknij" : locale === "ro" ? "Închide" : "Close"}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
