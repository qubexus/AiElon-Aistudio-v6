import React, { useEffect, useState, useCallback } from "react";
import {
  Activity,
  Database,
  ShieldAlert,
  RefreshCw,
  AlertTriangle,
  FileSearch,
  LogIn,
  Loader2,
  Filter,
} from "lucide-react";
import {
  adminApi,
  AdminActivityResponse,
  AdminAuditLogItem,
} from "../services/adminApi";

type ActivitySubView = "pulls" | "actions" | "logs" | "audit";

const RESOURCE_LABELS: Record<string, string> = {
  profile: "Profil",
  cases: "Sprawy",
  documents: "Dokumenty",
  document_open: "Otwarcie dok.",
  notes: "Notatki",
  letters: "Pisma",
  chat_history: "Historia czatu",
  messages: "Wiadomości",
  support_threads: "Pomoc",
  files: "Pliki",
  file_download: "Pobranie pliku",
  subscription_status: "Status PRO",
  forum: "Forum",
};

const ACTION_LABELS: Record<string, string> = {
  login: "Logowanie",
  app_open: "Otwarcie app",
  chat_message_sent: "Wiadomość czat",
  document_generated: "Pismo / podsum.",
  file_uploaded: "Wgranie pliku",
  case_created: "Nowa sprawa",
  note_created: "Nowa notatka",
  letter_saved: "Zapis pisma",
  support_message_sent: "Wiad. pomocy",
};

export const AdminActivityTab: React.FC = () => {
  const [subView, setSubView] = useState<ActivitySubView>("pulls");

  const [activity, setActivity] = useState<AdminActivityResponse | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [uidFilter, setUidFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [actRes, auditRes] = await Promise.all([
        adminApi.getActivity({
          uid: uidFilter,
          category: categoryFilter,
          kind: kindFilter,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        }),
        adminApi.getAuditLogs(150),
      ]);
      setActivity(actRes);
      setAuditLogs(auditRes.logs || actRes.auditLogs || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Nie udało się pobrać danych aktywności i audytu."
      );
    } finally {
      setLoading(false);
    }
  }, [uidFilter, categoryFilter, kindFilter, dateFrom, dateTo]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Unique users for dropdown filter
  const userOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    activity?.userPullMatrix?.forEach((u) =>
      map.set(u.uid, `${u.displayName || u.email} (${u.email})`)
    );
    activity?.userActionMatrix?.forEach((u) => {
      if (!map.has(u.uid)) {
        map.set(u.uid, `${u.displayName || u.email} (${u.email})`);
      }
    });
    return Array.from(map.entries());
  }, [activity]);

  // Summary KPIs
  const totalPulls =
    activity?.userPullMatrix?.reduce((sum, u) => sum + (u.total || 0), 0) || 0;
  const totalInitialLoads =
    activity?.userPullMatrix?.reduce(
      (sum, u) =>
        sum +
        Object.values(u.resources || {}).reduce(
          (s, r) => s + (r.initial_load || 0),
          0
        ),
      0
    ) || 0;
  const totalRefreshes =
    activity?.userPullMatrix?.reduce(
      (sum, u) =>
        sum +
        Object.values(u.resources || {}).reduce(
          (s, r) => s + (r.refresh || 0),
          0
        ),
      0
    ) || 0;
  const totalAnomalies =
    activity?.userPullMatrix?.reduce(
      (sum, u) => sum + (u.anomalies?.length || 0),
      0
    ) || 0;

  return (
    <div className="space-y-5">
      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#132B41] border border-[#23394D] rounded-xl p-4">
          <div className="text-[11px] font-bold text-[#94A3B8]">
            Łączne pobrania danych
          </div>
          <div className="text-2xl font-extrabold text-white font-mono tabular-nums mt-1">
            {totalPulls}
          </div>
          <div className="text-[11px] text-[#94A3B8] mt-0.5">
            Wszystkie zasoby w filtrze
          </div>
        </div>
        <div className="bg-[#132B41] border border-[#23394D] rounded-xl p-4">
          <div className="text-[11px] font-bold text-[#94A3B8]">
            Pierwsze załadowania (initial_load)
          </div>
          <div className="text-2xl font-extrabold text-[#A7F3D0] font-mono tabular-nums mt-1">
            {totalInitialLoads}
          </div>
          <div className="text-[11px] text-[#94A3B8] mt-0.5">
            Start widoku po zalogowaniu
          </div>
        </div>
        <div className="bg-[#132B41] border border-[#23394D] rounded-xl p-4">
          <div className="text-[11px] font-bold text-[#94A3B8]">
            Odświeżenia (refresh)
          </div>
          <div className="text-2xl font-extrabold text-[#FF7A18] font-mono tabular-nums mt-1">
            {totalRefreshes}
          </div>
          <div className="text-[11px] text-[#94A3B8] mt-0.5">
            Ponowne pobrania i synchronizacje
          </div>
        </div>
        <div className="bg-[#132B41] border border-[#23394D] rounded-xl p-4">
          <div className="text-[11px] font-bold text-[#94A3B8]">
            Anomalie (&gt;500/dzień) · Audyt
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span
              className={`text-2xl font-extrabold font-mono tabular-nums ${
                totalAnomalies > 0 ? "text-[#F87171]" : "text-white"
              }`}
            >
              {totalAnomalies}
            </span>
            <span className="text-xs text-[#94A3B8] font-mono tabular-nums">
              / {auditLogs.length} wpisów audytu
            </span>
          </div>
          <div className="text-[11px] text-[#94A3B8] mt-0.5">
            Monitoring nadmiernych odświeżeń
          </div>
        </div>
      </div>

      {/* Sub-navigation + Filters */}
      <div className="bg-[#132B41] border border-[#23394D] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-xl bg-[#0F1A24] border border-[#23394D] p-1 gap-1">
            {(
              [
                { id: "pulls", label: "Pobrania i odświeżenia", icon: Database },
                { id: "actions", label: "Akcje użytkowników", icon: Activity },
                { id: "logs", label: "Wejścia i zdarzenia", icon: LogIn },
                {
                  id: "audit",
                  label: `Dziennik audytu (${auditLogs.length})`,
                  icon: ShieldAlert,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubView(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                    subView === tab.id
                      ? "bg-[#1D4F3C] text-white"
                      : "text-[#CBD5E1] hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#FF7A18]" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="px-3 py-2 rounded-lg bg-[#0F1A24] hover:bg-[#1B3A57] border border-[#23394D] text-xs font-bold text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Odśwież
          </button>
        </div>

        {/* Filters Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-[#1E3346]">
          <div className="flex items-center gap-1.5 text-xs text-[#94A3B8] lg:col-span-1">
            <Filter className="w-3.5 h-3.5 text-[#FF7A18] shrink-0" />
            <select
              value={uidFilter}
              onChange={(e) => setUidFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-xs text-white"
            >
              <option value="all">Wszyscy użytkownicy</option>
              {userOptions.map(([uid, label]) => (
                <option key={uid} value={uid}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-xs text-white"
          >
            <option value="all">Kategoria: Wszystkie</option>
            <option value="data_pull">Tylko pobrania danych</option>
            <option value="action">Tylko akcje</option>
          </select>

          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-xs text-white"
          >
            <option value="all">Typ pobrania: Wszystkie</option>
            <option value="initial_load">initial_load (pierwsze)</option>
            <option value="refresh">refresh (odświeżenia)</option>
            <option value="realtime_update">realtime_update (na żywo)</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Data od"
            className="px-2.5 py-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-xs text-white"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Data do"
            className="px-2.5 py-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-xs text-white"
          />
        </div>
      </div>

      {/* Loading / Error States */}
      {loading && !activity ? (
        <div className="bg-[#132B41] border border-[#23394D] rounded-2xl p-10 flex items-center justify-center gap-2 text-xs text-[#94A3B8]">
          <Loader2 className="w-5 h-5 animate-spin text-[#FF7A18]" />
          Ładowanie statystyk aktywności i pobrań danych...
        </div>
      ) : error ? (
        <div className="bg-[#3B181E] border border-[#7F1D1D] rounded-2xl p-5 text-xs text-[#FCA5A5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-1.5 rounded-lg bg-[#0F1A24] text-white font-bold cursor-pointer"
          >
            Ponów
          </button>
        </div>
      ) : (
        <>
          {/* 1. Data Pulls & Refreshes Matrix */}
          {subView === "pulls" && (
            <div className="bg-[#132B41] border border-[#23394D] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#23394D] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    Macierz pobrań i odświeżeń danych (Użytkownik × Zasób)
                  </h3>
                  <p className="text-[11px] text-[#94A3B8]">
                    Rozbicie na pierwsze załadowanie (init), odświeżenie (ref) i aktualizację na żywo (rt).
                  </p>
                </div>
              </div>

              {!activity?.userPullMatrix?.length ? (
                <div className="p-8 text-center text-xs text-[#94A3B8]">
                  Brak zarejestrowanych pobrań danych w wybranym zakresie.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#0F1A24] text-[#94A3B8] border-b border-[#23394D]">
                        <th className="py-3 px-4 font-bold">Użytkownik</th>
                        <th className="py-3 px-4 font-bold">Zasoby (init / ref / rt)</th>
                        <th className="py-3 px-4 font-bold text-right">Łącznie</th>
                        <th className="py-3 px-4 font-bold">Anomalie</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E3346]">
                      {activity.userPullMatrix.map((row) => (
                        <tr key={row.uid} className="hover:bg-[#0F1A24]/40 align-top">
                          <td className="py-3 px-4 min-w-[200px]">
                            <div className="font-bold text-white">
                              {row.displayName || row.email}
                            </div>
                            <div className="text-[11px] text-[#94A3B8]">
                              {row.email}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              {Object.entries(row.resources || {}).map(
                                ([resKey, counts]) => (
                                  <div
                                    key={resKey}
                                    className="px-2 py-1 rounded-lg bg-[#0F1A24] border border-[#23394D] text-[11px] font-mono tabular-nums"
                                  >
                                    <span className="font-sans font-bold text-[#E2E8F0]">
                                      {RESOURCE_LABELS[resKey] || resKey}:
                                    </span>{" "}
                                    <span className="text-[#A7F3D0]">
                                      {counts.initial_load}
                                    </span>
                                    <span className="text-[#64748B]">/</span>
                                    <span className="text-[#FF7A18]">
                                      {counts.refresh}
                                    </span>
                                    <span className="text-[#64748B]">/</span>
                                    <span className="text-[#93C5FD]">
                                      {counts.realtime_update}
                                    </span>
                                  </div>
                                )
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-extrabold text-white">
                            {row.total}
                          </td>
                          <td className="py-3 px-4">
                            {row.anomalies && row.anomalies.length > 0 ? (
                              <div className="space-y-1">
                                {row.anomalies.map((a, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#3B181E] border border-[#7F1D1D] text-[#FCA5A5] text-[10px] font-bold"
                                  >
                                    <AlertTriangle className="w-3 h-3" />
                                    {a.resource}: {a.count}/d ({a.date})
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#64748B]">
                                Norma
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* 2. User Actions Matrix + Daily Summary */}
          {subView === "actions" && (
            <div className="space-y-5">
              {activity?.dailyChart && activity.dailyChart.length > 0 && (
                <div className="bg-[#132B41] border border-[#23394D] rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-extrabold text-white">
                    Podsumowanie dzienne (Akcje vs Pobrania danych)
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                    {activity.dailyChart.slice(-14).map((d) => (
                      <div
                        key={d.date}
                        className="p-2.5 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs space-y-1"
                      >
                        <div className="text-[10px] font-bold text-[#94A3B8] font-mono">
                          {d.date}
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-[#A7F3D0]">Akcje:</span>
                          <span className="font-mono font-bold text-white tabular-nums">
                            {d.actions}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-[#FF7A18]">Pobr.:</span>
                          <span className="font-mono font-bold text-white tabular-nums">
                            {d.pulls}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-[#132B41] border border-[#23394D] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#23394D]">
                  <h3 className="text-sm font-extrabold text-white">
                    Akcje użytkowników (Użytkownik × Akcja)
                  </h3>
                </div>
                {!activity?.userActionMatrix?.length ? (
                  <div className="p-8 text-center text-xs text-[#94A3B8]">
                    Brak zarejestrowanych akcji użytkowników w wybranym zakresie.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#0F1A24] text-[#94A3B8] border-b border-[#23394D]">
                          <th className="py-3 px-4 font-bold">Użytkownik</th>
                          <th className="py-3 px-4 font-bold">Typy akcji</th>
                          <th className="py-3 px-4 font-bold text-right">Suma</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E3346]">
                        {activity.userActionMatrix.map((row) => (
                          <tr key={row.uid} className="hover:bg-[#0F1A24]/40">
                            <td className="py-3 px-4">
                              <div className="font-bold text-white">
                                {row.displayName || row.email}
                              </div>
                              <div className="text-[11px] text-[#94A3B8]">
                                {row.email}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex flex-wrap gap-1.5">
                                {Object.entries(row.counts || {}).map(
                                  ([actKey, cnt]) => (
                                    <span
                                      key={actKey}
                                      className="px-2 py-0.5 rounded bg-[#0F1A24] border border-[#23394D] text-[11px] text-[#E2E8F0] tabular-nums"
                                    >
                                      {ACTION_LABELS[actKey] || actKey}:{" "}
                                      <strong className="text-[#FF7A18]">
                                        {cnt}
                                      </strong>
                                    </span>
                                  )
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-extrabold text-white tabular-nums">
                              {row.total}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. Access Logs & Raw Events */}
          {subView === "logs" && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              <div className="bg-[#132B41] border border-[#23394D] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#23394D]">
                  <h3 className="text-sm font-extrabold text-white">
                    Logi wejść i sesji (czas UK)
                  </h3>
                </div>
                <div className="max-h-[480px] overflow-y-auto divide-y divide-[#1E3346]">
                  {!activity?.accessLogs?.length ? (
                    <div className="p-6 text-center text-xs text-[#94A3B8]">
                      Brak zarejestrowanych wejść.
                    </div>
                  ) : (
                    activity.accessLogs.slice(0, 100).map((log) => (
                      <div key={log.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white truncate">
                            {log.displayName || log.email}
                          </span>
                          <span className="text-[10px] font-mono text-[#FF7A18] shrink-0">
                            {log.ukDateTime}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#CBD5E1] flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>Typ: {log.eventType}</span>
                          <span>
                            Lokalizacja: {log.city}, {log.country}
                          </span>
                          <span>IP: {log.ip}</span>
                          {log.device && <span>Urządzenie: {log.device}</span>}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-[#132B41] border border-[#23394D] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#23394D]">
                  <h3 className="text-sm font-extrabold text-white">
                    Ostatnie zdarzenia (activity_events)
                  </h3>
                </div>
                <div className="max-h-[480px] overflow-y-auto divide-y divide-[#1E3346]">
                  {!activity?.events?.length ? (
                    <div className="p-6 text-center text-xs text-[#94A3B8]">
                      Brak zdarzeń w filtrze.
                    </div>
                  ) : (
                    activity.events.slice(0, 100).map((ev) => (
                      <div
                        key={ev.id}
                        className="p-3.5 text-xs flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {ev.displayName || ev.email || ev.uid}
                          </div>
                          <div className="text-[11px] text-[#94A3B8]">
                            {ev.category === "data_pull" ? "Pobranie" : "Akcja"}:{" "}
                            <span className="text-[#E2E8F0] font-semibold">
                              {RESOURCE_LABELS[ev.type] ||
                                ACTION_LABELS[ev.type] ||
                                ev.type}
                            </span>
                            {ev.kind ? ` (${ev.kind})` : ""} × {ev.count}
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-[#94A3B8] shrink-0">
                          {ev.ukDateTime}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. Admin Audit Log */}
          {subView === "audit" && (
            <div className="bg-[#132B41] border border-[#23394D] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#23394D] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileSearch className="w-4 h-4 text-[#FF7A18]" />
                  <h3 className="text-sm font-extrabold text-white">
                    Dziennik audytu administratora (admin_audit_log)
                  </h3>
                </div>
                <span className="text-xs text-[#94A3B8] tabular-nums">
                  Wpisy: {auditLogs.length}
                </span>
              </div>

              {auditLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#94A3B8]">
                  Brak wpisów audytu. Każda operacja w panelu admina jest rejestrowana automatycznie po stronie serwera.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#0F1A24] text-[#94A3B8] border-b border-[#23394D]">
                        <th className="py-3 px-4 font-bold">Kiedy</th>
                        <th className="py-3 px-4 font-bold">Kto</th>
                        <th className="py-3 px-4 font-bold">Akcja</th>
                        <th className="py-3 px-4 font-bold">Cel</th>
                        <th className="py-3 px-4 font-bold">Szczegóły</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E3346]">
                      {auditLogs.map((item) => (
                        <tr key={item.id} className="hover:bg-[#0F1A24]/40 align-top">
                          <td className="py-3 px-4 font-mono text-[11px] text-[#94A3B8] whitespace-nowrap">
                            {new Date(item.when).toLocaleString("pl-PL")}
                          </td>
                          <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                            {item.who}
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded bg-[#1D4F3C] text-[#A7F3D0] font-mono text-[11px] font-bold">
                              {item.action}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[#CBD5E1]">
                            {item.targetLabel || item.targetUid || "—"}
                          </td>
                          <td className="py-3 px-4 text-[11px] font-mono text-[#94A3B8] max-w-xs break-all">
                            {item.details && Object.keys(item.details).length > 0
                              ? JSON.stringify(item.details)
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
