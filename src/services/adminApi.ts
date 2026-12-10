import { auth } from "../firebase";

export class AdminApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = code;
  }
}

async function getBearerHeaders(includeJson = true): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new AdminApiError("Wymagane zalogowanie.", 401, "UNAUTHENTICATED");
  }
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const method = options.method || "GET";
  const hasBody = options.body !== undefined;
  const headers = await getBearerHeaders(hasBody);

  const response = await fetch(path, {
    method,
    headers,
    cache: "no-store",
    body: hasBody ? JSON.stringify(options.body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg =
      typeof data?.error === "string"
        ? data.error
        : typeof data?.message === "string"
        ? data.message
        : response.status === 403
        ? "Brak uprawnień administratora (403)."
        : `Błąd serwera (${response.status}).`;
    throw new AdminApiError(msg, response.status, data?.code);
  }
  return data as T;
}

// =============================================================================
// Types mirroring server/adminBackend.ts responses
// =============================================================================

export interface AdminMeResponse {
  isAdmin: boolean;
  uid: string | null;
  email: string | null;
  displayName?: string;
  role: "admin" | "user" | "guest";
}

export interface AdminDashboardTileStatus<T> {
  value: T | null;
  source: string;
  ok: boolean;
  error: string | null;
}

export interface AdminDashboardResponse {
  stripeMode: "live" | "test" | "unavailable";
  tiles: {
    users: AdminDashboardTileStatus<{ totalUsers: number; newToday: number; newThisWeek: number }>;
    activity: AdminDashboardTileStatus<{ activeToday: number; totalActionsToday: number }>;
    pro: AdminDashboardTileStatus<{ total: number; stripe: number; adminGrant: number; trialing: number; cancelAtPeriodEnd: number; matchedCount: number; unmatchedCount: number }>;
    mrr: AdminDashboardTileStatus<{ mrrGbp: number; currency: 'GBP'; activePaidCount: number; trialingExcludedCount: number; cancelAtPeriodEndCount: number }>;
    activePromo: AdminDashboardTileStatus<{
      code: string;
      active: boolean;
      discountLabelPl?: string;
      discountLabelEn?: string;
      discountLabelRo?: string;
    } | null>;
    pulls: AdminDashboardTileStatus<{ totalPullsToday: number }>;
    support: AdminDashboardTileStatus<{ openSupportThreads: number; unreadSupportThreads: number }>;
    storage: AdminDashboardTileStatus<{ totalBytesUsed: number; limitBytesPerUser: number }>;
  };
  totalUsers: number | null;
  newToday: number | null;
  newThisWeek: number | null;
  activeToday: number | null;
  totalActionsToday: number | null;
  proTotalCount: number | null;
  proStripeCount: number | null;
  proAdminGrantCount: number | null;
  mrrGbp: number | null;
  openSupportThreads: number | null;
  unreadSupportThreads: number | null;
  totalBytesUsed: number | null;
  totalLimitBytesPerUser: number;
  totalPullsToday: number | null;
  activePromo: {
    code: string;
    active: boolean;
    discountLabelPl?: string;
    discountLabelEn?: string;
    discountLabelRo?: string;
  } | null;
  updatedAt: string;
}

export interface AdminUserListItem {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  locale: "pl" | "en" | "ro";
  role: "user" | "admin";
  provider: "google" | "password";
  emailVerified: boolean;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
  lastEntryAt?: string;
  lastEntryCity?: string;
  lastEntryCountry?: string;
  lastEntryDevice?: string;
  lastEntryIp?: string;
  proActive: boolean;
  proStatus: string;
  proSource: "stripe" | "admin_grant" | "none";
  proPaidUntil: string | null;
  proGrantedBy: string | null;
  proGrantReason: string | null;
  bytesUsed: number;
  filesCount: number;
  lettersCount: number;
}

export interface AdminUsersListResponse {
  users: AdminUserListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminUserDetailResponse {
  user: AdminUserListItem;
  subscription: {
    active: boolean;
    status: string;
    source: "stripe" | "admin_grant" | "none";
    paidUntil: string | null;
    cancelAtPeriodEnd: boolean;
    grantedBy: string | null;
    grantReason: string | null;
  };
  usage: {
    uid: string;
    bytesUsed: number;
    filesCount: number;
    lettersCount: number;
    updatedAt: string;
  };
  recentEvents: AdminActivityEvent[];
  pullsByResource: Record<
    string,
    { initial_load: number; refresh: number; realtime_update: number; total: number }
  >;
  supportThreads: AdminSupportThread[];
}

export interface AdminSubscriptionRow {
  uid: string;
  email: string;
  displayName: string;
  status: string;
  source: "stripe" | "admin_grant" | "none";
  active: boolean;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  grantedBy: string | null;
  grantReason: string | null;
  amountGbp: number;
  promoCode: string | null;
  stripeCustomerId: string | null;
  updatedAt: string;
}

export interface AdminSubscriptionsResponse {
  subscriptions: AdminSubscriptionRow[];
  summary: {
    activeStripeCount: number;
    activeAdminGrantCount: number;
    mrrGbp: number;
    totalCount: number;
  };
}

export interface AdminPromoCodeItem {
  id: string;
  code: string;
  active: boolean;
  timesRedeemed: number;
  maxRedemptions: number | null;
  expiresAt: string | null;
  percentOff: number | null;
  amountOffGbp: number | null;
  duration: string | null;
}

export interface AdminPromoCodesResponse {
  promoCodes: AdminPromoCodeItem[];
  activePromo: {
    code: string;
    active: boolean;
    discountLabelPl?: string;
    discountLabelEn?: string;
    discountLabelRo?: string;
  };
  stripeAvailable: boolean;
}

export interface AdminSupportMessage {
  id: string;
  author: "user" | "admin";
  authorName: string;
  authorEmail?: string;
  text: string;
  createdAt: string;
  createdAtMs: number;
  read: boolean;
}

export interface AdminSupportThread {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  subject: string;
  status: "open" | "closed";
  createdAt: string;
  lastMessageAt: string;
  lastMessageAtMs: number;
  lastMessagePreview: string;
  unreadByUser: boolean;
  unreadByAdmin: boolean;
  messages: AdminSupportMessage[];
}

export interface AdminAnnouncementItem {
  id: string;
  titlePl: string;
  titleEn: string;
  titleRo: string;
  bodyPl: string;
  bodyEn: string;
  bodyRo: string;
  targetType: "all" | "pro" | "free" | "user";
  targetUid?: string | null;
  createdAt: string;
  createdBy: string;
  readsCount?: number;
}

export interface PopupTargetRules {
  type: "all" | "group" | "specific_users";
  roles?: ("user" | "admin")[];
  proStatuses?: ("stripe" | "admin_grant" | "free")[];
  registeredAfter?: string | null;
  registeredBefore?: string | null;
  locales?: ("pl" | "en" | "ro")[];
  specificUids?: string[];
}

export interface AdminPopupItem {
  id: string;
  status: "draft" | "active" | "disabled" | "deleted";
  imageUrl: string | null;
  titlePl: string;
  titleEn: string;
  titleRo: string;
  bodyPl: string;
  bodyEn: string;
  bodyRo: string;
  ctaTextPl: string;
  ctaTextEn: string;
  ctaTextRo: string;
  ctaUrl: string | null;
  targeting: PopupTargetRules;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  createdBy: string;
  viewsCount: number;
  dismissedCount: number;
  ctaClicksCount: number;
  audienceCount?: number;
}

export interface PendingUserPopup {
  id: string;
  imageUrl: string | null;
  titlePl: string;
  titleEn: string;
  titleRo: string;
  bodyPl: string;
  bodyEn: string;
  bodyRo: string;
  ctaTextPl: string;
  ctaTextEn: string;
  ctaTextRo: string;
  ctaUrl: string | null;
  expiresAt: string | null;
}

export interface AdminActivityEvent {
  id: string;
  uid: string;
  email?: string;
  displayName?: string;
  category: "action" | "data_pull";
  type: string;
  kind?: "initial_load" | "refresh" | "realtime_update";
  count: number;
  ukDate: string;
  ukDateTime: string;
  createdAtMs: number;
  ip?: string;
  city?: string;
  device?: string;
}

export interface AdminAuditLogItem {
  id: string;
  who: string;
  whoUid: string;
  action: string;
  targetUid: string | null;
  targetLabel: string | null;
  when: string;
  whenMs: number;
  details: Record<string, unknown>;
}

export interface AdminAccessLogItem {
  id: string;
  uid: string;
  email: string;
  displayName?: string;
  eventType: string;
  ip: string;
  city: string;
  country: string;
  device?: string;
  os?: string;
  browser?: string;
  ukDate: string;
  ukDateTime: string;
  createdAtMs: number;
}

export interface AdminActivityResponse {
  userActionMatrix: {
    uid: string;
    email: string;
    displayName: string;
    counts: Record<string, number>;
    total: number;
  }[];
  userPullMatrix: {
    uid: string;
    email: string;
    displayName: string;
    resources: Record<
      string,
      { initial_load: number; refresh: number; realtime_update: number; total: number }
    >;
    total: number;
    anomalies: { resource: string; date: string; count: number }[];
  }[];
  dailyChart: { date: string; actions: number; pulls: number }[];
  events: AdminActivityEvent[];
  accessLogs: AdminAccessLogItem[];
  auditLogs: AdminAuditLogItem[];
}

export interface AdminStorageRow {
  uid: string;
  email: string;
  displayName: string;
  bytesUsed: number;
  limitBytes: number;
  percentUsed: number;
  filesCount: number;
  lettersCount: number;
  updatedAt: string;
}

export interface AdminStorageResponse {
  users: AdminStorageRow[];
  totalBytesUsed: number;
  limitBytesPerUser: number;
}

export interface UserStorageUsageResponse {
  uid: string;
  bytesUsed: number;
  limitBytes: number;
  remainingBytes: number;
  percentUsed: number;
  filesCount: number;
  lettersCount: number;
  updatedAt: string;
}

// =============================================================================
// API Functions
// =============================================================================

export const adminApi = {
  getMe: () => apiRequest<AdminMeResponse>("/api/admin/me"),
  getDashboard: () => apiRequest<AdminDashboardResponse>("/api/admin/dashboard"),

  getUsers: (params?: {
    search?: string;
    filter?: string;
    sortBy?: string;
    sortDir?: "asc" | "desc";
    page?: number;
    pageSize?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.filter && params.filter !== "all") qs.set("filter", params.filter);
    if (params?.sortBy) qs.set("sortBy", params.sortBy);
    if (params?.sortDir) qs.set("sortDir", params.sortDir);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    const query = qs.toString();
    return apiRequest<AdminUsersListResponse>(`/api/admin/users${query ? `?${query}` : ""}`);
  },

  getUserDetail: (uid: string) =>
    apiRequest<AdminUserDetailResponse>(`/api/admin/users/${encodeURIComponent(uid)}`),

  createUser: (payload: {
    email: string;
    displayName: string;
    role: "user" | "admin";
    locale: "pl" | "en" | "ro";
    grantPro?: boolean;
    grantReason?: string;
  }) =>
    apiRequest<{
      user: AdminUserListItem;
      passwordSetupLink: string | null;
      resetEmailSent: boolean;
      tempPassword: string | null;
    }>("/api/admin/users", { method: "POST", body: payload }),

  patchUser: (
    uid: string,
    payload: {
      role?: "user" | "admin";
      disabled?: boolean;
      displayName?: string;
      proAction?: "grant" | "revoke";
      grantReason?: string;
      paidUntil?: string | null;
      days?: number;
    }
  ) =>
    apiRequest<{ ok: boolean; user: AdminUserListItem }>(
      `/api/admin/users/${encodeURIComponent(uid)}`,
      { method: "PATCH", body: payload }
    ),

  sendPasswordReset: (uid: string) =>
    apiRequest<{ ok: boolean; resetLink: string | null; emailSent: boolean }>(
      `/api/admin/users/${encodeURIComponent(uid)}/password-reset`,
      { method: "POST" }
    ),

  resendVerification: (uid: string) =>
    apiRequest<{ ok: boolean; verificationLink: string | null; emailSent: boolean }>(
      `/api/admin/users/${encodeURIComponent(uid)}/resend-verification`,
      { method: "POST" }
    ),

  deleteUser: (uid: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(uid)}`, {
      method: "DELETE",
    }),

  getSubscriptions: () => apiRequest<AdminSubscriptionsResponse>("/api/admin/subscriptions"),
  getPromoCodes: () => apiRequest<AdminPromoCodesResponse>("/api/admin/promo-codes"),

  getSupportThreads: () =>
    apiRequest<{ threads: AdminSupportThread[] }>("/api/admin/support-threads"),

  replySupportThread: (threadId: string, text: string) =>
    apiRequest<{ ok: boolean; thread: AdminSupportThread }>(
      `/api/admin/support-threads/${encodeURIComponent(threadId)}/reply`,
      { method: "POST", body: { text } }
    ),

  updateSupportThreadStatus: (threadId: string, status: "open" | "closed") =>
    apiRequest<{ ok: boolean; thread: AdminSupportThread }>(
      `/api/admin/support-threads/${encodeURIComponent(threadId)}/status`,
      { method: "PATCH", body: { status } }
    ),

  getAnnouncements: () =>
    apiRequest<{ announcements: AdminAnnouncementItem[] }>("/api/admin/announcements"),

  createAnnouncement: (payload: {
    titlePl: string;
    titleEn?: string;
    titleRo?: string;
    bodyPl: string;
    bodyEn?: string;
    bodyRo?: string;
    targetType: "all" | "pro" | "free" | "user";
    targetUid?: string | null;
  }) =>
    apiRequest<{ announcement: AdminAnnouncementItem }>("/api/admin/announcements", {
      method: "POST",
      body: payload,
    }),

  deleteAnnouncement: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  getPopups: () => apiRequest<{ popups: AdminPopupItem[] }>("/api/admin/popups"),

  getPopupAudienceCount: (targeting: PopupTargetRules) =>
    apiRequest<{ audienceCount: number; totalUsers: number }>(
      "/api/admin/popups/audience-count",
      { method: "POST", body: { targeting } }
    ),

  uploadPopupImage: (dataUrl: string) =>
    apiRequest<{ ok: boolean; imageUrl: string; bytes: number }>(
      "/api/admin/popups/upload-image",
      { method: "POST", body: { dataUrl } }
    ),

  createPopup: (payload: {
    status: "draft" | "active";
    imageUrl: string | null;
    titlePl: string;
    titleEn?: string;
    titleRo?: string;
    bodyPl: string;
    bodyEn?: string;
    bodyRo?: string;
    ctaTextPl?: string;
    ctaTextEn?: string;
    ctaTextRo?: string;
    ctaUrl?: string | null;
    targeting: PopupTargetRules;
    expiresAt?: string | null;
  }) =>
    apiRequest<{ popup: AdminPopupItem }>("/api/admin/popups", {
      method: "POST",
      body: payload,
    }),

  updatePopup: (
    id: string,
    payload: Partial<{
      status: "draft" | "active" | "disabled" | "deleted";
      imageUrl: string | null;
      titlePl: string;
      titleEn: string;
      titleRo: string;
      bodyPl: string;
      bodyEn: string;
      bodyRo: string;
      ctaTextPl: string;
      ctaTextEn: string;
      ctaTextRo: string;
      ctaUrl: string | null;
      targeting: PopupTargetRules;
      expiresAt: string | null;
    }>
  ) =>
    apiRequest<{ ok: boolean; popup: AdminPopupItem }>(
      `/api/admin/popups/${encodeURIComponent(id)}`,
      { method: "PATCH", body: payload }
    ),

  deletePopup: (id: string) =>
    apiRequest<{ ok: boolean; popup: AdminPopupItem }>(
      `/api/admin/popups/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    ),

  getActivity: (params?: {
    uid?: string;
    category?: string;
    kind?: string;
    dateFrom?: string;
    dateTo?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.uid && params.uid !== "all") qs.set("uid", params.uid);
    if (params?.category && params.category !== "all") qs.set("category", params.category);
    if (params?.kind && params.kind !== "all") qs.set("kind", params.kind);
    if (params?.dateFrom) qs.set("dateFrom", params.dateFrom);
    if (params?.dateTo) qs.set("dateTo", params.dateTo);
    const query = qs.toString();
    return apiRequest<AdminActivityResponse>(
      `/api/admin/activity${query ? `?${query}` : ""}`
    );
  },

  getAuditLogs: (limit = 150) =>
    apiRequest<{ logs: AdminAuditLogItem[]; total: number }>(
      `/api/admin/audit-logs?limit=${limit}`
    ),

  getStorage: () => apiRequest<AdminStorageResponse>("/api/admin/storage"),

  recalculateUserStorage: (uid: string) =>
    apiRequest<{ ok: boolean; usage: AdminStorageRow }>(
      `/api/admin/storage/${encodeURIComponent(uid)}/recalculate`,
      { method: "POST" }
    ),

  // User-facing endpoints
  getUserStorageUsage: () => apiRequest<UserStorageUsageResponse>("/api/storage/usage"),

  getPendingPopups: () =>
    apiRequest<{ popups: PendingUserPopup[] }>("/api/popups/pending"),

  markPopupViewed: (popupId: string) =>
    apiRequest<{ ok: boolean }>(`/api/popups/${encodeURIComponent(popupId)}/view`, {
      method: "POST",
    }),

  dismissPopup: (popupId: string) =>
    apiRequest<{ ok: boolean }>(`/api/popups/${encodeURIComponent(popupId)}/dismiss`, {
      method: "POST",
    }),

  clickPopupCta: (popupId: string) =>
    apiRequest<{ ok: boolean }>(`/api/popups/${encodeURIComponent(popupId)}/click`, {
      method: "POST",
    }),
};

export function formatBytesHuman(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
