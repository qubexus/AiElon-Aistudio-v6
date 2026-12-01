import React, { useEffect, useState, useCallback } from "react";
import { RefreshCw, AlertCircle, Send, CheckCircle2, MessageSquare } from "lucide-react";
import { adminApi, AdminSupportThread } from "../services/adminApi";

export const AdminSupportTab: React.FC = () => {
  const [threads, setThreads] = useState<AdminSupportThread[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadThreads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getSupportThreads();
      const list = res.threads || [];
      setThreads(list);
      setSelectedId((prev) => (prev && list.some((t) => t.id === prev) ? prev : list[0]?.id || null));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać wiadomości pomocy.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  const selectedThread = threads.find((t) => t.id === selectedId) || null;

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !replyText.trim()) return;
    setSending(true);
    setError(null);
    try {
      await adminApi.replySupportThread(selectedThread.id, replyText.trim());
      setReplyText("");
      await loadThreads();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się wysłać odpowiedzi.");
    } finally {
      setSending(false);
    }
  };

  const handleToggleStatus = async (thread: AdminSupportThread) => {
    setSending(true);
    setError(null);
    try {
      const nextStatus = thread.status === "open" ? "closed" : "open";
      await adminApi.updateSupportThreadStatus(thread.id, nextStatus);
      await loadThreads();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się zmienić statusu wątku.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Wiadomości pomocy ({threads.length})</h3>
          <p className="text-xs text-[#9BB0C5] mt-0.5">
            Zgłoszenia użytkowników z Firestore i serwera — odpowiedzi zapisywane w audycie
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadThreads()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Odśwież</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-4 flex items-center gap-2 text-xs text-red-200">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && threads.length === 0 ? (
        <div className="h-64 rounded-xl bg-[#132B41] border border-white/10 animate-pulse" />
      ) : threads.length === 0 ? (
        <div className="rounded-xl bg-[#132B41] border border-white/10 p-10 text-center space-y-2">
          <MessageSquare className="w-8 h-8 text-[#9BB0C5] mx-auto" />
          <p className="text-sm font-semibold text-white">Brak zgłoszeń pomocy</p>
          <p className="text-xs text-[#9BB0C5]">
            Gdy użytkownik wyśle wiadomość przez czat pomocy, wątek pojawi się tutaj.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-xl bg-[#132B41] border border-white/10 divide-y divide-white/10 max-h-[540px] overflow-y-auto">
            {threads.map((th) => (
              <button
                key={th.id}
                type="button"
                onClick={() => setSelectedId(th.id)}
                className={`w-full text-left p-3.5 transition-colors ${
                  selectedId === th.id ? "bg-[#1D4F3C]/40" : "hover:bg-white/5"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-white truncate">{th.displayName || th.email}</p>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      th.status === "open" ? "text-[#FF7A18]" : "text-[#9BB0C5]"
                    }`}
                  >
                    {th.status === "open" ? "Otwarty" : "Zamknięty"}
                  </span>
                </div>
                <p className="text-[11px] text-[#DCE7F3] truncate mt-0.5">{th.subject || "Wiadomość"}</p>
                <p className="text-[11px] text-[#9BB0C5] truncate mt-1">{th.lastMessagePreview}</p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-2 rounded-xl bg-[#132B41] border border-white/10 p-4 flex flex-col gap-4 max-h-[540px]">
            {selectedThread ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div>
                    <p className="text-sm font-bold text-white">{selectedThread.subject || "Zgłoszenie"}</p>
                    <p className="text-xs text-[#9BB0C5]">
                      {selectedThread.displayName} · {selectedThread.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void handleToggleStatus(selectedThread)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1A24] hover:bg-[#192c3d] border border-white/15 text-xs font-semibold text-white"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#FF7A18]" />
                    <span>{selectedThread.status === "open" ? "Zamknij wątek" : "Otwórz ponownie"}</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                  {selectedThread.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-lg p-3 text-xs ${
                        m.author === "admin"
                          ? "bg-[#1D4F3C]/45 border border-[#1D4F3C] ml-6"
                          : "bg-[#0F1A24] border border-white/10 mr-6"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-[#9BB0C5] mb-1">
                        <span className="font-semibold text-white">
                          {m.author === "admin" ? `Admin (${m.authorName})` : m.authorName}
                        </span>
                        <span className="font-mono tabular-nums">
                          {new Date(m.createdAt).toLocaleString("pl-PL")}
                        </span>
                      </div>
                      <p className="text-[#F1F5F9] whitespace-pre-wrap">{m.text}</p>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleReply} className="flex gap-2 border-t border-white/10 pt-3">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Napisz odpowiedź dla użytkownika..."
                    className="flex-1 rounded-lg bg-[#0F1A24] border border-white/15 px-3 py-2 text-xs text-white placeholder-[#9BB0C5]/60 focus:outline-none focus:border-[#FF7A18]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF7A18] text-[#0F1A24] text-xs font-bold disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Wyślij</span>
                  </button>
                </form>
              </>
            ) : (
              <p className="text-xs text-[#9BB0C5]">Wybierz wątek z listy po lewej stronie.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
