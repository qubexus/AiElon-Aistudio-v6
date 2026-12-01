import React, { useEffect, useState, useCallback } from "react";
import {
  X,
  ShieldCheck,
  LayoutDashboard,
  Users,
  CreditCard,
  MessageSquare,
  Megaphone,
  Activity,
  HardDrive,
  RefreshCw,
  AlertTriangle,
  Lock,
  Loader2,
  Menu,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { adminApi, AdminApiError, AdminMeResponse } from "../services/adminApi";
import { AdminDashboardTab } from "../admin/AdminDashboardTab";
import { AdminUsersTab } from "../admin/AdminUsersTab";
import { AdminSubscriptionsTab } from "../admin/AdminSubscriptionsTab";
import { AdminSupportTab } from "../admin/AdminSupportTab";
import { AdminPopupsTab } from "../admin/AdminPopupsTab";
import { AdminActivityTab } from "../admin/AdminActivityTab";
import { AdminStorageTab } from "../admin/AdminStorageTab";

type AdminSectionId =
  | "dashboard"
  | "users"
  | "subscriptions"
  | "support"
  | "popups"
  | "activity"
  | "storage";

interface NavItem {
  id: AdminSectionId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Pulpit",
    description: "Statystyki i przegląd",
    icon: LayoutDashboard,
  },
  {
    id: "users",
    label: "Użytkownicy",
    description: "Konta, role, PRO, blokady",
    icon: Users,
  },
  {
    id: "subscriptions",
    label: "Subskrypcje i kody",
    description: "Stripe LIVE, nadania PRO, START50",
    icon: CreditCard,
  },
  {
    id: "support",
    label: "Wiadomości pomocy",
    description: "Zgłoszenia użytkowników",
    icon: MessageSquare,
  },
  {
    id: "popups",
    label: "Popupy i ogłoszenia",
    description: "Kreator popupów, statystyki, komunikaty",
    icon: Megaphone,
  },
  {
    id: "activity",
    label: "Aktywność i pobrania",
    description: "initial_load / refresh, wejścia, audyt",
    icon: Activity,
  },
  {
    id: "storage",
    label: "Pamięć 5 GB",
    description: "Zużycie plików i pism",
    icon: HardDrive,
  },
];

export const AdminModal: React.FC = () => {
  const { isAdminModalOpen, setIsAdminModalOpen } = useApp();
  const { firebaseUser } = useAuth();

  const [activeTab, setActiveTab] = useState<AdminSectionId>("dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Server-side permission gate via GET /api/admin/me
  const [authState, setAuthState] = useState<
    "idle" | "checking" | "allowed" | "denied" | "error"
  >("idle");
  const [adminMe, setAdminMe] = useState<AdminMeResponse | null>(null);
  const [authErrorMsg, setAuthErrorMsg] = useState<string>("");

  // Auto-open admin panel when navigating directly to /admin while authenticated
  useEffect(() => {
    if (!firebaseUser) return;
    if (
      typeof window !== "undefined" &&
      (window.location.pathname === "/admin" ||
        window.location.pathname.startsWith("/admin/"))
    ) {
      setIsAdminModalOpen(true);
    }
  }, [firebaseUser, setIsAdminModalOpen]);

  const verifyServerAdmin = useCallback(async () => {
    if (!firebaseUser) {
      setAuthState("denied");
      setAuthErrorMsg("Musisz być zalogowany, aby otworzyć Panel Administratora.");
      return;
    }

    setAuthState("checking");
    setAuthErrorMsg("");
    try {
      const me = await adminApi.getMe();
      setAdminMe(me);
      if (me.isAdmin) {
        setAuthState("allowed");
      } else {
        setAuthState("denied");
        setAuthErrorMsg(
          "To konto nie posiada uprawnień administratora zweryfikowanych po stronie serwera."
        );
      }
    } catch (err) {
      if (err instanceof AdminApiError && (err.status === 401 || err.status === 403)) {
        setAuthState("denied");
        setAuthErrorMsg(err.message || "Brak uprawnień administratora (403).");
      } else {
        setAuthState("error");
        setAuthErrorMsg(
          err instanceof Error
            ? err.message
            : "Nie udało się połączyć z serwerem administracyjnym."
        );
      }
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (isAdminModalOpen) {
      void verifyServerAdmin();
    } else {
      setAuthState("idle");
      setMobileNavOpen(false);
    }
  }, [isAdminModalOpen, verifyServerAdmin]);

  const handleClose = () => {
    setIsAdminModalOpen(false);
    if (
      typeof window !== "undefined" &&
      (window.location.pathname === "/admin" ||
        window.location.pathname.startsWith("/admin/"))
    ) {
      try {
        window.history.replaceState({}, "", "/");
      } catch {}
    }
  };

  if (!isAdminModalOpen) return null;

  const activeNavMeta =
    ADMIN_NAV_ITEMS.find((item) => item.id === activeTab) || ADMIN_NAV_ITEMS[0];

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0F1A24]/95 backdrop-blur-sm flex items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Panel Administratora Ask Elon"
    >
      <div className="w-full h-full sm:max-w-[1440px] sm:h-[94vh] bg-[#0F1A24] text-[#F1F5F9] sm:rounded-2xl border border-[#23394D] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="shrink-0 bg-[#132B41] border-b border-[#23394D] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {authState === "allowed" && (
              <button
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                className="lg:hidden p-2 rounded-lg bg-[#0F1A24]/70 border border-[#23394D] text-[#E2E8F0] hover:border-[#FF7A18] transition-colors cursor-pointer"
                aria-label="Menu sekcji"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <div className="w-10 h-10 rounded-xl bg-[#1D4F3C] border border-[#2D7A5D] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#FF7A18]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white truncate">
                  Panel Administratora Ask Elon
                </h1>
                {authState === "allowed" && (
                  <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#1D4F3C] text-[#A7F3D0] border border-[#2D7A5D]">
                    SERWER LIVE
                  </span>
                )}
              </div>
              <p className="text-xs text-[#94A3B8] truncate">
                {adminMe?.email
                  ? `Zalogowano jako: ${adminMe.email}`
                  : "Weryfikacja uprawnień po stronie serwera"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClose}
              className="px-3 py-2 rounded-lg bg-[#0F1A24] hover:bg-[#1B3650] border border-[#2A445C] text-xs font-bold text-[#E2E8F0] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Zamknij</span>
            </button>
          </div>
        </header>

        {/* Body */}
        {authState === "checking" || authState === "idle" ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-[#FF7A18]" />
            <p className="text-sm font-bold text-white">
              Sprawdzanie uprawnień administratora na serwerze...
            </p>
            <p className="text-xs text-[#94A3B8]">
              Wywołanie GET /api/admin/me z tokenem Firebase Auth
            </p>
          </div>
        ) : authState === "denied" ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-[#3B181E] border border-[#7F1D1D] flex items-center justify-center">
              <Lock className="w-7 h-7 text-[#F87171]" />
            </div>
            <h2 className="text-lg font-extrabold text-white">Brak dostępu (403)</h2>
            <p className="text-sm text-[#CBD5E1] leading-relaxed">{authErrorMsg}</p>
            <button
              type="button"
              onClick={handleClose}
              className="px-5 py-2.5 rounded-xl bg-[#132B41] hover:bg-[#1D3E5C] border border-[#2A445C] text-sm font-bold text-white cursor-pointer"
            >
              Wróć do aplikacji
            </button>
          </div>
        ) : authState === "error" ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-[#3A2410] border border-[#9A3412] flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-[#FF7A18]" />
            </div>
            <h2 className="text-lg font-extrabold text-white">
              Błąd połączenia z serwerem
            </h2>
            <p className="text-sm text-[#CBD5E1] leading-relaxed">{authErrorMsg}</p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void verifyServerAdmin()}
                className="px-4 py-2.5 rounded-xl bg-[#FF7A18] hover:bg-[#EA6B0D] text-sm font-bold text-[#0F1A24] flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Spróbuj ponownie
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2.5 rounded-xl bg-[#132B41] hover:bg-[#1D3E5C] border border-[#2A445C] text-sm font-bold text-white cursor-pointer"
              >
                Zamknij
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex min-h-0 relative">
            {/* Sidebar Navigation */}
            <aside
              className={`${
                mobileNavOpen
                  ? "absolute inset-y-0 left-0 z-30 w-72 shadow-2xl"
                  : "hidden"
              } lg:static lg:block lg:w-64 shrink-0 bg-[#132B41] border-r border-[#23394D] overflow-y-auto p-3 flex flex-col justify-between`}
            >
              <nav className="space-y-1.5" aria-label="Nawigacja panelu admina">
                {ADMIN_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                        isActive
                          ? "bg-[#1D4F3C] border-[#2F7C5F] text-white shadow-sm"
                          : "bg-transparent border-transparent text-[#CBD5E1] hover:bg-[#0F1A24]/60 hover:border-[#23394D]"
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          isActive ? "text-[#FF7A18]" : "text-[#94A3B8]"
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-bold leading-tight">
                          {item.label}
                        </div>
                        <div
                          className={`text-[11px] leading-snug mt-0.5 ${
                            isActive ? "text-[#D1FAE5]" : "text-[#94A3B8]"
                          }`}
                        >
                          {item.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </nav>

              <div className="mt-6 p-3 rounded-xl bg-[#0F1A24]/80 border border-[#23394D] text-[11px] text-[#94A3B8] space-y-1">
                <div className="font-bold text-[#E2E8F0]">
                  Zabezpieczenia serwera
                </div>
                <p className="leading-relaxed">
                  Wszystkie dane pochodzą z API <code className="text-[#FF7A18]">/api/admin/*</code>.
                  Każda zmiana zapisuje wpis w dzienniku audytu.
                </p>
              </div>
            </aside>

            {/* Main Content */}
            <main className="flex-1 min-w-0 overflow-y-auto bg-[#0F1A24] p-4 sm:p-6">
              <div className="mb-5 pb-3 border-b border-[#1E3346] flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-white">
                    {activeNavMeta.label}
                  </h2>
                  <p className="text-xs text-[#94A3B8] mt-0.5">
                    {activeNavMeta.description}
                  </p>
                </div>
              </div>

              {activeTab === "dashboard" && (
                <AdminDashboardTab
                  onNavigateTab={(tab) => {
                    if (
                      tab === "users" ||
                      tab === "subscriptions" ||
                      tab === "support" ||
                      tab === "popups" ||
                      tab === "activity" ||
                      tab === "storage"
                    ) {
                      setActiveTab(tab);
                    }
                  }}
                />
              )}
              {activeTab === "users" && <AdminUsersTab />}
              {activeTab === "subscriptions" && <AdminSubscriptionsTab />}
              {activeTab === "support" && <AdminSupportTab />}
              {activeTab === "popups" && <AdminPopupsTab />}
              {activeTab === "activity" && <AdminActivityTab />}
              {activeTab === "storage" && <AdminStorageTab />}
            </main>
          </div>
        )}
      </div>
    </div>
  );
};
