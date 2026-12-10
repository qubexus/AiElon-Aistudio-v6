import React, { useState, useRef, useEffect } from "react";
import {
  HelpCircle,
  X,
  Send,
  Loader2,
  Mail,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import {
  askAppHelpChat,
  HelpChatHistoryTurn,
  HelpChatRateLimitError,
  HelpChatAuthError,
} from "../services/helpService";
import {
  sendSupportMessage,
  SupportMessageDailyLimitError,
} from "../services/supportMessagesService";

interface HelpMessageItem {
  id: string;
  role: "user" | "model";
  text: string;
  showContactAdminForm?: boolean;
}

interface HelpChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpChatPanel: React.FC<HelpChatPanelProps> = ({
  isOpen,
  onClose,
}) => {
  const { locale, t, user, showToast } = useApp();
  const { firebaseUser } = useAuth();

  const [messages, setMessages] = useState<HelpMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Inline "Message to administrator" form state
  const [showAdminForm, setShowAdminForm] = useState(false);
  const [adminSubject, setAdminSubject] = useState("");
  const [adminText, setAdminText] = useState("");
  const [isSendingAdmin, setIsSendingAdmin] = useState(false);
  const [adminFormError, setAdminFormError] = useState<string | null>(null);
  const [adminFormSuccess, setAdminFormSuccess] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      listEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [isOpen, messages.length, isLoading, showAdminForm]);

  if (!isOpen) return null;

  const suggestedChips = [
    t("helpChatChip1"),
    t("helpChatChip2"),
    t("helpChatChip3"),
    t("helpChatChip4"),
  ];

  const handleSendQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim().slice(0, 500);
    if (!trimmed || isLoading) return;

    setErrorBanner(null);
    const userMsg: HelpMessageItem = {
      id: `h_u_${Date.now()}`,
      role: "user",
      text: trimmed,
    };

    const historyForApi: HelpChatHistoryTurn[] = messages
      .slice(-6)
      .map((m) => ({
        role: m.role,
        text: m.text,
      }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);

    try {
      const response = await askAppHelpChat({
        message: trimmed,
        locale,
        history: historyForApi,
      });

      const isContactAction = response.action === "contact_admin";
      if (isContactAction) {
        setShowAdminForm(true);
      }

      const modelMsg: HelpMessageItem = {
        id: `h_m_${Date.now()}`,
        role: "model",
        text: response.reply || t("helpChatGeneralError"),
        showContactAdminForm: isContactAction,
      };
      setMessages((prev) => [...prev, modelMsg]);
    } catch (err: any) {
      if (err instanceof HelpChatRateLimitError) {
        setErrorBanner(t("helpChatRateLimitError"));
      } else if (err instanceof HelpChatAuthError || err?.name === "HelpChatAuthError") {
        setErrorBanner(t("helpChatSignInRequired"));
      } else {
        setErrorBanner(t("helpChatGeneralError"));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSendQuestion(input);
  };

  const handleSendAdminMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminFormError(null);
    setAdminFormSuccess(null);

    if (!firebaseUser?.uid) {
      setAdminFormError(t("helpChatContactAdminGuestNotice"));
      return;
    }

    const cleanText = adminText.trim();
    if (!cleanText || cleanText.length > 2000) return;

    setIsSendingAdmin(true);
    try {
      await sendSupportMessage({
        uid: firebaseUser.uid,
        email: firebaseUser.email || user.email || "",
        displayName:
          user.fullName ||
          firebaseUser.displayName ||
          firebaseUser.email?.split("@")[0] ||
          "Ask Elon User",
        subject: adminSubject.trim(),
        text: cleanText,
      });
      setAdminSubject("");
      setAdminText("");
      setAdminFormSuccess(t("helpChatContactAdminSentSuccess"));
      showToast(t("helpChatContactAdminSentSuccess"));
    } catch (err: any) {
      if (err instanceof SupportMessageDailyLimitError) {
        setAdminFormError(t("helpChatContactAdminDailyLimitError"));
      } else {
        setAdminFormError(t("helpChatContactAdminSendError"));
      }
    } finally {
      setIsSendingAdmin(false);
    }
  };

  return (
    <div
      data-help-chat-panel="true"
      className="fixed inset-0 z-50 flex items-end sm:items-end justify-center sm:justify-end p-0 sm:p-4 bg-black/50 sm:bg-transparent backdrop-blur-[1px] sm:backdrop-blur-none animate-in fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-h-[70dvh] sm:w-[380px] sm:h-[520px] sm:max-h-[82dvh] bg-white dark:bg-[#141B23] border-t sm:border border-slate-200 dark:border-[#2C3847] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header in brand green #1D4F3C */}
        <div className="shrink-0 px-4 py-3 bg-[#1D4F3C] text-white border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#132B41] border border-[#FF7A18]/70 flex items-center justify-center text-[#FF7A18] shrink-0">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-white leading-tight truncate">
                {t("helpChatHeaderTitle")}
              </h2>
              <p className="text-[11px] text-white/80 truncate">
                {t("helpChatHeaderSubtitle")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdminForm((prev) => !prev)}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white flex items-center gap-1 transition-colors cursor-pointer"
              title={t("helpChatContactAdminToggleBtn")}
            >
              <Mail className="w-3 h-3 text-[#FF7A18]" />
              <span className="hidden min-[360px]:inline">
                {t("helpChatContactAdminToggleBtn")}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("helpChatCloseAriaLabel")}
              className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Message List + Suggested Question Chips */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50 dark:bg-[#141B23]">
          {/* Initial Welcome Bubble */}
          <div className="rounded-2xl rounded-tl-sm p-3 bg-white dark:bg-[#1E2732] border border-slate-200 dark:border-[#2C3847] text-xs text-slate-800 dark:text-slate-100 leading-relaxed shadow-2xs">
            {t("helpChatWelcomeMsg")}
          </div>

          {/* 4 Suggested Question Chips */}
          {messages.length === 0 && (
            <div className="space-y-1.5 pt-0.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8] px-1">
                {t("helpChatSuggestedTitle")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {suggestedChips.map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void handleSendQuestion(chip)}
                    className="text-left text-[11px] font-semibold px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1E2732] hover:bg-[#FF7A18]/10 dark:hover:bg-[#FF7A18]/15 border border-slate-200 dark:border-[#2C3847] hover:border-[#FF7A18]/60 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Conversation Turns */}
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "rounded-tr-sm bg-[#1D4F3C] text-white font-medium"
                    : "rounded-tl-sm bg-white dark:bg-[#1E2732] border border-slate-200 dark:border-[#2C3847] text-slate-800 dark:text-slate-100"
                }`}
              >
                {msg.text}
              </div>
            </div>
          ))}

          {/* Typing indicator */}
          {isLoading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#94A3B8] px-2 py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF7A18]" />
              <span>{t("helpChatTypingLabel")}</span>
            </div>
          )}

          {/* Friendly Error / 429 Banner */}
          {errorBanner && (
            <div className="rounded-xl p-2.5 bg-red-500/10 border border-red-500/30 text-[11px] text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
              <span>{errorBanner}</span>
            </div>
          )}

          {/* Inline "Message to administrator" form when contact_admin is triggered or toggled */}
          {showAdminForm && (
            <div className="rounded-xl p-3 bg-white dark:bg-[#1E2732] border border-[#FF7A18]/50 space-y-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#FF7A18]" />
                  <span>{t("helpChatContactAdminTitle")}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAdminForm(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-white text-xs cursor-pointer"
                  aria-label={t("closeBtn")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {!firebaseUser ? (
                <p className="text-[11px] text-slate-600 dark:text-[#94A3B8] leading-relaxed">
                  {t("helpChatContactAdminGuestNotice")}
                </p>
              ) : (
                <form onSubmit={handleSendAdminMessage} className="space-y-2">
                  <input
                    type="text"
                    maxLength={200}
                    value={adminSubject}
                    onChange={(e) => setAdminSubject(e.target.value)}
                    placeholder={t("helpChatContactAdminSubjectPlaceholder")}
                    className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#141B23] border border-slate-200 dark:border-[#2C3847] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-[#94A3B8]/60 focus:outline-none focus:border-[#FF7A18]"
                  />
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={adminText}
                    onChange={(e) => setAdminText(e.target.value)}
                    placeholder={t("helpChatContactAdminMessagePlaceholder")}
                    className="w-full rounded-lg px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#141B23] border border-slate-200 dark:border-[#2C3847] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-[#94A3B8]/60 focus:outline-none focus:border-[#FF7A18] resize-none"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-slate-500 dark:text-[#94A3B8]">
                      {adminText.length} / 2000
                    </span>
                    <button
                      type="submit"
                      disabled={isSendingAdmin || !adminText.trim()}
                      className="px-3 py-1.5 rounded-lg bg-[#FF7A18] hover:bg-[#e56b12] disabled:opacity-40 text-[#141B23] text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      <span>
                        {isSendingAdmin
                          ? t("helpChatContactAdminSendingBtn")
                          : t("helpChatContactAdminSendBtn")}
                      </span>
                    </button>
                  </div>

                  {adminFormError && (
                    <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                      {adminFormError}
                    </p>
                  )}
                  {adminFormSuccess && (
                    <p className="text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF] flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{adminFormSuccess}</span>
                    </p>
                  )}
                </form>
              )}
            </div>
          )}

          <div ref={listEndRef} />
        </div>

        {/* Input Row + Counter + Footer Note */}
        <div className="shrink-0 p-3 bg-white dark:bg-[#1E2732] border-t border-slate-200 dark:border-[#2C3847] space-y-2">
          <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                maxLength={500}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t("helpChatInputPlaceholder")}
                className="w-full rounded-xl pl-3 pr-12 py-2 text-xs bg-slate-50 dark:bg-[#141B23] border border-slate-200 dark:border-[#2C3847] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-[#94A3B8]/60 focus:outline-none focus:border-[#FF7A18]"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 dark:text-[#94A3B8]">
                {input.length}/500
              </span>
            </div>

            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              aria-label={t("helpChatSendBtnAria")}
              className="w-9 h-9 rounded-xl bg-[#FF7A18] hover:bg-[#e56b12] disabled:opacity-40 text-[#141B23] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          <p className="text-[10.5px] text-slate-500 dark:text-[#94A3B8] leading-snug text-center">
            {t("helpChatFooterNote")}
          </p>
        </div>
      </div>
    </div>
  );
};
