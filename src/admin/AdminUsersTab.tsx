import React, { useEffect, useState, useCallback } from "react";
import {
  Search,
  RefreshCw,
  AlertCircle,
  UserPlus,
  X,
  Shield,
  Ban,
  CheckCircle2,
  KeyRound,
  Mail,
  Trash2,
  Crown,
  Copy,
  Check,
} from "lucide-react";
import {
  adminApi,
  AdminUserListItem,
  AdminUserDetailResponse,
  formatBytesHuman,
} from "../services/adminApi";

export const AdminUsersTab: React.FC = () => {
  const [users, setUsers] = useState<AdminUserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "pro" | "free" | "disabled" | "admins" | "unverified">("all");
  const [sortBy, setSortBy] = useState<"createdAt" | "lastEntryAt" | "email" | "bytesUsed">("createdAt");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Selected User Detail
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminUserDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);

  // Grant PRO form state
  const [grantDays, setGrantDays] = useState<string>("30");
  const [grantReason, setGrantReason] = useState<string>("");
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [generatedLink, setGeneratedLink] = useState<{ label: string; url: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Create User Modal
  const [showCreate, setShowCreate] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<"user" | "admin">("user");
  const [newLocale, setNewLocale] = useState<"pl" | "en" | "ro">("pl");
  const [newGrantPro, setNewGrantPro] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getUsers({
        search: search.trim() || undefined,
        filter,
        sortBy,
        sortDir: "desc",
        page,
        pageSize: 25,
      });
      setUsers(res.users || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać listy użytkowników.");
    } finally {
      setLoading(false);
    }
  }, [search, filter, sortBy, page]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadUsers();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadUsers]);

  const loadUserDetail = useCallback(async (uid: string) => {
    setSelectedUid(uid);
    setDetailLoading(true);
    setDetailError(null);
    setGeneratedLink(null);
    setConfirmDeleteUid(null);
    try {
      const res = await adminApi.getUserDetail(uid);
      setDetail(res);
    } catch (err: unknown) {
      setDetailError(err instanceof Error ? err.message : "Nie udało się pobrać szczegółów konta.");
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handlePatchUser = async (
    uid: string,
    payload: Parameters<typeof adminApi.patchUser>[1],
    successText: string
  ) => {
    setMutating(true);
    setActionNotice(null);
    try {
      await adminApi.patchUser(uid, payload);
      setActionNotice({ type: "ok", text: successText });
      await Promise.all([loadUsers(), loadUserDetail(uid)]);
    } catch (err: unknown) {
      setActionNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Nie udało się zapisać zmiany na serwerze.",
      });
    } finally {
      setMutating(false);
    }
  };

  const handlePasswordReset = async (uid: string) => {
    setMutating(true);
    setActionNotice(null);
    try {
      const res = await adminApi.sendPasswordReset(uid);
      if (res.resetLink) {
        setGeneratedLink({ label: "Link resetu hasła", url: res.resetLink });
      }
      setActionNotice({
        type: "ok",
        text: res.emailSent
          ? "Wysłano e-mail z resetem hasła."
          : "Wygenerowano link resetu hasła poniżej.",
      });
    } catch (err: unknown) {
      setActionNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Nie udało się zresetować hasła.",
      });
    } finally {
      setMutating(false);
    }
  };

  const handleResendVerification = async (uid: string) => {
    setMutating(true);
    setActionNotice(null);
    try {
      const res = await adminApi.resendVerification(uid);
      if (res.verificationLink) {
        setGeneratedLink({ label: "Link weryfikacyjny e-mail", url: res.verificationLink });
      }
      setActionNotice({
        type: "ok",
        text: res.emailSent
          ? "Ponownie wysłano e-mail weryfikacyjny."
          : "Wygenerowano link weryfikacyjny poniżej.",
      });
    } catch (err: unknown) {
      setActionNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Nie udało się wysłać weryfikacji.",
      });
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteUser = async (uid: string) => {
    setMutating(true);
    setActionNotice(null);
    try {
      await adminApi.deleteUser(uid);
      setActionNotice({ type: "ok", text: "Konto użytkownika zostało usunięte." });
      setSelectedUid(null);
      setDetail(null);
      setConfirmDeleteUid(null);
      await loadUsers();
    } catch (err: unknown) {
      setActionNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Nie udało się usunąć konta.",
      });
    } finally {
      setMutating(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setCreating(true);
    setActionNotice(null);
    try {
      const res = await adminApi.createUser({
        email: newEmail.trim(),
        displayName: newName.trim() || newEmail.trim().split("@")[0],
        role: newRole,
        locale: newLocale,
        grantPro: newGrantPro,
        grantReason: newGrantPro ? "Nadane przy tworzeniu konta" : undefined,
      });
      setShowCreate(false);
      setNewEmail("");
      setNewName("");
      setNewRole("user");
      setNewGrantPro(false);
      setActionNotice({
        type: "ok",
        text: `Utworzono konto ${res.user.email}.${
          res.tempPassword ? ` Hasło tymczasowe: ${res.tempPassword}` : ""
        }`,
      });
      await loadUsers();
    } catch (err: unknown) {
      setActionNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Nie udało się utworzyć użytkownika.",
      });
    } finally {
      setCreating(false);
    }
  };

  const copyLink = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard fallback not needed
    }
  };

  return (
    <div className="space-y-5">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Użytkownicy ({total})</h3>
          <p className="text-xs text-[#9BB0C5] mt-0.5">
            Lista kont z Firebase Auth i Firestore · Wszystkie zmiany zapisywane przez PATCH na serwerze
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FF7A18] hover:opacity-90 text-[#0F1A24] text-xs font-bold whitespace-nowrap shrink-0 transition-opacity"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Dodaj użytkownika</span>
          </button>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#132B41] hover:bg-[#1b3a56] border border-white/15 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Odśwież</span>
          </button>
        </div>
      </div>

      {actionNotice && (
        <div
          className={`rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3 border ${
            actionNotice.type === "ok"
              ? "bg-[#1D4F3C]/40 border-[#1D4F3C] text-emerald-100"
              : "bg-red-950/50 border-red-500/40 text-red-200"
          }`}
        >
          <span>{actionNotice.text}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-white/70 hover:text-white"
            aria-label="Zamknij komunikat"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Create User Form */}
      {showCreate && (
        <form
          onSubmit={handleCreateUser}
          className="rounded-xl bg-[#132B41] border border-white/15 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-white">Nowe konto użytkownika</h4>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-[#9BB0C5] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Adres e-mail *"
              className="rounded-lg bg-[#0F1A24] border border-white/15 px-3 py-2 text-xs text-white placeholder-[#9BB0C5]/60 focus:outline-none focus:border-[#FF7A18]"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Imię i nazwisko"
              className="rounded-lg bg-[#0F1A24] border border-white/15 px-3 py-2 text-xs text-white placeholder-[#9BB0C5]/60 focus:outline-none focus:border-[#FF7A18]"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as "user" | "admin")}
              className="rounded-lg bg-[#0F1A24] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF7A18]"
            >
              <option value="user">Rola: Użytkownik</option>
              <option value="admin">Rola: Administrator</option>
            </select>
            <select
              value={newLocale}
              onChange={(e) => setNewLocale(e.target.value as "pl" | "en" | "ro")}
              className="rounded-lg bg-[#0F1A24] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF7A18]"
            >
              <option value="pl">Język: Polski</option>
              <option value="en">Język: English</option>
              <option value="ro">Język: Română</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#DCE7F3] cursor-pointer">
              <input
                type="checkbox"
                checked={newGrantPro}
                onChange={(e) => setNewGrantPro(e.target.checked)}
                className="rounded border-white/30"
              />
              <span>Nadaj bezpłatny dostęp PRO (admin_grant)</span>
            </label>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-lg bg-[#1D4F3C] hover:bg-[#25634b] text-white text-xs font-bold disabled:opacity-60"
            >
              {creating ? "Tworzenie..." : "Utwórz konto"}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9BB0C5] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Szukaj po e-mailu, nazwie lub UID..."
            className="w-full rounded-lg bg-[#132B41] border border-white/15 pl-9 pr-3 py-2 text-xs text-white placeholder-[#9BB0C5]/60 focus:outline-none focus:border-[#FF7A18]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filter}
            onChange={(e) => {
              setPage(1);
              setFilter(e.target.value as typeof filter);
            }}
            className="rounded-lg bg-[#132B41] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF7A18]"
          >
            <option value="all">Wszyscy</option>
            <option value="pro">Aktywne PRO</option>
            <option value="free">Bez PRO</option>
            <option value="admins">Administratorzy</option>
            <option value="disabled">Zablokowani</option>
            <option value="unverified">Niezweryfikowany e-mail</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg bg-[#132B41] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FF7A18]"
          >
            <option value="createdAt">Sortuj: Data rejestracji</option>
            <option value="lastEntryAt">Sortuj: Ostatnia aktywność</option>
            <option value="email">Sortuj: E-mail</option>
            <option value="bytesUsed">Sortuj: Zajęte miejsce</option>
          </select>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="px-3 py-1.5 rounded-lg bg-[#FF7A18] text-[#0F1A24] text-xs font-bold shrink-0"
          >
            Ponów
          </button>
        </div>
      )}

      {/* Main Split: Table + Detail Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div className={`${selectedUid ? "xl:col-span-2" : "xl:col-span-3"} rounded-xl bg-[#132B41] border border-white/10 overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 bg-[#0F1A24]/60 text-[11px] font-semibold text-[#9BB0C5]">
                  <th className="py-3 px-4">Użytkownik</th>
                  <th className="py-3 px-3">Rola / Status</th>
                  <th className="py-3 px-3">PRO</th>
                  <th className="py-3 px-3 text-right">Miejsce</th>
                  <th className="py-3 px-4 text-right">Rejestracja</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 text-xs">
                {loading && users.length === 0 ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={5} className="py-3.5 px-4">
                        <div className="h-4 w-full rounded bg-white/10 animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-[#9BB0C5]">
                      Brak użytkowników spełniających wybrane kryteria.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const isSelected = selectedUid === u.uid;
                    return (
                      <tr
                        key={u.uid}
                        onClick={() => void loadUserDetail(u.uid)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? "bg-[#1D4F3C]/35" : "hover:bg-white/5"
                        }`}
                      >
                        <td className="py-3 px-4">
                          <p className="font-semibold text-white">{u.displayName || "Bez nazwy"}</p>
                          <p className="text-[11px] text-[#9BB0C5]">{u.email}</p>
                        </td>
                        <td className="py-3 px-3">
                          <span className={u.role === "admin" ? "text-[#FF7A18] font-semibold" : "text-[#DCE7F3]"}>
                            {u.role === "admin" ? "Admin" : "Użytkownik"}
                          </span>
                          <span className="text-[#9BB0C5]"> · </span>
                          <span className={u.disabled ? "text-red-400 font-semibold" : "text-emerald-300"}>
                            {u.disabled ? "Zablokowany" : "Aktywny"}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          {u.proActive ? (
                            <span className="text-emerald-300 font-semibold">
                              {u.proSource === "admin_grant" ? "PRO (nadane)" : "PRO (Stripe)"}
                            </span>
                          ) : (
                            <span className="text-[#9BB0C5]">Brak</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#DCE7F3]">
                          {formatBytesHuman(u.bytesUsed)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#9BB0C5]">
                          {u.createdAt ? new Date(u.createdAt).toLocaleDateString("pl-PL") : "—"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-white/10 text-xs text-[#9BB0C5]">
              <span>
                Strona <strong className="text-white font-mono tabular-nums">{page}</strong> z{" "}
                <strong className="text-white font-mono tabular-nums">{totalPages}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg bg-[#0F1A24] border border-white/15 text-white disabled:opacity-40"
                >
                  Poprzednia
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg bg-[#0F1A24] border border-white/15 text-white disabled:opacity-40"
                >
                  Następna
                </button>
              </div>
            </div>
          )}
        </div>

        {/* User Detail Drawer */}
        {selectedUid && (
          <div className="rounded-xl bg-[#132B41] border border-white/15 p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h4 className="text-sm font-bold text-white">Karta użytkownika</h4>
              <button
                type="button"
                onClick={() => {
                  setSelectedUid(null);
                  setDetail(null);
                }}
                className="text-[#9BB0C5] hover:text-white"
                aria-label="Zamknij kartę"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading ? (
              <div className="space-y-3 py-4">
                <div className="h-5 w-40 rounded bg-white/10 animate-pulse" />
                <div className="h-4 w-56 rounded bg-white/10 animate-pulse" />
                <div className="h-20 w-full rounded bg-white/10 animate-pulse" />
              </div>
            ) : detailError ? (
              <div className="text-xs text-red-200 bg-red-950/40 border border-red-500/40 rounded-lg p-3">
                {detailError}
              </div>
            ) : detail ? (
              <div className="space-y-4 text-xs">
                <div>
                  <p className="text-sm font-bold text-white">{detail.user.displayName}</p>
                  <p className="text-[#9BB0C5]">{detail.user.email}</p>
                  <p className="text-[11px] font-mono text-[#9BB0C5]/80 mt-1 break-all">
                    UID: {detail.user.uid}
                  </p>
                  <p className="text-[11px] text-[#9BB0C5] mt-1">
                    E-mail: {detail.user.emailVerified ? "Zweryfikowany" : "Niezweryfikowany"} ·
                    Język: {detail.user.locale.toUpperCase()} · Dostawca: {detail.user.provider}
                  </p>
                  {(detail.user.lastEntryCity || detail.user.lastEntryDevice) && (
                    <p className="text-[11px] text-[#9BB0C5] mt-1">
                      Ostatnie wejście: {detail.user.lastEntryCity || "—"} ·{" "}
                      {detail.user.lastEntryDevice || "—"}
                    </p>
                  )}
                </div>

                {/* Role & Block via PATCH /api/admin/users/:uid */}
                <div className="border-t border-white/10 pt-3 space-y-2">
                  <p className="font-semibold text-white">Uprawnienia i blokada (PATCH)</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() =>
                        void handlePatchUser(
                          detail.user.uid,
                          { role: detail.user.role === "admin" ? "user" : "admin" },
                          detail.user.role === "admin"
                            ? "Odebrano uprawnienia administratora."
                            : "Nadano uprawnienia administratora."
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F1A24] hover:bg-[#192c3d] border border-white/15 text-white font-semibold disabled:opacity-50"
                    >
                      <Shield className="w-3.5 h-3.5 text-[#FF7A18]" />
                      <span>{detail.user.role === "admin" ? "Odbierz Admina" : "Nadaj Admina"}</span>
                    </button>

                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() =>
                        void handlePatchUser(
                          detail.user.uid,
                          { disabled: !detail.user.disabled },
                          detail.user.disabled
                            ? "Odblokowano konto w Firebase Auth."
                            : "Zablokowano konto w Firebase Auth."
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold disabled:opacity-50 ${
                        detail.user.disabled
                          ? "bg-[#1D4F3C] text-white"
                          : "bg-red-900/60 hover:bg-red-900 text-red-100 border border-red-500/40"
                      }`}
                    >
                      {detail.user.disabled ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Odblokuj konto</span>
                        </>
                      ) : (
                        <>
                          <Ban className="w-3.5 h-3.5" />
                          <span>Zablokuj konto</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* PRO management via PATCH /api/admin/users/:uid */}
                <div className="border-t border-white/10 pt-3 space-y-2.5">
                  <p className="font-semibold text-white flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-[#FF7A18]" />
                    <span>Dostęp PRO (PATCH)</span>
                  </p>
                  <p className="text-[#9BB0C5]">
                    Status:{" "}
                    <strong className="text-white">
                      {detail.subscription.active
                        ? `${detail.subscription.source === "admin_grant" ? "PRO nadane" : "PRO Stripe"}${
                            detail.subscription.paidUntil
                              ? ` do ${new Date(detail.subscription.paidUntil).toLocaleDateString("pl-PL")}`
                              : " (bezterminowo)"
                          }`
                        : "Brak aktywnej subskrypcji"}
                    </strong>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min="0"
                      value={grantDays}
                      onChange={(e) => setGrantDays(e.target.value)}
                      placeholder="Dni (0 = bezterminowo)"
                      className="rounded-lg bg-[#0F1A24] border border-white/15 px-2.5 py-1.5 text-xs text-white font-mono"
                    />
                    <input
                      type="text"
                      value={grantReason}
                      onChange={(e) => setGrantReason(e.target.value)}
                      placeholder="Powód (opcjonalnie)"
                      className="rounded-lg bg-[#0F1A24] border border-white/15 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() =>
                        void handlePatchUser(
                          detail.user.uid,
                          {
                            proAction: "grant",
                            days: Number(grantDays) > 0 ? Number(grantDays) : undefined,
                            grantReason: grantReason.trim() || undefined,
                          },
                          "Nadano dostęp PRO użytkownikowi."
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#1D4F3C] hover:bg-[#25634b] text-white font-semibold disabled:opacity-50"
                    >
                      Nadaj PRO
                    </button>
                    {detail.subscription.active && (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() =>
                          void handlePatchUser(
                            detail.user.uid,
                            { proAction: "revoke" },
                            "Odebrano dostęp PRO użytkownikowi."
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#0F1A24] hover:bg-red-950/60 border border-red-500/40 text-red-200 font-semibold disabled:opacity-50"
                      >
                        Odbierz PRO
                      </button>
                    )}
                  </div>
                </div>

                {/* Auth Actions */}
                <div className="border-t border-white/10 pt-3 space-y-2">
                  <p className="font-semibold text-white">Akcje konta</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() => void handlePasswordReset(detail.user.uid)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1A24] hover:bg-[#192c3d] border border-white/15 text-white font-semibold disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Reset hasła</span>
                    </button>
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() => void handleResendVerification(detail.user.uid)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1A24] hover:bg-[#192c3d] border border-white/15 text-white font-semibold disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Wyślij weryfikację</span>
                    </button>
                    {confirmDeleteUid === detail.user.uid ? (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() => void handleDeleteUser(detail.user.uid)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Potwierdź usunięcie</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() => setConfirmDeleteUid(detail.user.uid)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1A24] hover:bg-red-950/60 border border-red-500/30 text-red-300 font-semibold disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Usuń konto</span>
                      </button>
                    )}
                  </div>

                  {generatedLink && (
                    <div className="rounded-lg bg-[#0F1A24] border border-white/15 p-2.5 space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#FF7A18]">{generatedLink.label}</p>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={generatedLink.url}
                          className="flex-1 bg-transparent text-[11px] font-mono text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void copyLink(generatedLink.url)}
                          className="p-1.5 rounded bg-white/10 hover:bg-white/20 text-white"
                          aria-label="Kopiuj link"
                        >
                          {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Data pulls summary for this user */}
                <div className="border-t border-white/10 pt-3 space-y-1.5">
                  <p className="font-semibold text-white">Pamięć i pobrania danych</p>
                  <p className="text-[#9BB0C5]">
                    Zajęte miejsce:{" "}
                    <span className="text-white font-mono tabular-nums">
                      {formatBytesHuman(detail.usage.bytesUsed)}
                    </span>{" "}
                    · Pliki: <span className="text-white font-mono">{detail.usage.filesCount}</span> ·
                    Pisma: <span className="text-white font-mono">{detail.usage.lettersCount}</span>
                  </p>
                  {Object.keys(detail.pullsByResource || {}).length > 0 && (
                    <div className="mt-2 space-y-1">
                      {Object.entries(detail.pullsByResource).map(([resName, stats]) => (
                        <div
                          key={resName}
                          className="flex items-center justify-between text-[11px] py-1 border-b border-white/5"
                        >
                          <span className="text-[#DCE7F3] font-mono">{resName}</span>
                          <span className="text-[#9BB0C5] font-mono tabular-nums">
                            init: {stats.initial_load} · refr: {stats.refresh} · sum: {stats.total}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};
