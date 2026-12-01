import React, { useEffect, useState, useCallback } from "react";
import { RefreshCw, AlertCircle, Tag, CreditCard } from "lucide-react";
import {
  adminApi,
  AdminSubscriptionsResponse,
  AdminPromoCodesResponse,
} from "../services/adminApi";

export const AdminSubscriptionsTab: React.FC = () => {
  const [subs, setSubs] = useState<AdminSubscriptionsResponse | null>(null);
  const [promos, setPromos] = useState<AdminPromoCodesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [subRes, promoRes] = await Promise.all([
        adminApi.getSubscriptions(),
        adminApi.getPromoCodes(),
      ]);
      setSubs(subRes);
      setPromos(promoRes);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać danych subskrypcji.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Subskrypcje i kody promocyjne</h3>
          <p className="text-xs text-[#9BB0C5] mt-0.5">
            Dane na żywo z Stripe (tryb LIVE) oraz nadanych dostępów admin_grant
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Odśwież</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-1.5 rounded-lg bg-[#FF7A18] text-[#0F1A24] text-xs font-bold"
          >
            Ponów
          </button>
        </div>
      )}

      {loading && !subs ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-xl bg-[#132B41] border border-white/10 animate-pulse" />
          ))}
        </div>
      ) : subs ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl bg-[#132B41] border border-white/10 p-4">
            <p className="text-xs text-[#9BB0C5]">Aktywne Stripe PRO</p>
            <p className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
              {subs.summary.activeStripeCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#132B41] border border-white/10 p-4">
            <p className="text-xs text-[#9BB0C5]">Nadane przez admina (admin_grant)</p>
            <p className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
              {subs.summary.activeAdminGrantCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#132B41] border border-white/10 p-4">
            <p className="text-xs text-[#9BB0C5]">Szacowany MRR</p>
            <p className="text-2xl font-bold text-[#FF7A18] font-mono tabular-nums mt-1">
              £{subs.summary.mrrGbp.toFixed(2)}
            </p>
          </div>
        </div>
      ) : null}

      {/* Subscriptions Table */}
      <div className="rounded-xl bg-[#132B41] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2 text-sm font-bold text-white">
          <CreditCard className="w-4 h-4 text-[#FF7A18]" />
          <span>Lista subskrypcji ({subs?.subscriptions.length || 0})</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0F1A24]/60 border-b border-white/10 text-[11px] text-[#9BB0C5]">
                <th className="py-2.5 px-4">Użytkownik</th>
                <th className="py-2.5 px-3">Źródło</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Ważna do</th>
                <th className="py-2.5 px-4 text-right">Kwota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {!subs || subs.subscriptions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#9BB0C5]">
                    Brak zapisanych subskrypcji.
                  </td>
                </tr>
              ) : (
                subs.subscriptions.map((s) => (
                  <tr key={s.uid} className="hover:bg-white/5">
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-white">{s.displayName}</p>
                      <p className="text-[11px] text-[#9BB0C5]">{s.email}</p>
                    </td>
                    <td className="py-2.5 px-3 text-[#DCE7F3]">
                      {s.source === "admin_grant" ? `Admin (${s.grantedBy || "—"})` : s.source}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={s.active ? "text-emerald-300 font-semibold" : "text-[#9BB0C5]"}>
                        {s.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#9BB0C5]">
                      {s.paidUntil ? new Date(s.paidUntil).toLocaleDateString("pl-PL") : "Bezterminowo"}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-white">
                      £{s.amountGbp.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Promo Codes (read-only view from Stripe — never alters START50 / Stripe config) */}
      <div className="rounded-xl bg-[#132B41] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Tag className="w-4 h-4 text-[#FF7A18]" />
            <span>Kody promocyjne Stripe ({promos?.promoCodes.length || 0})</span>
          </div>
          <span className="text-xs text-[#9BB0C5]">
            Aktywny kod w aplikacji:{" "}
            <strong className="text-white font-mono">{promos?.activePromo?.code || "START50"}</strong>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#0F1A24]/60 border-b border-white/10 text-[11px] text-[#9BB0C5]">
                <th className="py-2.5 px-4">Kod</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Rabat</th>
                <th className="py-2.5 px-4 text-right">Użycia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {!promos || promos.promoCodes.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 px-4 text-center text-[#9BB0C5]">
                    {promos && !promos.stripeAvailable
                      ? "Brak aktywnego połączenia ze Stripe."
                      : "Brak kodów promocyjnych do wyświetlenia."}
                  </td>
                </tr>
              ) : (
                promos.promoCodes.map((p) => (
                  <tr key={p.id} className="hover:bg-white/5">
                    <td className="py-2.5 px-4 font-mono font-bold text-white">{p.code}</td>
                    <td className="py-2.5 px-3">
                      <span className={p.active ? "text-emerald-300" : "text-[#9BB0C5]"}>
                        {p.active ? "Aktywny" : "Wyłączony"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#DCE7F3]">
                      {p.amountOffGbp
                        ? `-£${p.amountOffGbp.toFixed(2)}`
                        : p.percentOff
                        ? `-${p.percentOff}%`
                        : "—"}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-white">
                      {p.timesRedeemed}
                      {p.maxRedemptions ? ` / ${p.maxRedemptions}` : ""}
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
