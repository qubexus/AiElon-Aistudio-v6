import React, { useEffect, useState } from "react";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import {
  Bell,
  X,
  CheckCheck,
  ShieldAlert,
  Send,
  MessageSquare,
  CheckCircle2,
  Mail,
} from "lucide-react";
import {
  SupportMessageItem,
  SupportMessageDailyLimitError,
  sendSupportMessage,
  subscribeUserSupportMessages,
  markSupportReplyReadByUser,
} from "../services/supportMessagesService";

export const MessagesModal: React.FC = () => {
  const {
    isMessagesModalOpen,
    setIsMessagesModalOpen,
    broadcastMessages,
    markMessagesRead,
    user,
    t,
    showToast,
  } = useApp();
  const { firebaseUser } = useAuth();

  const [activeTab, setActiveTab] = useState<"support" | "announcements">("support");
  const [supportMessages, setSupportMessages] = useState<SupportMessageItem[]>([]);
  const [subject, setSubject] = useState("");
  const [messageText, setMessageText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) {
      setSupportMessages([]);
      return;
    }
    const unsub = subscribeUserSupportMessages(uid, (items) => {
      setSupportMessages(items);
    });
    return () => unsub();
  }, [firebaseUser?.uid]);

  if (!isMessagesModalOpen) return null;

  const unreadRepliesCount = supportMessages.filter(
    (m) => m.status === "answered" && Boolean(m.adminReply) && !m.userReadReply
  ).length;
  const unreadBroadcastCount = broadcastMessages.filter((m) => m.unread).length;

  const handleMarkAllReadAndClose = () => {
    markMessagesRead();
    supportMessages.forEach((m) => {
      if (m.status === "answered" && m.adminReply && !m.userReadReply) {
        void markSupportReplyReadByUser(m.id).catch(() => {});
      }
    });
    setIsMessagesModalOpen(false);
  };

  const handleSubmitSupportMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!firebaseUser?.uid) {
      setErrorMsg(t("helpChatContactAdminGuestNotice"));
      return;
    }

    const trimmedText = messageText.trim();
    if (!trimmedText || trimmedText.length > 2000) return;

    setIsSending(true);
    try {
      await sendSupportMessage({
        uid: firebaseUser.uid,
        email: firebaseUser.email || user.email || "",
        displayName:
          user.fullName ||
          firebaseUser.displayName ||
          firebaseUser.email?.split("@")[0] ||
          "Ask Elon User",
        subject: subject.trim(),
        text: trimmedText,
      });
      setSubject("");
      setMessageText("");
      setSuccessMsg(t("helpChatContactAdminSentSuccess"));
      showToast(t("helpChatContactAdminSentSuccess"));
    } catch (err: any) {
      if (err instanceof SupportMessageDailyLimitError) {
        setErrorMsg(t("helpChatContactAdminDailyLimitError"));
      } else {
        setErrorMsg(t("helpChatContactAdminSendError"));
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white dark:bg-[#1E2732] border border-[#E2E8F0] dark:border-[#2C3847] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#1D4F3C] text-white border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-[#FF7A18] shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">
                {t("messagesModalTitle")}
              </h3>
              <p className="text-[11px] text-white/80 truncate">
                {t("messagesModalSubtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsMessagesModalOpen(false)}
            aria-label={t("messagesModalCloseAria")}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-[#141B23] border-b border-[#E2E8F0] dark:border-[#2C3847] shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("support")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === "support"
                ? "bg-[#1D4F3C] text-white shadow-xs"
                : "text-slate-600 dark:text-[#94A3B8] hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>{t("messagesModalTabSupport")}</span>
            {unreadRepliesCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#FF7A18] text-[#141B23] text-[10px] font-black leading-none">
                {unreadRepliesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("announcements")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === "announcements"
                ? "bg-[#1D4F3C] text-white shadow-xs"
                : "text-slate-600 dark:text-[#94A3B8] hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>{t("messagesModalTabAnnouncements")}</span>
            {unreadBroadcastCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#FF7A18] text-[#141B23] text-[10px] font-black leading-none">
                {unreadBroadcastCount}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeTab === "support" ? (
            <>
              {/* Send message to administrator form */}
              <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#FF7A18]" />
                    <span>{t("helpChatContactAdminTitle")}</span>
                  </h4>
                  <a
                    href="mailto:contact@askelon.uk"
                    className="text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF] underline"
                  >
                    contact@askelon.uk
                  </a>
                </div>

                {!firebaseUser ? (
                  <p className="text-xs text-slate-600 dark:text-[#94A3B8]">
                    {t("helpChatContactAdminGuestNotice")}
                  </p>
                ) : (
                  <form onSubmit={handleSubmitSupportMessage} className="space-y-2.5">
                    <input
                      type="text"
                      maxLength={200}
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder={t("helpChatContactAdminSubjectPlaceholder")}
                      className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#1E2732] border border-slate-200 dark:border-[#2C3847] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-[#94A3B8]/60 focus:outline-none focus:border-[#2DD4BF]"
                    />
                    <div>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={messageText}
                        onChange={(e) => setMessageText(e.target.value)}
                        placeholder={t("helpChatContactAdminMessagePlaceholder")}
                        className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#1E2732] border border-slate-200 dark:border-[#2C3847] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-[#94A3B8]/60 focus:outline-none focus:border-[#2DD4BF] resize-none"
                      />
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[10px] font-mono text-slate-500 dark:text-[#94A3B8]">
                          {messageText.length} / 2000
                        </span>
                        <button
                          type="submit"
                          disabled={isSending || !messageText.trim()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#FF7A18] hover:bg-[#e86b10] disabled:opacity-40 text-[#141B23] font-extrabold text-xs transition-colors cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {isSending
                              ? t("helpChatContactAdminSendingBtn")
                              : t("helpChatContactAdminSendBtn")}
                          </span>
                        </button>
                      </div>
                    </div>

                    {errorMsg && (
                      <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                        {errorMsg}
                      </p>
                    )}
                    {successMsg && (
                      <p className="text-[11px] font-semibold text-[#0F766E] dark:text-[#2DD4BF] flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{successMsg}</span>
                      </p>
                    )}
                  </form>
                )}
              </div>

              {/* User's sent support messages & admin replies */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-[#94A3B8]">
                  {t("messagesModalYourMessagesHeading")}
                </h4>

                {supportMessages.length === 0 ? (
                  <div className="rounded-xl p-5 text-center bg-slate-50 dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847]">
                    <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                      {t("messagesModalEmptySupport")}
                    </p>
                  </div>
                ) : (
                  supportMessages.map((msg) => {
                    const hasUnreadReply =
                      msg.status === "answered" &&
                      Boolean(msg.adminReply) &&
                      !msg.userReadReply;

                    return (
                      <div
                        key={msg.id}
                        onClick={() => {
                          if (hasUnreadReply) {
                            void markSupportReplyReadByUser(msg.id).catch(() => {});
                          }
                        }}
                        className={`rounded-xl p-3.5 border space-y-2 transition-colors ${
                          hasUnreadReply
                            ? "bg-[#1D4F3C]/10 dark:bg-[#1D4F3C]/20 border-[#2DD4BF]/50"
                            : "bg-slate-50 dark:bg-[#141B23] border-slate-200 dark:border-[#2C3847]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {msg.subject || t("messagesModalNoSubject")}
                            </span>
                            <span
                              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                                msg.status === "answered"
                                  ? "bg-[#1D4F3C] text-white"
                                  : msg.status === "read"
                                  ? "bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-[#94A3B8]"
                                  : "bg-[#FF7A18]/20 text-[#D97724]"
                              }`}
                            >
                              {msg.status === "answered"
                                ? t("messagesModalStatusAnswered")
                                : msg.status === "read"
                                ? t("messagesModalStatusRead")
                                : t("messagesModalStatusNew")}
                            </span>
                            {hasUnreadReply && (
                              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-[#FF7A18] text-[#141B23] uppercase">
                                {t("messagesModalNewBadge")}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-[#94A3B8] shrink-0">
                            {msg.createdAtFormatted}
                          </span>
                        </div>

                        <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {msg.text}
                        </p>

                        {msg.adminReply && (
                          <div className="mt-2 pt-2.5 border-t border-slate-200 dark:border-white/10 rounded-lg bg-white/70 dark:bg-[#1E2732] p-2.5 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-extrabold text-[#0F766E] dark:text-[#2DD4BF]">
                                {t("messagesModalAdminReplyLabel")}
                              </span>
                              {msg.repliedAtFormatted && (
                                <span className="text-[10px] font-mono text-slate-500 dark:text-[#94A3B8]">
                                  {msg.repliedAtFormatted}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-800 dark:text-white whitespace-pre-wrap leading-relaxed">
                              {msg.adminReply}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : broadcastMessages.length === 0 ? (
            <div className="rounded-xl p-6 text-center bg-slate-50 dark:bg-[#141B23] border border-[#E2E8F0] dark:border-[#2C3847]">
              <p className="text-xs text-slate-500 dark:text-[#94A3B8]">
                {t("messagesModalEmptyAnnouncements")}
              </p>
            </div>
          ) : (
            broadcastMessages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-xl p-4 border space-y-1.5 ${
                  msg.unread
                    ? "bg-[#1D4F3C]/10 dark:bg-[#131B2E] border-[#FF7A18]/40"
                    : "bg-slate-50 dark:bg-[#141B23] border-slate-200 dark:border-[#2C3847]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-[#FF7A18] shrink-0" />
                    <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {msg.title}
                    </h4>
                  </div>
                  {msg.unread && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#FF7A18] text-[#141B23]">
                      {t("messagesModalNewBadge")}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-700 dark:text-[#94A3B8] leading-relaxed">
                  {msg.content}
                </p>
                <p className="text-[10px] font-mono text-slate-500 dark:text-[#94A3B8]/80 pt-1">
                  {msg.date}
                </p>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#E2E8F0] dark:border-[#2C3847] bg-slate-50 dark:bg-[#141B23] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={handleMarkAllReadAndClose}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D4F3C] hover:bg-[#25634b] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>{t("messagesModalMarkReadCloseBtn")}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
