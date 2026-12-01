import React, { useState, useEffect, useCallback } from "react";
import {
  Megaphone,
  Bell,
  Upload,
  Trash2,
  Eye,
  Send,
  Save,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Users,
  Power,
  PowerOff,
  Edit3,
  ExternalLink,
  X,
  Image as ImageIcon,
  Loader2,
} from "lucide-react";
import {
  adminApi,
  AdminPopupItem,
  AdminAnnouncementItem,
  AdminUserListItem,
  PopupTargetRules,
} from "../services/adminApi";

type SubView = "popups" | "announcements";
type LangTab = "pl" | "en" | "ro";

const EMPTY_TARGETING: PopupTargetRules = {
  type: "all",
  roles: [],
  proStatuses: [],
  locales: [],
  registeredAfter: null,
  registeredBefore: null,
  specificUids: [],
};

function sanitizePreviewUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  ) {
    return trimmed;
  }
  return null;
}

export const AdminPopupsTab: React.FC = () => {
  const [subView, setSubView] = useState<SubView>("popups");

  // Popups list state
  const [popups, setPopups] = useState<AdminPopupItem[]>([]);
  const [loadingPopups, setLoadingPopups] = useState(true);
  const [popupsError, setPopupsError] = useState<string | null>(null);

  // Announcements state
  const [announcements, setAnnouncements] = useState<AdminAnnouncementItem[]>([]);
  const [loadingAnnouncements, setLoadingAnnouncements] = useState(false);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(null);

  // Users directory for specific_users targeting & announcements
  const [usersList, setUsersList] = useState<AdminUserListItem[]>([]);
  const [userSearch, setUserSearch] = useState("");

  // Popup creator form state
  const [editingPopupId, setEditingPopupId] = useState<string | null>(null);
  const [editorLang, setEditorLang] = useState<LangTab>("pl");
  const [previewLang, setPreviewLang] = useState<LangTab>("pl");

  const [imageUrl, setImageUrl] = useState<string>("");
  const [uploadingImage, setUploadingImage] = useState(false);

  const [titlePl, setTitlePl] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [titleRo, setTitleRo] = useState("");
  const [bodyPl, setBodyPl] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [bodyRo, setBodyRo] = useState("");
  const [ctaTextPl, setCtaTextPl] = useState("");
  const [ctaTextEn, setCtaTextEn] = useState("");
  const [ctaTextRo, setCtaTextRo] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [targeting, setTargeting] = useState<PopupTargetRules>(EMPTY_TARGETING);

  const [audienceCount, setAudienceCount] = useState<{
    audienceCount: number;
    totalUsers: number;
  } | null>(null);
  const [countingAudience, setCountingAudience] = useState(false);

  const [savingPopup, setSavingPopup] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Announcement form state
  const [annLang, setAnnLang] = useState<LangTab>("pl");
  const [annTitlePl, setAnnTitlePl] = useState("");
  const [annTitleEn, setAnnTitleEn] = useState("");
  const [annTitleRo, setAnnTitleRo] = useState("");
  const [annBodyPl, setAnnBodyPl] = useState("");
  const [annBodyEn, setAnnBodyEn] = useState("");
  const [annBodyRo, setAnnBodyRo] = useState("");
  const [annTargetType, setAnnTargetType] = useState<"all" | "pro" | "free" | "user">("all");
  const [annTargetUid, setAnnTargetUid] = useState("");
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);
  const [confirmDeleteAnnId, setConfirmDeleteAnnId] = useState<string | null>(null);

  const showMessage = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
  };

  const loadPopups = useCallback(async () => {
    setLoadingPopups(true);
    setPopupsError(null);
    try {
      const res = await adminApi.getPopups();
      setPopups(res.popups || []);
    } catch (err) {
      setPopupsError(
        err instanceof Error ? err.message : "Nie udało się pobrać listy popupów."
      );
    } finally {
      setLoadingPopups(false);
    }
  }, []);

  const loadAnnouncements = useCallback(async () => {
    setLoadingAnnouncements(true);
    setAnnouncementsError(null);
    try {
      const res = await adminApi.getAnnouncements();
      setAnnouncements(res.announcements || []);
    } catch (err) {
      setAnnouncementsError(
        err instanceof Error ? err.message : "Nie udało się pobrać ogłoszeń."
      );
    } finally {
      setLoadingAnnouncements(false);
    }
  }, []);

  const loadUsersDirectory = useCallback(async () => {
    try {
      const res = await adminApi.getUsers({ page: 1, pageSize: 100 });
      setUsersList(res.users || []);
    } catch {
      // Directory is optional helper for targeting
    }
  }, []);

  useEffect(() => {
    void loadPopups();
    void loadAnnouncements();
    void loadUsersDirectory();
  }, [loadPopups, loadAnnouncements, loadUsersDirectory]);

  // Recalculate live audience count whenever targeting rules change
  useEffect(() => {
    let active = true;
    setCountingAudience(true);
    const timer = setTimeout(() => {
      adminApi
        .getPopupAudienceCount(targeting)
        .then((res) => {
          if (active) setAudienceCount(res);
        })
        .catch(() => {
          if (active) setAudienceCount(null);
        })
        .finally(() => {
          if (active) setCountingAudience(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [targeting]);

  const resetPopupForm = () => {
    setEditingPopupId(null);
    setImageUrl("");
    setTitlePl("");
    setTitleEn("");
    setTitleRo("");
    setBodyPl("");
    setBodyEn("");
    setBodyRo("");
    setCtaTextPl("");
    setCtaTextEn("");
    setCtaTextRo("");
    setCtaUrl("");
    setExpiresAt("");
    setTargeting(EMPTY_TARGETING);
  };

  const handleLoadForEdit = (p: AdminPopupItem) => {
    setEditingPopupId(p.id);
    setImageUrl(p.imageUrl || "");
    setTitlePl(p.titlePl || "");
    setTitleEn(p.titleEn || "");
    setTitleRo(p.titleRo || "");
    setBodyPl(p.bodyPl || "");
    setBodyEn(p.bodyEn || "");
    setBodyRo(p.bodyRo || "");
    setCtaTextPl(p.ctaTextPl || "");
    setCtaTextEn(p.ctaTextEn || "");
    setCtaTextRo(p.ctaTextRo || "");
    setCtaUrl(p.ctaUrl || "");
    setExpiresAt(p.expiresAt ? p.expiresAt.slice(0, 16) : "");
    setTargeting({
      type: p.targeting?.type || "all",
      roles: p.targeting?.roles || [],
      proStatuses: p.targeting?.proStatuses || [],
      locales: p.targeting?.locales || [],
      registeredAfter: p.targeting?.registeredAfter || null,
      registeredBefore: p.targeting?.registeredBefore || null,
      specificUids: p.targeting?.specificUids || [],
    });
    setFeedback(null);
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      showMessage("error", "Dozwolone formaty obrazu: PNG, JPG, WebP.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showMessage("error", "Maksymalny rozmiar obrazu to 2 MB.");
      return;
    }

    setUploadingImage(true);
    setFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Błąd odczytu pliku."));
        reader.readAsDataURL(file);
      });
      const res = await adminApi.uploadPopupImage(dataUrl);
      setImageUrl(res.imageUrl);
      showMessage("success", "Obrazek został przesłany na serwer.");
    } catch (err) {
      showMessage(
        "error",
        err instanceof Error ? err.message : "Nie udało się przesłać obrazka."
      );
    } finally {
      setUploadingImage(false);
      e.target.value = "";
    }
  };

  const handleSavePopup = async (status: "draft" | "active") => {
    if (!titlePl.trim() || !bodyPl.trim()) {
      showMessage("error", "Podaj przynajmniej polski tytuł oraz treść popupa.");
      return;
    }
    if (ctaUrl.trim() && !sanitizePreviewUrl(ctaUrl)) {
      showMessage(
        "error",
        "Link przycisku CTA musi zaczynać się od https://, http:// lub /."
      );
      return;
    }

    setSavingPopup(true);
    setFeedback(null);
    const payload = {
      status,
      imageUrl: imageUrl.trim() || null,
      titlePl: titlePl.trim(),
      titleEn: titleEn.trim() || titlePl.trim(),
      titleRo: titleRo.trim() || titlePl.trim(),
      bodyPl: bodyPl.trim(),
      bodyEn: bodyEn.trim() || bodyPl.trim(),
      bodyRo: bodyRo.trim() || bodyPl.trim(),
      ctaTextPl: ctaTextPl.trim(),
      ctaTextEn: ctaTextEn.trim() || ctaTextPl.trim(),
      ctaTextRo: ctaTextRo.trim() || ctaTextPl.trim(),
      ctaUrl: ctaUrl.trim() || null,
      targeting,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    };

    try {
      if (editingPopupId) {
        await adminApi.updatePopup(editingPopupId, payload);
        showMessage(
          "success",
          status === "active"
            ? "Zaktualizowano i opublikowano popup."
            : "Zapisano zmiany w szkicu popupa."
        );
      } else {
        await adminApi.createPopup(payload);
        showMessage(
          "success",
          status === "active"
            ? "Popup został opublikowany dla wybranych odbiorców."
            : "Popup został zapisany jako szkic."
        );
      }
      resetPopupForm();
      await loadPopups();
    } catch (err) {
      showMessage(
        "error",
        err instanceof Error ? err.message : "Nie udało się zapisać popupa."
      );
    } finally {
      setSavingPopup(false);
    }
  };

  const handleTogglePopupStatus = async (p: AdminPopupItem) => {
    const nextStatus = p.status === "active" ? "disabled" : "active";
    try {
      await adminApi.updatePopup(p.id, { status: nextStatus });
      showMessage(
        "success",
        nextStatus === "active"
          ? `Włączono popup „${p.titlePl}”.`
          : `Wyłączono popup „${p.titlePl}”.`
      );
      await loadPopups();
    } catch (err) {
      showMessage(
        "error",
        err instanceof Error ? err.message : "Nie udało się zmienić statusu popupa."
      );
    }
  };

  const handleDeletePopup = async (id: string) => {
    try {
      await adminApi.deletePopup(id);
      setConfirmDeleteId(null);
      if (editingPopupId === id) resetPopupForm();
      showMessage("success", "Popup został oznaczony jako usunięty.");
      await loadPopups();
    } catch (err) {
      showMessage(
        "error",
        err instanceof Error ? err.message : "Nie udało się usunąć popupa."
      );
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitlePl.trim() || !annBodyPl.trim()) {
      showMessage("error", "Podaj tytuł i treść ogłoszenia po polsku.");
      return;
    }
    if (annTargetType === "user" && !annTargetUid) {
      showMessage("error", "Wybierz docelowego użytkownika dla ogłoszenia.");
      return;
    }
    setSavingAnnouncement(true);
    setFeedback(null);
    try {
      await adminApi.createAnnouncement({
        titlePl: annTitlePl.trim(),
        titleEn: annTitleEn.trim() || annTitlePl.trim(),
        titleRo: annTitleRo.trim() || annTitlePl.trim(),
        bodyPl: annBodyPl.trim(),
        bodyEn: annBodyEn.trim() || annBodyPl.trim(),
        bodyRo: annBodyRo.trim() || annBodyPl.trim(),
        targetType: annTargetType,
        targetUid: annTargetType === "user" ? annTargetUid : null,
      });
      setAnnTitlePl("");
      setAnnTitleEn("");
      setAnnTitleRo("");
      setAnnBodyPl("");
      setAnnBodyEn("");
      setAnnBodyRo("");
      setAnnTargetType("all");
      setAnnTargetUid("");
      showMessage("success", "Ogłoszenie zostało wysłane i zapisane na serwerze.");
      await loadAnnouncements();
    } catch (err) {
      showMessage(
        "error",
        err instanceof Error ? err.message : "Nie udało się wysłać ogłoszenia."
      );
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await adminApi.deleteAnnouncement(id);
      setConfirmDeleteAnnId(null);
      showMessage("success", "Ogłoszenie zostało usunięte.");
      await loadAnnouncements();
    } catch (err) {
      showMessage(
        "error",
        err instanceof Error ? err.message : "Nie udało się usunąć ogłoszenia."
      );
    }
  };

  const toggleGroupValue = <T extends string>(
    field: "roles" | "proStatuses" | "locales",
    val: T
  ) => {
    setTargeting((prev) => {
      const current = (prev[field] as T[] | undefined) || [];
      const exists = current.includes(val);
      return {
        ...prev,
        [field]: exists ? current.filter((x) => x !== val) : [...current, val],
      };
    });
  };

  const toggleSpecificUid = (uid: string) => {
    setTargeting((prev) => {
      const current = prev.specificUids || [];
      const exists = current.includes(uid);
      return {
        ...prev,
        specificUids: exists
          ? current.filter((x) => x !== uid)
          : [...current, uid],
      };
    });
  };

  // Live preview computed texts
  const previewTitle =
    previewLang === "pl"
      ? titlePl || "Tytuł popupa (PL)"
      : previewLang === "en"
      ? titleEn || titlePl || "Popup title (EN)"
      : titleRo || titlePl || "Titlu popup (RO)";

  const previewBody =
    previewLang === "pl"
      ? bodyPl || "Tutaj pojawi się treść komunikatu dla użytkownika..."
      : previewLang === "en"
      ? bodyEn || bodyPl || "Message body preview for the user..."
      : bodyRo || bodyPl || "Previzualizarea mesajului pentru utilizator...";

  const previewCta =
    previewLang === "pl"
      ? ctaTextPl
      : previewLang === "en"
      ? ctaTextEn || ctaTextPl
      : ctaTextRo || ctaTextPl;

  const filteredDirectory = usersList.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.email.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q)
    );
  });

  const formatTargetSummary = (t: PopupTargetRules) => {
    if (!t || t.type === "all") return "Wszyscy użytkownicy";
    if (t.type === "specific_users") {
      return `Wybrani użytkownicy (${t.specificUids?.length || 0})`;
    }
    const parts: string[] = [];
    if (t.roles?.length) parts.push(`Role: ${t.roles.join(", ")}`);
    if (t.proStatuses?.length) parts.push(`Plan: ${t.proStatuses.join(", ")}`);
    if (t.locales?.length) parts.push(`Język: ${t.locales.join(", ").toUpperCase()}`);
    if (t.registeredAfter) parts.push(`Od: ${t.registeredAfter}`);
    if (t.registeredBefore) parts.push(`Do: ${t.registeredBefore}`);
    return parts.length ? parts.join(" · ") : "Grupa (wszyscy)";
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[#132B41] border border-[#23394D] p-1">
          <button
            type="button"
            onClick={() => setSubView("popups")}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
              subView === "popups"
                ? "bg-[#1D4F3C] text-white"
                : "text-[#CBD5E1] hover:text-white"
            }`}
          >
            <Megaphone className="w-4 h-4 text-[#FF7A18]" />
            Kreator popupów ({popups.filter((p) => p.status !== "deleted").length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("announcements")}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
              subView === "announcements"
                ? "bg-[#1D4F3C] text-white"
                : "text-[#CBD5E1] hover:text-white"
            }`}
          >
            <Bell className="w-4 h-4 text-[#FF7A18]" />
            Ogłoszenia ({announcements.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadPopups();
            void loadAnnouncements();
          }}
          className="px-3 py-2 rounded-lg bg-[#132B41] hover:bg-[#1B3A57] border border-[#23394D] text-xs font-bold text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Odśwież
        </button>
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 ${
            feedback.type === "success"
              ? "bg-[#1D4F3C]/30 border-[#2F7C5F] text-[#A7F3D0]"
              : "bg-[#3B181E] border-[#7F1D1D] text-[#FCA5A5]"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-80 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {subView === "popups" ? (
        <>
          {/* Creator + Live Preview Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Left: Form */}
            <div className="xl:col-span-7 bg-[#132B41] border border-[#23394D] rounded-2xl p-5 space-y-5">
              <div className="flex items-center justify-between gap-3 border-b border-[#23394D] pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    {editingPopupId ? "Edycja popupa" : "Nowy popup dla użytkowników"}
                  </h3>
                  <p className="text-xs text-[#94A3B8]">
                    Każdy popup obsługuje 3 języki (PL / EN / RO), obrazek i kierowanie do wybranej grupy.
                  </p>
                </div>
                {editingPopupId && (
                  <button
                    type="button"
                    onClick={resetPopupForm}
                    className="px-2.5 py-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-xs font-bold text-[#CBD5E1] hover:text-white cursor-pointer"
                  >
                    Anuluj edycję
                  </button>
                )}
              </div>

              {/* Image Upload / URL */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#E2E8F0]">
                  Obrazek (opcjonalny · PNG / JPG / WebP do 2 MB)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 rounded-xl bg-[#1D4F3C] hover:bg-[#236049] border border-[#2F7C5F] text-xs font-bold text-white flex items-center gap-2 cursor-pointer">
                    {uploadingImage ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4 text-[#FF7A18]" />
                    )}
                    <span>{uploadingImage ? "Przesyłanie..." : "Wgraj plik"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleImageFileChange}
                      disabled={uploadingImage}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="lub wklej URL obrazka (https://...)"
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white placeholder-[#64748B] focus:outline-none focus:border-[#FF7A18]"
                  />
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => setImageUrl("")}
                      className="p-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-[#94A3B8] hover:text-[#F87171] cursor-pointer"
                      title="Usuń obrazek"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Language Tabs */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#E2E8F0]">
                    Treść w językach aplikacji
                  </span>
                  <div className="inline-flex rounded-lg bg-[#0F1A24] border border-[#23394D] p-0.5">
                    {(["pl", "en", "ro"] as LangTab[]).map((lng) => (
                      <button
                        key={lng}
                        type="button"
                        onClick={() => {
                          setEditorLang(lng);
                          setPreviewLang(lng);
                        }}
                        className={`px-3 py-1 rounded-md text-xs font-bold uppercase cursor-pointer ${
                          editorLang === lng
                            ? "bg-[#FF7A18] text-[#0F1A24]"
                            : "text-[#94A3B8] hover:text-white"
                        }`}
                      >
                        {lng}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                    Tytuł ({editorLang.toUpperCase()}){editorLang === "pl" ? " *" : ""}
                  </label>
                  <input
                    type="text"
                    value={
                      editorLang === "pl"
                        ? titlePl
                        : editorLang === "en"
                        ? titleEn
                        : titleRo
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (editorLang === "pl") setTitlePl(v);
                      else if (editorLang === "en") setTitleEn(v);
                      else setTitleRo(v);
                    }}
                    placeholder={
                      editorLang === "pl"
                        ? "np. Nowa funkcja w Ask Elon!"
                        : editorLang === "en"
                        ? "e.g. New feature in Ask Elon!"
                        : "ex. Funcție nouă în Ask Elon!"
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-sm text-white placeholder-[#64748B] focus:outline-none focus:border-[#FF7A18]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                    Treść komunikatu ({editorLang.toUpperCase()}){editorLang === "pl" ? " *" : ""}
                  </label>
                  <textarea
                    rows={4}
                    value={
                      editorLang === "pl"
                        ? bodyPl
                        : editorLang === "en"
                        ? bodyEn
                        : bodyRo
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (editorLang === "pl") setBodyPl(v);
                      else if (editorLang === "en") setBodyEn(v);
                      else setBodyRo(v);
                    }}
                    placeholder="Wpisz treść, którą zobaczy użytkownik w oknie popupa..."
                    className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-sm text-white placeholder-[#64748B] focus:outline-none focus:border-[#FF7A18]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                      Tekst przycisku CTA ({editorLang.toUpperCase()}) — opcjonalny
                    </label>
                    <input
                      type="text"
                      value={
                        editorLang === "pl"
                          ? ctaTextPl
                          : editorLang === "en"
                          ? ctaTextEn
                          : ctaTextRo
                      }
                      onChange={(e) => {
                        const v = e.target.value;
                        if (editorLang === "pl") setCtaTextPl(v);
                        else if (editorLang === "en") setCtaTextEn(v);
                        else setCtaTextRo(v);
                      }}
                      placeholder="np. Sprawdź szczegóły"
                      className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white placeholder-[#64748B] focus:outline-none focus:border-[#FF7A18]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                      Link przycisku CTA (opcjonalny)
                    </label>
                    <input
                      type="text"
                      value={ctaUrl}
                      onChange={(e) => setCtaUrl(e.target.value)}
                      placeholder="https://askelon.ai.studio/..."
                      className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white placeholder-[#64748B] focus:outline-none focus:border-[#FF7A18]"
                    />
                  </div>
                </div>
              </div>

              {/* Expiration */}
              <div>
                <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                  Data wygaśnięcia (opcjonalna — po tej dacie popup nie będzie się wyświetlał)
                </label>
                <input
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white focus:outline-none focus:border-[#FF7A18]"
                />
              </div>

              {/* Audience Targeting */}
              <div className="space-y-3 pt-2 border-t border-[#23394D]">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#FF7A18]" />
                    Kierowanie odbiorców
                  </span>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-[#0F1A24] border border-[#23394D] text-[#A7F3D0] tabular-nums">
                    {countingAudience
                      ? "Liczenie odbiorców..."
                      : audienceCount
                      ? `Odbiorcy: ${audienceCount.audienceCount} z ${audienceCount.totalUsers}`
                      : "Odbiorcy: —"}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: "all", label: "Wszyscy użytkownicy" },
                      { id: "group", label: "Wybrana grupa" },
                      { id: "specific_users", label: "Konkretni użytkownicy" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setTargeting((prev) => ({ ...prev, type: opt.id }))
                      }
                      className={`px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                        targeting.type === opt.id
                          ? "bg-[#1D4F3C] border-[#2F7C5F] text-white"
                          : "bg-[#0F1A24] border-[#23394D] text-[#CBD5E1] hover:border-[#3A5A78]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {targeting.type === "group" && (
                  <div className="p-3.5 rounded-xl bg-[#0F1A24] border border-[#23394D] space-y-3 text-xs">
                    <div className="flex flex-wrap gap-4">
                      <div>
                        <span className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                          Status PRO
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {(["stripe", "admin_grant", "free"] as const).map((st) => (
                            <label
                              key={st}
                              className="inline-flex items-center gap-1.5 cursor-pointer text-[#E2E8F0]"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(targeting.proStatuses?.includes(st))}
                                onChange={() => toggleGroupValue("proStatuses", st)}
                                className="accent-[#FF7A18]"
                              />
                              {st === "stripe"
                                ? "PRO (Stripe)"
                                : st === "admin_grant"
                                ? "PRO (Admin)"
                                : "Bez PRO"}
                            </label>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                          Rola
                        </span>
                        <div className="flex gap-2">
                          {(["user", "admin"] as const).map((r) => (
                            <label
                              key={r}
                              className="inline-flex items-center gap-1.5 cursor-pointer text-[#E2E8F0]"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(targeting.roles?.includes(r))}
                                onChange={() => toggleGroupValue("roles", r)}
                                className="accent-[#FF7A18]"
                              />
                              {r === "admin" ? "Administratorzy" : "Użytkownicy"}
                            </label>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                          Język aplikacji
                        </span>
                        <div className="flex gap-2">
                          {(["pl", "en", "ro"] as const).map((l) => (
                            <label
                              key={l}
                              className="inline-flex items-center gap-1.5 cursor-pointer uppercase text-[#E2E8F0]"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(targeting.locales?.includes(l))}
                                onChange={() => toggleGroupValue("locales", l)}
                                className="accent-[#FF7A18]"
                              />
                              {l}
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#1E3346]">
                      <div>
                        <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                          Zarejestrowani od
                        </label>
                        <input
                          type="date"
                          value={targeting.registeredAfter || ""}
                          onChange={(e) =>
                            setTargeting((prev) => ({
                              ...prev,
                              registeredAfter: e.target.value || null,
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#132B41] border border-[#23394D] text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                          Zarejestrowani do
                        </label>
                        <input
                          type="date"
                          value={targeting.registeredBefore || ""}
                          onChange={(e) =>
                            setTargeting((prev) => ({
                              ...prev,
                              registeredBefore: e.target.value || null,
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#132B41] border border-[#23394D] text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {targeting.type === "specific_users" && (
                  <div className="p-3.5 rounded-xl bg-[#0F1A24] border border-[#23394D] space-y-2.5">
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Szukaj po emailu lub nazwie..."
                      className="w-full px-3 py-1.5 rounded-lg bg-[#132B41] border border-[#23394D] text-xs text-white placeholder-[#64748B]"
                    />
                    <div className="max-h-40 overflow-y-auto space-y-1">
                      {filteredDirectory.map((u) => (
                        <label
                          key={u.uid}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#132B41] cursor-pointer text-xs"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={Boolean(
                                targeting.specificUids?.includes(u.uid)
                              )}
                              onChange={() => toggleSpecificUid(u.uid)}
                              className="accent-[#FF7A18]"
                            />
                            <span className="truncate font-semibold text-white">
                              {u.displayName || u.email}
                            </span>
                            <span className="truncate text-[#94A3B8]">
                              ({u.email})
                            </span>
                          </span>
                          <span className="text-[10px] font-bold uppercase text-[#94A3B8] shrink-0">
                            {u.locale}
                          </span>
                        </label>
                      ))}
                      {filteredDirectory.length === 0 && (
                        <p className="text-xs text-[#94A3B8] py-2 text-center">
                          Brak pasujących użytkowników.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Submit Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#23394D]">
                <button
                  type="button"
                  disabled={savingPopup}
                  onClick={() => void handleSavePopup("active")}
                  className="px-4 py-2.5 rounded-xl bg-[#FF7A18] hover:bg-[#E86A0E] disabled:opacity-60 text-xs font-extrabold text-[#0F1A24] flex items-center gap-2 cursor-pointer"
                >
                  {savingPopup ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {editingPopupId ? "Zapisz i opublikuj" : "Opublikuj popup"}
                </button>
                <button
                  type="button"
                  disabled={savingPopup}
                  onClick={() => void handleSavePopup("draft")}
                  className="px-4 py-2.5 rounded-xl bg-[#1D4F3C] hover:bg-[#236049] disabled:opacity-60 border border-[#2F7C5F] text-xs font-bold text-white flex items-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Zapisz jako szkic
                </button>
              </div>
            </div>

            {/* Right: Live Preview */}
            <div className="xl:col-span-5 bg-[#132B41] border border-[#23394D] rounded-2xl p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#23394D]">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-[#FF7A18]" />
                  <h3 className="text-sm font-extrabold text-white">
                    Podgląd na żywo
                  </h3>
                </div>
                <div className="inline-flex rounded-lg bg-[#0F1A24] border border-[#23394D] p-0.5">
                  {(["pl", "en", "ro"] as LangTab[]).map((lng) => (
                    <button
                      key={lng}
                      type="button"
                      onClick={() => setPreviewLang(lng)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase cursor-pointer ${
                        previewLang === lng
                          ? "bg-[#1D4F3C] text-white"
                          : "text-[#94A3B8] hover:text-white"
                      }`}
                    >
                      {lng}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 flex items-center justify-center p-4 bg-[#0F1A24] rounded-xl border border-[#23394D] mt-4">
                <div className="w-full max-w-sm rounded-2xl bg-[#132B41] border border-[#2D4B66] shadow-2xl overflow-hidden">
                  {imageUrl ? (
                    <div className="w-full h-40 bg-[#0F1A24] overflow-hidden border-b border-[#23394D]">
                      <img
                        src={imageUrl}
                        alt={previewTitle}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-full h-20 bg-gradient-to-r from-[#1D4F3C] to-[#132B41] border-b border-[#23394D] flex items-center justify-center gap-2 text-xs text-[#A7F3D0]">
                      <ImageIcon className="w-4 h-4 text-[#FF7A18]" />
                      <span>Brak obrazka (opcjonalny)</span>
                    </div>
                  )}

                  <div className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-base font-extrabold text-white leading-snug">
                        {previewTitle}
                      </h4>
                      <span className="p-1 rounded-lg bg-[#0F1A24] text-[#94A3B8]">
                        <X className="w-4 h-4" />
                      </span>
                    </div>
                    <p className="text-xs text-[#CBD5E1] whitespace-pre-line leading-relaxed">
                      {previewBody}
                    </p>
                    <div className="pt-2 flex flex-col gap-2">
                      {previewCta.trim() && (
                        <div className="w-full py-2.5 px-4 rounded-xl bg-[#FF7A18] text-[#0F1A24] text-xs font-extrabold text-center flex items-center justify-center gap-1.5">
                          <span>{previewCta}</span>
                          {ctaUrl.trim() && <ExternalLink className="w-3.5 h-3.5" />}
                        </div>
                      )}
                      <div className="w-full py-2 px-4 rounded-xl bg-[#0F1A24] border border-[#23394D] text-[#CBD5E1] text-xs font-bold text-center">
                        {previewLang === "pl"
                          ? "Zamknij"
                          : previewLang === "ro"
                          ? "Închide"
                          : "Close"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Popups History & Stats Table */}
          <div className="bg-[#132B41] border border-[#23394D] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#23394D] flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">
                Historia popupów i statystyki wyświetleń
              </h3>
              <span className="text-xs text-[#94A3B8] tabular-nums">
                Łącznie: {popups.length}
              </span>
            </div>

            {loadingPopups ? (
              <div className="p-8 text-center text-xs text-[#94A3B8] flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#FF7A18]" />
                Ładowanie popupów z serwera...
              </div>
            ) : popupsError ? (
              <div className="p-6 text-center text-xs text-[#FCA5A5]">
                {popupsError}
              </div>
            ) : popups.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#94A3B8]">
                Nie utworzono jeszcze żadnego popupa. Użyj kreatora powyżej.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0F1A24] text-[#94A3B8] border-b border-[#23394D]">
                      <th className="py-3 px-4 font-bold">Popup</th>
                      <th className="py-3 px-4 font-bold">Status</th>
                      <th className="py-3 px-4 font-bold">Odbiorcy</th>
                      <th className="py-3 px-4 font-bold text-right">Wyświetlenia</th>
                      <th className="py-3 px-4 font-bold text-right">Zamknięcia</th>
                      <th className="py-3 px-4 font-bold text-right">Kliknięcia CTA</th>
                      <th className="py-3 px-4 font-bold text-right">Akcje</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E3346]">
                    {popups.map((p) => (
                      <tr key={p.id} className="hover:bg-[#0F1A24]/40">
                        <td className="py-3 px-4 max-w-[260px]">
                          <div className="font-bold text-white truncate">
                            {p.titlePl}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate">
                            {p.bodyPl}
                          </div>
                          {p.expiresAt && (
                            <div className="text-[10px] text-[#FF7A18] mt-0.5">
                              Wygasa: {new Date(p.expiresAt).toLocaleString("pl-PL")}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-bold text-[11px] ${
                              p.status === "active"
                                ? "bg-[#1D4F3C] text-[#A7F3D0]"
                                : p.status === "draft"
                                ? "bg-[#1E3A5F] text-[#93C5FD]"
                                : p.status === "disabled"
                                ? "bg-[#3A2410] text-[#FDBA74]"
                                : "bg-[#3B181E] text-[#FCA5A5]"
                            }`}
                          >
                            {p.status === "active"
                              ? "Aktywny"
                              : p.status === "draft"
                              ? "Szkic"
                              : p.status === "disabled"
                              ? "Wyłączony"
                              : "Usunięty"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[#CBD5E1]">
                          {formatTargetSummary(p.targeting)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-white font-bold">
                          {p.viewsCount ?? 0}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#CBD5E1]">
                          {p.dismissedCount ?? 0}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#FF7A18] font-bold">
                          {p.ctaClicksCount ?? 0}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {p.status !== "deleted" && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleLoadForEdit(p)}
                                className="p-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-[#CBD5E1] hover:text-white cursor-pointer"
                                title="Edytuj"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleTogglePopupStatus(p)}
                                className="p-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-[#CBD5E1] hover:text-[#FF7A18] cursor-pointer"
                                title={
                                  p.status === "active" ? "Wyłącz" : "Włącz"
                                }
                              >
                                {p.status === "active" ? (
                                  <PowerOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Power className="w-3.5 h-3.5" />
                                )}
                              </button>
                              {confirmDeleteId === p.id ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePopup(p.id)}
                                  className="px-2 py-1 rounded-lg bg-[#DC2626] text-white font-bold text-[11px] cursor-pointer"
                                >
                                  Potwierdź
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(p.id)}
                                  className="p-1.5 rounded-lg bg-[#0F1A24] border border-[#23394D] text-[#F87171] hover:bg-[#3B181E] cursor-pointer"
                                  title="Usuń"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        /* Announcements Sub-view */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateAnnouncement}
            className="lg:col-span-5 bg-[#132B41] border border-[#23394D] rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#23394D] pb-3">
              <h3 className="text-sm font-extrabold text-white">
                Nowe ogłoszenie (PL / EN / RO)
              </h3>
              <div className="inline-flex rounded-lg bg-[#0F1A24] border border-[#23394D] p-0.5">
                {(["pl", "en", "ro"] as LangTab[]).map((lng) => (
                  <button
                    key={lng}
                    type="button"
                    onClick={() => setAnnLang(lng)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase cursor-pointer ${
                      annLang === lng
                        ? "bg-[#FF7A18] text-[#0F1A24]"
                        : "text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    {lng}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                Tytuł ({annLang.toUpperCase()}){annLang === "pl" ? " *" : ""}
              </label>
              <input
                type="text"
                value={
                  annLang === "pl"
                    ? annTitlePl
                    : annLang === "en"
                    ? annTitleEn
                    : annTitleRo
                }
                onChange={(e) => {
                  const v = e.target.value;
                  if (annLang === "pl") setAnnTitlePl(v);
                  else if (annLang === "en") setAnnTitleEn(v);
                  else setAnnTitleRo(v);
                }}
                placeholder="Tytuł ogłoszenia..."
                className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                Treść ({annLang.toUpperCase()}){annLang === "pl" ? " *" : ""}
              </label>
              <textarea
                rows={4}
                value={
                  annLang === "pl"
                    ? annBodyPl
                    : annLang === "en"
                    ? annBodyEn
                    : annBodyRo
                }
                onChange={(e) => {
                  const v = e.target.value;
                  if (annLang === "pl") setAnnBodyPl(v);
                  else if (annLang === "en") setAnnBodyEn(v);
                  else setAnnBodyRo(v);
                }}
                placeholder="Treść ogłoszenia dla użytkowników..."
                className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                Odbiorcy ogłoszenia
              </label>
              <select
                value={annTargetType}
                onChange={(e) =>
                  setAnnTargetType(
                    e.target.value as "all" | "pro" | "free" | "user"
                  )
                }
                className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white"
              >
                <option value="all">Wszyscy użytkownicy</option>
                <option value="pro">Tylko użytkownicy PRO</option>
                <option value="free">Tylko bez PRO</option>
                <option value="user">Konkretny użytkownik</option>
              </select>
            </div>

            {annTargetType === "user" && (
              <div>
                <label className="block text-[11px] font-bold text-[#94A3B8] mb-1">
                  Wybierz użytkownika
                </label>
                <select
                  value={annTargetUid}
                  onChange={(e) => setAnnTargetUid(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0F1A24] border border-[#23394D] text-xs text-white"
                >
                  <option value="">— wybierz —</option>
                  {usersList.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName || u.email} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={savingAnnouncement}
              className="w-full py-2.5 px-4 rounded-xl bg-[#FF7A18] hover:bg-[#E86A0E] disabled:opacity-60 text-xs font-extrabold text-[#0F1A24] flex items-center justify-center gap-2 cursor-pointer"
            >
              {savingAnnouncement ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Wyślij ogłoszenie
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#132B41] border border-[#23394D] rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-white border-b border-[#23394D] pb-3">
              Wysłane ogłoszenia ({announcements.length})
            </h3>
            {loadingAnnouncements ? (
              <div className="p-6 text-center text-xs text-[#94A3B8]">
                Ładowanie ogłoszeń...
              </div>
            ) : announcementsError ? (
              <div className="p-4 text-xs text-[#FCA5A5]">
                {announcementsError}
              </div>
            ) : announcements.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#94A3B8]">
                Brak wysłanych ogłoszeń.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {announcements.map((a) => (
                  <div
                    key={a.id}
                    className="p-3.5 rounded-xl bg-[#0F1A24] border border-[#23394D] flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-white">
                          {a.titlePl}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#1D4F3C] text-[#A7F3D0]">
                          {a.targetType}
                        </span>
                      </div>
                      <p className="text-xs text-[#CBD5E1] whitespace-pre-line">
                        {a.bodyPl}
                      </p>
                      <p className="text-[10px] text-[#94A3B8]">
                        {new Date(a.createdAt).toLocaleString("pl-PL")} ·{" "}
                        {a.createdBy}
                      </p>
                    </div>
                    {confirmDeleteAnnId === a.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteAnnouncement(a.id)}
                        className="px-2.5 py-1 rounded-lg bg-[#DC2626] text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        Usuń
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAnnId(a.id)}
                        className="p-1.5 rounded-lg bg-[#132B41] border border-[#23394D] text-[#F87171] hover:bg-[#3B181E] shrink-0 cursor-pointer"
                        title="Usuń ogłoszenie"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
