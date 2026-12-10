import type { Express, Request, Response, NextFunction } from 'express';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type Stripe from 'stripe';
import type { Auth as AdminAuth, DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, type Firestore as AdminFirestore } from 'firebase-admin/firestore';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'jocobisun@gmail.com';
export const FIVE_GB_BYTES = 5 * 1024 * 1024 * 1024; // 5,368,709,120 bytes
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_POPUP_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export type ActivityCategory = 'action' | 'data_pull';
export type DataPullKind = 'initial_load' | 'refresh' | 'realtime_update';

export const VALID_ACTION_TYPES = [
  'login',
  'app_open',
  'chat_message_sent',
  'document_generated',
  'file_uploaded',
  'file_deleted',
  'letter_created',
  'note_created',
  'forum_post_created',
  'support_message_sent',
  'subscription_started',
  'subscription_canceled',
  'popup_viewed',
  'popup_dismissed',
] as const;

export const VALID_DATA_PULL_RESOURCES = [
  'documents',
  'document_open',
  'notes',
  'messages',
  'support_threads',
  'files',
  'file_download',
  'chat_history',
  'letters',
  'cases',
  'profile',
  'subscription_status',
  'forum',
] as const;

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  isAdmin: boolean;
  idToken: string;
  decoded: DecodedIdToken;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  locale: 'pl' | 'en' | 'ro';
  role: 'user' | 'admin';
  provider: 'google' | 'password';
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
}

export interface AdminSubscriptionInfo {
  uid: string;
  status: string;
  source: 'stripe' | 'admin_grant' | 'none';
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  grantedBy: string | null;
  grantedAt: string | null;
  grantReason: string | null;
  promoCode: string | null;
  amountGbp: number;
  updatedAt: string;
}

export interface SupportThreadMessage {
  id: string;
  author: 'user' | 'admin';
  authorName: string;
  authorEmail?: string;
  text: string;
  createdAt: string;
  createdAtMs: number;
  read: boolean;
}

export interface SupportThreadItem {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  subject: string;
  status: 'open' | 'closed';
  createdAt: string;
  lastMessageAt: string;
  lastMessageAtMs: number;
  lastMessagePreview: string;
  unreadByUser: boolean;
  unreadByAdmin: boolean;
  messages: SupportThreadMessage[];
}

export interface AnnouncementItem {
  id: string;
  titlePl: string;
  titleEn: string;
  titleRo: string;
  bodyPl: string;
  bodyEn: string;
  bodyRo: string;
  targetType: 'all' | 'pro' | 'free' | 'selected';
  selectedUids: string[];
  createdAt: string;
  createdAtMs: number;
  expiresAt: string | null;
  createdBy: string;
}

export interface PopupTargetRules {
  type: 'all' | 'group' | 'specific_users';
  roles?: ('user' | 'admin')[];
  proStatuses?: ('stripe' | 'admin_grant' | 'free')[];
  registeredAfter?: string | null;
  registeredBefore?: string | null;
  locales?: ('pl' | 'en' | 'ro')[];
  specificUids?: string[];
}

export interface PopupItem {
  id: string;
  status: 'draft' | 'active' | 'disabled' | 'deleted';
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
}

export interface PopupViewState {
  id: string; // `${popupId}_${uid}`
  popupId: string;
  uid: string;
  viewedAt: string;
  dismissed: boolean;
  dismissedAt: string | null;
  clickedCta: boolean;
  clickedAt: string | null;
}

export interface ActivityEventItem {
  id: string;
  uid: string;
  email?: string;
  displayName?: string;
  category: ActivityCategory;
  type: string; // action type or resource name
  kind?: DataPullKind;
  count?: number;
  timestamp: string;
  timestampMs: number;
  ukDate: string;
  ukDateTime: string;
  expiresAt: string;
  expiresAtMs: number;
  meta?: Record<string, unknown>;
}

export interface ActivityDailyCount {
  id: string; // `${uid}_${YYYY-MM-DD}`
  uid: string;
  date: string;
  actions: Record<string, number>;
  pulls: Record<string, { initial_load: number; refresh: number; realtime_update: number; total: number }>;
  updatedAt: string;
}

export interface AccessLogItem {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  eventType: 'login' | 'app_open';
  ip: string;
  city: string;
  country: string;
  device: string;
  os: string;
  browser: string;
  ukDate: string;
  ukDateTime: string;
  timestamp: string;
  createdAtMs: number;
  expiresAtMs: number;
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

export interface UserStorageRecord {
  uid: string;
  bytesUsed: number;
  filesCount: number;
  lettersCount: number;
  updatedAt: string;
  items?: { id: string; name: string; kind: 'document' | 'letter'; bytes: number; updatedAt: string }[];
}

export interface ActivePromoConfig {
  code: string;
  stripePromotionCodeId: string | null;
  discountPercent: number;
  firstMonthPrice: string;
  basePrice: string;
  currency: string;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
}

interface LocalServerMirror {
  users: Record<string, AdminUserRecord>;
  admins: Record<string, { uid: string; email: string; grantedBy: string; grantedAt: string }>;
  subscriptions: Record<string, AdminSubscriptionInfo>;
  supportThreads: Record<string, SupportThreadItem>;
  announcements: Record<string, AnnouncementItem>;
  announcementReads: Record<string, { id: string; announcementId: string; uid: string; readAt: string }>;
  popups: Record<string, PopupItem>;
  popupViews: Record<string, PopupViewState>;
  activityEvents: ActivityEventItem[];
  activityCounts: Record<string, ActivityDailyCount>;
  accessLogs: AccessLogItem[];
  auditLogs: AdminAuditLogItem[];
  usage: Record<string, UserStorageRecord>;
  activePromo: ActivePromoConfig | null;
}

const IS_CLOUD_OR_PROD_RUNTIME =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  Boolean(process.env.K_SERVICE);

const ADMIN_RUNTIME_DIR = IS_CLOUD_OR_PROD_RUNTIME
  ? path.join(os.tmpdir(), 'ask-elon-admin')
  : process.cwd();

try {
  if (!fs.existsSync(ADMIN_RUNTIME_DIR)) {
    fs.mkdirSync(ADMIN_RUNTIME_DIR, { recursive: true });
  }
} catch {
  // Ignore directory creation failure; writes are guarded
}

const MIRROR_FILE_PATH = path.resolve(ADMIN_RUNTIME_DIR, '.aistudio-admin-store.json');
const POPUPS_UPLOAD_DIR = path.resolve(ADMIN_RUNTIME_DIR, 'popups');

function createDefaultMirror(): LocalServerMirror {
  return {
    users: {},
    admins: {},
    subscriptions: {},
    supportThreads: {},
    announcements: {},
    announcementReads: {},
    popups: {},
    popupViews: {},
    activityEvents: [],
    activityCounts: {},
    accessLogs: [],
    auditLogs: [],
    usage: {},
    activePromo: null,
  };
}

let serverMirror: LocalServerMirror = createDefaultMirror();

function loadServerMirror(): void {
  try {
    if (fs.existsSync(MIRROR_FILE_PATH)) {
      const raw = fs.readFileSync(MIRROR_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalServerMirror>;
      const def = createDefaultMirror();
      serverMirror = {
        users: parsed.users || def.users,
        admins: parsed.admins || def.admins,
        subscriptions: parsed.subscriptions || def.subscriptions,
        supportThreads: parsed.supportThreads || def.supportThreads,
        announcements: parsed.announcements || def.announcements,
        announcementReads: parsed.announcementReads || def.announcementReads,
        popups: parsed.popups || def.popups,
        popupViews: parsed.popupViews || def.popupViews,
        activityEvents: Array.isArray(parsed.activityEvents) ? parsed.activityEvents : def.activityEvents,
        activityCounts: parsed.activityCounts || def.activityCounts,
        accessLogs: Array.isArray(parsed.accessLogs) ? parsed.accessLogs : def.accessLogs,
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : def.auditLogs,
        usage: parsed.usage || def.usage,
        activePromo: parsed.activePromo ?? def.activePromo,
      };
    }
  } catch (err) {
    console.warn('[AdminBackend] Could not load local mirror, starting fresh:', err);
  }
}

let saveMirrorTimer: NodeJS.Timeout | null = null;
function scheduleSaveMirror(immediate = false): void {
  if (immediate) {
    if (saveMirrorTimer) {
      clearTimeout(saveMirrorTimer);
      saveMirrorTimer = null;
    }
    try {
      fs.writeFileSync(MIRROR_FILE_PATH, JSON.stringify(serverMirror, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[AdminBackend] Failed saving local mirror:', err);
    }
    return;
  }
  if (saveMirrorTimer) return;
  saveMirrorTimer = setTimeout(() => {
    saveMirrorTimer = null;
    try {
      fs.writeFileSync(MIRROR_FILE_PATH, JSON.stringify(serverMirror, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[AdminBackend] Failed saving local mirror:', err);
    }
  }, 400);
}

loadServerMirror();

if (!fs.existsSync(POPUPS_UPLOAD_DIR)) {
  try {
    fs.mkdirSync(POPUPS_UPLOAD_DIR, { recursive: true });
  } catch {
    // ignore
  }
}

export function formatUkDateParts(date = new Date()): { ukDate: string; ukDateTime: string } {
  try {
    const ukDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);

    const ukDateTime = new Intl.DateTimeFormat('pl-PL', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);

    return { ukDate, ukDateTime };
  } catch {
    const iso = date.toISOString();
    return { ukDate: iso.slice(0, 10), ukDateTime: iso.replace('T', ' ').slice(0, 19) };
  }
}

export function parseUserAgentSummary(uaRaw: string | undefined): {
  device: string;
  os: string;
  browser: string;
  summary: string;
} {
  const ua = (uaRaw || '').trim();
  if (!ua) {
    return { device: 'Desktop', os: 'Unknown OS', browser: 'Browser', summary: 'Desktop · Browser' };
  }

  let os = 'Inny OS';
  if (/Windows NT 10|Windows NT 11/i.test(ua)) os = 'Windows';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Przeglądarka';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let device = 'Komputer';
  if (/iPad|Tablet/i.test(ua)) device = 'Tablet';
  else if (/Mobile|iPhone|Android/i.test(ua)) device = 'Telefon';

  return {
    device,
    os,
    browser,
    summary: `${device} (${os} · ${browser})`,
  };
}

const ipGeoCache = new Map<string, { city: string; country: string; expiresAt: number }>();

export function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : req.socket?.remoteAddress || '';
  const cleaned = (raw || '').trim().replace(/^::ffff:/, '');
  return cleaned || '127.0.0.1';
}

export async function resolveIpLocation(ip: string): Promise<{ city: string; country: string }> {
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('172.')) {
    return { city: 'London', country: 'United Kingdom' };
  }

  const cached = ipGeoCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return { city: cached.city, country: cached.country };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1400);
    const resp = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'AskElonApp/1.0' },
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as { city?: string; country_name?: string };
      const city = typeof data.city === 'string' && data.city.trim() ? data.city.trim() : 'London';
      const country = typeof data.country_name === 'string' && data.country_name.trim() ? data.country_name.trim() : 'United Kingdom';
      ipGeoCache.set(ip, { city, country, expiresAt: Date.now() + 6 * 3600 * 1000 });
      return { city, country };
    }
  } catch {
    // ignore timeout or network error
  }

  return { city: 'London', country: 'United Kingdom' };
}

export function sanitizePopupRichText(input: unknown, maxLen = 6000): string {
  if (typeof input !== 'string') return '';
  let text = input.slice(0, maxLen);
  // Strip <script>, <iframe>, <object>, <embed>, <style>, event handlers, javascript: URLs
  text = text
    .replace(/<\s*(script|iframe|object|embed|style|form|input|button|textarea|meta|link)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|style|form|input|button|textarea|meta|link)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '');
  return text.trim();
}

export function sanitizeCtaUrl(input: unknown): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  const trimmed = input.trim().slice(0, 500);
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return null;
}

export function parseSizeStringToBytes(fileSizeStr: unknown, previewDataUrl?: unknown): number {
  if (typeof previewDataUrl === 'string' && previewDataUrl.startsWith('data:')) {
    const base64Part = previewDataUrl.split(',')[1] || '';
    if (base64Part.length > 0) {
      return Math.floor((base64Part.length * 3) / 4);
    }
  }
  if (typeof fileSizeStr === 'number' && Number.isFinite(fileSizeStr) && fileSizeStr >= 0) {
    return Math.round(fileSizeStr);
  }
  if (typeof fileSizeStr !== 'string') return 24 * 1024;
  const cleaned = fileSizeStr.trim().toUpperCase().replace(',', '.');
  const match = cleaned.match(/([\d.]+)\s*(B|KB|MB|GB)?/);
  if (!match) return 24 * 1024;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num < 0) return 24 * 1024;
  const unit = match[2] || 'KB';
  if (unit === 'GB') return Math.round(num * 1024 * 1024 * 1024);
  if (unit === 'MB') return Math.round(num * 1024 * 1024);
  if (unit === 'KB') return Math.round(num * 1024);
  return Math.round(num);
}

export function evaluateAdminGrantOrSubscription(
  uid: string,
  sub: Partial<AdminSubscriptionInfo> | null | undefined
): {
  active: boolean;
  status: string;
  source: 'stripe' | 'admin_grant' | 'none';
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  grantedBy: string | null;
  grantReason: string | null;
} {
  const mirrorSub = serverMirror.subscriptions[uid];
  const merged = sub && sub.status && sub.status !== 'none' ? { ...mirrorSub, ...sub } : mirrorSub || sub;

  if (!merged) {
    return {
      active: false,
      status: 'none',
      source: 'none',
      paidUntil: null,
      cancelAtPeriodEnd: false,
      grantedBy: null,
      grantReason: null,
    };
  }

  const source: 'stripe' | 'admin_grant' | 'none' =
    merged.source === 'admin_grant'
      ? 'admin_grant'
      : merged.source === 'stripe' || merged.stripeSubscriptionId || merged.stripeCustomerId
      ? 'stripe'
      : 'none';

  const paidUntil = typeof merged.paidUntil === 'string' && merged.paidUntil.trim() ? merged.paidUntil : null;
  const isExpired = paidUntil ? new Date(paidUntil).getTime() <= Date.now() : false;

  if (source === 'admin_grant') {
    const isActive = (merged.status === 'active' || merged.status === 'trialing') && !isExpired;
    return {
      active: isActive,
      status: isActive ? 'active' : 'none',
      source: isActive ? 'admin_grant' : 'none',
      paidUntil,
      cancelAtPeriodEnd: false,
      grantedBy: merged.grantedBy || null,
      grantReason: merged.grantReason || null,
    };
  }

  const isActive = (merged.status === 'active' || merged.status === 'trialing') && !isExpired;
  return {
    active: isActive,
    status: merged.status || 'none',
    source: isActive ? 'stripe' : source,
    paidUntil,
    cancelAtPeriodEnd: Boolean(merged.cancelAtPeriodEnd),
    grantedBy: null,
    grantReason: null,
  };
}

export interface AdminBackendDeps {
  getAdminAuth: () => AdminAuth;
  getAdminFirestore: () => AdminFirestore;
  getStripe: () => Stripe | null;
  isStripePermissionError: (err: unknown) => boolean;
  projectId: string;
  databaseId: string;
  firebaseWebApiKey: string;
}

export function registerAdminBackend(app: Express, deps: AdminBackendDeps) {
  // Serve uploaded popup images statically from /popups
  app.use('/popups', express.static(POPUPS_UPLOAD_DIR, { maxAge: '7d' }));

  const isFirestorePermError = (err: unknown) => deps.isStripePermissionError(err);

  // Firestore REST helper using verified caller token when preview service account lacks IAM
  async function firestoreRestList(collectionName: string, idToken: string, pageSize = 300): Promise<Record<string, unknown>[]> {
    if (!deps.projectId || !idToken) return [];
    try {
      const dbSegment = encodeURIComponent(deps.databaseId || '(default)');
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(deps.projectId)}/databases/${dbSegment}/documents/${encodeURIComponent(collectionName)}?pageSize=${pageSize}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return [];
      const data = (await resp.json()) as { documents?: { name: string; fields?: Record<string, Record<string, unknown>> }[] };
      if (!Array.isArray(data.documents)) return [];
      return data.documents.map((doc) => decodeFirestoreRestDoc(doc));
    } catch {
      return [];
    }
  }

  async function firestoreRestGet(collectionName: string, docId: string, idToken: string): Promise<Record<string, unknown> | null> {
    if (!deps.projectId || !idToken) return null;
    try {
      const dbSegment = encodeURIComponent(deps.databaseId || '(default)');
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(deps.projectId)}/databases/${dbSegment}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return null;
      const doc = (await resp.json()) as { name: string; fields?: Record<string, Record<string, unknown>> };
      return decodeFirestoreRestDoc(doc);
    } catch {
      return null;
    }
  }

  function decodeFirestoreValue(val: Record<string, unknown> | undefined): unknown {
    if (!val || typeof val !== 'object') return null;
    if ('stringValue' in val) return val.stringValue;
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('timestampValue' in val) return val.timestampValue;
    if ('nullValue' in val) return null;
    if ('arrayValue' in val) {
      const arr = (val.arrayValue as { values?: Record<string, unknown>[] })?.values;
      return Array.isArray(arr) ? arr.map((v) => decodeFirestoreValue(v)) : [];
    }
    if ('mapValue' in val) {
      const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fields)) {
        out[k] = decodeFirestoreValue(v);
      }
      return out;
    }
    return null;
  }

  function decodeFirestoreRestDoc(doc: { name: string; fields?: Record<string, Record<string, unknown>> }): Record<string, unknown> {
    const parts = (doc.name || '').split('/');
    const id = parts[parts.length - 1] || '';
    const out: Record<string, unknown> = { id };
    const fields = doc.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }

  // Sync user into mirror and Firestore if possible
  function upsertMirrorUser(partial: Partial<AdminUserRecord> & { uid: string; email?: string }): AdminUserRecord {
    const existing = serverMirror.users[partial.uid];
    const nowIso = new Date().toISOString();
    const emailLower = (partial.email || existing?.email || '').trim().toLowerCase();
    const isBootstrapAdmin = emailLower === BOOTSTRAPPED_ADMIN_EMAIL;
    const isRegAdmin = Boolean(serverMirror.admins[partial.uid]) || isBootstrapAdmin;

    const record: AdminUserRecord = {
      uid: partial.uid,
      email: partial.email || existing?.email || '',
      displayName: partial.displayName || existing?.displayName || (emailLower ? emailLower.split('@')[0] : 'Użytkownik'),
      photoUrl: partial.photoUrl ?? existing?.photoUrl,
      locale: partial.locale || existing?.locale || 'pl',
      role: partial.role || (isRegAdmin ? 'admin' : existing?.role || 'user'),
      provider: partial.provider || existing?.provider || 'password',
      emailVerified: partial.emailVerified ?? existing?.emailVerified ?? true,
      disabled: partial.disabled ?? existing?.disabled ?? false,
      createdAt: partial.createdAt || existing?.createdAt || nowIso,
      updatedAt: partial.updatedAt || nowIso,
      lastLoginAt: partial.lastLoginAt || existing?.lastLoginAt || nowIso,
      lastEntryAt: partial.lastEntryAt ?? existing?.lastEntryAt,
      lastEntryCity: partial.lastEntryCity ?? existing?.lastEntryCity,
      lastEntryCountry: partial.lastEntryCountry ?? existing?.lastEntryCountry,
      lastEntryDevice: partial.lastEntryDevice ?? existing?.lastEntryDevice,
      lastEntryIp: partial.lastEntryIp ?? existing?.lastEntryIp,
    };

    serverMirror.users[partial.uid] = record;
    if (record.role === 'admin' && !serverMirror.admins[record.uid]) {
      serverMirror.admins[record.uid] = {
        uid: record.uid,
        email: record.email,
        grantedBy: BOOTSTRAPPED_ADMIN_EMAIL,
        grantedAt: nowIso,
      };
    }
    scheduleSaveMirror();
    return record;
  }

  // Verify caller token and resolve admin privileges on the server
  async function verifyCaller(req: Request): Promise<VerifiedCaller | null> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) return null;

    try {
      const adminAuth = deps.getAdminAuth();
      const decoded = await adminAuth.verifyIdToken(idToken);
      const uid = decoded.uid;
      const email = (decoded.email || '').trim().toLowerCase();
      const emailVerified = decoded.email_verified === true;
      const displayName = (decoded.name as string | undefined) || serverMirror.users[uid]?.displayName || (email ? email.split('@')[0] : 'Użytkownik');
      const provider = decoded.firebase?.sign_in_provider === 'google.com' ? 'google' : 'password';

      let isAdminDoc = Boolean(serverMirror.admins[uid]);
      if (!isAdminDoc) {
        try {
          const db = deps.getAdminFirestore();
          const snap = await db.collection('admins').doc(uid).get();
          if (snap.exists) {
            isAdminDoc = true;
            serverMirror.admins[uid] = {
              uid,
              email,
              grantedBy: (snap.data()?.grantedBy as string) || BOOTSTRAPPED_ADMIN_EMAIL,
              grantedAt: (snap.data()?.grantedAt as string) || new Date().toISOString(),
            };
          }
        } catch (err) {
          if (isFirestorePermError(err)) {
            const restAdmin = await firestoreRestGet('admins', uid, idToken);
            if (restAdmin && restAdmin.uid) {
              isAdminDoc = true;
            }
          }
        }
      }

      const isBootstrap = email === BOOTSTRAPPED_ADMIN_EMAIL;
      const hasClaim = decoded.admin === true;
      const isAdmin = emailVerified && (isBootstrap || hasClaim || isAdminDoc || serverMirror.users[uid]?.role === 'admin');

      // 1.1: On first login of jocobisun@gmail.com, grant custom claim admin = true and /admins/{uid}
      if (isBootstrap && emailVerified) {
        if (!serverMirror.admins[uid]) {
          const nowIso = new Date().toISOString();
          serverMirror.admins[uid] = {
            uid,
            email,
            grantedBy: BOOTSTRAPPED_ADMIN_EMAIL,
            grantedAt: nowIso,
          };
          scheduleSaveMirror();
        }
        if (!hasClaim) {
          try {
            await adminAuth.setCustomUserClaims(uid, { admin: true });
          } catch {
            // Preview service account may not have roles/firebaseauth.admin; claim is also backed by email & /admins/{uid}
          }
        }
        try {
          const db = deps.getAdminFirestore();
          await db.collection('admins').doc(uid).set(
            {
              uid,
              email,
              grantedBy: BOOTSTRAPPED_ADMIN_EMAIL,
              grantedAt: new Date().toISOString(),
            },
            { merge: true }
          );
        } catch {
          // Handled by serverMirror in preview
        }
      }

      // Ensure user is tracked in serverMirror
      upsertMirrorUser({
        uid,
        email: decoded.email || email,
        displayName,
        photoUrl: decoded.picture || undefined,
        provider,
        emailVerified,
        role: isAdmin ? 'admin' : serverMirror.users[uid]?.role || 'user',
      });

      return {
        uid,
        email: decoded.email || email,
        emailVerified,
        displayName,
        isAdmin,
        idToken,
        decoded,
      };
    } catch {
      return null;
    }
  }

  // Middleware: require signed-in user (and check not disabled)
  async function requireSignedIn(req: Request, res: Response, next: NextFunction) {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ error: 'Unauthorized: Valid Firebase token required.' });
    }
    const mirrorUser = serverMirror.users[caller.uid];
    if (mirrorUser?.disabled) {
      return res.status(403).json({
        error: 'ACCOUNT_DISABLED',
        code: 'auth/user-disabled',
        message: 'Twoje konto zostało zablokowane przez administratora.',
      });
    }
    (req as Request & { caller: VerifiedCaller }).caller = caller;
    next();
  }

  // 1.1 Middleware requireAdmin: verifies token and requires email_verified === true AND (email === jocobisun@gmail.com OR custom claim admin === true OR /admins/{uid}). Otherwise 403.
  async function requireAdmin(req: Request, res: Response, next: NextFunction) {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(403).json({ error: 'Brak uprawnień administratora (403).' });
    }
    if (!caller.isAdmin) {
      return res.status(403).json({ error: 'Dostęp zabroniony: wymagane uprawnienia administratora (403).' });
    }
    (req as Request & { caller: VerifiedCaller }).caller = caller;
    next();
  }

  // 1.1.4 Audit log helper
  async function logAdminAudit(params: {
    who: string;
    whoUid: string;
    action: string;
    targetUid?: string | null;
    targetLabel?: string | null;
    details?: Record<string, unknown>;
  }): Promise<AdminAuditLogItem> {
    const now = new Date();
    const item: AdminAuditLogItem = {
      id: `audit_${now.getTime()}_${crypto.randomBytes(4).toString('hex')}`,
      who: params.who,
      whoUid: params.whoUid,
      action: params.action,
      targetUid: params.targetUid || null,
      targetLabel: params.targetLabel || null,
      when: now.toISOString(),
      whenMs: now.getTime(),
      details: params.details || {},
    };

    serverMirror.auditLogs.unshift(item);
    if (serverMirror.auditLogs.length > 3000) {
      serverMirror.auditLogs.length = 3000;
    }
    scheduleSaveMirror();

    try {
      const db = deps.getAdminFirestore();
      await db.collection('admin_audit_log').doc(item.id).set(item);
    } catch {
      // Stored in serverMirror
    }
    return item;
  }

  // 1.1.5 Shared server helper: logActivity(uid, type, meta)
  async function logActivity(
    uid: string,
    type: string,
    meta?: {
      category?: ActivityCategory;
      resource?: string;
      kind?: DataPullKind;
      count?: number;
      email?: string;
      displayName?: string;
      ip?: string;
      city?: string;
      country?: string;
      device?: string;
      os?: string;
      browser?: string;
      bytes?: number;
      [key: string]: unknown;
    }
  ): Promise<void> {
    if (!uid) return;
    const now = new Date();
    const nowMs = now.getTime();
    const expiresAtMs = nowMs + NINETY_DAYS_MS;
    const { ukDate, ukDateTime } = formatUkDateParts(now);

    const isDataPull = type === 'data_pull' || meta?.category === 'data_pull';
    const category: ActivityCategory = isDataPull ? 'data_pull' : 'action';
    const eventTypeOrResource = isDataPull ? String(meta?.resource || type) : type;
    const kind: DataPullKind | undefined = isDataPull
      ? (['initial_load', 'refresh', 'realtime_update'].includes(String(meta?.kind))
          ? (meta?.kind as DataPullKind)
          : 'initial_load')
      : undefined;
    const incrementBy = typeof meta?.count === 'number' && meta.count > 0 ? Math.min(Math.round(meta.count), 500) : 1;

    const userRec = serverMirror.users[uid];
    const cleanMeta: Record<string, unknown> = {};
    if (meta) {
      for (const [k, v] of Object.entries(meta)) {
        if (!['text', 'content', 'message', 'body', 'previewDataUrl', 'idToken'].includes(k) && v !== undefined) {
          cleanMeta[k] = v;
        }
      }
    }

    const eventItem: ActivityEventItem = {
      id: `act_${nowMs}_${crypto.randomBytes(4).toString('hex')}`,
      uid,
      email: meta?.email || userRec?.email || '',
      displayName: meta?.displayName || userRec?.displayName || '',
      category,
      type: eventTypeOrResource,
      kind,
      count: incrementBy,
      timestamp: now.toISOString(),
      timestampMs: nowMs,
      ukDate,
      ukDateTime,
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      meta: cleanMeta,
    };

    serverMirror.activityEvents.unshift(eventItem);
    if (serverMirror.activityEvents.length > 15000) {
      serverMirror.activityEvents.length = 15000;
    }

    // Update daily counter activity_counts/{uid}_{YYYY-MM-DD}
    const countDocId = `${uid}_${ukDate}`;
    let daily = serverMirror.activityCounts[countDocId];
    if (!daily) {
      daily = {
        id: countDocId,
        uid,
        date: ukDate,
        actions: {},
        pulls: {},
        updatedAt: now.toISOString(),
      };
      serverMirror.activityCounts[countDocId] = daily;
    }
    daily.updatedAt = now.toISOString();

    if (category === 'action') {
      daily.actions[eventTypeOrResource] = (daily.actions[eventTypeOrResource] || 0) + incrementBy;
    } else {
      const pullKey = eventTypeOrResource;
      if (!daily.pulls[pullKey]) {
        daily.pulls[pullKey] = { initial_load: 0, refresh: 0, realtime_update: 0, total: 0 };
      }
      const k = kind || 'initial_load';
      daily.pulls[pullKey][k] = (daily.pulls[pullKey][k] || 0) + incrementBy;
      daily.pulls[pullKey].total = (daily.pulls[pullKey].total || 0) + incrementBy;
    }

    scheduleSaveMirror();

    // Best-effort write to Firestore when Admin SDK has IAM
    try {
      const db = deps.getAdminFirestore();
      await db.collection('activity_events').doc(eventItem.id).set(eventItem);
      await db.collection('activity_counts').doc(countDocId).set(daily, { merge: true });
    } catch {
      // Persisted in serverMirror
    }
  }

  // 1.13 Automatic 90-day retention cleanup for activity_events and access_logs
  function cleanupExpiredLogs90Days(): void {
    const nowMs = Date.now();
    const cutoffMs = nowMs - NINETY_DAYS_MS;
    const beforeEvents = serverMirror.activityEvents.length;
    serverMirror.activityEvents = serverMirror.activityEvents.filter(
      (ev) => (ev.expiresAtMs ? ev.expiresAtMs > nowMs : ev.timestampMs >= cutoffMs)
    );
    const beforeAccess = serverMirror.accessLogs.length;
    serverMirror.accessLogs = serverMirror.accessLogs.filter(
      (log) => (log.expiresAtMs ? log.expiresAtMs > nowMs : log.createdAtMs >= cutoffMs)
    );
    if (serverMirror.activityEvents.length !== beforeEvents || serverMirror.accessLogs.length !== beforeAccess) {
      scheduleSaveMirror();
    }
  }

  cleanupExpiredLogs90Days();
  setInterval(cleanupExpiredLogs90Days, 12 * 3600 * 1000).unref();

  // Synchronize users from Firebase Auth + Firestore /users into serverMirror
  async function syncAllUsersFromAuthAndFirestore(idToken?: string): Promise<AdminUserRecord[]> {
    // 1. Try Firebase Admin Auth listUsers
    try {
      const adminAuth = deps.getAdminAuth();
      const listResult = await adminAuth.listUsers(1000);
      for (const u of listResult.users) {
        const isBootstrap = (u.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
        const claimAdmin = Boolean(u.customClaims?.admin);
        upsertMirrorUser({
          uid: u.uid,
          email: u.email || '',
          displayName: u.displayName || (u.email ? u.email.split('@')[0] : 'Użytkownik'),
          photoUrl: u.photoURL || undefined,
          emailVerified: u.emailVerified,
          disabled: u.disabled,
          role: isBootstrap || claimAdmin || serverMirror.admins[u.uid] ? 'admin' : serverMirror.users[u.uid]?.role || 'user',
          provider: u.providerData.some((p) => p.providerId === 'google.com') ? 'google' : 'password',
          createdAt: u.metadata.creationTime ? new Date(u.metadata.creationTime).toISOString() : undefined,
          lastLoginAt: u.metadata.lastSignInTime ? new Date(u.metadata.lastSignInTime).toISOString() : undefined,
        });
      }
    } catch {
      // Fallback to Firestore /users
    }

    // 2. Try Firestore /users collection (Admin SDK first, then REST with admin token)
    try {
      const db = deps.getAdminFirestore();
      const snap = await db.collection('users').limit(1000).get();
      for (const doc of snap.docs) {
        const d = doc.data();
        const uid = String(d.uid || doc.id);
        upsertMirrorUser({
          uid,
          email: typeof d.email === 'string' ? d.email : undefined,
          displayName: typeof d.displayName === 'string' ? d.displayName : undefined,
          photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : undefined,
          locale: d.locale === 'en' || d.locale === 'ro' ? d.locale : 'pl',
          role: d.role === 'admin' ? 'admin' : undefined,
          provider: d.provider === 'google' ? 'google' : 'password',
          disabled: typeof d.disabled === 'boolean' ? d.disabled : undefined,
          lastEntryAt: typeof d.lastEntryAt === 'string' ? d.lastEntryAt : undefined,
          lastEntryCity: typeof d.lastEntryCity === 'string' ? d.lastEntryCity : undefined,
          lastEntryDevice: typeof d.lastEntryDevice === 'string' ? d.lastEntryDevice : undefined,
          createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : typeof d.createdAt === 'string' ? d.createdAt : undefined,
          updatedAt: d.updatedAt?.toDate ? d.updatedAt.toDate().toISOString() : typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
          lastLoginAt: d.lastLoginAt?.toDate ? d.lastLoginAt.toDate().toISOString() : typeof d.lastLoginAt === 'string' ? d.lastLoginAt : undefined,
        });
      }
    } catch (err) {
      if (isFirestorePermError(err) && idToken) {
        const restUsers = await firestoreRestList('users', idToken, 500);
        for (const d of restUsers) {
          const uid = String(d.uid || d.id || '');
          if (!uid) continue;
          upsertMirrorUser({
            uid,
            email: typeof d.email === 'string' ? d.email : undefined,
            displayName: typeof d.displayName === 'string' ? d.displayName : undefined,
            photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : undefined,
            locale: d.locale === 'en' || d.locale === 'ro' ? d.locale : 'pl',
            role: d.role === 'admin' ? 'admin' : undefined,
            provider: d.provider === 'google' ? 'google' : 'password',
            disabled: typeof d.disabled === 'boolean' ? d.disabled : undefined,
            lastEntryAt: typeof d.lastEntryAt === 'string' ? d.lastEntryAt : undefined,
            lastEntryCity: typeof d.lastEntryCity === 'string' ? d.lastEntryCity : undefined,
            lastEntryDevice: typeof d.lastEntryDevice === 'string' ? d.lastEntryDevice : undefined,
            createdAt: typeof d.createdAt === 'string' ? d.createdAt : undefined,
            updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
            lastLoginAt: typeof d.lastLoginAt === 'string' ? d.lastLoginAt : undefined,
          });
        }
      }
    }

    // 3. Also sync subscriptions & support_messages from Firestore REST if needed
    if (idToken) {
      try {
        const db = deps.getAdminFirestore();
        const subSnap = await db.collection('subscriptions').limit(500).get();
        for (const doc of subSnap.docs) {
          const d = doc.data();
          const uid = doc.id;
          const existing = serverMirror.subscriptions[uid];
          serverMirror.subscriptions[uid] = {
            uid,
            status: typeof d.status === 'string' ? d.status : existing?.status || 'none',
            source:
              d.source === 'admin_grant'
                ? 'admin_grant'
                : d.source === 'stripe' || d.stripeSubscriptionId
                ? 'stripe'
                : existing?.source || 'none',
            stripeCustomerId: typeof d.stripeCustomerId === 'string' ? d.stripeCustomerId : existing?.stripeCustomerId || null,
            stripeSubscriptionId: typeof d.stripeSubscriptionId === 'string' ? d.stripeSubscriptionId : existing?.stripeSubscriptionId || null,
            paidUntil: typeof d.paidUntil === 'string' ? d.paidUntil : existing?.paidUntil || null,
            cancelAtPeriodEnd: typeof d.cancelAtPeriodEnd === 'boolean' ? d.cancelAtPeriodEnd : existing?.cancelAtPeriodEnd || false,
            grantedBy: typeof d.grantedBy === 'string' ? d.grantedBy : existing?.grantedBy || null,
            grantedAt: typeof d.grantedAt === 'string' ? d.grantedAt : existing?.grantedAt || null,
            grantReason: typeof d.grantReason === 'string' ? d.grantReason : existing?.grantReason || null,
            promoCode: typeof d.promoCode === 'string' ? d.promoCode : existing?.promoCode || null,
            amountGbp: typeof d.amountGbp === 'number' ? d.amountGbp : existing?.amountGbp ?? 0,
            updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : existing?.updatedAt || new Date().toISOString(),
          };
        }
      } catch (err) {
        if (isFirestorePermError(err)) {
          const restSubs = await firestoreRestList('subscriptions', idToken, 500);
          for (const d of restSubs) {
            const uid = String(d.id || '');
            if (!uid) continue;
            const existing = serverMirror.subscriptions[uid];
            serverMirror.subscriptions[uid] = {
              uid,
              status: typeof d.status === 'string' ? d.status : existing?.status || 'none',
              source:
                d.source === 'admin_grant'
                  ? 'admin_grant'
                  : d.source === 'stripe' || d.stripeSubscriptionId
                  ? 'stripe'
                  : existing?.source || 'none',
              stripeCustomerId: typeof d.stripeCustomerId === 'string' ? d.stripeCustomerId : existing?.stripeCustomerId || null,
              stripeSubscriptionId: typeof d.stripeSubscriptionId === 'string' ? d.stripeSubscriptionId : existing?.stripeSubscriptionId || null,
              paidUntil: typeof d.paidUntil === 'string' ? d.paidUntil : existing?.paidUntil || null,
              cancelAtPeriodEnd: typeof d.cancelAtPeriodEnd === 'boolean' ? d.cancelAtPeriodEnd : existing?.cancelAtPeriodEnd || false,
              grantedBy: typeof d.grantedBy === 'string' ? d.grantedBy : existing?.grantedBy || null,
              grantedAt: typeof d.grantedAt === 'string' ? d.grantedAt : existing?.grantedAt || null,
              grantReason: typeof d.grantReason === 'string' ? d.grantReason : existing?.grantReason || null,
              promoCode: typeof d.promoCode === 'string' ? d.promoCode : existing?.promoCode || null,
              amountGbp: typeof d.amountGbp === 'number' ? d.amountGbp : existing?.amountGbp ?? 0,
              updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : existing?.updatedAt || new Date().toISOString(),
            };
          }
        }
      }

      // Migrate any legacy support_messages into supportThreads so nothing is lost
      try {
        const restMsgs = await firestoreRestList('support_messages', idToken, 300);
        for (const m of restMsgs) {
          const msgId = String(m.id || '');
          const uid = String(m.uid || '');
          if (!msgId || !uid) continue;
          const threadId = `thread_legacy_${msgId}`;
          if (!serverMirror.supportThreads[threadId]) {
            const createdAt = typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString();
            const createdAtMs = typeof m.createdAtMs === 'number' ? m.createdAtMs : new Date(createdAt).getTime() || Date.now();
            const text = typeof m.text === 'string' ? m.text : '';
            const messages: SupportThreadMessage[] = [
              {
                id: `${msgId}_u`,
                author: 'user',
                authorName: typeof m.displayName === 'string' ? m.displayName : 'Użytkownik',
                authorEmail: typeof m.email === 'string' ? m.email : '',
                text,
                createdAt,
                createdAtMs,
                read: m.status !== 'new',
              },
            ];
            if (typeof m.adminReply === 'string' && m.adminReply.trim()) {
              const repAt = typeof m.repliedAt === 'string' ? m.repliedAt : createdAt;
              messages.push({
                id: `${msgId}_a`,
                author: 'admin',
                authorName: 'Zespół Ask Elon',
                text: m.adminReply,
                createdAt: repAt,
                createdAtMs: typeof m.repliedAtMs === 'number' ? m.repliedAtMs : createdAtMs + 1000,
                read: Boolean(m.userReadReply),
              });
            }
            serverMirror.supportThreads[threadId] = {
              id: threadId,
              uid,
              email: typeof m.email === 'string' ? m.email : '',
              displayName: typeof m.displayName === 'string' ? m.displayName : 'Użytkownik',
              subject: typeof m.subject === 'string' && m.subject.trim() ? m.subject : 'Wiadomość do pomocy Ask Elon',
              status: m.status === 'answered' || m.status === 'closed' ? 'closed' : 'open',
              createdAt,
              lastMessageAt: messages[messages.length - 1].createdAt,
              lastMessageAtMs: messages[messages.length - 1].createdAtMs,
              lastMessagePreview: messages[messages.length - 1].text.slice(0, 160),
              unreadByUser: typeof m.adminReply === 'string' && !m.userReadReply,
              unreadByAdmin: m.status === 'new',
              messages,
            };
          }
        }
      } catch {
        // ignore
      }
    }

    scheduleSaveMirror();
    return Object.values(serverMirror.users);
  }

  // Helper to evaluate if a user matches popup targeting rules
  function doesUserMatchPopupTarget(user: AdminUserRecord, rules: PopupTargetRules): boolean {
    if (!rules || rules.type === 'all') return true;
    if (rules.type === 'specific_users') {
      return Array.isArray(rules.specificUids) && rules.specificUids.includes(user.uid);
    }
    if (rules.type === 'group') {
      if (Array.isArray(rules.roles) && rules.roles.length > 0) {
        if (!rules.roles.includes(user.role)) return false;
      }
      if (Array.isArray(rules.locales) && rules.locales.length > 0) {
        if (!rules.locales.includes(user.locale)) return false;
      }
      if (Array.isArray(rules.proStatuses) && rules.proStatuses.length > 0) {
        const subEval = evaluateAdminGrantOrSubscription(user.uid, serverMirror.subscriptions[user.uid]);
        const userProKind: 'stripe' | 'admin_grant' | 'free' = !subEval.active
          ? 'free'
          : subEval.source === 'admin_grant'
          ? 'admin_grant'
          : 'stripe';
        if (!rules.proStatuses.includes(userProKind)) return false;
      }
      if (rules.registeredAfter) {
        const afterMs = new Date(rules.registeredAfter).getTime();
        const userCreatedMs = new Date(user.createdAt).getTime();
        if (Number.isFinite(afterMs) && Number.isFinite(userCreatedMs) && userCreatedMs < afterMs) {
          return false;
        }
      }
      if (rules.registeredBefore) {
        const beforeMs = new Date(rules.registeredBefore).getTime();
        const userCreatedMs = new Date(user.createdAt).getTime();
        if (Number.isFinite(beforeMs) && Number.isFinite(userCreatedMs) && userCreatedMs > beforeMs) {
          return false;
        }
      }
      return true;
    }
    return true;
  }

  // ===========================================================================
  // PUBLIC / USER ROUTES (Protected by Firebase Auth token where appropriate)
  // ===========================================================================

  // 1.1 GET /api/admin/me — returns { isAdmin: boolean, uid, email, role }
  app.get('/api/admin/me', async (req: Request, res: Response) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(200).json({ isAdmin: false, uid: null, email: null, role: 'guest' });
    }
    const mirrorUser = serverMirror.users[caller.uid];
    if (mirrorUser?.disabled) {
      return res.status(403).json({
        isAdmin: false,
        disabled: true,
        error: 'ACCOUNT_DISABLED',
      });
    }
    return res.status(200).json({
      isAdmin: caller.isAdmin,
      uid: caller.uid,
      email: caller.email,
      displayName: caller.displayName,
      role: caller.isAdmin ? 'admin' : 'user',
    });
  });

  // ===========================================================================
  // LIVE SOURCE HELPERS (Firebase Auth, Firestore, Stripe) — NO MIRROR FALLBACK
  // ===========================================================================

  type StripeMode = 'test' | 'live' | 'unavailable';

  interface DashboardTileStatus<T> {
    value: T | null;
    source: string;
    ok: boolean;
    error: string | null;
  }

  interface LivePromoSummary {
    code: string;
    stripePromotionCodeId: string | null;
    couponId: string | null;
    percentOff: number | null;
    amountOffGbp: number | null;
    currency: string;
    duration: string | null;
    durationInMonths: number | null;
    timesRedeemed: number;
    maxRedemptions: number | null;
    expiresAt: string | null;
    active: boolean;
    livemode?: boolean;
  }

  function sanitizeLiveError(sourceLabel: string, err: unknown): string {
    const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err || '');
    const lower = raw.toLowerCase();
    if (
      isFirestorePermError(err) ||
      lower.includes('permission_denied') ||
      lower.includes('insufficient permission') ||
      lower.includes('missing or insufficient permissions')
    ) {
      return `${sourceLabel}: brak uprawnień`;
    }
    if (lower.includes('could not load the default credentials') || lower.includes('unavailable')) {
      return `${sourceLabel}: niedostępny`;
    }
    const redacted = raw
      .replace(/\b(?:sk|pk|rk)_(?:test|live)_[a-zA-Z0-9]+\b/g, '[REDACTED]')
      .replace(/\bwhsec_[a-zA-Z0-9]+\b/g, '[REDACTED]')
      .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
      .trim();
    if (!redacted) return `${sourceLabel}: błąd odczytu`;
    return `${sourceLabel}: ${redacted.slice(0, 120)}`;
  }

  function detectStripeModeFromKey(): StripeMode {
    const key = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (key.startsWith('sk_test_') || key.startsWith('rk_test_')) return 'test';
    if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) return 'live';
    return 'unavailable';
  }

  async function queryFirestoreCollectionLive(
    collectionName: string,
    idToken?: string,
    filter?: { field: string; value: string }
  ): Promise<Record<string, unknown>[]> {
    let adminErr: unknown = null;
    try {
      const db = deps.getAdminFirestore();
      const baseRef = db.collection(collectionName);
      const snap = filter
        ? await baseRef.where(filter.field, '==', filter.value).get()
        : await baseRef.get();
      return snap.docs.map((doc) => {
        const raw = doc.data() || {};
        const normalized: Record<string, unknown> = { id: doc.id };
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v === 'object' && typeof (v as { toDate?: () => Date }).toDate === 'function') {
            normalized[k] = (v as { toDate: () => Date }).toDate().toISOString();
          } else {
            normalized[k] = v;
          }
        }
        return normalized;
      });
    } catch (err) {
      adminErr = err;
    }

    // If Admin SDK lacks IAM in preview, attempt Firestore REST with the verified admin token
    if (adminErr && isFirestorePermError(adminErr) && deps.projectId && idToken) {
      const dbSegment = encodeURIComponent(deps.databaseId || '(default)');
      const docs: Record<string, unknown>[] = [];
      let nextPageToken = '';
      for (let page = 0; page < 20; page++) {
        const pageParam = nextPageToken ? `&pageToken=${encodeURIComponent(nextPageToken)}` : '';
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(deps.projectId)}/databases/${dbSegment}/documents/${encodeURIComponent(collectionName)}?pageSize=300${pageParam}`;
        const resp = await fetch(url, {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!resp.ok) {
          if (resp.status === 401 || resp.status === 403) {
            throw new Error('PERMISSION_DENIED');
          }
          throw new Error(`HTTP ${resp.status}`);
        }
        const payload = (await resp.json()) as {
          documents?: { name: string; fields?: Record<string, Record<string, unknown>> }[];
          nextPageToken?: string;
        };
        if (Array.isArray(payload.documents)) {
          for (const d of payload.documents) {
            const decoded = decodeFirestoreRestDoc(d);
            if (!filter || String(decoded[filter.field] ?? '') === filter.value) {
              docs.push(decoded);
            }
          }
        }
        if (!payload.nextPageToken) break;
        nextPageToken = payload.nextPageToken;
      }
      return docs;
    }

    throw adminErr instanceof Error ? adminErr : new Error(String(adminErr || 'Firestore unavailable'));
  }

  async function resolveStripeCoupon(
    stripe: Stripe,
    couponOrId: unknown,
    cache: Map<string, Stripe.Coupon | null>
  ): Promise<Stripe.Coupon | null> {
    if (!couponOrId) return null;
    if (typeof couponOrId === 'object' && couponOrId !== null && 'id' in couponOrId) {
      return couponOrId as Stripe.Coupon;
    }
    if (typeof couponOrId === 'string' && couponOrId.trim()) {
      const id = couponOrId.trim();
      if (cache.has(id)) return cache.get(id) ?? null;
      try {
        const fetched = await stripe.coupons.retrieve(id);
        cache.set(id, fetched);
        return fetched;
      } catch {
        cache.set(id, null);
        return null;
      }
    }
    return null;
  }

  function extractCouponRefFromDiscount(discount: unknown): unknown {
    if (!discount || typeof discount !== 'object') return null;
    const d = discount as {
      source?: { coupon?: unknown };
      coupon?: unknown;
    };
    return d.source?.coupon ?? d.coupon ?? null;
  }

  function extractCouponRefFromPromotionCode(pc: Stripe.PromotionCode): unknown {
    const anyPc = pc as unknown as {
      promotion?: { coupon?: unknown };
      coupon?: unknown;
    };
    return anyPc.promotion?.coupon ?? anyPc.coupon ?? null;
  }

  function normalizeAmountToMonthlyMinor(
    minorAmount: number,
    interval: string | null | undefined,
    intervalCountRaw: number | null | undefined
  ): number {
    const count = typeof intervalCountRaw === 'number' && intervalCountRaw > 0 ? intervalCountRaw : 1;
    switch (interval) {
      case 'year':
        return minorAmount / (12 * count);
      case 'week':
        return (minorAmount * 52) / (12 * count);
      case 'day':
        return (minorAmount * 365) / (12 * count);
      case 'month':
      default:
        return minorAmount / count;
    }
  }

  async function computeSubscriptionMonthlyGbp(
    stripe: Stripe,
    s: Stripe.Subscription,
    couponCache: Map<string, Stripe.Coupon | null>
  ): Promise<{ monthlyGbp: number; currency: string; isGbp: boolean }> {
    const items = Array.isArray(s.items?.data) ? s.items.data : [];
    let grossMonthlyMinor = 0;
    let primaryInterval: string | null | undefined = 'month';
    let primaryIntervalCount = 1;
    let currency = 'gbp';
    let hasPricedItem = false;

    for (const item of items) {
      const price = item.price;
      const unitAmount = typeof price?.unit_amount === 'number' ? price.unit_amount : null;
      if (unitAmount === null) continue;
      hasPricedItem = true;
      const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
      const interval = price?.recurring?.interval;
      const intervalCount = price?.recurring?.interval_count ?? 1;
      if (price?.currency) {
        currency = String(price.currency).toLowerCase();
      }
      if (!primaryInterval || grossMonthlyMinor === 0) {
        primaryInterval = interval;
        primaryIntervalCount = intervalCount;
      }
      grossMonthlyMinor += normalizeAmountToMonthlyMinor(unitAmount * qty, interval, intervalCount);
    }

    if (!hasPricedItem || grossMonthlyMinor <= 0) {
      return { monthlyGbp: 0, currency, isGbp: currency === 'gbp' };
    }

    // Collect active discounts from both `discounts` array (Stripe v23+) and legacy `discount`
    const rawDiscounts: unknown[] = [];
    const anySub = s as unknown as {
      discounts?: unknown[];
      discount?: unknown;
    };
    if (Array.isArray(anySub.discounts) && anySub.discounts.length > 0) {
      rawDiscounts.push(...anySub.discounts);
    } else if (anySub.discount) {
      rawDiscounts.push(anySub.discount);
    }

    let netMonthlyMinor = grossMonthlyMinor;
    for (const rawDiscount of rawDiscounts) {
      if (!rawDiscount || typeof rawDiscount !== 'object') continue;
      const dObj = rawDiscount as { end?: number | null };
      if (typeof dObj.end === 'number' && dObj.end * 1000 <= Date.now()) {
        continue;
      }
      const couponRef = extractCouponRefFromDiscount(rawDiscount);
      const coupon = await resolveStripeCoupon(stripe, couponRef, couponCache);
      if (!coupon) continue;
      if (typeof coupon.percent_off === 'number' && coupon.percent_off > 0) {
        netMonthlyMinor = netMonthlyMinor * Math.max(0, 1 - coupon.percent_off / 100);
      } else if (typeof coupon.amount_off === 'number' && coupon.amount_off > 0) {
        const discountMonthlyMinor = normalizeAmountToMonthlyMinor(
          coupon.amount_off,
          primaryInterval,
          primaryIntervalCount
        );
        netMonthlyMinor = Math.max(0, netMonthlyMinor - discountMonthlyMinor);
      }
    }

    return {
      monthlyGbp: Number((Math.max(0, netMonthlyMinor) / 100).toFixed(2)),
      currency,
      isGbp: currency === 'gbp',
    };
  }

  async function fetchAllStripeSubscriptionsByStatus(
    stripe: Stripe,
    status: 'active' | 'trialing' | 'all'
  ): Promise<Stripe.Subscription[]> {
    const results: Stripe.Subscription[] = [];
    let startingAfter: string | undefined = undefined;
    for (let page = 0; page < 50; page++) {
      const resp = await stripe.subscriptions.list({
        status,
        limit: 100,
        starting_after: startingAfter,
        expand: ['data.customer', 'data.discounts'],
      });
      results.push(...resp.data);
      if (!resp.has_more || resp.data.length === 0) break;
      startingAfter = resp.data[resp.data.length - 1].id;
    }
    return results;
  }

  async function fetchAllStripePromotionCodes(
    stripe: Stripe,
    activeOnly: boolean
  ): Promise<{ codes: LivePromoSummary[]; livemode: boolean | null }> {
    const couponCache = new Map<string, Stripe.Coupon | null>();
    const items: LivePromoSummary[] = [];
    let startingAfter: string | undefined = undefined;
    let detectedLivemode: boolean | null = null;

    for (let page = 0; page < 20; page++) {
      const resp = await stripe.promotionCodes.list({
        ...(activeOnly ? { active: true } : {}),
        limit: 100,
        starting_after: startingAfter,
      });
      for (const pc of resp.data) {
        if (detectedLivemode === null && typeof pc.livemode === 'boolean') {
          detectedLivemode = pc.livemode;
        }
        const coupon = await resolveStripeCoupon(stripe, extractCouponRefFromPromotionCode(pc), couponCache);
        const nowMs = Date.now();
        const notExpired = !pc.expires_at || pc.expires_at * 1000 > nowMs;
        const underMax = !pc.max_redemptions || (pc.times_redeemed || 0) < pc.max_redemptions;
        const couponValid = coupon ? coupon.valid !== false : true;
        const isEffectivelyActive = Boolean(pc.active && notExpired && underMax && couponValid);

        if (activeOnly && !isEffectivelyActive) continue;

        items.push({
          code: pc.code,
          stripePromotionCodeId: pc.id,
          couponId: coupon?.id || null,
          percentOff: typeof coupon?.percent_off === 'number' ? coupon.percent_off : null,
          amountOffGbp: typeof coupon?.amount_off === 'number' ? Number((coupon.amount_off / 100).toFixed(2)) : null,
          currency: (coupon?.currency || 'gbp').toUpperCase(),
          duration: coupon?.duration || null,
          durationInMonths: coupon?.duration_in_months ?? null,
          timesRedeemed: pc.times_redeemed || 0,
          maxRedemptions: pc.max_redemptions ?? null,
          expiresAt: pc.expires_at ? new Date(pc.expires_at * 1000).toISOString() : null,
          active: isEffectivelyActive,
          livemode: pc.livemode,
        });
      }
      if (!resp.has_more || resp.data.length === 0) break;
      startingAfter = resp.data[resp.data.length - 1].id;
    }

    return { codes: items, livemode: detectedLivemode };
  }

  let publicActivePromoCache: { expiresAt: number; payload: LivePromoSummary | null } | null = null;

  // 1.9 GET /api/promo/active — live active promotion code from Stripe (no hard-coded START50)
  app.get('/api/promo/active', async (_req: Request, res: Response) => {
    const nowMs = Date.now();
    if (publicActivePromoCache && publicActivePromoCache.expiresAt > nowMs) {
      const cached = publicActivePromoCache.payload;
      if (!cached) {
        return res.status(200).json({ active: false, code: null, stripePromotionCodeId: null });
      }
      return res.status(200).json(cached);
    }

    const stripe = deps.getStripe();
    if (!stripe) {
      return res.status(200).json({ active: false, code: null, stripePromotionCodeId: null });
    }

    try {
      const { codes } = await fetchAllStripePromotionCodes(stripe, true);
      const preferredCode = serverMirror.activePromo?.code?.toUpperCase() || null;
      const picked =
        (preferredCode ? codes.find((c) => c.code.toUpperCase() === preferredCode) : null) ||
        codes[0] ||
        null;
      publicActivePromoCache = { expiresAt: nowMs + 30_000, payload: picked };
      if (!picked) {
        return res.status(200).json({ active: false, code: null, stripePromotionCodeId: null });
      }
      return res.status(200).json(picked);
    } catch {
      return res.status(200).json({ active: false, code: null, stripePromotionCodeId: null });
    }
  });

  // 1.10 & 1.3 POST /api/activity/session — records login or app_open with IP, city, country, UK time, device/OS/browser
  app.post('/api/activity/session', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const rawEvent = req.body?.eventType === 'login' ? 'login' : 'app_open';
    const locale = req.body?.locale === 'en' || req.body?.locale === 'ro' ? req.body.locale : 'pl';
    const ip = extractClientIp(req);
    const { city, country } = await resolveIpLocation(ip);
    const uaInfo = parseUserAgentSummary(req.headers['user-agent']);
    const now = new Date();
    const nowMs = now.getTime();
    const { ukDate, ukDateTime } = formatUkDateParts(now);

    const updatedUser = upsertMirrorUser({
      uid: caller.uid,
      email: caller.email,
      displayName: typeof req.body?.displayName === 'string' && req.body.displayName.trim() ? req.body.displayName.trim() : caller.displayName,
      locale,
      lastLoginAt: rawEvent === 'login' ? now.toISOString() : undefined,
      lastEntryAt: now.toISOString(),
      lastEntryCity: `${city}, ${country}`,
      lastEntryCountry: country,
      lastEntryDevice: uaInfo.summary,
      lastEntryIp: ip,
    });

    const accessItem: AccessLogItem = {
      id: `acc_${nowMs}_${crypto.randomBytes(4).toString('hex')}`,
      uid: caller.uid,
      email: caller.email,
      displayName: updatedUser.displayName,
      role: caller.isAdmin ? 'admin' : 'user',
      eventType: rawEvent,
      ip,
      city,
      country,
      device: uaInfo.device,
      os: uaInfo.os,
      browser: uaInfo.browser,
      ukDate,
      ukDateTime,
      timestamp: now.toISOString(),
      createdAtMs: nowMs,
      expiresAtMs: nowMs + NINETY_DAYS_MS,
    };

    serverMirror.accessLogs.unshift(accessItem);
    if (serverMirror.accessLogs.length > 5000) {
      serverMirror.accessLogs.length = 5000;
    }

    await logActivity(caller.uid, rawEvent, {
      email: caller.email,
      displayName: updatedUser.displayName,
      ip,
      city,
      country,
      device: uaInfo.device,
      os: uaInfo.os,
      browser: uaInfo.browser,
    });

    return res.status(200).json({
      ok: true,
      disabled: updatedUser.disabled,
      role: updatedUser.role,
      lastEntryAt: updatedUser.lastEntryAt,
      lastEntryCity: updatedUser.lastEntryCity,
      lastEntryDevice: updatedUser.lastEntryDevice,
    });
  });

  // 1.11b POST /api/activity/pulls — batched data pulls and client-initiated actions (max 500 per batch, UID strictly from verified token)
  app.post('/api/activity/pulls', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const rawEvents = Array.isArray(req.body?.events) ? req.body.events.slice(0, 500) : [];

    let processed = 0;
    for (const item of rawEvents) {
      if (!item || typeof item !== 'object') continue;
      const category: ActivityCategory = item.category === 'action' ? 'action' : 'data_pull';
      if (category === 'data_pull') {
        const resource = String(item.resource || item.type || '').trim();
        if (!VALID_DATA_PULL_RESOURCES.includes(resource as (typeof VALID_DATA_PULL_RESOURCES)[number])) {
          continue;
        }
        const kind: DataPullKind = ['initial_load', 'refresh', 'realtime_update'].includes(String(item.kind))
          ? (item.kind as DataPullKind)
          : 'initial_load';
        const count = typeof item.count === 'number' && item.count > 0 ? Math.min(Math.round(item.count), 500) : 1;
        await logActivity(caller.uid, 'data_pull', {
          category: 'data_pull',
          resource,
          kind,
          count,
          email: caller.email,
          displayName: caller.displayName,
        });
        processed++;
      } else {
        const actionType = String(item.type || '').trim();
        if (!VALID_ACTION_TYPES.includes(actionType as (typeof VALID_ACTION_TYPES)[number])) {
          continue;
        }
        const count = typeof item.count === 'number' && item.count > 0 ? Math.min(Math.round(item.count), 100) : 1;
        await logActivity(caller.uid, actionType, {
          category: 'action',
          count,
          email: caller.email,
          displayName: caller.displayName,
          ...(typeof item.meta === 'object' && item.meta ? item.meta : {}),
        });
        processed++;
      }
    }

    return res.status(200).json({ ok: true, processed });
  });

  // 1.12 GET /api/storage/usage & POST /api/storage/sync — 5 GB quota management
  app.get('/api/storage/usage', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const existing = serverMirror.usage[caller.uid] || {
      uid: caller.uid,
      bytesUsed: 0,
      filesCount: 0,
      lettersCount: 0,
      updatedAt: new Date().toISOString(),
    };
    const bytesUsed = Math.max(0, existing.bytesUsed || 0);
    const percentUsed = Number(((bytesUsed / FIVE_GB_BYTES) * 100).toFixed(2));
    return res.status(200).json({
      uid: caller.uid,
      bytesUsed,
      limitBytes: FIVE_GB_BYTES,
      percentUsed,
      filesCount: existing.filesCount || 0,
      lettersCount: existing.lettersCount || 0,
      warning80: bytesUsed >= FIVE_GB_BYTES * 0.8,
      blocked100: bytesUsed >= FIVE_GB_BYTES,
      updatedAt: existing.updatedAt,
    });
  });

  app.post('/api/storage/sync', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const docs = Array.isArray(req.body?.documents) ? req.body.documents : [];
    const letters = Array.isArray(req.body?.sentLetters) ? req.body.sentLetters : [];
    const eventAction = req.body?.eventAction as 'file_uploaded' | 'file_deleted' | 'letter_created' | undefined;
    const deltaBytes = typeof req.body?.deltaBytes === 'number' ? req.body.deltaBytes : undefined;

    const items: UserStorageRecord['items'] = [];
    let totalBytes = 0;

    for (const d of docs) {
      if (!d || typeof d !== 'object') continue;
      // Ignore sample documents if uploadSource === 'sample'
      if (d.uploadSource === 'sample') continue;
      const bytes = typeof d.bytes === 'number' && d.bytes > 0 ? d.bytes : parseSizeStringToBytes(d.fileSize, d.previewDataUrl);
      totalBytes += bytes;
      items.push({
        id: String(d.id || ''),
        name: String(d.name || 'Dokument'),
        kind: 'document',
        bytes,
        updatedAt: String(d.uploadDate || new Date().toISOString()),
      });
    }

    for (const l of letters) {
      if (!l || typeof l !== 'object') continue;
      const contentStr = typeof l.content === 'string' ? l.content : '';
      // Generated PDF + letter content footprint (base PDF wrapper ~18 KB + UTF-8 content)
      const bytes = typeof l.bytes === 'number' && l.bytes > 0 ? l.bytes : Math.max(18 * 1024, Buffer.byteLength(contentStr, 'utf-8') + 18 * 1024);
      totalBytes += bytes;
      items.push({
        id: String(l.id || ''),
        name: String(l.title || 'Pismo'),
        kind: 'letter',
        bytes,
        updatedAt: String(l.date || new Date().toISOString()),
      });
    }

    const nowIso = new Date().toISOString();
    const record: UserStorageRecord = {
      uid: caller.uid,
      bytesUsed: Math.max(0, totalBytes),
      filesCount: items.filter((i) => i.kind === 'document').length,
      lettersCount: items.filter((i) => i.kind === 'letter').length,
      updatedAt: nowIso,
      items,
    };

    serverMirror.usage[caller.uid] = record;
    scheduleSaveMirror();

    try {
      const db = deps.getAdminFirestore();
      await db.collection('usage').doc(caller.uid).set(
        {
          uid: caller.uid,
          bytesUsed: record.bytesUsed,
          filesCount: record.filesCount,
          lettersCount: record.lettersCount,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } catch {
      // Stored in serverMirror
    }

    if (eventAction && ['file_uploaded', 'file_deleted', 'letter_created'].includes(eventAction)) {
      await logActivity(caller.uid, eventAction, {
        bytes: deltaBytes ?? record.bytesUsed,
        totalBytesUsed: record.bytesUsed,
      });
    }

    const percentUsed = Number(((record.bytesUsed / FIVE_GB_BYTES) * 100).toFixed(2));
    return res.status(200).json({
      uid: caller.uid,
      bytesUsed: record.bytesUsed,
      limitBytes: FIVE_GB_BYTES,
      percentUsed,
      filesCount: record.filesCount,
      lettersCount: record.lettersCount,
      warning80: record.bytesUsed >= FIVE_GB_BYTES * 0.8,
      blocked100: record.bytesUsed >= FIVE_GB_BYTES,
      updatedAt: record.updatedAt,
    });
  });

  // 1.7 User Support Threads Routes
  app.get('/api/support-threads', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const kind: DataPullKind = req.query.kind === 'refresh' ? 'refresh' : 'initial_load';
    await logActivity(caller.uid, 'data_pull', { resource: 'support_threads', kind });

    const threads = Object.values(serverMirror.supportThreads)
      .filter((t) => t.uid === caller.uid)
      .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);

    return res.status(200).json({ threads });
  });

  app.post('/api/support-threads', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const subjectRaw = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 200) : '';
    const textRaw = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 2000) : '';

    if (!textRaw) {
      return res.status(400).json({ error: 'Treść wiadomości nie może być pusta.' });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nowMs = now.getTime();
    const threadId = `th_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const msgId = `msg_${nowMs}_${crypto.randomBytes(3).toString('hex')}`;

    const firstMsg: SupportThreadMessage = {
      id: msgId,
      author: 'user',
      authorName: caller.displayName,
      authorEmail: caller.email,
      text: textRaw,
      createdAt: nowIso,
      createdAtMs: nowMs,
      read: false,
    };

    const thread: SupportThreadItem = {
      id: threadId,
      uid: caller.uid,
      email: caller.email,
      displayName: caller.displayName,
      subject: subjectRaw || textRaw.slice(0, 70),
      status: 'open',
      createdAt: nowIso,
      lastMessageAt: nowIso,
      lastMessageAtMs: nowMs,
      lastMessagePreview: textRaw.slice(0, 160),
      unreadByUser: false,
      unreadByAdmin: true,
      messages: [firstMsg],
    };

    serverMirror.supportThreads[threadId] = thread;
    scheduleSaveMirror();

    try {
      const db = deps.getAdminFirestore();
      await db.collection('support_threads').doc(threadId).set({
        id: thread.id,
        uid: thread.uid,
        email: thread.email,
        displayName: thread.displayName,
        subject: thread.subject,
        status: thread.status,
        createdAt: thread.createdAt,
        lastMessageAt: thread.lastMessageAt,
        lastMessagePreview: thread.lastMessagePreview,
        unreadByUser: thread.unreadByUser,
        unreadByAdmin: thread.unreadByAdmin,
      });
    } catch {
      // Stored in serverMirror
    }

    await logActivity(caller.uid, 'support_message_sent', { threadId });

    return res.status(201).json({ thread });
  });

  app.post('/api/support-threads/:id/messages', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const threadId = String(req.params.id || '');
    const thread = serverMirror.supportThreads[threadId];
    if (!thread || thread.uid !== caller.uid) {
      return res.status(404).json({ error: 'Wątek nie został znaleziony.' });
    }
    const textRaw = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 2000) : '';
    if (!textRaw) {
      return res.status(400).json({ error: 'Treść wiadomości nie może być pusta.' });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nowMs = now.getTime();
    const msg: SupportThreadMessage = {
      id: `msg_${nowMs}_${crypto.randomBytes(3).toString('hex')}`,
      author: 'user',
      authorName: caller.displayName,
      authorEmail: caller.email,
      text: textRaw,
      createdAt: nowIso,
      createdAtMs: nowMs,
      read: false,
    };

    thread.messages.push(msg);
    thread.status = 'open';
    thread.lastMessageAt = nowIso;
    thread.lastMessageAtMs = nowMs;
    thread.lastMessagePreview = textRaw.slice(0, 160);
    thread.unreadByAdmin = true;
    scheduleSaveMirror();

    await logActivity(caller.uid, 'support_message_sent', { threadId });
    return res.status(200).json({ thread });
  });

  app.post('/api/support-threads/:id/read', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const threadId = String(req.params.id || '');
    const thread = serverMirror.supportThreads[threadId];
    if (!thread || thread.uid !== caller.uid) {
      return res.status(404).json({ error: 'Wątek nie został znaleziony.' });
    }
    thread.unreadByUser = false;
    for (const m of thread.messages) {
      if (m.author === 'admin') m.read = true;
    }
    scheduleSaveMirror();
    return res.status(200).json({ ok: true, thread });
  });

  // 1.8 User Announcements Routes
  app.get('/api/announcements', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const kind: DataPullKind = req.query.kind === 'refresh' ? 'refresh' : 'initial_load';
    await logActivity(caller.uid, 'data_pull', { resource: 'messages', kind });

    const subEval = evaluateAdminGrantOrSubscription(caller.uid, serverMirror.subscriptions[caller.uid]);
    const isPro = subEval.active;
    const nowMs = Date.now();

    const list = Object.values(serverMirror.announcements)
      .filter((a) => {
        if (a.expiresAt) {
          const expMs = new Date(a.expiresAt).getTime();
          if (Number.isFinite(expMs) && expMs <= nowMs) return false;
        }
        if (a.targetType === 'all') return true;
        if (a.targetType === 'pro') return isPro;
        if (a.targetType === 'free') return !isPro;
        if (a.targetType === 'selected') return Array.isArray(a.selectedUids) && a.selectedUids.includes(caller.uid);
        return true;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((a) => {
        const readKey = `${a.id}_${caller.uid}`;
        const readRec = serverMirror.announcementReads[readKey];
        return {
          ...a,
          read: Boolean(readRec),
          readAt: readRec?.readAt || null,
        };
      });

    return res.status(200).json({ announcements: list });
  });

  app.post('/api/announcements/:id/read', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const announcementId = String(req.params.id || '');
    if (!serverMirror.announcements[announcementId]) {
      return res.status(404).json({ error: 'Ogłoszenie nie istnieje.' });
    }
    const readKey = `${announcementId}_${caller.uid}`;
    if (!serverMirror.announcementReads[readKey]) {
      serverMirror.announcementReads[readKey] = {
        id: readKey,
        announcementId,
        uid: caller.uid,
        readAt: new Date().toISOString(),
      };
      scheduleSaveMirror();
    }
    return res.status(200).json({ ok: true });
  });

  // 2.4–2.6 User Popups Routes (Pending Popups, View, Permanent Dismiss, CTA Click)
  app.get('/api/popups/pending', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const user = serverMirror.users[caller.uid];
    if (!user) return res.status(200).json({ popups: [] });

    const nowMs = Date.now();
    const matching = Object.values(serverMirror.popups)
      .filter((p) => {
        if (p.status !== 'active') return false;
        if (p.expiresAt) {
          const expMs = new Date(p.expiresAt).getTime();
          if (Number.isFinite(expMs) && expMs <= nowMs) return false;
        }
        const viewKey = `${p.id}_${caller.uid}`;
        const viewState = serverMirror.popupViews[viewKey];
        if (viewState?.dismissed) return false;
        return doesUserMatchPopupTarget(user, p.targeting);
      })
      .sort((a, b) => new Date(b.publishedAt || b.createdAt).getTime() - new Date(a.publishedAt || a.createdAt).getTime());

    return res.status(200).json({ popups: matching });
  });

  app.post('/api/popups/:id/view', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const popupId = String(req.params.id || '');
    const popup = serverMirror.popups[popupId];
    if (!popup) return res.status(404).json({ error: 'Popup nie istnieje.' });

    const viewKey = `${popupId}_${caller.uid}`;
    if (!serverMirror.popupViews[viewKey]) {
      serverMirror.popupViews[viewKey] = {
        id: viewKey,
        popupId,
        uid: caller.uid,
        viewedAt: new Date().toISOString(),
        dismissed: false,
        dismissedAt: null,
        clickedCta: false,
        clickedAt: null,
      };
      popup.viewsCount = (popup.viewsCount || 0) + 1;
      scheduleSaveMirror();
      await logActivity(caller.uid, 'popup_viewed', { popupId });
    }
    return res.status(200).json({ ok: true });
  });

  app.post('/api/popups/:id/dismiss', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const popupId = String(req.params.id || '');
    const popup = serverMirror.popups[popupId];
    if (!popup) return res.status(404).json({ error: 'Popup nie istnieje.' });

    const nowIso = new Date().toISOString();
    const viewKey = `${popupId}_${caller.uid}`;
    const existing = serverMirror.popupViews[viewKey];
    if (!existing) {
      serverMirror.popupViews[viewKey] = {
        id: viewKey,
        popupId,
        uid: caller.uid,
        viewedAt: nowIso,
        dismissed: true,
        dismissedAt: nowIso,
        clickedCta: false,
        clickedAt: null,
      };
      popup.viewsCount = (popup.viewsCount || 0) + 1;
      popup.dismissedCount = (popup.dismissedCount || 0) + 1;
    } else if (!existing.dismissed) {
      existing.dismissed = true;
      existing.dismissedAt = nowIso;
      popup.dismissedCount = (popup.dismissedCount || 0) + 1;
    }
    scheduleSaveMirror();
    await logActivity(caller.uid, 'popup_dismissed', { popupId });
    return res.status(200).json({ ok: true });
  });

  app.post('/api/popups/:id/click', requireSignedIn, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const popupId = String(req.params.id || '');
    const popup = serverMirror.popups[popupId];
    if (!popup) return res.status(404).json({ error: 'Popup nie istnieje.' });

    const nowIso = new Date().toISOString();
    const viewKey = `${popupId}_${caller.uid}`;
    const existing = serverMirror.popupViews[viewKey];
    if (!existing) {
      serverMirror.popupViews[viewKey] = {
        id: viewKey,
        popupId,
        uid: caller.uid,
        viewedAt: nowIso,
        dismissed: true,
        dismissedAt: nowIso,
        clickedCta: true,
        clickedAt: nowIso,
      };
      popup.viewsCount = (popup.viewsCount || 0) + 1;
      popup.dismissedCount = (popup.dismissedCount || 0) + 1;
      popup.ctaClicksCount = (popup.ctaClicksCount || 0) + 1;
    } else {
      if (!existing.clickedCta) {
        existing.clickedCta = true;
        existing.clickedAt = nowIso;
        popup.ctaClicksCount = (popup.ctaClicksCount || 0) + 1;
      }
      if (!existing.dismissed) {
        existing.dismissed = true;
        existing.dismissedAt = nowIso;
        popup.dismissedCount = (popup.dismissedCount || 0) + 1;
      }
    }
    scheduleSaveMirror();
    return res.status(200).json({ ok: true });
  });

  // ===========================================================================
  // ADMIN PANEL ROUTES (/api/admin/* — Strictly protected by requireAdmin)
  // ===========================================================================

  // 1.2 GET /api/admin/dashboard — Pulpit (live queries only: Firebase Auth, Firestore, Stripe)
  app.get('/api/admin/dashboard', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const now = new Date();
    const { ukDate: todayUk } = formatUkDateParts(now);
    const sevenDaysAgoMs = now.getTime() - 7 * 24 * 3600 * 1000;
    const stripe = deps.getStripe();
    let stripeMode: StripeMode = stripe ? detectStripeModeFromKey() : 'unavailable';

    type AuthUserSummary = {
      uid: string;
      email: string;
      emailVerified: boolean;
      createdAtMs: number | null;
      lastSignInMs: number | null;
    };

    // Execute every live data source independently so one failure never blanks the panel
    const [
      authResult,
      firestoreUsersResult,
      activityCountsResult,
      activityEventsResult,
      stripeSubsResult,
      adminGrantSubsResult,
      stripePromosResult,
      supportThreadsResult,
      legacySupportResult,
      usageResult,
    ] = await Promise.allSettled([
      // 1. Firebase Auth Admin SDK — ALL pages via pageToken
      (async (): Promise<Map<string, AuthUserSummary>> => {
        const adminAuth = deps.getAdminAuth();
        const map = new Map<string, AuthUserSummary>();
        let pageToken: string | undefined = undefined;
        do {
          const listRes = await adminAuth.listUsers(1000, pageToken);
          for (const u of listRes.users) {
            const createdMs = u.metadata?.creationTime ? Date.parse(u.metadata.creationTime) : NaN;
            const lastSignInMs = u.metadata?.lastSignInTime ? Date.parse(u.metadata.lastSignInTime) : NaN;
            map.set(u.uid, {
              uid: u.uid,
              email: (u.email || '').trim().toLowerCase(),
              emailVerified: Boolean(u.emailVerified),
              createdAtMs: Number.isFinite(createdMs) ? createdMs : null,
              lastSignInMs: Number.isFinite(lastSignInMs) ? lastSignInMs : null,
            });
          }
          pageToken = listRes.pageToken;
        } while (pageToken);
        return map;
      })(),

      // 2. Firestore /users (enrichment only — never adds deleted Auth users)
      queryFirestoreCollectionLive('users', caller.idToken),

      // 3. Firestore activity_counts for today (Europe/London)
      queryFirestoreCollectionLive('activity_counts', caller.idToken, { field: 'date', value: todayUk }),

      // 4. Firestore activity_events for today (Europe/London)
      queryFirestoreCollectionLive('activity_events', caller.idToken, { field: 'ukDate', value: todayUk }),

      // 5. Stripe active + trialing subscriptions (paginated)
      (async () => {
        if (!stripe) {
          throw new Error('Stripe niedostępny');
        }
        const [activeSubs, trialingSubs] = await Promise.all([
          fetchAllStripeSubscriptionsByStatus(stripe, 'active'),
          fetchAllStripeSubscriptionsByStatus(stripe, 'trialing'),
        ]);
        const couponCache = new Map<string, Stripe.Coupon | null>();
        const pricedActive = await Promise.all(
          activeSubs.map(async (s) => ({
            sub: s,
            pricing: await computeSubscriptionMonthlyGbp(stripe, s, couponCache),
          }))
        );
        return { pricedActive, trialingSubs };
      })(),

      // 6. Firestore subscriptions (for admin_grant PRO)
      queryFirestoreCollectionLive('subscriptions', caller.idToken),

      // 7. Stripe active promotion codes
      (async () => {
        if (!stripe) {
          throw new Error('Stripe niedostępny');
        }
        return fetchAllStripePromotionCodes(stripe, true);
      })(),

      // 8. Firestore support_threads
      queryFirestoreCollectionLive('support_threads', caller.idToken),

      // 9. Firestore legacy support_messages
      queryFirestoreCollectionLive('support_messages', caller.idToken),

      // 10. Firestore usage
      queryFirestoreCollectionLive('usage', caller.idToken),
    ]);

    // -------------------------------------------------------------------------
    // Tile 1: Users (Firebase Auth Admin SDK + optional Firestore /users enrich)
    // -------------------------------------------------------------------------
    const authUsersMap = authResult.status === 'fulfilled' ? authResult.value : null;
    const verifiedEmailToUid = new Map<string, string>();
    const firestoreUsersByUid = new Map<string, Record<string, unknown>>();
    if (firestoreUsersResult.status === 'fulfilled') {
      for (const doc of firestoreUsersResult.value) {
        const uid = String(doc.uid || doc.id || '');
        if (uid) firestoreUsersByUid.set(uid, doc);
      }
    }

    let usersTile: DashboardTileStatus<{
      totalUsers: number;
      newToday: number;
      newThisWeek: number;
    }>;

    if (authUsersMap) {
      let newToday = 0;
      let newThisWeek = 0;
      for (const u of authUsersMap.values()) {
        if (u.emailVerified && u.email) {
          verifiedEmailToUid.set(u.email, u.uid);
        }
        if (u.createdAtMs !== null) {
          if (formatUkDateParts(new Date(u.createdAtMs)).ukDate === todayUk) {
            newToday++;
          }
          if (u.createdAtMs >= sevenDaysAgoMs) {
            newThisWeek++;
          }
        }
      }
      usersTile = {
        value: {
          totalUsers: authUsersMap.size,
          newToday,
          newThisWeek,
        },
        source: 'Firebase Auth Admin SDK',
        ok: true,
        error: null,
      };
    } else {
      usersTile = {
        value: null,
        source: 'Firebase Auth Admin SDK',
        ok: false,
        error: sanitizeLiveError('Firebase Auth', authResult.reason),
      };
    }

    // -------------------------------------------------------------------------
    // Tile 2 & Tile 5: Activity today, Actions today & Data pulls today
    // -------------------------------------------------------------------------
    let activityTile: DashboardTileStatus<{
      activeToday: number;
      totalActionsToday: number;
    }>;
    let pullsTile: DashboardTileStatus<{
      totalPullsToday: number;
    }>;

    if (activityCountsResult.status === 'fulfilled' || activityEventsResult.status === 'fulfilled') {
      const activeUidsToday = new Set<string>();
      const countedUidsFromDaily = new Set<string>();
      let totalActionsToday = 0;
      let totalPullsToday = 0;

      if (activityCountsResult.status === 'fulfilled') {
        for (const doc of activityCountsResult.value) {
          const uid = String(doc.uid || '');
          const actionsMap =
            doc.actions && typeof doc.actions === 'object' ? (doc.actions as Record<string, unknown>) : {};
          const pullsMap =
            doc.pulls && typeof doc.pulls === 'object'
              ? (doc.pulls as Record<string, { total?: unknown }>)
              : {};

          let docActions = 0;
          for (const val of Object.values(actionsMap)) {
            const n = Number(val);
            if (Number.isFinite(n) && n > 0) docActions += n;
          }
          let docPulls = 0;
          for (const pVal of Object.values(pullsMap)) {
            const n = Number(pVal?.total);
            if (Number.isFinite(n) && n > 0) docPulls += n;
          }

          totalActionsToday += docActions;
          totalPullsToday += docPulls;
          if (uid) {
            countedUidsFromDaily.add(uid);
            if (docActions > 0 || docPulls > 0) {
              activeUidsToday.add(uid);
            }
          }
        }
      }

      if (activityEventsResult.status === 'fulfilled') {
        for (const ev of activityEventsResult.value) {
          const uid = String(ev.uid || '');
          if (uid) activeUidsToday.add(uid);
          // Avoid double-counting UIDs already aggregated in activity_counts for today
          if (uid && countedUidsFromDaily.has(uid)) continue;
          const cnt = typeof ev.count === 'number' && ev.count > 0 ? ev.count : 1;
          if (ev.category === 'data_pull') {
            totalPullsToday += cnt;
          } else {
            totalActionsToday += cnt;
          }
        }
      }

      // Include Auth users whose Firestore /users.lastEntryAt is today UK
      if (authUsersMap && firestoreUsersResult.status === 'fulfilled') {
        for (const uid of authUsersMap.keys()) {
          const uDoc = firestoreUsersByUid.get(uid);
          const lastEntryAt = typeof uDoc?.lastEntryAt === 'string' ? uDoc.lastEntryAt : null;
          if (lastEntryAt) {
            const parsedMs = Date.parse(lastEntryAt);
            if (Number.isFinite(parsedMs) && formatUkDateParts(new Date(parsedMs)).ukDate === todayUk) {
              activeUidsToday.add(uid);
            }
          }
        }
      }

      activityTile = {
        value: {
          activeToday: activeUidsToday.size,
          totalActionsToday,
        },
        source: 'Firestore (activity_events, activity_counts)',
        ok: true,
        error: null,
      };
      pullsTile = {
        value: {
          totalPullsToday,
        },
        source: 'Firestore (activity_events, activity_counts)',
        ok: true,
        error: null,
      };
    } else {
      const errMsg = sanitizeLiveError('Firestore', activityCountsResult.reason || activityEventsResult.reason);
      activityTile = {
        value: null,
        source: 'Firestore (activity_events, activity_counts)',
        ok: false,
        error: errMsg,
      };
      pullsTile = {
        value: null,
        source: 'Firestore (activity_events, activity_counts)',
        ok: false,
        error: errMsg,
      };
    }

    // -------------------------------------------------------------------------
    // Tile 3 & Tile 4: Active PRO (Stripe + admin_grant) & MRR (Stripe)
    // -------------------------------------------------------------------------
    let stripeActiveCount: number | null = null;
    let stripeTrialingCount = 0;
    let stripeCancelAtPeriodEndCount = 0;
    let stripeMatchedCount = 0;
    let stripeUnmatchedCount = 0;
    let stripeMrrGbp: number | null = null;
    let stripeSubsError: string | null = null;

    if (stripeSubsResult.status === 'fulfilled') {
      const { pricedActive, trialingSubs } = stripeSubsResult.value;
      const sampleSub = pricedActive[0]?.sub || trialingSubs[0];
      if (sampleSub && typeof sampleSub.livemode === 'boolean') {
        stripeMode = sampleSub.livemode ? 'live' : 'test';
      }

      let totalMrr = 0;
      let cancelAtEnd = 0;
      let matched = 0;
      let unmatched = 0;

      for (const { sub, pricing } of pricedActive) {
        const customerObj =
          typeof sub.customer === 'object' && sub.customer && !('deleted' in sub.customer)
            ? sub.customer
            : null;
        const candidateUid =
          sub.metadata?.firebaseUid ||
          sub.metadata?.uid ||
          customerObj?.metadata?.firebaseUid ||
          customerObj?.metadata?.uid ||
          (customerObj?.email
            ? verifiedEmailToUid.get(customerObj.email.trim().toLowerCase()) || null
            : null);

        if (candidateUid && (!authUsersMap || authUsersMap.has(candidateUid))) {
          matched++;
        } else {
          unmatched++;
        }

        if (sub.cancel_at_period_end) {
          cancelAtEnd++;
        }
        if (pricing.isGbp) {
          totalMrr += pricing.monthlyGbp;
        }
      }

      stripeActiveCount = pricedActive.length;
      stripeTrialingCount = trialingSubs.length;
      stripeCancelAtPeriodEndCount = cancelAtEnd;
      stripeMatchedCount = matched;
      stripeUnmatchedCount = unmatched;
      stripeMrrGbp = Number(totalMrr.toFixed(2));
    } else {
      stripeSubsError = !stripe
        ? 'Stripe niedostępny'
        : sanitizeLiveError('Stripe', stripeSubsResult.reason);
    }

    let adminGrantActiveCount: number | null = null;
    let adminGrantError: string | null = null;
    if (adminGrantSubsResult.status === 'fulfilled') {
      const nowMs = now.getTime();
      let count = 0;
      for (const doc of adminGrantSubsResult.value) {
        if (doc.source !== 'admin_grant') continue;
        const status = String(doc.status || '');
        if (status !== 'active' && status !== 'trialing') continue;
        const paidUntil = typeof doc.paidUntil === 'string' && doc.paidUntil.trim() ? doc.paidUntil : null;
        if (paidUntil) {
          const untilMs = Date.parse(paidUntil);
          if (Number.isFinite(untilMs) && untilMs <= nowMs) continue;
        }
        count++;
      }
      adminGrantActiveCount = count;
    } else {
      adminGrantError = sanitizeLiveError('Firestore (subscriptions)', adminGrantSubsResult.reason);
    }

    const proErrors = [stripeSubsError, adminGrantError].filter((e): e is string => Boolean(e));
    const proTile: DashboardTileStatus<{
      total: number;
      stripe: number;
      adminGrant: number;
      trialing: number;
      cancelAtPeriodEnd: number;
      matchedCount: number;
      unmatchedCount: number;
    }> =
      stripeActiveCount !== null && adminGrantActiveCount !== null
        ? {
            value: {
              total: stripeActiveCount + adminGrantActiveCount,
              stripe: stripeActiveCount,
              adminGrant: adminGrantActiveCount,
              trialing: stripeTrialingCount,
              cancelAtPeriodEnd: stripeCancelAtPeriodEndCount,
              matchedCount: stripeMatchedCount,
              unmatchedCount: stripeUnmatchedCount,
            },
            source: 'Stripe Subscriptions + Firestore (subscriptions)',
            ok: true,
            error: null,
          }
        : {
            value: null,
            source: 'Stripe Subscriptions + Firestore (subscriptions)',
            ok: false,
            error: proErrors.join(' · ') || 'Brak danych PRO',
          };

    const mrrTile: DashboardTileStatus<{
      mrrGbp: number;
      currency: 'GBP';
      activePaidCount: number;
      trialingExcludedCount: number;
      cancelAtPeriodEndCount: number;
    }> =
      stripeMrrGbp !== null && stripeActiveCount !== null
        ? {
            value: {
              mrrGbp: stripeMrrGbp,
              currency: 'GBP',
              activePaidCount: stripeActiveCount,
              trialingExcludedCount: stripeTrialingCount,
              cancelAtPeriodEndCount: stripeCancelAtPeriodEndCount,
            },
            source: 'Stripe Subscriptions',
            ok: true,
            error: null,
          }
        : {
            value: null,
            source: 'Stripe Subscriptions',
            ok: false,
            error: stripeSubsError || 'Stripe niedostępny',
          };

    // -------------------------------------------------------------------------
    // Tile 4b: Active Promo Code (Stripe Promotion Codes — active only)
    // -------------------------------------------------------------------------
    let activePromoTile: DashboardTileStatus<LivePromoSummary | null>;
    if (stripePromosResult.status === 'fulfilled') {
      const { codes, livemode } = stripePromosResult.value;
      if (livemode !== null) {
        stripeMode = livemode ? 'live' : 'test';
      }
      const preferredCode = serverMirror.activePromo?.code?.toUpperCase() || null;
      const activePromoObj =
        (preferredCode ? codes.find((c) => c.code.toUpperCase() === preferredCode) : null) ||
        codes[0] ||
        null;

      activePromoTile = {
        value: activePromoObj,
        source: 'Stripe Promotion Codes',
        ok: true,
        error: null,
      };
    } else {
      activePromoTile = {
        value: null,
        source: 'Stripe Promotion Codes',
        ok: false,
        error: !stripe ? 'Stripe niedostępny' : sanitizeLiveError('Stripe', stripePromosResult.reason),
      };
    }

    // -------------------------------------------------------------------------
    // Tile 6: Open Support Threads & Unread (Firestore support_threads + legacy)
    // -------------------------------------------------------------------------
    let supportTile: DashboardTileStatus<{
      openSupportThreads: number;
      unreadSupportThreads: number;
    }>;

    if (supportThreadsResult.status === 'fulfilled' || legacySupportResult.status === 'fulfilled') {
      let openCount = 0;
      let unreadCount = 0;
      const seenLegacyIds = new Set<string>();

      if (supportThreadsResult.status === 'fulfilled') {
        for (const doc of supportThreadsResult.value) {
          const id = String(doc.id || '');
          if (id.startsWith('thread_legacy_')) {
            seenLegacyIds.add(id.slice('thread_legacy_'.length));
          }
          if (doc.status === 'open') {
            openCount++;
          }
          if (doc.unreadByAdmin === true) {
            unreadCount++;
          }
        }
      }

      if (legacySupportResult.status === 'fulfilled') {
        for (const m of legacySupportResult.value) {
          const id = String(m.id || '');
          if (id && seenLegacyIds.has(id)) continue;
          const statusRaw = String(m.status || '');
          const isClosed = statusRaw === 'answered' || statusRaw === 'closed' || statusRaw === 'resolved';
          if (!isClosed) {
            openCount++;
          }
          if (statusRaw === 'new') {
            unreadCount++;
          }
        }
      }

      supportTile = {
        value: {
          openSupportThreads: openCount,
          unreadSupportThreads: unreadCount,
        },
        source: 'Firestore (support_threads, support_messages)',
        ok: true,
        error: null,
      };
    } else {
      supportTile = {
        value: null,
        source: 'Firestore (support_threads, support_messages)',
        ok: false,
        error: sanitizeLiveError('Firestore', supportThreadsResult.reason || legacySupportResult.reason),
      };
    }

    // -------------------------------------------------------------------------
    // Tile 7: Total File Storage (Firestore usage)
    // -------------------------------------------------------------------------
    let storageTile: DashboardTileStatus<{
      totalBytesUsed: number;
      limitBytesPerUser: number;
    }>;

    if (usageResult.status === 'fulfilled') {
      let totalBytesUsed = 0;
      for (const doc of usageResult.value) {
        const bytes = Number(doc.bytesUsed);
        if (Number.isFinite(bytes) && bytes > 0) {
          totalBytesUsed += bytes;
        }
      }
      storageTile = {
        value: {
          totalBytesUsed,
          limitBytesPerUser: FIVE_GB_BYTES,
        },
        source: 'Firestore (usage)',
        ok: true,
        error: null,
      };
    } else {
      storageTile = {
        value: null,
        source: 'Firestore (usage)',
        ok: false,
        error: sanitizeLiveError('Firestore', usageResult.reason),
      };
    }

    return res.status(200).json({
      stripeMode,
      tiles: {
        users: usersTile,
        activity: activityTile,
        pro: proTile,
        mrr: mrrTile,
        activePromo: activePromoTile,
        pulls: pullsTile,
        support: supportTile,
        storage: storageTile,
      },
      // Top-level live fields (null when source unavailable — never default/demo values)
      totalUsers: usersTile.ok && usersTile.value ? usersTile.value.totalUsers : null,
      newToday: usersTile.ok && usersTile.value ? usersTile.value.newToday : null,
      newThisWeek: usersTile.ok && usersTile.value ? usersTile.value.newThisWeek : null,
      activeToday: activityTile.ok && activityTile.value ? activityTile.value.activeToday : null,
      totalActionsToday: activityTile.ok && activityTile.value ? activityTile.value.totalActionsToday : null,
      proTotalCount: proTile.ok && proTile.value ? proTile.value.total : null,
      proStripeCount: stripeActiveCount,
      proAdminGrantCount: adminGrantActiveCount,
      proTrialingCount: stripeSubsResult.status === 'fulfilled' ? stripeTrialingCount : null,
      proCancelAtPeriodEndCount: stripeSubsResult.status === 'fulfilled' ? stripeCancelAtPeriodEndCount : null,
      mrrGbp: mrrTile.ok && mrrTile.value ? mrrTile.value.mrrGbp : null,
      openSupportThreads: supportTile.ok && supportTile.value ? supportTile.value.openSupportThreads : null,
      unreadSupportThreads: supportTile.ok && supportTile.value ? supportTile.value.unreadSupportThreads : null,
      totalBytesUsed: storageTile.ok && storageTile.value ? storageTile.value.totalBytesUsed : null,
      totalLimitBytesPerUser: FIVE_GB_BYTES,
      totalPullsToday: pullsTile.ok && pullsTile.value ? pullsTile.value.totalPullsToday : null,
      activePromo: activePromoTile.ok ? activePromoTile.value : null,
      updatedAt: now.toISOString(),
    });
  });

  // 1.3 GET /api/admin/users — List users with search, filters, sorting, pagination
  app.get('/api/admin/users', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const allUsers = await syncAllUsersFromAuthAndFirestore(caller.idToken);

    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt';
    const sortDir = req.query.sortDir === 'asc' ? 1 : -1;
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(200, Math.max(10, Number.parseInt(String(req.query.pageSize || '25'), 10) || 25));

    const enriched = allUsers.map((u) => {
      const subEval = evaluateAdminGrantOrSubscription(u.uid, serverMirror.subscriptions[u.uid]);
      const usageRec = serverMirror.usage[u.uid];
      return {
        ...u,
        proActive: subEval.active,
        proStatus: subEval.status,
        proSource: subEval.source,
        proPaidUntil: subEval.paidUntil,
        proGrantedBy: subEval.grantedBy,
        proGrantReason: subEval.grantReason,
        bytesUsed: usageRec?.bytesUsed || 0,
        filesCount: usageRec?.filesCount || 0,
        lettersCount: usageRec?.lettersCount || 0,
      };
    });

    const filtered = enriched.filter((u) => {
      if (search) {
        const matchEmail = u.email.toLowerCase().includes(search);
        const matchName = u.displayName.toLowerCase().includes(search);
        const matchUid = u.uid.toLowerCase().includes(search);
        if (!matchEmail && !matchName && !matchUid) return false;
      }
      if (filter === 'pro') return u.proActive;
      if (filter === 'free') return !u.proActive;
      if (filter === 'disabled') return u.disabled;
      if (filter === 'admins') return u.role === 'admin';
      if (filter === 'unverified') return !u.emailVerified;
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'email') return a.email.localeCompare(b.email) * sortDir;
      if (sortBy === 'displayName') return a.displayName.localeCompare(b.displayName) * sortDir;
      if (sortBy === 'bytesUsed') return (a.bytesUsed - b.bytesUsed) * sortDir;
      if (sortBy === 'lastEntryAt') {
        const aMs = a.lastEntryAt ? new Date(a.lastEntryAt).getTime() : new Date(a.lastLoginAt).getTime();
        const bMs = b.lastEntryAt ? new Date(b.lastEntryAt).getTime() : new Date(b.lastLoginAt).getTime();
        return (aMs - bMs) * sortDir;
      }
      const aMs = new Date(a.createdAt).getTime() || 0;
      const bMs = new Date(b.createdAt).getTime() || 0;
      return (aMs - bMs) * sortDir;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const items = filtered.slice((page - 1) * pageSize, page * pageSize);

    return res.status(200).json({
      users: items,
      total,
      page,
      pageSize,
      totalPages,
    });
  });

  // 1.3 GET /api/admin/users/:uid — Detailed user card (history, data pulls by resource, support threads)
  app.get('/api/admin/users/:uid', requireAdmin, async (req: Request, res: Response) => {
    const uid = String(req.params.uid || '');
    const user = serverMirror.users[uid];
    if (!user) {
      return res.status(404).json({ error: 'Użytkownik nie został znaleziony.' });
    }

    const subEval = evaluateAdminGrantOrSubscription(uid, serverMirror.subscriptions[uid]);
    const usage = serverMirror.usage[uid] || {
      uid,
      bytesUsed: 0,
      filesCount: 0,
      lettersCount: 0,
      updatedAt: new Date().toISOString(),
      items: [],
    };

    const recentEvents = serverMirror.activityEvents.filter((e) => e.uid === uid).slice(0, 100);
    const accessLogs = serverMirror.accessLogs.filter((l) => l.uid === uid).slice(0, 50);
    const supportThreads = Object.values(serverMirror.supportThreads)
      .filter((t) => t.uid === uid)
      .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);

    // Aggregate actions and data pulls by resource for this user
    const actionTotals: Record<string, number> = {};
    const pullTotals: Record<string, { initial_load: number; refresh: number; realtime_update: number; total: number }> = {};

    for (const c of Object.values(serverMirror.activityCounts)) {
      if (c.uid !== uid) continue;
      for (const [act, cnt] of Object.entries(c.actions)) {
        actionTotals[act] = (actionTotals[act] || 0) + cnt;
      }
      for (const [resName, pObj] of Object.entries(c.pulls)) {
        if (!pullTotals[resName]) {
          pullTotals[resName] = { initial_load: 0, refresh: 0, realtime_update: 0, total: 0 };
        }
        pullTotals[resName].initial_load += pObj.initial_load || 0;
        pullTotals[resName].refresh += pObj.refresh || 0;
        pullTotals[resName].realtime_update += pObj.realtime_update || 0;
        pullTotals[resName].total += pObj.total || 0;
      }
    }

    return res.status(200).json({
      user: {
        ...user,
        proActive: subEval.active,
        proStatus: subEval.status,
        proSource: subEval.source,
        proPaidUntil: subEval.paidUntil,
        proGrantedBy: subEval.grantedBy,
        proGrantReason: subEval.grantReason,
      },
      subscription: serverMirror.subscriptions[uid] || null,
      usage,
      actionTotals,
      pullTotals,
      recentEvents,
      accessLogs,
      supportThreads,
    });
  });

  // 1.4 POST /api/admin/users — Create user account by admin + optional immediate free PRO
  app.post('/api/admin/users', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    await syncAllUsersFromAuthAndFirestore(caller.idToken);

    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const displayNameRaw = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 120) : '';
    const localeRaw: 'pl' | 'en' | 'ro' =
      req.body?.locale === 'en' || req.body?.locale === 'ro' ? req.body.locale : 'pl';
    const roleRaw: 'user' | 'admin' = req.body?.role === 'admin' ? 'admin' : 'user';
    const grantPro = Boolean(req.body?.grantPro);
    const proPaidUntilRaw = req.body?.proPaidUntil; // ISO date string or null / 'lifetime'
    const proReasonRaw = typeof req.body?.proReason === 'string' ? req.body.proReason.trim().slice(0, 500) : 'Konto utworzone przez admina z darmowym PRO';

    if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      return res.status(400).json({ error: 'Podaj poprawny adres e-mail.' });
    }

    // Check if email already exists
    const existingByEmail = Object.values(serverMirror.users).find(
      (u) => u.email.toLowerCase() === emailRaw
    );
    if (existingByEmail) {
      return res.status(409).json({ error: `Użytkownik z adresem ${emailRaw} już istnieje.` });
    }

    const tempPassword = `AskElon!${crypto.randomBytes(8).toString('hex')}9A`;
    let createdUid = '';
    let passwordSetupLink: string | null = null;
    let resetEmailSent = false;

    // 1. Try Firebase Admin Auth createUser
    try {
      const adminAuth = deps.getAdminAuth();
      const created = await adminAuth.createUser({
        email: emailRaw,
        displayName: displayNameRaw || emailRaw.split('@')[0],
        password: tempPassword,
        emailVerified: true,
      });
      createdUid = created.uid;
      if (roleRaw === 'admin') {
        await adminAuth.setCustomUserClaims(createdUid, { admin: true });
      }
      try {
        passwordSetupLink = await adminAuth.generatePasswordResetLink(emailRaw);
      } catch {
        // Fallback to Identity Toolkit OOB below
      }
    } catch {
      // 2. Fallback to Firebase Identity Toolkit REST API signUp when preview lacks roles/firebaseauth.admin
      if (deps.firebaseWebApiKey) {
        const signUpResp = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(deps.firebaseWebApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: emailRaw,
              password: tempPassword,
              displayName: displayNameRaw || emailRaw.split('@')[0],
              returnSecureToken: true,
            }),
          }
        );
        const signUpData = (await signUpResp.json()) as {
          localId?: string;
          idToken?: string;
          error?: { message?: string };
        };
        if (!signUpResp.ok || !signUpData.localId) {
          const msg = signUpData.error?.message || 'Nie udało się utworzyć konta w Firebase Auth.';
          if (msg.includes('EMAIL_EXISTS')) {
            return res.status(409).json({ error: `Konto z adresem ${emailRaw} już istnieje w Firebase Auth.` });
          }
          return res.status(400).json({ error: `Błąd tworzenia konta: ${msg}` });
        }
        createdUid = signUpData.localId;

        // Also update displayName in Identity Toolkit
        if (signUpData.idToken && displayNameRaw) {
          await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(deps.firebaseWebApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                idToken: signUpData.idToken,
                displayName: displayNameRaw,
              }),
            }
          ).catch(() => null);
        }
      } else {
        createdUid = `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      }
    }

    // Trigger Firebase password reset email via Identity Toolkit if direct link wasn't generated
    if (!passwordSetupLink && deps.firebaseWebApiKey) {
      try {
        const oobResp = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(deps.firebaseWebApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requestType: 'PASSWORD_RESET',
              email: emailRaw,
            }),
          }
        );
        if (oobResp.ok) {
          resetEmailSent = true;
        }
      } catch {
        // ignore
      }
    }

    const nowIso = new Date().toISOString();
    const newUser = upsertMirrorUser({
      uid: createdUid,
      email: emailRaw,
      displayName: displayNameRaw || emailRaw.split('@')[0],
      locale: localeRaw,
      role: roleRaw,
      provider: 'password',
      emailVerified: true,
      disabled: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso,
    });

    if (roleRaw === 'admin') {
      serverMirror.admins[createdUid] = {
        uid: createdUid,
        email: emailRaw,
        grantedBy: caller.email,
        grantedAt: nowIso,
      };
    }

    try {
      const db = deps.getAdminFirestore();
      await db.collection('users').doc(createdUid).set({
        uid: createdUid,
        email: newUser.email,
        displayName: newUser.displayName,
        locale: newUser.locale,
        role: newUser.role,
        provider: 'password',
        disabled: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        lastLoginAt: FieldValue.serverTimestamp(),
      });
      if (roleRaw === 'admin') {
        await db.collection('admins').doc(createdUid).set(serverMirror.admins[createdUid]);
      }
    } catch {
      // Stored in serverMirror
    }

    // Optional immediate free PRO grant
    if (grantPro) {
      const paidUntil =
        !proPaidUntilRaw || proPaidUntilRaw === 'lifetime'
          ? null
          : new Date(String(proPaidUntilRaw)).toISOString();
      const subInfo: AdminSubscriptionInfo = {
        uid: createdUid,
        status: 'active',
        source: 'admin_grant',
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        paidUntil,
        cancelAtPeriodEnd: false,
        grantedBy: caller.email,
        grantedAt: nowIso,
        grantReason: proReasonRaw,
        promoCode: null,
        amountGbp: 0,
        updatedAt: nowIso,
      };
      serverMirror.subscriptions[createdUid] = subInfo;
      try {
        const db = deps.getAdminFirestore();
        await db.collection('subscriptions').doc(createdUid).set(subInfo, { merge: true });
      } catch {
        // Stored in serverMirror
      }
    }

    scheduleSaveMirror(true);

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'user_created',
      targetUid: createdUid,
      targetLabel: emailRaw,
      details: { role: roleRaw, locale: localeRaw, grantPro },
    });

    return res.status(201).json({
      user: newUser,
      passwordSetupLink,
      resetEmailSent,
      tempPassword: passwordSetupLink ? null : tempPassword,
    });
  });

  // 1.3 PATCH /api/admin/users/:uid — Unified user update (role, disabled in Firebase Auth, PRO grant/revoke, displayName)
  app.patch('/api/admin/users/:uid', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser) {
      return res.status(404).json({ error: 'Użytkownik nie istnieje.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const nowIso = new Date().toISOString();
    const auditActions: string[] = [];
    const auditDetails: Record<string, unknown> = {};

    // 1. Role update
    if (body.role !== undefined) {
      const newRole: 'user' | 'admin' = body.role === 'admin' ? 'admin' : 'user';
      if (targetUid === caller.uid && newRole !== 'admin') {
        return res.status(400).json({ error: 'Nie możesz odebrać uprawnień administratora samemu sobie.' });
      }
      if (targetUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && newRole !== 'admin') {
        return res.status(400).json({ error: 'Nie można odebrać uprawnień głównemu administratorowi.' });
      }
      targetUser.role = newRole;
      if (newRole === 'admin') {
        serverMirror.admins[targetUid] = {
          uid: targetUid,
          email: targetUser.email,
          grantedBy: caller.email,
          grantedAt: nowIso,
        };
      } else {
        delete serverMirror.admins[targetUid];
      }
      try {
        const adminAuth = deps.getAdminAuth();
        await adminAuth.setCustomUserClaims(targetUid, { admin: newRole === 'admin' });
      } catch {
        // Handled via serverMirror.admins in preview
      }
      try {
        const db = deps.getAdminFirestore();
        await db.collection('users').doc(targetUid).set({ role: newRole, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        if (newRole === 'admin') {
          await db.collection('admins').doc(targetUid).set(serverMirror.admins[targetUid]);
        } else {
          await db.collection('admins').doc(targetUid).delete();
        }
      } catch {
        // Handled via serverMirror
      }
      auditActions.push(newRole === 'admin' ? 'role_granted_admin' : 'role_revoked_admin');
      auditDetails.role = newRole;
    }

    // 2. Disable / Enable in Firebase Auth
    if (typeof body.disabled === 'boolean') {
      if (body.disabled && (targetUid === caller.uid || targetUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL)) {
        return res.status(400).json({ error: 'Nie możesz zablokować własnego konta administratora.' });
      }
      targetUser.disabled = body.disabled;
      try {
        const adminAuth = deps.getAdminAuth();
        await adminAuth.updateUser(targetUid, { disabled: body.disabled });
        if (body.disabled) {
          await adminAuth.revokeRefreshTokens(targetUid);
        }
      } catch {
        // Enforced by serverMirror.users[uid].disabled
      }
      try {
        const db = deps.getAdminFirestore();
        await db.collection('users').doc(targetUid).set({ disabled: body.disabled, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      } catch {
        // Handled via serverMirror
      }
      auditActions.push(body.disabled ? 'user_disabled' : 'user_enabled');
      auditDetails.disabled = body.disabled;
    }

    // 3. DisplayName update
    if (typeof body.displayName === 'string' && body.displayName.trim()) {
      const cleanName = body.displayName.trim().slice(0, 120);
      targetUser.displayName = cleanName;
      try {
        const adminAuth = deps.getAdminAuth();
        await adminAuth.updateUser(targetUid, { displayName: cleanName });
      } catch {
        // Handled via serverMirror
      }
      try {
        const db = deps.getAdminFirestore();
        await db.collection('users').doc(targetUid).set({ displayName: cleanName, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      } catch {
        // Handled via serverMirror
      }
      auditActions.push('user_display_name_updated');
      auditDetails.displayName = cleanName;
    }

    // 4. PRO grant / revoke
    if (body.proAction === 'grant') {
      const reason = typeof body.grantReason === 'string' && body.grantReason.trim()
        ? body.grantReason.trim().slice(0, 500)
        : 'Przyznane przez administratora';
      let paidUntil: string | null = null;
      if (typeof body.paidUntil === 'string' && body.paidUntil.trim()) {
        const parsed = new Date(body.paidUntil.trim());
        if (!Number.isNaN(parsed.getTime())) paidUntil = parsed.toISOString();
      } else if (typeof body.days === 'number' && body.days > 0) {
        paidUntil = new Date(Date.now() + body.days * 24 * 3600 * 1000).toISOString();
      }
      const existingSub = serverMirror.subscriptions[targetUid];
      const subRec: AdminSubscriptionInfo = {
        uid: targetUid,
        status: 'active',
        source: 'admin_grant',
        stripeCustomerId: existingSub?.stripeCustomerId || null,
        stripeSubscriptionId: existingSub?.stripeSubscriptionId || null,
        paidUntil,
        cancelAtPeriodEnd: false,
        grantedBy: caller.email,
        grantedAt: nowIso,
        grantReason: reason,
        promoCode: null,
        amountGbp: 0,
        updatedAt: nowIso,
      };
      serverMirror.subscriptions[targetUid] = subRec;
      try {
        const db = deps.getAdminFirestore();
        await db.collection('subscriptions').doc(targetUid).set(subRec, { merge: true });
      } catch {
        // Handled via serverMirror
      }
      auditActions.push('pro_granted');
      auditDetails.paidUntil = paidUntil;
      auditDetails.grantReason = reason;
    } else if (body.proAction === 'revoke') {
      const existingSub = serverMirror.subscriptions[targetUid];
      const subRec: AdminSubscriptionInfo = {
        uid: targetUid,
        status: 'none',
        source: 'none',
        stripeCustomerId: existingSub?.stripeCustomerId || null,
        stripeSubscriptionId: existingSub?.stripeSubscriptionId || null,
        paidUntil: null,
        cancelAtPeriodEnd: false,
        grantedBy: null,
        grantedAt: null,
        grantReason: null,
        promoCode: null,
        amountGbp: 0,
        updatedAt: nowIso,
      };
      serverMirror.subscriptions[targetUid] = subRec;
      try {
        const db = deps.getAdminFirestore();
        await db.collection('subscriptions').doc(targetUid).set(subRec, { merge: true });
      } catch {
        // Handled via serverMirror
      }
      auditActions.push('pro_revoked');
    }

    targetUser.updatedAt = nowIso;
    scheduleSaveMirror(true);

    if (auditActions.length > 0) {
      await logAdminAudit({
        who: caller.email,
        whoUid: caller.uid,
        action: auditActions.join(','),
        targetUid,
        targetLabel: targetUser.email,
        details: auditDetails,
      });
    }

    const subEval = evaluateAdminGrantOrSubscription(targetUid, serverMirror.subscriptions[targetUid]);
    return res.status(200).json({
      ok: true,
      user: {
        ...targetUser,
        proActive: subEval.active,
        proStatus: subEval.status,
        proSource: subEval.source,
        proPaidUntil: subEval.paidUntil,
        proGrantedBy: subEval.grantedBy,
        proGrantReason: subEval.grantReason,
      },
    });
  });

  // 1.3 PATCH /api/admin/users/:uid/role — Change role ("user" / "admin"); admin cannot revoke own role
  app.patch('/api/admin/users/:uid/role', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const newRole: 'user' | 'admin' = req.body?.role === 'admin' ? 'admin' : 'user';

    const targetUser = serverMirror.users[targetUid];
    if (!targetUser) {
      return res.status(404).json({ error: 'Użytkownik nie istnieje.' });
    }

    if (targetUid === caller.uid && newRole !== 'admin') {
      return res.status(400).json({ error: 'Nie możesz odebrać uprawnień administratora samemu sobie.' });
    }
    if (targetUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && newRole !== 'admin') {
      return res.status(400).json({ error: 'Nie można odebrać uprawnień głównemu administratorowi.' });
    }

    const nowIso = new Date().toISOString();
    targetUser.role = newRole;
    targetUser.updatedAt = nowIso;

    if (newRole === 'admin') {
      serverMirror.admins[targetUid] = {
        uid: targetUid,
        email: targetUser.email,
        grantedBy: caller.email,
        grantedAt: nowIso,
      };
    } else {
      delete serverMirror.admins[targetUid];
    }

    try {
      const adminAuth = deps.getAdminAuth();
      await adminAuth.setCustomUserClaims(targetUid, { admin: newRole === 'admin' });
    } catch {
      // Handled via serverMirror.admins in preview
    }

    try {
      const db = deps.getAdminFirestore();
      await db.collection('users').doc(targetUid).set({ role: newRole, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      if (newRole === 'admin') {
        await db.collection('admins').doc(targetUid).set(serverMirror.admins[targetUid]);
      } else {
        await db.collection('admins').doc(targetUid).delete();
      }
    } catch {
      // Handled via serverMirror
    }

    scheduleSaveMirror(true);
    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: newRole === 'admin' ? 'role_granted_admin' : 'role_revoked_admin',
      targetUid,
      targetLabel: targetUser.email,
      details: { newRole },
    });

    return res.status(200).json({ ok: true, user: targetUser });
  });

  // 1.3 POST /api/admin/users/:uid/disable & /enable — Disable / Enable account
  app.post('/api/admin/users/:uid/disable', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser) return res.status(404).json({ error: 'Użytkownik nie istnieje.' });

    if (targetUid === caller.uid || targetUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
      return res.status(400).json({ error: 'Nie możesz zablokować własnego konta administratora.' });
    }

    targetUser.disabled = true;
    targetUser.updatedAt = new Date().toISOString();

    try {
      const adminAuth = deps.getAdminAuth();
      await adminAuth.updateUser(targetUid, { disabled: true });
      await adminAuth.revokeRefreshTokens(targetUid);
    } catch {
      // Enforced by serverMirror.users[uid].disabled on every API & session call
    }

    try {
      const db = deps.getAdminFirestore();
      await db.collection('users').doc(targetUid).set({ disabled: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    } catch {
      // Handled by serverMirror
    }

    scheduleSaveMirror(true);
    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'user_disabled',
      targetUid,
      targetLabel: targetUser.email,
    });

    return res.status(200).json({ ok: true, user: targetUser });
  });

  app.post('/api/admin/users/:uid/enable', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser) return res.status(404).json({ error: 'Użytkownik nie istnieje.' });

    targetUser.disabled = false;
    targetUser.updatedAt = new Date().toISOString();

    try {
      const adminAuth = deps.getAdminAuth();
      await adminAuth.updateUser(targetUid, { disabled: false });
    } catch {
      // Enforced by serverMirror
    }

    try {
      const db = deps.getAdminFirestore();
      await db.collection('users').doc(targetUid).set({ disabled: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    } catch {
      // Handled by serverMirror
    }

    scheduleSaveMirror(true);
    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'user_enabled',
      targetUid,
      targetLabel: targetUser.email,
    });

    return res.status(200).json({ ok: true, user: targetUser });
  });

  // 1.3 POST /api/admin/users/:uid/password-reset — Real password reset link via generatePasswordResetLink
  app.post('/api/admin/users/:uid/password-reset', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser || !targetUser.email) {
      return res.status(404).json({ error: 'Użytkownik nie istnieje lub nie posiada adresu e-mail.' });
    }

    let resetLink: string | null = null;
    let emailDispatched = false;

    try {
      const adminAuth = deps.getAdminAuth();
      resetLink = await adminAuth.generatePasswordResetLink(targetUser.email);
    } catch {
      // Fallback to Firebase Identity Toolkit PASSWORD_RESET dispatch in preview
      if (deps.firebaseWebApiKey) {
        try {
          const resp = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(deps.firebaseWebApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                requestType: 'PASSWORD_RESET',
                email: targetUser.email,
              }),
            }
          );
          if (resp.ok) {
            emailDispatched = true;
            resetLink = `https://${deps.projectId}.firebaseapp.com/__/auth/action?mode=resetPassword&email=${encodeURIComponent(targetUser.email)}`;
          }
        } catch {
          // ignore
        }
      }
    }

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'user_password_reset_generated',
      targetUid,
      targetLabel: targetUser.email,
      details: { emailDispatched },
    });

    if (!resetLink) {
      return res.status(500).json({ error: 'Nie udało się wygenerować linku resetu hasła dla tego konta.' });
    }

    return res.status(200).json({
      ok: true,
      email: targetUser.email,
      resetLink,
      emailDispatched,
    });
  });

  // 1.3 POST /api/admin/users/:uid/resend-verification — Resend email verification link
  app.post('/api/admin/users/:uid/resend-verification', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser || !targetUser.email) {
      return res.status(404).json({ error: 'Użytkownik nie istnieje.' });
    }

    let verificationLink: string | null = null;
    try {
      const adminAuth = deps.getAdminAuth();
      verificationLink = await adminAuth.generateEmailVerificationLink(targetUser.email);
    } catch {
      verificationLink = `https://${deps.projectId}.firebaseapp.com/__/auth/action?mode=verifyEmail&email=${encodeURIComponent(targetUser.email)}`;
    }

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'user_verification_resent',
      targetUid,
      targetLabel: targetUser.email,
    });

    return res.status(200).json({
      ok: true,
      email: targetUser.email,
      verificationLink,
    });
  });

  // 1.13 DELETE /api/admin/users/:uid — Delete/anonymize user logs and counters on account deletion
  app.delete('/api/admin/users/:uid', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser) return res.status(404).json({ error: 'Użytkownik nie istnieje.' });

    if (targetUid === caller.uid || targetUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
      return res.status(400).json({ error: 'Nie można usunąć głównego konta administratora.' });
    }

    const emailLabel = targetUser.email;

    try {
      const adminAuth = deps.getAdminAuth();
      await adminAuth.deleteUser(targetUid);
    } catch {
      // ignore in preview
    }

    // Anonymize/delete user logs, counters, usage, and profile
    delete serverMirror.users[targetUid];
    delete serverMirror.admins[targetUid];
    delete serverMirror.usage[targetUid];
    serverMirror.activityEvents = serverMirror.activityEvents.filter((e) => e.uid !== targetUid);
    serverMirror.accessLogs = serverMirror.accessLogs.filter((l) => l.uid !== targetUid);
    for (const k of Object.keys(serverMirror.activityCounts)) {
      if (serverMirror.activityCounts[k].uid === targetUid) {
        delete serverMirror.activityCounts[k];
      }
    }

    scheduleSaveMirror(true);
    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'user_deleted_and_logs_purged',
      targetUid,
      targetLabel: emailLabel,
    });

    return res.status(200).json({ ok: true });
  });

  // 1.5 POST /api/admin/users/:uid/grant-pro — Free PRO without Stripe (source: "admin_grant")
  app.post('/api/admin/users/:uid/grant-pro', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser) return res.status(404).json({ error: 'Użytkownik nie istnieje.' });

    const existingSub = serverMirror.subscriptions[targetUid];
    if (existingSub && existingSub.source === 'stripe' && (existingSub.status === 'active' || existingSub.status === 'trialing')) {
      return res.status(400).json({
        error: 'Użytkownik posiada już aktywną, opłaconą subskrypcję Stripe. Nie można jej nadpisać ręcznym grantem.',
      });
    }

    const rawPaidUntil = req.body?.paidUntil;
    let paidUntil: string | null = null;
    if (typeof rawPaidUntil === 'string' && rawPaidUntil.trim() && rawPaidUntil !== 'lifetime') {
      const parsed = new Date(rawPaidUntil);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Data ważności darmowego PRO musi być w przyszłości.' });
      }
      paidUntil = parsed.toISOString();
    }

    const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 500)
      : 'Przyznane przez administratora';

    const nowIso = new Date().toISOString();
    const grantRecord: AdminSubscriptionInfo = {
      uid: targetUid,
      status: 'active',
      source: 'admin_grant',
      stripeCustomerId: existingSub?.stripeCustomerId || null,
      stripeSubscriptionId: existingSub?.stripeSubscriptionId || null,
      paidUntil,
      cancelAtPeriodEnd: false,
      grantedBy: caller.email,
      grantedAt: nowIso,
      grantReason: reason,
      promoCode: null,
      amountGbp: 0,
      updatedAt: nowIso,
    };

    serverMirror.subscriptions[targetUid] = grantRecord;
    scheduleSaveMirror(true);

    try {
      const db = deps.getAdminFirestore();
      await db.collection('subscriptions').doc(targetUid).set(
        {
          status: 'active',
          source: 'admin_grant',
          paidUntil,
          cancelAtPeriodEnd: false,
          grantedBy: caller.email,
          grantedAt: nowIso,
          grantReason: reason,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } catch {
      // Stored in serverMirror
    }

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'pro_granted_admin',
      targetUid,
      targetLabel: targetUser.email,
      details: { paidUntil: paidUntil || 'lifetime', reason },
    });

    return res.status(200).json({ ok: true, subscription: grantRecord });
  });

  // 1.5 POST /api/admin/users/:uid/revoke-pro — Revokes ONLY if source === "admin_grant"
  app.post('/api/admin/users/:uid/revoke-pro', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    const existingSub = serverMirror.subscriptions[targetUid];

    if (!existingSub || existingSub.source !== 'admin_grant') {
      return res.status(400).json({
        error: 'Można cofnąć wyłącznie darmowe PRO przyznane przez admina (admin_grant). Płatnych subskrypcji Stripe nie można usuwać z panelu.',
      });
    }

    const nowIso = new Date().toISOString();
    const revokedRecord: AdminSubscriptionInfo = {
      ...existingSub,
      status: 'none',
      source: 'none',
      paidUntil: null,
      grantedBy: null,
      grantedAt: null,
      grantReason: null,
      updatedAt: nowIso,
    };

    serverMirror.subscriptions[targetUid] = revokedRecord;
    scheduleSaveMirror(true);

    try {
      const db = deps.getAdminFirestore();
      await db.collection('subscriptions').doc(targetUid).set(
        {
          status: 'none',
          source: 'none',
          paidUntil: null,
          grantedBy: null,
          grantedAt: null,
          grantReason: null,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } catch {
      // Stored in serverMirror
    }

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'pro_revoked_admin',
      targetUid,
      targetLabel: targetUser?.email || targetUid,
    });

    return res.status(200).json({ ok: true, subscription: revokedRecord });
  });

  // 1.6 GET /api/admin/subscriptions — Live read-only view of Stripe PRO + Firestore admin_grant subscriptions
  app.get('/api/admin/subscriptions', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const sourceFilter = typeof req.query.source === 'string' ? req.query.source : 'all';
    const stripe = deps.getStripe();
    let stripeMode: StripeMode = stripe ? detectStripeModeFromKey() : 'unavailable';

    type SubRow = {
      uid: string;
      email: string;
      displayName: string;
      status: string;
      source: 'stripe' | 'admin_grant' | 'none';
      active: boolean;
      paidUntil: string | null;
      cancelAtPeriodEnd: boolean;
      grantedBy: string | null;
      grantReason: string | null;
      amountGbp: number;
      promoCode: string | null;
      stripeCustomerId: string | null;
      stripeSubscriptionId: string | null;
      stripeDashboardUrl: string | null;
      updatedAt: string;
    };

    const [authUsersRes, stripeSubsRes, fsSubsRes] = await Promise.allSettled([
      (async () => {
        const adminAuth = deps.getAdminAuth();
        const byUid = new Map<string, { email: string; displayName: string; emailVerified: boolean }>();
        const byVerifiedEmail = new Map<string, string>();
        let pageToken: string | undefined = undefined;
        do {
          const listRes = await adminAuth.listUsers(1000, pageToken);
          for (const u of listRes.users) {
            const email = (u.email || '').trim().toLowerCase();
            byUid.set(u.uid, {
              email: u.email || '',
              displayName: u.displayName || (u.email ? u.email.split('@')[0] : 'Użytkownik'),
              emailVerified: Boolean(u.emailVerified),
            });
            if (u.emailVerified && email) {
              byVerifiedEmail.set(email, u.uid);
            }
          }
          pageToken = listRes.pageToken;
        } while (pageToken);
        return { byUid, byVerifiedEmail };
      })(),
      (async () => {
        if (!stripe) return [] as Stripe.Subscription[];
        return fetchAllStripeSubscriptionsByStatus(stripe, 'all');
      })(),
      queryFirestoreCollectionLive('subscriptions', caller.idToken),
    ]);

    const authByUid = authUsersRes.status === 'fulfilled' ? authUsersRes.value.byUid : new Map();
    const authByVerifiedEmail = authUsersRes.status === 'fulfilled' ? authUsersRes.value.byVerifiedEmail : new Map();

    const rows: SubRow[] = [];
    let activeStripeCount = 0;
    let activeAdminGrantCount = 0;
    let mrrGbp = 0;

    if (stripe && stripeSubsRes.status === 'fulfilled') {
      const couponCache = new Map<string, Stripe.Coupon | null>();
      const stripeSubs = stripeSubsRes.value;
      if (stripeSubs[0] && typeof stripeSubs[0].livemode === 'boolean') {
        stripeMode = stripeSubs[0].livemode ? 'live' : 'test';
      }

      for (const s of stripeSubs) {
        const customerObj =
          typeof s.customer === 'object' && s.customer && !('deleted' in s.customer) ? s.customer : null;
        const customerId = typeof s.customer === 'string' ? s.customer : s.customer?.id || null;
        const emailFromStripe = (customerObj?.email || '').trim();
        const matchedUid =
          s.metadata?.firebaseUid ||
          s.metadata?.uid ||
          customerObj?.metadata?.firebaseUid ||
          customerObj?.metadata?.uid ||
          (emailFromStripe ? authByVerifiedEmail.get(emailFromStripe.toLowerCase()) : undefined) ||
          `stripe_${s.id}`;

        const authUser = authByUid.get(matchedUid);
        const pricing = await computeSubscriptionMonthlyGbp(stripe, s, couponCache);
        const periodEndSec = (s as unknown as { current_period_end?: number }).current_period_end;
        const isActive = s.status === 'active';

        if (isActive) {
          activeStripeCount++;
          if (pricing.isGbp) {
            mrrGbp += pricing.monthlyGbp;
          }
        }

        const dashboardBase = s.livemode
          ? 'https://dashboard.stripe.com'
          : 'https://dashboard.stripe.com/test';

        rows.push({
          uid: matchedUid,
          email: authUser?.email || emailFromStripe || matchedUid,
          displayName:
            authUser?.displayName ||
            customerObj?.name ||
            (emailFromStripe ? emailFromStripe.split('@')[0] : 'Klient Stripe'),
          status: s.status,
          source: 'stripe',
          active: isActive || s.status === 'trialing',
          paidUntil: typeof periodEndSec === 'number' ? new Date(periodEndSec * 1000).toISOString() : null,
          cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
          grantedBy: null,
          grantReason: null,
          amountGbp: pricing.monthlyGbp,
          promoCode: null,
          stripeCustomerId: customerId,
          stripeSubscriptionId: s.id,
          stripeDashboardUrl: `${dashboardBase}/subscriptions/${encodeURIComponent(s.id)}`,
          updatedAt: new Date((s.created || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
        });
      }
    }

    if (fsSubsRes.status === 'fulfilled') {
      const nowMs = Date.now();
      for (const d of fsSubsRes.value) {
        if (d.source !== 'admin_grant') continue;
        const uid = String(d.id || d.uid || '');
        if (!uid) continue;
        const status = String(d.status || 'none');
        if (status === 'none') continue;
        const paidUntil = typeof d.paidUntil === 'string' && d.paidUntil.trim() ? d.paidUntil : null;
        const isExpired = paidUntil ? Date.parse(paidUntil) <= nowMs : false;
        const isActive = (status === 'active' || status === 'trialing') && !isExpired;
        if (isActive) {
          activeAdminGrantCount++;
        }
        const authUser = authByUid.get(uid);
        rows.push({
          uid,
          email: authUser?.email || uid,
          displayName: authUser?.displayName || 'Użytkownik',
          status: isActive ? 'active' : status,
          source: 'admin_grant',
          active: isActive,
          paidUntil,
          cancelAtPeriodEnd: false,
          grantedBy: typeof d.grantedBy === 'string' ? d.grantedBy : null,
          grantReason: typeof d.grantReason === 'string' ? d.grantReason : null,
          amountGbp: 0,
          promoCode: null,
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          stripeDashboardUrl: null,
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
        });
      }
    }

    const filteredRows = rows
      .filter((row) => {
        if (statusFilter !== 'all' && row.status !== statusFilter) return false;
        if (sourceFilter !== 'all' && row.source !== sourceFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    return res.status(200).json({
      subscriptions: filteredRows,
      summary: {
        activeStripeCount,
        activeAdminGrantCount,
        mrrGbp: Number(mrrGbp.toFixed(2)),
        totalCount: filteredRows.length,
      },
      stripeMode,
    });
  });

  // 1.7 Admin Support Threads Routes
  app.get('/api/admin/support-threads', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    await syncAllUsersFromAuthAndFirestore(caller.idToken);

    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const threads = Object.values(serverMirror.supportThreads)
      .filter((t) => {
        if (statusFilter === 'open' && t.status !== 'open') return false;
        if (statusFilter === 'closed' && t.status !== 'closed') return false;
        if (search) {
          const inEmail = t.email.toLowerCase().includes(search);
          const inName = t.displayName.toLowerCase().includes(search);
          const inSubject = t.subject.toLowerCase().includes(search);
          if (!inEmail && !inName && !inSubject) return false;
        }
        return true;
      })
      .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);

    const unreadCount = Object.values(serverMirror.supportThreads).filter((t) => t.unreadByAdmin).length;

    return res.status(200).json({ threads, unreadCount });
  });

  app.post('/api/admin/support-threads/:id/reply', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const threadId = String(req.params.id || '');
    const thread = serverMirror.supportThreads[threadId];
    if (!thread) return res.status(404).json({ error: 'Wątek nie został znaleziony.' });

    const textRaw = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 4000) : '';
    if (!textRaw) return res.status(400).json({ error: 'Treść odpowiedzi nie może być pusta.' });

    const now = new Date();
    const nowIso = now.toISOString();
    const nowMs = now.getTime();
    const replyMsg: SupportThreadMessage = {
      id: `msg_${nowMs}_${crypto.randomBytes(3).toString('hex')}`,
      author: 'admin',
      authorName: 'Zespół Ask Elon',
      authorEmail: caller.email,
      text: textRaw,
      createdAt: nowIso,
      createdAtMs: nowMs,
      read: false,
    };

    thread.messages.push(replyMsg);
    thread.lastMessageAt = nowIso;
    thread.lastMessageAtMs = nowMs;
    thread.lastMessagePreview = textRaw.slice(0, 160);
    thread.unreadByAdmin = false;
    thread.unreadByUser = true;
    for (const m of thread.messages) {
      if (m.author === 'user') m.read = true;
    }

    scheduleSaveMirror(true);
    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'support_thread_replied',
      targetUid: thread.uid,
      targetLabel: thread.email,
      details: { threadId, subject: thread.subject },
    });

    return res.status(200).json({ ok: true, thread });
  });

  app.patch('/api/admin/support-threads/:id/status', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const threadId = String(req.params.id || '');
    const thread = serverMirror.supportThreads[threadId];
    if (!thread) return res.status(404).json({ error: 'Wątek nie został znaleziony.' });

    const status: 'open' | 'closed' = req.body?.status === 'closed' ? 'closed' : 'open';
    thread.status = status;
    if (status === 'closed') {
      thread.unreadByAdmin = false;
    }
    scheduleSaveMirror(true);

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: status === 'closed' ? 'support_thread_closed' : 'support_thread_reopened',
      targetUid: thread.uid,
      targetLabel: thread.email,
      details: { threadId },
    });

    return res.status(200).json({ ok: true, thread });
  });

  // 1.8 Admin Announcements Routes
  app.get('/api/admin/announcements', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const users = await syncAllUsersFromAuthAndFirestore(caller.idToken);

    const list = Object.values(serverMirror.announcements)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((a) => {
        let recipientCount = users.length;
        if (a.targetType === 'selected') {
          recipientCount = Array.isArray(a.selectedUids) ? a.selectedUids.length : 0;
        } else if (a.targetType === 'pro' || a.targetType === 'free') {
          recipientCount = users.filter((u) => {
            const subEval = evaluateAdminGrantOrSubscription(u.uid, serverMirror.subscriptions[u.uid]);
            return a.targetType === 'pro' ? subEval.active : !subEval.active;
          }).length;
        }

        const readCount = Object.values(serverMirror.announcementReads).filter(
          (r) => r.announcementId === a.id
        ).length;

        return {
          ...a,
          recipientCount,
          readCount,
        };
      });

    return res.status(200).json({ announcements: list });
  });

  app.post('/api/admin/announcements', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const titlePl = typeof req.body?.titlePl === 'string' ? req.body.titlePl.trim().slice(0, 240) : '';
    const titleEn = typeof req.body?.titleEn === 'string' ? req.body.titleEn.trim().slice(0, 240) : '';
    const titleRo = typeof req.body?.titleRo === 'string' ? req.body.titleRo.trim().slice(0, 240) : '';
    const bodyPl = typeof req.body?.bodyPl === 'string' ? req.body.bodyPl.trim().slice(0, 8000) : '';
    const bodyEn = typeof req.body?.bodyEn === 'string' ? req.body.bodyEn.trim().slice(0, 8000) : '';
    const bodyRo = typeof req.body?.bodyRo === 'string' ? req.body.bodyRo.trim().slice(0, 8000) : '';

    if (!titlePl || !bodyPl) {
      return res.status(400).json({ error: 'Podaj tytuł i treść ogłoszenia przynajmniej w języku polskim.' });
    }

    const targetType: 'all' | 'pro' | 'free' | 'selected' = ['all', 'pro', 'free', 'selected'].includes(req.body?.targetType)
      ? req.body.targetType
      : 'all';
    const selectedUids = Array.isArray(req.body?.selectedUids)
      ? req.body.selectedUids.map((id: unknown) => String(id)).filter(Boolean)
      : [];
    const expiresAt =
      typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim()
        ? new Date(req.body.expiresAt).toISOString()
        : null;

    const now = new Date();
    const item: AnnouncementItem = {
      id: `ann_${now.getTime()}_${crypto.randomBytes(4).toString('hex')}`,
      titlePl,
      titleEn: titleEn || titlePl,
      titleRo: titleRo || titlePl,
      bodyPl,
      bodyEn: bodyEn || bodyPl,
      bodyRo: bodyRo || bodyPl,
      targetType,
      selectedUids,
      createdAt: now.toISOString(),
      createdAtMs: now.getTime(),
      expiresAt,
      createdBy: caller.email,
    };

    serverMirror.announcements[item.id] = item;
    scheduleSaveMirror(true);

    try {
      const db = deps.getAdminFirestore();
      await db.collection('announcements').doc(item.id).set(item);
    } catch {
      // Stored in serverMirror
    }

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'announcement_created',
      targetLabel: titlePl,
      details: { targetType, selectedCount: selectedUids.length },
    });

    return res.status(201).json({ announcement: item });
  });

  app.delete('/api/admin/announcements/:id', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const id = String(req.params.id || '');
    const existing = serverMirror.announcements[id];
    if (!existing) return res.status(404).json({ error: 'Ogłoszenie nie istnieje.' });

    delete serverMirror.announcements[id];
    scheduleSaveMirror(true);

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'announcement_deleted',
      targetLabel: existing.titlePl,
    });

    return res.status(200).json({ ok: true });
  });

  // 1.9 Admin Promo Codes Routes (live Stripe promotion codes only — no hard-coded START50 injection)
  app.get('/api/admin/promo-codes', requireAdmin, async (_req: Request, res: Response) => {
    const stripe = deps.getStripe();
    let stripeMode: StripeMode = stripe ? detectStripeModeFromKey() : 'unavailable';

    if (!stripe) {
      return res.status(200).json({
        promoCodes: [],
        activePromo: null,
        stripeAvailable: false,
        stripeMode: 'unavailable',
        error: 'Stripe niedostępny',
      });
    }

    try {
      const { codes, livemode } = await fetchAllStripePromotionCodes(stripe, false);
      if (livemode !== null) {
        stripeMode = livemode ? 'live' : 'test';
      }
      const activeCodes = codes.filter((c) => c.active);
      const preferredCode = serverMirror.activePromo?.code?.toUpperCase() || null;
      const activePromo =
        (preferredCode ? activeCodes.find((c) => c.code.toUpperCase() === preferredCode) : null) ||
        activeCodes[0] ||
        null;

      const promoCodes = codes.map((c) => ({
        id: c.stripePromotionCodeId || c.code,
        code: c.code,
        couponId: c.couponId || '',
        percentOff: c.percentOff,
        amountOffGbp: c.amountOffGbp,
        duration: c.duration || 'once',
        durationInMonths: c.durationInMonths,
        timesRedeemed: c.timesRedeemed,
        maxRedemptions: c.maxRedemptions,
        active: c.active,
        expiresAt: c.expiresAt,
        isDisplayedInApp: activePromo ? c.code.toUpperCase() === activePromo.code.toUpperCase() : false,
      }));

      return res.status(200).json({
        promoCodes,
        activePromo,
        stripeAvailable: true,
        stripeMode,
      });
    } catch (err) {
      return res.status(200).json({
        promoCodes: [],
        activePromo: null,
        stripeAvailable: false,
        stripeMode,
        error: sanitizeLiveError('Stripe', err),
      });
    }
  });

  app.post('/api/admin/promo-codes/:id/deactivate', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const promoId = String(req.params.id || '');
    const stripe = deps.getStripe();
    if (!stripe) {
      return res.status(503).json({ error: 'Stripe nie jest skonfigurowany.' });
    }

    try {
      const updated = await stripe.promotionCodes.update(promoId, { active: false });
      publicActivePromoCache = null;
      await logAdminAudit({
        who: caller.email,
        whoUid: caller.uid,
        action: 'promo_code_deactivated',
        targetLabel: updated.code,
        details: { promoId },
      });
      return res.status(200).json({ ok: true, promoCode: updated });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Nie udało się dezaktywować kodu w Stripe.',
      });
    }
  });

  app.post('/api/admin/promo-codes/active', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const codeRaw = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!codeRaw) {
      return res.status(400).json({ error: 'Podaj kod promocyjny.' });
    }
    const discountPercent = typeof req.body?.discountPercent === 'number' ? req.body.discountPercent : 0;
    const basePriceNum = typeof req.body?.basePrice === 'number' && req.body.basePrice > 0 ? req.body.basePrice : 0;
    const firstMonthPrice =
      basePriceNum > 0
        ? Number((basePriceNum * (1 - discountPercent / 100)).toFixed(2)).toFixed(2)
        : '';

    const nowIso = new Date().toISOString();
    serverMirror.activePromo = {
      code: codeRaw,
      stripePromotionCodeId: typeof req.body?.stripePromotionCodeId === 'string' ? req.body.stripePromotionCodeId : null,
      discountPercent,
      firstMonthPrice,
      basePrice: basePriceNum > 0 ? basePriceNum.toFixed(2) : '',
      currency: 'GBP',
      active: true,
      updatedAt: nowIso,
      updatedBy: caller.email,
    };
    publicActivePromoCache = null;
    scheduleSaveMirror(true);

    try {
      const db = deps.getAdminFirestore();
      await db.collection('config').doc('promo').set({
        id: 'promo',
        ...serverMirror.activePromo,
      });
    } catch {
      // Stored in serverMirror
    }

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'active_promo_code_changed',
      targetLabel: serverMirror.activePromo.code,
      details: { discountPercent, firstMonthPrice },
    });

    return res.status(200).json({ ok: true, activePromo: serverMirror.activePromo });
  });

  // 1.10 & 1.11c GET /api/admin/activity — Full Activity, Data Pulls ("Ciągnięcia"), Access Logs & Audit Logs
  app.get('/api/admin/activity', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const users = await syncAllUsersFromAuthAndFirestore(caller.idToken);

    const uidFilter = typeof req.query.uid === 'string' && req.query.uid !== 'all' ? req.query.uid.trim() : '';
    const categoryFilter = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : '';
    const typesParam = typeof req.query.types === 'string' && req.query.types.trim()
      ? req.query.types.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const kindFilter = typeof req.query.kind === 'string' && req.query.kind !== 'all' ? (req.query.kind as DataPullKind) : '';
    const dateFrom = typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim() ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' && req.query.dateTo.trim() ? req.query.dateTo.trim() : '';

    // Filter daily counts for matrix & chart
    const matchingCounts = Object.values(serverMirror.activityCounts).filter((c) => {
      if (uidFilter && c.uid !== uidFilter) return false;
      if (dateFrom && c.date < dateFrom) return false;
      if (dateTo && c.date > dateTo) return false;
      return true;
    });

    // 1. User x Action Matrix
    const userActionMatrixMap = new Map<string, { uid: string; email: string; displayName: string; counts: Record<string, number>; total: number }>();
    // 2. User x Resource (Data Pulls) Matrix + Anomaly detection (> 500 pulls/day for 1 resource)
    const userPullMatrixMap = new Map<
      string,
      {
        uid: string;
        email: string;
        displayName: string;
        resources: Record<string, { initial_load: number; refresh: number; realtime_update: number; total: number }>;
        total: number;
        anomalies: { resource: string; date: string; count: number }[];
      }
    >();
    // 3. Daily Chart Series
    const dailyChartMap = new Map<string, { date: string; actions: number; pulls: number }>();

    for (const u of users) {
      if (uidFilter && u.uid !== uidFilter) continue;
      userActionMatrixMap.set(u.uid, {
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        counts: {},
        total: 0,
      });
      userPullMatrixMap.set(u.uid, {
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        resources: {},
        total: 0,
        anomalies: [],
      });
    }

    for (const c of matchingCounts) {
      const userObj = serverMirror.users[c.uid];
      if (!userActionMatrixMap.has(c.uid)) {
        userActionMatrixMap.set(c.uid, {
          uid: c.uid,
          email: userObj?.email || c.uid,
          displayName: userObj?.displayName || 'Użytkownik',
          counts: {},
          total: 0,
        });
      }
      if (!userPullMatrixMap.has(c.uid)) {
        userPullMatrixMap.set(c.uid, {
          uid: c.uid,
          email: userObj?.email || c.uid,
          displayName: userObj?.displayName || 'Użytkownik',
          resources: {},
          total: 0,
          anomalies: [],
        });
      }

      if (!dailyChartMap.has(c.date)) {
        dailyChartMap.set(c.date, { date: c.date, actions: 0, pulls: 0 });
      }
      const chartPoint = dailyChartMap.get(c.date)!;

      const actRow = userActionMatrixMap.get(c.uid)!;
      for (const [actType, cnt] of Object.entries(c.actions)) {
        if (typesParam.length > 0 && !typesParam.includes(actType)) continue;
        actRow.counts[actType] = (actRow.counts[actType] || 0) + cnt;
        actRow.total += cnt;
        chartPoint.actions += cnt;
      }

      const pullRow = userPullMatrixMap.get(c.uid)!;
      for (const [resName, pObj] of Object.entries(c.pulls)) {
        if (typesParam.length > 0 && !typesParam.includes(resName)) continue;
        if (!pullRow.resources[resName]) {
          pullRow.resources[resName] = { initial_load: 0, refresh: 0, realtime_update: 0, total: 0 };
        }
        pullRow.resources[resName].initial_load += pObj.initial_load || 0;
        pullRow.resources[resName].refresh += pObj.refresh || 0;
        pullRow.resources[resName].realtime_update += pObj.realtime_update || 0;

        const addedCount = kindFilter ? (pObj[kindFilter] || 0) : (pObj.total || 0);
        pullRow.resources[resName].total += addedCount;
        pullRow.total += addedCount;
        chartPoint.pulls += addedCount;

        // Anomaly highlight: > 500 pulls per day for a single resource
        if ((pObj.total || 0) > 500) {
          pullRow.anomalies.push({
            resource: resName,
            date: c.date,
            count: pObj.total,
          });
        }
      }
    }

    // 4. Filter raw event stream
    const filteredEvents = serverMirror.activityEvents
      .filter((ev) => {
        if (uidFilter && ev.uid !== uidFilter) return false;
        if (categoryFilter && ev.category !== categoryFilter) return false;
        if (typesParam.length > 0 && !typesParam.includes(ev.type)) return false;
        if (kindFilter && ev.category === 'data_pull' && ev.kind !== kindFilter) return false;
        if (dateFrom && ev.ukDate < dateFrom) return false;
        if (dateTo && ev.ukDate > dateTo) return false;
        return true;
      })
      .slice(0, 500);

    // 5. Filter access logs
    const filteredAccessLogs = serverMirror.accessLogs
      .filter((l) => {
        if (uidFilter && l.uid !== uidFilter) return false;
        if (dateFrom && l.ukDate < dateFrom) return false;
        if (dateTo && l.ukDate > dateTo) return false;
        return true;
      })
      .slice(0, 300);

    // 6. Filter admin audit logs
    const filteredAuditLogs = serverMirror.auditLogs
      .filter((a) => {
        if (uidFilter && a.targetUid !== uidFilter && a.whoUid !== uidFilter) return false;
        const aDate = a.when.slice(0, 10);
        if (dateFrom && aDate < dateFrom) return false;
        if (dateTo && aDate > dateTo) return false;
        return true;
      })
      .slice(0, 300);

    const dailyChart = Array.from(dailyChartMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    return res.status(200).json({
      userActionMatrix: Array.from(userActionMatrixMap.values()).sort((a, b) => b.total - a.total),
      userPullMatrix: Array.from(userPullMatrixMap.values()).sort((a, b) => b.total - a.total),
      dailyChart,
      events: filteredEvents,
      accessLogs: filteredAccessLogs,
      auditLogs: filteredAuditLogs,
    });
  });

  // 1.12 Admin Storage & 5 GB Limits Routes
  app.get('/api/admin/storage', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const users = await syncAllUsersFromAuthAndFirestore(caller.idToken);

    const rows = users
      .map((u) => {
        const usageRec = serverMirror.usage[u.uid];
        const bytesUsed = Math.max(0, usageRec?.bytesUsed || 0);
        const percentUsed = Number(((bytesUsed / FIVE_GB_BYTES) * 100).toFixed(2));
        return {
          uid: u.uid,
          email: u.email,
          displayName: u.displayName,
          role: u.role,
          bytesUsed,
          limitBytes: FIVE_GB_BYTES,
          percentUsed,
          filesCount: usageRec?.filesCount || 0,
          lettersCount: usageRec?.lettersCount || 0,
          warning80: bytesUsed >= FIVE_GB_BYTES * 0.8,
          blocked100: bytesUsed >= FIVE_GB_BYTES,
          updatedAt: usageRec?.updatedAt || u.updatedAt,
          items: usageRec?.items || [],
        };
      })
      .sort((a, b) => b.bytesUsed - a.bytesUsed);

    return res.status(200).json({
      users: rows,
      limitBytesPerUser: FIVE_GB_BYTES,
    });
  });

  app.post('/api/admin/storage/:uid/recalculate', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const targetUid = String(req.params.uid || '');
    const targetUser = serverMirror.users[targetUid];
    if (!targetUser) return res.status(404).json({ error: 'Użytkownik nie istnieje.' });

    let existing = serverMirror.usage[targetUid];
    let recalculatedBytes = 0;
    let filesCount = 0;
    let lettersCount = 0;
    const items: UserStorageRecord['items'] = [];

    // Try reading user's documents & sentLetters from Firestore Admin SDK if accessible
    let fetchedFromDb = false;
    try {
      const db = deps.getAdminFirestore();
      const [docsSnap, lettersSnap] = await Promise.all([
        db.collection('documents').where('userId', '==', targetUid).get(),
        db.collection('sentLetters').where('userId', '==', targetUid).get(),
      ]);
      for (const doc of docsSnap.docs) {
        const d = doc.data();
        if (d.uploadSource === 'sample') continue;
        const b = parseSizeStringToBytes(d.fileSize, d.previewDataUrl);
        recalculatedBytes += b;
        filesCount++;
        items.push({
          id: doc.id,
          name: String(d.name || 'Dokument'),
          kind: 'document',
          bytes: b,
          updatedAt: String(d.uploadDate || new Date().toISOString()),
        });
      }
      for (const doc of lettersSnap.docs) {
        const l = doc.data();
        const contentStr = typeof l.content === 'string' ? l.content : '';
        const b = Math.max(18 * 1024, Buffer.byteLength(contentStr, 'utf-8') + 18 * 1024);
        recalculatedBytes += b;
        lettersCount++;
        items.push({
          id: doc.id,
          name: String(l.title || 'Pismo'),
          kind: 'letter',
          bytes: b,
          updatedAt: String(l.date || new Date().toISOString()),
        });
      }
      fetchedFromDb = true;
    } catch {
      // Fallback: recalculate from stored items array in mirror
      if (existing?.items && Array.isArray(existing.items)) {
        for (const item of existing.items) {
          recalculatedBytes += Math.max(0, item.bytes || 0);
          if (item.kind === 'document') filesCount++;
          else lettersCount++;
          items.push(item);
        }
        fetchedFromDb = true;
      }
    }

    const nowIso = new Date().toISOString();
    existing = {
      uid: targetUid,
      bytesUsed: fetchedFromDb ? recalculatedBytes : existing?.bytesUsed || 0,
      filesCount: fetchedFromDb ? filesCount : existing?.filesCount || 0,
      lettersCount: fetchedFromDb ? lettersCount : existing?.lettersCount || 0,
      updatedAt: nowIso,
      items,
    };
    serverMirror.usage[targetUid] = existing;
    scheduleSaveMirror(true);

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'storage_recalculated',
      targetUid,
      targetLabel: targetUser.email,
      details: { bytesUsed: existing.bytesUsed, filesCount: existing.filesCount, lettersCount: existing.lettersCount },
    });

    return res.status(200).json({
      ok: true,
      usage: {
        ...existing,
        limitBytes: FIVE_GB_BYTES,
        percentUsed: Number(((existing.bytesUsed / FIVE_GB_BYTES) * 100).toFixed(2)),
      },
    });
  });

  // ===========================================================================
  // 2.4–2.6 POPUP CREATOR ADMIN ROUTES (/api/admin/popups*)
  // ===========================================================================

  app.get('/api/admin/popups', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const users = await syncAllUsersFromAuthAndFirestore(caller.idToken);

    const list = Object.values(serverMirror.popups)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((p) => {
        const audienceCount = users.filter((u) => doesUserMatchPopupTarget(u, p.targeting)).length;
        return {
          ...p,
          audienceCount,
        };
      });

    return res.status(200).json({ popups: list });
  });

  app.post('/api/admin/popups/audience-count', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const users = await syncAllUsersFromAuthAndFirestore(caller.idToken);
    const rules: PopupTargetRules = req.body?.targeting || { type: 'all' };
    const matched = users.filter((u) => doesUserMatchPopupTarget(u, rules));
    return res.status(200).json({
      audienceCount: matched.length,
      totalUsers: users.length,
    });
  });

  app.get('/api/admin/popups/:id/audience-count', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const users = await syncAllUsersFromAuthAndFirestore(caller.idToken);
    const popupId = String(req.params.id || '');
    const popup = serverMirror.popups[popupId];
    if (!popup) return res.status(404).json({ error: 'Popup nie istnieje.' });

    const matched = users.filter((u) => doesUserMatchPopupTarget(u, popup.targeting));
    return res.status(200).json({
      audienceCount: matched.length,
      totalUsers: users.length,
    });
  });

  app.post('/api/admin/popups/upload-image', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    if (!dataUrl.startsWith('data:image/')) {
      return res.status(400).json({ error: 'Dozwolone są tylko pliki graficzne PNG, JPG lub WebP.' });
    }

    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Nieprawidłowy format obrazu. Wybierz plik PNG, JPG lub WebP.' });
    }

    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.byteLength > MAX_POPUP_IMAGE_BYTES) {
      return res.status(400).json({ error: 'Grafika przekracza maksymalny rozmiar 2 MB.' });
    }

    const filename = `popup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const filePath = path.join(POPUPS_UPLOAD_DIR, filename);
    try {
      if (!fs.existsSync(POPUPS_UPLOAD_DIR)) {
        fs.mkdirSync(POPUPS_UPLOAD_DIR, { recursive: true });
      }
      fs.writeFileSync(filePath, buffer);
    } catch (writeErr) {
      console.error('[AdminBackend] Failed saving popup image:', writeErr);
      return res.status(500).json({ error: 'Nie udało się zapisać pliku graficznego na serwerze.' });
    }

    const imageUrl = `/popups/${filename}`;
    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'popup_image_uploaded',
      targetLabel: filename,
      details: { bytes: buffer.byteLength },
    });

    return res.status(201).json({
      ok: true,
      imageUrl,
      bytes: buffer.byteLength,
    });
  });

  app.post('/api/admin/popups', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const statusRaw: 'draft' | 'active' = req.body?.status === 'active' ? 'active' : 'draft';
    const imageUrl = typeof req.body?.imageUrl === 'string' && req.body.imageUrl.trim() ? req.body.imageUrl.trim() : null;

    const titlePl = sanitizePopupRichText(req.body?.titlePl, 240);
    const titleEn = sanitizePopupRichText(req.body?.titleEn, 240) || titlePl;
    const titleRo = sanitizePopupRichText(req.body?.titleRo, 240) || titlePl;

    const bodyPl = sanitizePopupRichText(req.body?.bodyPl, 6000);
    const bodyEn = sanitizePopupRichText(req.body?.bodyEn, 6000) || bodyPl;
    const bodyRo = sanitizePopupRichText(req.body?.bodyRo, 6000) || bodyPl;

    const ctaTextPl = sanitizePopupRichText(req.body?.ctaTextPl, 80);
    const ctaTextEn = sanitizePopupRichText(req.body?.ctaTextEn, 80) || ctaTextPl;
    const ctaTextRo = sanitizePopupRichText(req.body?.ctaTextRo, 80) || ctaTextPl;
    const ctaUrl = sanitizeCtaUrl(req.body?.ctaUrl);

    if (!imageUrl && !titlePl && !bodyPl) {
      return res.status(400).json({
        error: 'Popup musi zawierać grafikę lub tytuł/tekst (przynajmniej po polsku).',
      });
    }

    const targeting: PopupTargetRules =
      req.body?.targeting && typeof req.body.targeting === 'object'
        ? {
            type: ['all', 'group', 'specific_users'].includes(req.body.targeting.type) ? req.body.targeting.type : 'all',
            roles: Array.isArray(req.body.targeting.roles) ? req.body.targeting.roles : [],
            proStatuses: Array.isArray(req.body.targeting.proStatuses) ? req.body.targeting.proStatuses : [],
            registeredAfter: req.body.targeting.registeredAfter || null,
            registeredBefore: req.body.targeting.registeredBefore || null,
            locales: Array.isArray(req.body.targeting.locales) ? req.body.targeting.locales : [],
            specificUids: Array.isArray(req.body.targeting.specificUids) ? req.body.targeting.specificUids : [],
          }
        : { type: 'all' };

    const expiresAt =
      typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim()
        ? new Date(req.body.expiresAt).toISOString()
        : null;

    const nowIso = new Date().toISOString();
    const popup: PopupItem = {
      id: `pop_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      status: statusRaw,
      imageUrl,
      titlePl,
      titleEn,
      titleRo,
      bodyPl,
      bodyEn,
      bodyRo,
      ctaTextPl,
      ctaTextEn,
      ctaTextRo,
      ctaUrl,
      targeting,
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
      publishedAt: statusRaw === 'active' ? nowIso : null,
      createdBy: caller.email,
      viewsCount: 0,
      dismissedCount: 0,
      ctaClicksCount: 0,
    };

    serverMirror.popups[popup.id] = popup;
    scheduleSaveMirror(true);

    try {
      const db = deps.getAdminFirestore();
      await db.collection('popups').doc(popup.id).set({
        id: popup.id,
        status: popup.status,
        createdAt: popup.createdAt,
        updatedAt: popup.updatedAt,
      });
    } catch {
      // Stored in serverMirror
    }

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: statusRaw === 'active' ? 'popup_published' : 'popup_draft_saved',
      targetLabel: titlePl || popup.id,
      details: { popupId: popup.id, status: statusRaw, targetType: targeting.type },
    });

    return res.status(201).json({ popup });
  });

  app.patch('/api/admin/popups/:id', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const popupId = String(req.params.id || '');
    const popup = serverMirror.popups[popupId];
    if (!popup) return res.status(404).json({ error: 'Popup nie istnieje.' });

    const nowIso = new Date().toISOString();
    if (req.body?.status && ['draft', 'active', 'disabled', 'deleted'].includes(req.body.status)) {
      popup.status = req.body.status;
      if (req.body.status === 'active' && !popup.publishedAt) {
        popup.publishedAt = nowIso;
      }
    }
    if (req.body?.imageUrl !== undefined) {
      popup.imageUrl = typeof req.body.imageUrl === 'string' && req.body.imageUrl.trim() ? req.body.imageUrl.trim() : null;
    }
    if (req.body?.titlePl !== undefined) popup.titlePl = sanitizePopupRichText(req.body.titlePl, 240);
    if (req.body?.titleEn !== undefined) popup.titleEn = sanitizePopupRichText(req.body.titleEn, 240) || popup.titlePl;
    if (req.body?.titleRo !== undefined) popup.titleRo = sanitizePopupRichText(req.body.titleRo, 240) || popup.titlePl;
    if (req.body?.bodyPl !== undefined) popup.bodyPl = sanitizePopupRichText(req.body.bodyPl, 6000);
    if (req.body?.bodyEn !== undefined) popup.bodyEn = sanitizePopupRichText(req.body.bodyEn, 6000) || popup.bodyPl;
    if (req.body?.bodyRo !== undefined) popup.bodyRo = sanitizePopupRichText(req.body.bodyRo, 6000) || popup.bodyPl;
    if (req.body?.ctaTextPl !== undefined) popup.ctaTextPl = sanitizePopupRichText(req.body.ctaTextPl, 80);
    if (req.body?.ctaTextEn !== undefined) popup.ctaTextEn = sanitizePopupRichText(req.body.ctaTextEn, 80) || popup.ctaTextPl;
    if (req.body?.ctaTextRo !== undefined) popup.ctaTextRo = sanitizePopupRichText(req.body.ctaTextRo, 80) || popup.ctaTextPl;
    if (req.body?.ctaUrl !== undefined) popup.ctaUrl = sanitizeCtaUrl(req.body.ctaUrl);
    if (req.body?.targeting && typeof req.body.targeting === 'object') {
      popup.targeting = {
        type: ['all', 'group', 'specific_users'].includes(req.body.targeting.type) ? req.body.targeting.type : popup.targeting.type,
        roles: Array.isArray(req.body.targeting.roles) ? req.body.targeting.roles : popup.targeting.roles,
        proStatuses: Array.isArray(req.body.targeting.proStatuses) ? req.body.targeting.proStatuses : popup.targeting.proStatuses,
        registeredAfter: req.body.targeting.registeredAfter !== undefined ? req.body.targeting.registeredAfter : popup.targeting.registeredAfter,
        registeredBefore: req.body.targeting.registeredBefore !== undefined ? req.body.targeting.registeredBefore : popup.targeting.registeredBefore,
        locales: Array.isArray(req.body.targeting.locales) ? req.body.targeting.locales : popup.targeting.locales,
        specificUids: Array.isArray(req.body.targeting.specificUids) ? req.body.targeting.specificUids : popup.targeting.specificUids,
      };
    }
    if (req.body?.expiresAt !== undefined) {
      popup.expiresAt =
        typeof req.body.expiresAt === 'string' && req.body.expiresAt.trim()
          ? new Date(req.body.expiresAt).toISOString()
          : null;
    }

    popup.updatedAt = nowIso;
    scheduleSaveMirror(true);

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: `popup_updated_${popup.status}`,
      targetLabel: popup.titlePl || popup.id,
      details: { popupId: popup.id, status: popup.status },
    });

    return res.status(200).json({ ok: true, popup });
  });

  app.delete('/api/admin/popups/:id', requireAdmin, async (req: Request, res: Response) => {
    const caller = (req as Request & { caller: VerifiedCaller }).caller;
    const popupId = String(req.params.id || '');
    const popup = serverMirror.popups[popupId];
    if (!popup) return res.status(404).json({ error: 'Popup nie istnieje.' });

    // 2.6: Deleting a popup marks it as "deleted" ("usunięty") so it stays in history with view stats
    popup.status = 'deleted';
    popup.updatedAt = new Date().toISOString();
    scheduleSaveMirror(true);

    await logAdminAudit({
      who: caller.email,
      whoUid: caller.uid,
      action: 'popup_deleted',
      targetLabel: popup.titlePl || popup.id,
      details: { popupId: popup.id, viewsCount: popup.viewsCount, dismissedCount: popup.dismissedCount },
    });

    return res.status(200).json({ ok: true, popup });
  });

  // 1.1.4 GET /api/admin/audit-logs — Read admin audit log entries (Firestore admin_audit_log + server mirror)
  app.get('/api/admin/audit-logs', requireAdmin, async (req: Request, res: Response) => {
    const limitParam = Math.min(500, Math.max(10, Number.parseInt(String(req.query.limit || '150'), 10) || 150));
    const actionFilter = typeof req.query.action === 'string' && req.query.action !== 'all' ? req.query.action.trim() : '';

    const mergedById = new Map<string, AdminAuditLogItem>();
    for (const item of serverMirror.auditLogs) {
      mergedById.set(item.id, item);
    }

    try {
      const db = deps.getAdminFirestore();
      const snap = await db.collection('admin_audit_log').orderBy('whenMs', 'desc').limit(limitParam).get();
      for (const doc of snap.docs) {
        const data = doc.data() as Partial<AdminAuditLogItem>;
        if (data && typeof data.id === 'string') {
          mergedById.set(data.id, {
            id: data.id,
            who: String(data.who || ''),
            whoUid: String(data.whoUid || ''),
            action: String(data.action || ''),
            targetUid: data.targetUid ?? null,
            targetLabel: data.targetLabel ?? null,
            when: String(data.when || ''),
            whenMs: Number(data.whenMs || 0),
            details: (data.details as Record<string, unknown>) || {},
          });
        }
      }
    } catch {
      // Fallback to serverMirror when Admin Firestore IAM is unavailable
    }

    let logs = Array.from(mergedById.values()).sort((a, b) => (b.whenMs || 0) - (a.whenMs || 0));
    if (actionFilter) {
      logs = logs.filter((l) => l.action.includes(actionFilter));
    }

    return res.status(200).json({
      logs: logs.slice(0, limitParam),
      total: logs.length,
    });
  });

  return {
    logActivity,
    logAdminAudit,
    verifyCaller,
    upsertMirrorUser,
  };
}
