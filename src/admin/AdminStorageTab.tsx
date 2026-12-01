import React, { useEffect, useState, useCallback } from "react";
import { RefreshCw, AlertCircle, HardDrive } from "lucide-react";
import { adminApi, AdminStorageResponse, formatBytesHuman } from "../services/adminApi";

export const AdminStorageTab: React.FC = () => {
  const [data, setData] = useState<AdminStorageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [recalcUid, setRecalcUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStorage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getStorage();
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać zużycia pamięci.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStorage();
  }, [loadStorage]);

  const handleRecalc = async (uid: string) => {
    setRecalcUid(uid);
    setError(null);
    try {
      await adminApi.recalculateUserStorage(uid);
      await loadStorage();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się przeliczyć pamięci.");
    } finally {
      setRecalcUid(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Pamięć plików i limity 5 GB</h3>
          <p className="text-xs text-[#9BB0C5] mt-0.5">
            Rzeczywiste zużycie z kolekcji usage/{`{uid}`} · Łącznie:{" "}
            <strong className="text-white font-mono tabular-nums">
              {data ? formatBytesHuman(data.totalBytesUsed) : "—"}
            </strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStorage()}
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

      <div className="rounded-xl bg-[#132B41] border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0F1A24]/60 border-b border-white/10 text-[11px] text-[#9BB0C5]">
                <th className="py-3 px-4">Użytkownik</th>
                <th className="py-3 px-3 text-right">Zajęte / 5 GB</th>
                <th className="py-3 px-3 text-right">%</th>
                <th className="py-3 px-3 text-right">Pliki / Pisma</th>
                <th className="py-3 px-4 text-right">Akcja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {loading && !data ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={5} className="py-3 px-4">
                      <div className="h-4 w-full rounded bg-white/10 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : !data || data.users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#9BB0C5]">
                    <HardDrive className="w-6 h-6 mx-auto mb-2 opacity-60" />
                    Brak danych zużycia pamięci.
                  </td>
                </tr>
              ) : (
                data.users.map((row) => (
                  <tr key={row.uid} className="hover:bg-white/5">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">{row.displayName}</p>
                      <p className="text-[11px] text-[#9BB0C5]">{row.email}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-white">
                      {formatBytesHuman(row.bytesUsed)} / {formatBytesHuman(row.limitBytes)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#FF7A18]">
                      {row.percentUsed.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#DCE7F3]">
                      {row.filesCount} / {row.lettersCount}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={recalcUid === row.uid}
                        onClick={() => void handleRecalc(row.uid)}
                        className="px-2.5 py-1 rounded-lg bg-[#0F1A24] hover:bg-[#192c3d] border border-white/15 text-[11px] font-semibold text-white disabled:opacity-50"
                      >
                        {recalcUid === row.uid ? "Przeliczanie..." : "Przelicz"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
