import React, { useEffect, useState, useRef } from "react";
import { X, ExternalLink } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useApp } from "../context/AppContext";
import { adminApi, PendingUserPopup } from "../services/adminApi";

function isSafeNavigationUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  ) {
    return trimmed;
  }
  return null;
}

export const UserPopupModal: React.FC = () => {
  const { firebaseUser } = useAuth();
  const { locale } = useApp();

  const [queue, setQueue] = useState<PendingUserPopup[]>([]);
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const fetchedForUidRef = useRef<string | null>(null);

  useEffect(() => {
    const uid = firebaseUser?.uid || null;
    if (!uid) {
      setQueue([]);
      fetchedForUidRef.current = null;
      return;
    }
    if (fetchedForUidRef.current === uid) return;
    fetchedForUidRef.current = uid;

    let active = true;
    adminApi
      .getPendingPopups()
      .then((res) => {
        if (active && Array.isArray(res.popups) && res.popups.length > 0) {
          setQueue(res.popups);
        }
      })
      .catch(() => {
        // Silently ignore popup fetch errors so user workflow is never blocked
      });

    return () => {
      active = false;
    };
  }, [firebaseUser?.uid]);

  const current = queue[0] || null;

  useEffect(() => {
    if (!current) return;
    if (viewedIdsRef.current.has(current.id)) return;
    viewedIdsRef.current.add(current.id);
    void adminApi.markPopupViewed(current.id).catch(() => {});
  }, [current]);

  if (!current) return null;

  const title =
    locale === "pl"
      ? current.titlePl || current.titleEn || current.titleRo
      : locale === "ro"
      ? current.titleRo || current.titlePl || current.titleEn
      : current.titleEn || current.titlePl || current.titleRo;

  const body =
    locale === "pl"
      ? current.bodyPl || current.bodyEn || current.bodyRo
      : locale === "ro"
      ? current.bodyRo || current.bodyPl || current.bodyEn
      : current.bodyEn || current.bodyPl || current.bodyRo;

  const ctaText =
    locale === "pl"
      ? current.ctaTextPl || current.ctaTextEn || current.ctaTextRo
      : locale === "ro"
      ? current.ctaTextRo || current.ctaTextPl || current.ctaTextEn
      : current.ctaTextEn || current.ctaTextPl || current.ctaTextRo;

  const safeCtaUrl = isSafeNavigationUrl(current.ctaUrl);

  const closeLabel =
    locale === "pl" ? "Zamknij" : locale === "ro" ? "Închide" : "Close";

  const handleDismiss = () => {
    const popupId = current.id;
    setQueue((prev) => prev.slice(1));
    void adminApi.dismissPopup(popupId).catch(() => {});
  };

  const handleCtaClick = () => {
    const popupId = current.id;
    setQueue((prev) => prev.slice(1));
    void adminApi.clickPopupCta(popupId).catch(() => {});
    void adminApi.dismissPopup(popupId).catch(() => {});
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-[#0F1A24]/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-2xl bg-[#132B41] border border-[#2D4B66] shadow-2xl overflow-hidden text-[#F1F5F9]">
        {current.imageUrl && (
          <div className="w-full max-h-52 bg-[#0F1A24] overflow-hidden border-b border-[#23394D]">
            <img
              src={current.imageUrl}
              alt={title}
              className="w-full h-full max-h-52 object-cover"
            />
          </div>
        )}

        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-extrabold text-white leading-snug">
              {title}
            </h2>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label={closeLabel}
              className="p-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-[#94A3B8] hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-sm text-[#CBD5E1] whitespace-pre-line leading-relaxed">
            {body}
          </p>

          <div className="pt-2 flex flex-col gap-2">
            {ctaText?.trim() && safeCtaUrl ? (
              <a
                href={safeCtaUrl}
                target={safeCtaUrl.startsWith("http") ? "_blank" : undefined}
                rel={
                  safeCtaUrl.startsWith("http")
                    ? "noopener noreferrer"
                    : undefined
                }
                onClick={handleCtaClick}
                className="w-full py-2.5 px-4 rounded-xl bg-[#FF7A18] hover:bg-[#E86A0E] text-[#0F1A24] text-sm font-extrabold text-center flex items-center justify-center gap-2 transition-colors"
              >
                <span>{ctaText}</span>
                {safeCtaUrl.startsWith("http") && (
                  <ExternalLink className="w-4 h-4" />
                )}
              </a>
            ) : ctaText?.trim() ? (
              <button
                type="button"
                onClick={handleCtaClick}
                className="w-full py-2.5 px-4 rounded-xl bg-[#FF7A18] hover:bg-[#E86A0E] text-[#0F1A24] text-sm font-extrabold text-center transition-colors cursor-pointer"
              >
                {ctaText}
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleDismiss}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0F1A24] hover:bg-[#19344E] border border-[#23394D] text-[#E2E8F0] text-sm font-bold text-center transition-colors cursor-pointer"
            >
              {closeLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
