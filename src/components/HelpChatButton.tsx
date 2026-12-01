import React, { useEffect, useState } from "react";
import { HelpCircle } from "lucide-react";
import { useApp } from "../context/AppContext";

interface HelpChatButtonProps {
  isOpen: boolean;
  onOpen: () => void;
}

export const HelpChatButton: React.FC<HelpChatButtonProps> = ({
  isOpen,
  onOpen,
}) => {
  const {
    t,
    isMenuDrawerOpen,
    isPaywallModalOpen,
    isAdminModalOpen,
    isMessagesModalOpen,
    isTermsPrivacyModalOpen,
    isRegisterModalOpen,
    isNewCaseModalOpen,
    isNewPostModalOpen,
    isEmployerLookupModalOpen,
    isSentLettersModalOpen,
    isVoicePreferencesModalOpen,
    isLegalDictionaryModalOpen,
    isQuickSearchModalOpen,
    isMarketingPopupVisible,
  } = useApp();

  const [isInputFocused, setIsInputFocused] = useState(false);

  useEffect(() => {
    const isEditableElement = (el: Element | null): boolean => {
      if (!el || !(el instanceof HTMLElement)) return false;
      if (el.closest("[data-help-chat-panel='true']")) return false;
      const tag = el.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        el.isContentEditable
      );
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (isEditableElement(e.target as Element | null)) {
        setIsInputFocused(true);
      }
    };

    const handleFocusOut = () => {
      setTimeout(() => {
        setIsInputFocused(isEditableElement(document.activeElement));
      }, 80);
    };

    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("focusout", handleFocusOut, true);
    return () => {
      document.removeEventListener("focusin", handleFocusIn, true);
      document.removeEventListener("focusout", handleFocusOut, true);
    };
  }, []);

  const anyOverlayOpen =
    isOpen ||
    isMenuDrawerOpen ||
    isPaywallModalOpen ||
    isAdminModalOpen ||
    isMessagesModalOpen ||
    isTermsPrivacyModalOpen ||
    isRegisterModalOpen ||
    isNewCaseModalOpen ||
    isNewPostModalOpen ||
    isEmployerLookupModalOpen ||
    isSentLettersModalOpen ||
    isVoicePreferencesModalOpen ||
    isLegalDictionaryModalOpen ||
    isQuickSearchModalOpen ||
    isMarketingPopupVisible;

  if (anyOverlayOpen || isInputFocused) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("helpChatBtnAriaLabel")}
      title={t("helpChatBtnAriaLabel")}
      style={{
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 96px)",
        right: "16px",
      }}
      className="fixed z-40 w-11 h-11 rounded-full bg-[#132B41] hover:bg-[#193854] text-[#FF7A18] border-2 border-[#FF7A18]/80 shadow-lg hover:shadow-xl flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#FF7A18]/50"
    >
      <HelpCircle className="w-5 h-5 stroke-[2.25]" />
    </button>
  );
};
