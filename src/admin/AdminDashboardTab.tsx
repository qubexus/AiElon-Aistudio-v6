import React, { useEffect, useState, useCallback } from "react";
import { RefreshCw, AlertCircle, Users, CreditCard, MessageSquare, HardDrive, Activity } from "lucide-react";
import { adminApi, AdminDashboardResponse, formatBytesHuman } from "../services/adminApi";

interface AdminDashboardTabProps {
  onNavigateTab?: (tab: "users" | "subscriptions" | "support" | "popups" | "activity" | "storage") => void;
}

export const AdminDashboardTab: React.FC<AdminDashboardTabProps> = ({ onNavigateTab }) => {
  const [data, setData] = useState<AdminDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getDashboard();
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać statystyk pulpitu.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (loading && !data) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="flex items-center justify-between">
          <div className="h-6 w-48 rounded bg-white/10 animate-pulse" />
          <div className="h-9 w-28 rounded-lg bg-white/10 animate-pulse" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-3"
            >
              <div className="h-4 w-28 rounded bg-white/10 animate-pulse" />
              <div className="h-8 w-20 rounded bg-white/10 animate-pulse" />
              <div className="h-3 w-36 rounded bg-white/10 animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-white">Błąd ładowania pulpitu</p>
            <p className="text-xs text-red-200 mt-1">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="px-4 py-2 rounded-lg bg-[#FF7A18] text-[#0F1A24] text-xs font-bold whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
        >
          Spróbuj ponownie
        </button>
      </div>
    );
  }

  const d = data!;
  const updatedLabel = d.updatedAt
    ? new Date(d.updatedAt).toLocaleString("pl-PL", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        day: "2-digit",
        month: "2-digit",
      })
    : "—";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Pulpit — dane na żywo</h3>
          <p className="text-xs text-[#9BB0C5] mt-0.5">
            Źródło: Firebase Auth, Firestore i Stripe · Ostatnia aktualizacja: {updatedLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Odśwież dane</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-950/40 border border-red-500/40 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-1.5">
          <p className="text-xs font-medium text-[#9BB0C5]">Wszyscy użytkownicy</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums">{d.totalUsers}</p>
          <p className="text-xs text-[#9BB0C5]">
            Nowi dziś: <span className="text-white font-mono tabular-nums">{d.newToday}</span> · 7 dni:{" "}
            <span className="text-white font-mono tabular-nums">{d.newThisWeek}</span>
          </p>
        </div>

        <div className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-1.5">
          <p className="text-xs font-medium text-[#9BB0C5]">Aktywni dzisiaj</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums">{d.activeToday}</p>
          <p className="text-xs text-[#9BB0C5]">
            Akcje dziś: <span className="text-white font-mono tabular-nums">{d.totalActionsToday}</span>
          </p>
        </div>

        <div className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-1.5">
          <p className="text-xs font-medium text-[#9BB0C5]">Aktywne PRO</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums">{d.proTotalCount}</p>
          <p className="text-xs text-[#9BB0C5]">
            Stripe: <span className="text-white font-mono tabular-nums">{d.proStripeCount}</span> · Nadane:{" "}
            <span className="text-white font-mono tabular-nums">{d.proAdminGrantCount}</span>
          </p>
        </div>

        <div className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-1.5">
          <p className="text-xs font-medium text-[#9BB0C5]">Przychód miesięczny (MRR)</p>
          <p className="text-2xl font-bold text-[#FF7A18] font-mono tabular-nums">
            £{d.mrrGbp.toFixed(2)}
          </p>
          <p className="text-xs text-[#9BB0C5]">
            Aktywny kod: <span className="text-white font-mono">{d.activePromo?.code || "START50"}</span>
          </p>
        </div>

        <div className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-1.5">
          <p className="text-xs font-medium text-[#9BB0C5]">Pobrania danych dzisiaj</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums">{d.totalPullsToday}</p>
          <p className="text-xs text-[#9BB0C5]">Otwarcia, odświeżenia i synchronizacje</p>
        </div>

        <div className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-1.5">
          <p className="text-xs font-medium text-[#9BB0C5]">Otwarte wątki pomocy</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums">{d.openSupportThreads}</p>
          <p className="text-xs text-[#9BB0C5]">
            Nieprzeczytane przez admina:{" "}
            <span className="text-[#FF7A18] font-mono tabular-nums font-semibold">
              {d.unreadSupportThreads}
            </span>
          </p>
        </div>

        <div className="rounded-xl bg-[#132B41] border border-white/10 p-4 space-y-1.5 sm:col-span-2">
          <p className="text-xs font-medium text-[#9BB0C5]">Łączne zajęte miejsce plików</p>
          <p className="text-2xl font-bold text-white font-mono tabular-nums">
            {formatBytesHuman(d.totalBytesUsed)}
          </p>
          <p className="text-xs text-[#9BB0C5]">
            Limit na użytkownika: {formatBytesHuman(d.totalLimitBytesPerUser)}
          </p>
        </div>
      </div>

      {/* Quick Navigation Actions */}
      {onNavigateTab && (
        <div className="border-t border-white/10 pt-5">
          <p className="text-xs font-semibold text-[#9BB0C5] mb-3">Szybkie przejścia</p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab("users")}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1D4F3C] hover:bg-[#25634b] text-xs font-semibold text-white transition-colors"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Zarządzaj użytkownikami</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("subscriptions")}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white transition-colors"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Subskrypcje i kody</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("support")}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Wiadomości pomocy ({d.unreadSupportThreads})</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("activity")}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white transition-colors"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Aktywność i pobrania</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("storage")}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white transition-colors"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Pamięć 5 GB</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
