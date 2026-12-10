import "dotenv/config";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "node:crypto";
import Stripe from "stripe";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import type { App as FirebaseAdminApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import type { Auth as FirebaseAdminAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp as AdminTimestamp } from "firebase-admin/firestore";
import type { Firestore as FirebaseAdminFirestore } from "firebase-admin/firestore";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  HELP_KNOWLEDGE,
  type HelpLocale,
  buildHelpSystemPrompt,
  detectContactAdminIntent,
} from "./server/help/knowledge.ts";
import {
  registerAdminBackend,
  evaluateAdminGrantOrSubscription,
} from "./server/adminBackend.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isProductionRuntime(): boolean {
  const kService = (process.env.K_SERVICE || "").trim();
  const isAiStudioDevService = kService.startsWith("ais-dev-");
  if (
    process.env.NODE_ENV === "development" ||
    process.env.npm_lifecycle_event === "dev" ||
    isAiStudioDevService
  ) {
    return false;
  }
  return (
    process.env.NODE_ENV === "production" ||
    process.env.npm_lifecycle_event === "start" ||
    Boolean(kService)
  );
}

function resolveServerPort(): number {
  const portFlagIdx = process.argv.indexOf("--port");
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  if (isProductionRuntime()) {
    const envPort = Number(process.env.PORT);
    if (Number.isFinite(envPort) && envPort > 0) return envPort;
  }
  return 3000;
}

const PORT = resolveServerPort();

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey = "";

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (cachedAiClient && cachedApiKey === apiKey) {
    return cachedAiClient;
  }
  cachedApiKey = apiKey;
  cachedAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return cachedAiClient;
}

// --- KROK 1: Stripe Configuration (supports live sk_live_/rk_live_ + pk_live_ keys from environment secrets) ---
let cachedStripeClient: Stripe | null = null;
let cachedStripeKeyFingerprint = "";

interface StripeEnvStatus {
  ready: boolean;
  secretReady: boolean;
  publishableReady: boolean;
  error?: string;
  configError?: string;
  publishableKey: string;
  priceId: string;
  webhookSecretConfigured: boolean;
  appUrl: string;
}

function getNormalizedAppUrl(): string {
  const raw = (process.env.APP_URL || "").trim();
  if (raw.toLowerCase().includes("run.app")) {
    console.warn(
      "[Stripe Config] APP_URL points to Cloud Run, expected https://askelon.ai.studio"
    );
  }
  return raw.replace(/\/+$/, "");
}

function isValidStripeSecretKey(key: string): boolean {
  return /^(?:sk|rk)_(?:live|test)_[a-zA-Z0-9]+$/.test(key);
}

function isValidStripePublishableKey(key: string): boolean {
  return /^pk_(?:live|test)_[a-zA-Z0-9]+$/.test(key);
}

function validateStripeConfig(): StripeEnvStatus {
  const secretKey = (process.env.STRIPE_SECRET_KEY || "").trim();
  const publishableKey = (process.env.STRIPE_PUBLISHABLE_KEY || "").trim();
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  const priceId = (process.env.STRIPE_PRICE_ID || "").replace(/\s+/g, "");
  const appUrl = getNormalizedAppUrl();

  let secretError: string | undefined;
  if (!secretKey) {
    secretError =
      "Payments are not configured: missing STRIPE_SECRET_KEY in environment secrets.";
  } else if (!isValidStripeSecretKey(secretKey)) {
    secretError =
      "Payments refused: STRIPE_SECRET_KEY must be a valid Stripe key starting with 'sk_live_' or 'rk_live_'.";
  }

  let publishableError: string | undefined;
  if (!publishableKey) {
    publishableError =
      "Payments are not configured: missing STRIPE_PUBLISHABLE_KEY in environment secrets.";
  } else if (!isValidStripePublishableKey(publishableKey)) {
    publishableError =
      "Payments refused: STRIPE_PUBLISHABLE_KEY must be a valid Stripe publishable key starting with 'pk_live_'.";
  }

  const missingList: string[] = [];
  if (!secretKey) missingList.push("STRIPE_SECRET_KEY");
  if (!publishableKey) missingList.push("STRIPE_PUBLISHABLE_KEY");
  if (!priceId) missingList.push("STRIPE_PRICE_ID");
  if (!appUrl) missingList.push("APP_URL");

  const secretReady = !secretError;
  const publishableReady = !publishableError;

  let configError: string | undefined;
  if (secretError && secretKey && !isValidStripeSecretKey(secretKey)) {
    configError = secretError;
  } else if (publishableError && publishableKey && !isValidStripePublishableKey(publishableKey)) {
    configError = publishableError;
  } else if (missingList.length > 0) {
    configError = `Payments are not configured: missing ${missingList.join(", ")} in environment secrets.`;
  }

  if (secretError) {
    console.error(`[Stripe Config] ${secretError}`);
  } else if (publishableError && publishableKey && !isValidStripePublishableKey(publishableKey)) {
    console.error(`[Stripe Config] ${publishableError}`);
  }

  return {
    ready: secretReady,
    secretReady,
    publishableReady,
    error: secretError,
    configError,
    publishableKey: publishableReady ? publishableKey : "",
    priceId,
    webhookSecretConfigured: Boolean(webhookSecret),
    appUrl,
  };
}

function getStripeClient(): { stripe: Stripe | null; error?: string } {
  const status = validateStripeConfig();
  if (!status.secretReady) {
    return { stripe: null, error: status.error };
  }

  const secretKey = (process.env.STRIPE_SECRET_KEY || "").trim();
  const fingerprint = crypto.createHash("sha256").update(secretKey).digest("hex").slice(0, 12);
  if (cachedStripeClient && cachedStripeKeyFingerprint === fingerprint) {
    return { stripe: cachedStripeClient };
  }

  cachedStripeKeyFingerprint = fingerprint;
  cachedStripeClient = new Stripe(secretKey);
  return { stripe: cachedStripeClient };
}

function sanitizeStripeErrorMessage(raw: unknown): string {
  const text = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : String(raw || "");
  const cleaned = text
    .replace(/\b(?:sk|pk|rk)_(?:test|live)_[a-zA-Z0-9]+\b/g, "[REDACTED_KEY]")
    .replace(/\bwhsec_[a-zA-Z0-9]+\b/g, "[REDACTED_SECRET]")
    .replace(/\b(?:pi|seti)_[a-zA-Z0-9]+_secret_[a-zA-Z0-9]+\b/g, "[REDACTED_CLIENT_SECRET]")
    .trim();
  return cleaned || "Stripe request failed.";
}

function normalizeStripeIdLookalikes(id: string): string {
  return id.replace(/\s+/g, "").replace(/[Il1]/g, "l").replace(/[O0]/g, "0");
}

let cachedResolvedStripePrice: { raw: string; resolved: string; keyFingerprint: string } | null = null;

async function resolveExistingStripePriceId(
  stripe: Stripe,
  rawPriceId: string
): Promise<string> {
  const cleaned = rawPriceId.replace(/\s+/g, "");
  if (
    cachedResolvedStripePrice &&
    cachedResolvedStripePrice.raw === cleaned &&
    cachedResolvedStripePrice.keyFingerprint === cachedStripeKeyFingerprint
  ) {
    return cachedResolvedStripePrice.resolved;
  }

  try {
    const direct = await stripe.prices.retrieve(cleaned);
    if (direct && direct.active) {
      cachedResolvedStripePrice = {
        raw: cleaned,
        resolved: direct.id,
        keyFingerprint: cachedStripeKeyFingerprint,
      };
      return direct.id;
    }
  } catch (err: any) {
    const isMissingPrice =
      err?.code === "resource_missing" ||
      String(err?.message || "").toLowerCase().includes("no such price");
    if (!isMissingPrice) {
      throw err;
    }
  }

  // Safely match against existing active recurring prices in this Stripe account (never creates a price)
  const list = await stripe.prices.list({ active: true, type: "recurring", limit: 25 });
  const normalizedTarget = normalizeStripeIdLookalikes(cleaned);
  const lookalikeMatch = list.data.find(
    (p) => normalizeStripeIdLookalikes(p.id) === normalizedTarget
  );
  if (lookalikeMatch) {
    console.warn(
      `[Stripe Config] STRIPE_PRICE_ID secret had a spacing or character typo; matched existing active Stripe price ${lookalikeMatch.id}. Please update STRIPE_PRICE_ID in Secrets.`
    );
    cachedResolvedStripePrice = {
      raw: cleaned,
      resolved: lookalikeMatch.id,
      keyFingerprint: cachedStripeKeyFingerprint,
    };
    return lookalikeMatch.id;
  }

  const gbpMonthlyMatches = list.data.filter(
    (p) =>
      p.currency.toLowerCase() === "gbp" &&
      p.unit_amount === 999 &&
      p.recurring?.interval === "month"
  );
  if (gbpMonthlyMatches.length === 1) {
    const matched = gbpMonthlyMatches[0];
    console.warn(
      `[Stripe Config] STRIPE_PRICE_ID did not match directly; resolved existing 9.99 GBP/month Stripe price ${matched.id}. Please update STRIPE_PRICE_ID in Secrets.`
    );
    cachedResolvedStripePrice = {
      raw: cleaned,
      resolved: matched.id,
      keyFingerprint: cachedStripeKeyFingerprint,
    };
    return matched.id;
  }

  throw new Error(
    "Configured STRIPE_PRICE_ID was not found in your Stripe account. Check STRIPE_PRICE_ID in Secrets for spaces or 1/l typos."
  );
}

// --- KROK 2: Firebase Admin SDK, Strict UID Auth & Subscription Store (subscriptions/{uid}) ---
interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  apiKey?: string;
}

const VALID_FIREBASE_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

let cachedFirebaseConfig: FirebaseAppletConfig | null = null;
let cachedAdminApp: FirebaseAdminApp | null = null;
let cachedAdminAuth: FirebaseAdminAuth | null = null;
let cachedAdminDb: FirebaseAdminFirestore | null = null;
let adminFirestorePermissionWarned = false;

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  try {
    const cfgPath = path.resolve(__dirname, "firebase-applet-config.json");
    const raw = fs.readFileSync(cfgPath, "utf-8");
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    cachedFirebaseConfig = parsed || {};
  } catch (err) {
    console.error("[Firebase Admin] Failed to read firebase-applet-config.json:", err);
    cachedFirebaseConfig = {};
  }
  return cachedFirebaseConfig;
}

function getFirebaseAdminApp(): FirebaseAdminApp | null {
  if (cachedAdminApp) return cachedAdminApp;
  const cfg = loadFirebaseAppletConfig();
  if (!cfg.projectId || cfg.projectId === "remixed-project-id") {
    console.error("[Firebase Admin] Valid projectId missing in firebase-applet-config.json.");
    return null;
  }
  cachedAdminApp = getApps().length
    ? getApp()
    : initializeApp({ projectId: cfg.projectId });
  return cachedAdminApp;
}

function getFirebaseAdminAuth(): FirebaseAdminAuth | null {
  if (cachedAdminAuth) return cachedAdminAuth;
  const app = getFirebaseAdminApp();
  if (!app) return null;
  cachedAdminAuth = getAuth(app);
  return cachedAdminAuth;
}

function getFirebaseAdminFirestore(): FirebaseAdminFirestore | null {
  if (cachedAdminDb) return cachedAdminDb;
  const app = getFirebaseAdminApp();
  if (!app) return null;
  const cfg = loadFirebaseAppletConfig();
  const dbId = (cfg.firestoreDatabaseId || "").trim();
  cachedAdminDb =
    dbId && dbId !== "(default)" && dbId !== "remixed-firestore-database-id"
      ? getFirestore(app, dbId)
      : getFirestore(app);
  return cachedAdminDb;
}

interface SubscriptionRecord {
  uid: string;
  status: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: string;
}

interface AuthenticatedRequest extends express.Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
}

// Server-side in-memory mirror keyed strictly by Firebase uid (plus reverse lookup for webhooks)
const subscriptionCacheByUid = new Map<string, SubscriptionRecord>();
const uidByStripeCustomerId = new Map<string, string>();
const uidByStripeSubscriptionId = new Map<string, string>();

function isValidFirebaseUid(uid: unknown): uid is string {
  return typeof uid === "string" && VALID_FIREBASE_UID_RE.test(uid.trim());
}

function isFirestorePermissionError(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || "").toLowerCase();
  return (
    code === 7 ||
    code === "permission-denied" ||
    msg.includes("permission_denied") ||
    msg.includes("missing or insufficient permissions") ||
    msg.includes("could not load the default credentials")
  );
}

function indexSubscriptionRecord(record: SubscriptionRecord) {
  subscriptionCacheByUid.set(record.uid, record);
  if (record.stripeCustomerId) {
    uidByStripeCustomerId.set(record.stripeCustomerId, record.uid);
  }
  if (record.stripeSubscriptionId) {
    uidByStripeSubscriptionId.set(record.stripeSubscriptionId, record.uid);
  }
}

function isSubscriptionActive(record: SubscriptionRecord | null | undefined): boolean {
  if (!record) return false;
  const status = String(record.status || "").toLowerCase();
  const paidUntilMs = record.paidUntil ? Date.parse(record.paidUntil) : NaN;
  const now = Date.now();

  if (status === "active" || status === "trialing") {
    if (Number.isFinite(paidUntilMs)) {
      return paidUntilMs > now - 60_000;
    }
    return true;
  }

  // If canceled via portal, access continues until paidUntil expires
  if (status === "canceled" && Number.isFinite(paidUntilMs) && paidUntilMs > now) {
    return true;
  }

  return false;
}

function extractPaidUntilIsoFromSubscription(sub: any): string | null {
  if (!sub || typeof sub !== "object") return null;
  const candidates = [
    sub.current_period_end,
    sub?.items?.data?.[0]?.current_period_end,
    sub.cancel_at,
    sub.trial_end,
  ];
  for (const ts of candidates) {
    if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
      return new Date(ts * 1000).toISOString();
    }
  }
  return null;
}

async function readSubscriptionRecord(uid: string): Promise<SubscriptionRecord | null> {
  if (!isValidFirebaseUid(uid)) return null;
  const db = getFirebaseAdminFirestore();
  if (db) {
    try {
      const snap = await db.collection("subscriptions").doc(uid).get();
      if (snap.exists) {
        const data = snap.data() || {};
        const rec: SubscriptionRecord = {
          uid,
          status: String(data.status || "none"),
          stripeCustomerId: typeof data.stripeCustomerId === "string" ? data.stripeCustomerId : null,
          stripeSubscriptionId:
            typeof data.stripeSubscriptionId === "string" ? data.stripeSubscriptionId : null,
          paidUntil: typeof data.paidUntil === "string" ? data.paidUntil : null,
          cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
          updatedAt:
            typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
        };
        indexSubscriptionRecord(rec);
        return rec;
      }
    } catch (err: any) {
      if (isFirestorePermissionError(err)) {
        if (!adminFirestorePermissionWarned) {
          adminFirestorePermissionWarned = true;
          console.warn(
            "[Firebase Admin] Firestore read/write on subscriptions/{uid} returned PERMISSION_DENIED. Using server cache + live Stripe reconciliation until IAM roles/datastore.user is granted."
          );
        }
      } else {
        console.error("[Subscriptions] Firestore read error:", err?.message || err);
      }
    }
  }
  const cached = subscriptionCacheByUid.get(uid) || null;
  const adminEval = evaluateAdminGrantOrSubscription(uid, cached);
  if (adminEval.active && adminEval.source === "admin_grant") {
    return {
      uid,
      status: adminEval.status,
      stripeCustomerId: cached?.stripeCustomerId || null,
      stripeSubscriptionId: cached?.stripeSubscriptionId || null,
      paidUntil: adminEval.paidUntil,
      cancelAtPeriodEnd: false,
      updatedAt: cached?.updatedAt || new Date().toISOString(),
    };
  }
  return cached;
}

async function saveSubscriptionRecord(record: SubscriptionRecord): Promise<SubscriptionRecord> {
  const normalized: SubscriptionRecord = {
    uid: record.uid,
    status: String(record.status || "none"),
    stripeCustomerId: record.stripeCustomerId || null,
    stripeSubscriptionId: record.stripeSubscriptionId || null,
    paidUntil: record.paidUntil || null,
    cancelAtPeriodEnd: Boolean(record.cancelAtPeriodEnd),
    updatedAt: record.updatedAt || new Date().toISOString(),
  };

  indexSubscriptionRecord(normalized);

  const db = getFirebaseAdminFirestore();
  if (db) {
    try {
      await db
        .collection("subscriptions")
        .doc(normalized.uid)
        .set(
          {
            status: normalized.status,
            stripeCustomerId: normalized.stripeCustomerId,
            stripeSubscriptionId: normalized.stripeSubscriptionId,
            paidUntil: normalized.paidUntil,
            cancelAtPeriodEnd: normalized.cancelAtPeriodEnd,
            updatedAt: normalized.updatedAt,
          },
          { merge: true }
        );
    } catch (err: any) {
      if (isFirestorePermissionError(err)) {
        if (!adminFirestorePermissionWarned) {
          adminFirestorePermissionWarned = true;
          console.warn(
            "[Firebase Admin] Firestore write to subscriptions/{uid} returned PERMISSION_DENIED. Subscription state cached in server memory and reconciled with Stripe."
          );
        }
      } else {
        console.error("[Subscriptions] Firestore write error:", err?.message || err);
      }
    }
  }

  return normalized;
}

async function findUidByStripeIds(
  stripeCustomerId?: string | null,
  stripeSubscriptionId?: string | null
): Promise<string | null> {
  if (stripeSubscriptionId && uidByStripeSubscriptionId.has(stripeSubscriptionId)) {
    return uidByStripeSubscriptionId.get(stripeSubscriptionId) || null;
  }
  if (stripeCustomerId && uidByStripeCustomerId.has(stripeCustomerId)) {
    return uidByStripeCustomerId.get(stripeCustomerId) || null;
  }

  const db = getFirebaseAdminFirestore();
  if (db) {
    try {
      if (stripeSubscriptionId) {
        const subSnap = await db
          .collection("subscriptions")
          .where("stripeSubscriptionId", "==", stripeSubscriptionId)
          .limit(1)
          .get();
        if (!subSnap.empty) {
          const foundUid = subSnap.docs[0].id;
          uidByStripeSubscriptionId.set(stripeSubscriptionId, foundUid);
          return foundUid;
        }
      }
      if (stripeCustomerId) {
        const custSnap = await db
          .collection("subscriptions")
          .where("stripeCustomerId", "==", stripeCustomerId)
          .limit(1)
          .get();
        if (!custSnap.empty) {
          const foundUid = custSnap.docs[0].id;
          uidByStripeCustomerId.set(stripeCustomerId, foundUid);
          return foundUid;
        }
      }
    } catch (err: any) {
      if (!isFirestorePermissionError(err)) {
        console.error("[Subscriptions] Lookup query error:", err?.message || err);
      }
    }
  }

  return null;
}

async function syncStripeSubscriptionToUid(
  uid: string,
  sub: Stripe.Subscription,
  fallbackCustomerId?: string | null
): Promise<SubscriptionRecord> {
  const customerId =
    typeof sub.customer === "string"
      ? sub.customer
      : sub.customer?.id || fallbackCustomerId || null;

  const status = String(sub.status || "none");
  const paidUntil = extractPaidUntilIsoFromSubscription(sub);

  return saveSubscriptionRecord({
    uid,
    status,
    stripeCustomerId: customerId,
    stripeSubscriptionId: sub.id,
    paidUntil,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    updatedAt: new Date().toISOString(),
  });
}

async function reconcileSubscriptionWithStripe(
  uid: string,
  email: string,
  existingRecord: SubscriptionRecord | null,
  explicitSessionId?: string,
  explicitPaymentIntentId?: string
): Promise<SubscriptionRecord | null> {
  const { stripe } = getStripeClient();
  if (!stripe) return existingRecord;

  const pickBestSubscriptionForUid = (subs: Stripe.Subscription[]): Stripe.Subscription | null => {
    const matchingUid = subs.filter((s) => {
      const subUid = s.metadata?.uid || s.metadata?.firebaseUid;
      return !subUid || subUid === uid;
    });
    return (
      matchingUid.find((s) => s.status === "active" || s.status === "trialing") ||
      matchingUid.find((s) => s.status === "past_due") ||
      matchingUid.find((s) => s.status === "canceled") ||
      matchingUid.find((s) => (s.metadata?.uid || s.metadata?.firebaseUid) === uid) ||
      null
    );
  };

  try {
    // 1. If a specific PaymentIntent ID was returned after 3DS redirect (?platnosc=ok&payment_intent=pi_...)
    if (explicitPaymentIntentId && /^pi_[a-zA-Z0-9_]+$/.test(explicitPaymentIntentId)) {
      try {
        const pi = await stripe.paymentIntents.retrieve(explicitPaymentIntentId);
        const piCustomerId =
          typeof pi.customer === "string" ? pi.customer : pi.customer?.id || null;
        if (piCustomerId) {
          const customer = await stripe.customers.retrieve(piCustomerId);
          if (!("deleted" in customer && customer.deleted)) {
            const custUid = customer.metadata?.uid || customer.metadata?.firebaseUid;
            if (custUid === uid) {
              const subs = await stripe.subscriptions.list({
                customer: piCustomerId,
                status: "all",
                limit: 10,
              });
              const best = pickBestSubscriptionForUid(subs.data);
              if (best) {
                return await syncStripeSubscriptionToUid(uid, best, piCustomerId);
              }
            }
          }
        }
      } catch (err: any) {
        console.warn("[Stripe Reconcile] Explicit PaymentIntent lookup skipped:", sanitizeStripeErrorMessage(err));
      }
    }

    // 2. If a specific Checkout Session ID was returned (legacy compatibility)
    if (explicitSessionId && /^cs_(?:live|test)_[a-zA-Z0-9_]+$/.test(explicitSessionId)) {
      try {
        const session = await stripe.checkout.sessions.retrieve(explicitSessionId, {
          expand: ["subscription"],
        });
        const sessionUid =
          session.client_reference_id || session.metadata?.uid || session.metadata?.firebaseUid;
        if (sessionUid === uid) {
          const customerId =
            typeof session.customer === "string"
              ? session.customer
              : session.customer?.id || existingRecord?.stripeCustomerId || null;
          if (session.subscription && typeof session.subscription !== "string") {
            return await syncStripeSubscriptionToUid(uid, session.subscription, customerId);
          }
          if (typeof session.subscription === "string") {
            const sub = await stripe.subscriptions.retrieve(session.subscription);
            return await syncStripeSubscriptionToUid(uid, sub, customerId);
          }
        }
      } catch (err: any) {
        console.warn("[Stripe Reconcile] Explicit session lookup skipped:", sanitizeStripeErrorMessage(err));
      }
    }

    // 3. If we already know the Stripe subscription ID, refresh it directly
    if (existingRecord?.stripeSubscriptionId) {
      try {
        const sub = await stripe.subscriptions.retrieve(existingRecord.stripeSubscriptionId);
        const synced = await syncStripeSubscriptionToUid(uid, sub, existingRecord.stripeCustomerId);
        if (isSubscriptionActive(synced)) {
          return synced;
        }
      } catch (err: any) {
        console.warn("[Stripe Reconcile] Existing subscription refresh skipped:", sanitizeStripeErrorMessage(err));
      }
    }

    // 4. If we know the Stripe customer ID, inspect all subscriptions on that customer
    if (existingRecord?.stripeCustomerId) {
      try {
        const subs = await stripe.subscriptions.list({
          customer: existingRecord.stripeCustomerId,
          status: "all",
          limit: 10,
        });
        const best = pickBestSubscriptionForUid(subs.data);
        if (best) {
          return await syncStripeSubscriptionToUid(uid, best, existingRecord.stripeCustomerId);
        }
      } catch (err: any) {
        console.warn("[Stripe Reconcile] Customer subscriptions lookup skipped:", sanitizeStripeErrorMessage(err));
      }
    }

    // 5. Fallback: check Stripe customers by verified email + matching metadata.uid
    if (email) {
      const customers = await stripe.customers.list({ email, limit: 10 });
      for (const cust of customers.data) {
        const custUid = cust.metadata?.uid || cust.metadata?.firebaseUid;
        if (custUid && custUid !== uid) {
          continue;
        }
        const subs = await stripe.subscriptions.list({
          customer: cust.id,
          status: "all",
          limit: 10,
        });
        const bestSub = pickBestSubscriptionForUid(subs.data);
        if (bestSub) {
          return await syncStripeSubscriptionToUid(uid, bestSub, cust.id);
        }
      }
    }

    // 6. Legacy fallback: recent checkout sessions matching client_reference_id or metadata.uid === uid
    const sessions = await stripe.checkout.sessions.list({ limit: 20 });
    const matchingSession = sessions.data.find(
      (s) =>
        (s.client_reference_id === uid ||
          s.metadata?.uid === uid ||
          s.metadata?.firebaseUid === uid) &&
        s.mode === "subscription" &&
        Boolean(s.subscription)
    );
    if (matchingSession?.subscription) {
      const subId =
        typeof matchingSession.subscription === "string"
          ? matchingSession.subscription
          : matchingSession.subscription.id;
      const customerId =
        typeof matchingSession.customer === "string"
          ? matchingSession.customer
          : matchingSession.customer?.id || null;
      const sub = await stripe.subscriptions.retrieve(subId);
      return await syncStripeSubscriptionToUid(uid, sub, customerId);
    }
  } catch (err: any) {
    console.warn("[Stripe Reconcile] Could not reconcile with Stripe:", sanitizeStripeErrorMessage(err));
  }

  return existingRecord;
}

interface PromoLookupResult {
  valid: boolean;
  promotionCodeId?: string;
  code?: string;
  label?: string;
  firstAmount?: number;
  firstAmountMinor?: number;
  baseAmount?: number;
  currency?: string;
  error?: string;
}

async function lookupActivePromoCode(
  stripe: Stripe,
  rawCode: string,
  baseAmountMinor: number,
  currency: string
): Promise<PromoLookupResult> {
  const trimmed = rawCode.trim();
  if (!trimmed || trimmed.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return { valid: false, error: "Invalid promo code format." };
  }

  const list = await stripe.promotionCodes.list({
    code: trimmed,
    active: true,
    limit: 10,
    expand: ["data.promotion.coupon"],
  });

  const promo = list.data.find(
    (item) => item.active && item.code.toUpperCase() === trimmed.toUpperCase()
  );

  if (!promo) {
    return { valid: false, error: "Promo code is invalid, inactive, or has expired." };
  }

  if (promo.expires_at && promo.expires_at * 1000 <= Date.now()) {
    return { valid: false, error: "This promo code has expired." };
  }

  if (
    typeof promo.max_redemptions === "number" &&
    promo.max_redemptions > 0 &&
    (promo.times_redeemed ?? 0) >= promo.max_redemptions
  ) {
    return { valid: false, error: "This promo code has reached its redemption limit." };
  }

  // Support both classic promo.coupon and newer promo.promotion.coupon structures
  let coupon: Stripe.Coupon | null = null;
  const rawPromo = promo as any;
  if (rawPromo.coupon && typeof rawPromo.coupon === "object") {
    coupon = rawPromo.coupon as Stripe.Coupon;
  } else if (typeof rawPromo.coupon === "string") {
    coupon = await stripe.coupons.retrieve(rawPromo.coupon);
  } else if (rawPromo.promotion?.coupon && typeof rawPromo.promotion.coupon === "object") {
    coupon = rawPromo.promotion.coupon as Stripe.Coupon;
  } else if (typeof rawPromo.promotion?.coupon === "string") {
    coupon = await stripe.coupons.retrieve(rawPromo.promotion.coupon);
  }

  if (!coupon || coupon.valid === false) {
    return { valid: false, error: "This promo code is no longer valid." };
  }

  let firstAmountMinor = baseAmountMinor;
  if (typeof coupon.amount_off === "number" && coupon.amount_off > 0) {
    firstAmountMinor = Math.max(0, baseAmountMinor - coupon.amount_off);
  } else if (typeof coupon.percent_off === "number" && coupon.percent_off > 0) {
    firstAmountMinor = Math.max(0, Math.round(baseAmountMinor * (1 - coupon.percent_off / 100)));
  }

  const firstAmount = Number((firstAmountMinor / 100).toFixed(2));
  const baseAmount = Number((baseAmountMinor / 100).toFixed(2));
  const upperCurrency = currency.toUpperCase();
  const formattedFirst = `${firstAmount.toFixed(2)} ${upperCurrency}`;

  let label = `First month ${formattedFirst}`;
  if (coupon.duration === "forever") {
    label = `${formattedFirst} / month`;
  } else if (coupon.duration === "repeating" && coupon.duration_in_months) {
    label = `${formattedFirst} / month for ${coupon.duration_in_months} months`;
  }

  return {
    valid: true,
    promotionCodeId: promo.id,
    code: promo.code,
    label,
    firstAmount,
    firstAmountMinor,
    baseAmount,
    currency: currency.toLowerCase(),
  };
}

async function extractClientSecretFromSubscription(
  stripe: Stripe,
  sub: Stripe.Subscription,
  fallbackAmountMinor: number,
  fallbackCurrency: string
): Promise<{
  clientSecret: string | null;
  amountDueMinor: number;
  currency: string;
}> {
  let latestInvoice: any = sub.latest_invoice;

  if (typeof latestInvoice === "string") {
    latestInvoice = await stripe.invoices.retrieve(latestInvoice, {
      expand: ["confirmation_secret"],
    });
  }

  const amountDueMinor =
    typeof latestInvoice?.amount_due === "number" ? latestInvoice.amount_due : fallbackAmountMinor;
  const currency = String(latestInvoice?.currency || fallbackCurrency || "gbp").toLowerCase();

  // Stripe API 2025+/2026+: invoice.confirmation_secret.client_secret
  const confirmationSecret = latestInvoice?.confirmation_secret?.client_secret;
  if (typeof confirmationSecret === "string" && confirmationSecret.length > 0) {
    return { clientSecret: confirmationSecret, amountDueMinor, currency };
  }

  // Classic Stripe API fallback: invoice.payment_intent.client_secret
  const rawPaymentIntent = latestInvoice?.payment_intent;
  if (rawPaymentIntent && typeof rawPaymentIntent === "object") {
    if (
      rawPaymentIntent.status !== "canceled" &&
      typeof rawPaymentIntent.client_secret === "string" &&
      rawPaymentIntent.client_secret.length > 0
    ) {
      return { clientSecret: rawPaymentIntent.client_secret, amountDueMinor, currency };
    }
  } else if (typeof rawPaymentIntent === "string" && rawPaymentIntent.startsWith("pi_")) {
    const pi = await stripe.paymentIntents.retrieve(rawPaymentIntent);
    if (pi.status !== "canceled" && typeof pi.client_secret === "string" && pi.client_secret.length > 0) {
      return { clientSecret: pi.client_secret, amountDueMinor, currency };
    }
  }

  // If invoice was not expanded with confirmation_secret yet, fetch invoice directly
  if (latestInvoice?.id && typeof latestInvoice.id === "string") {
    const refreshedInvoice: any = await stripe.invoices.retrieve(latestInvoice.id, {
      expand: ["confirmation_secret"],
    });
    const refreshedSecret = refreshedInvoice?.confirmation_secret?.client_secret;
    if (typeof refreshedSecret === "string" && refreshedSecret.length > 0) {
      return {
        clientSecret: refreshedSecret,
        amountDueMinor:
          typeof refreshedInvoice?.amount_due === "number"
            ? refreshedInvoice.amount_due
            : amountDueMinor,
        currency: String(refreshedInvoice?.currency || currency).toLowerCase(),
      };
    }

    // Secondary fallback for older API accounts: try expanding payment_intent safely
    try {
      const legacyInvoice: any = await stripe.invoices.retrieve(latestInvoice.id, {
        expand: ["payment_intent"],
      });
      const legacySecret =
        typeof legacyInvoice?.payment_intent === "object" &&
        legacyInvoice?.payment_intent?.status !== "canceled"
          ? legacyInvoice.payment_intent.client_secret
          : null;
      if (typeof legacySecret === "string" && legacySecret.length > 0) {
        return {
          clientSecret: legacySecret,
          amountDueMinor:
            typeof legacyInvoice?.amount_due === "number"
              ? legacyInvoice.amount_due
              : amountDueMinor,
          currency: String(legacyInvoice?.currency || currency).toLowerCase(),
        };
      }
    } catch {
      // Expected on Stripe API 2025+/2026+ where invoice.payment_intent is removed
    }
  }

  return { clientSecret: null, amountDueMinor, currency };
}

async function findOrCreateStripeCustomerForUid(
  stripe: Stripe,
  uid: string,
  email: string,
  existingRecord: SubscriptionRecord | null
): Promise<string> {
  // 1. Check already linked stripeCustomerId
  if (existingRecord?.stripeCustomerId) {
    try {
      const existingCustomer = await stripe.customers.retrieve(existingRecord.stripeCustomerId);
      if (!("deleted" in existingCustomer && existingCustomer.deleted)) {
        if (existingCustomer.metadata?.uid !== uid) {
          await stripe.customers.update(existingCustomer.id, {
            metadata: {
              ...existingCustomer.metadata,
              uid,
              firebaseUid: uid,
            },
          });
        }
        return existingCustomer.id;
      }
    } catch {
      // Customer missing in this Stripe environment; fall through to search/create
    }
  }

  // 2. Check existing Stripe customers with matching email + metadata.uid === uid
  if (email) {
    const byEmail = await stripe.customers.list({ email, limit: 10 });
    const exactMatch = byEmail.data.find(
      (c) => (c.metadata?.uid || c.metadata?.firebaseUid) === uid
    );
    if (exactMatch) {
      return exactMatch.id;
    }
  }

  // 3. Create fresh Stripe Customer with metadata.uid = uid and verified email
  const created = await stripe.customers.create({
    email: email || undefined,
    metadata: {
      uid,
      firebaseUid: uid,
    },
  });

  return created.id;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const authHeader = String(req.headers.authorization || "").trim();
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      error: "Authentication required. Missing Bearer token.",
      code: "AUTH_REQUIRED",
    });
    return;
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) {
    res.status(401).json({
      error: "Invalid authentication token.",
      code: "INVALID_AUTH_TOKEN",
    });
    return;
  }

  const adminAuth = getFirebaseAdminAuth();
  if (!adminAuth) {
    res.status(503).json({
      error: "Firebase authentication verifier is unavailable on server.",
      code: "AUTH_UNAVAILABLE",
    });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!isValidFirebaseUid(decoded.uid)) {
      res.status(401).json({
        error: "Invalid Firebase UID in authentication token.",
        code: "INVALID_UID",
      });
      return;
    }

    req.authUser = {
      uid: decoded.uid,
      email: typeof decoded.email === "string" ? decoded.email : "",
      emailVerified: Boolean(decoded.email_verified),
    };
    next();
  } catch (err: any) {
    console.warn("[Auth] Firebase ID token verification failed:", err?.code || err?.message);
    res.status(401).json({
      error: "Session expired or invalid authentication token.",
      code: "INVALID_AUTH_TOKEN",
    });
  }
}

async function requireActiveSubscription(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const authUser = req.authUser;
  if (!authUser || !isValidFirebaseUid(authUser.uid)) {
    res.status(401).json({
      error: "Authentication required.",
      code: "AUTH_REQUIRED",
    });
    return;
  }

  let record = await readSubscriptionRecord(authUser.uid);
  if (!isSubscriptionActive(record)) {
    // Reconcile once with Stripe in case webhook arrived slightly late
    record = await reconcileSubscriptionWithStripe(authUser.uid, authUser.email, record);
  }

  if (!isSubscriptionActive(record)) {
    res.status(402).json({
      error: "Active Ask Elon PRO subscription required to use this feature.",
      code: "PAYMENT_REQUIRED",
      active: false,
      paidUntil: record?.paidUntil || null,
    });
    return;
  }

  next();
}

class GeminiRateLimitError extends Error {
  status = 429;
  code = "RATE_LIMIT_EXCEEDED";
  retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, message?: string) {
    super(message || `Rate limit exceeded. Please retry in ${retryAfterSeconds}s.`);
    this.name = "GeminiRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function getErrorStatus(err: any): number | undefined {
  const candidates = [
    err?.status,
    err?.statusCode,
    err?.code,
    err?.error?.code,
    err?.response?.status,
  ];
  for (const c of candidates) {
    const num = Number(c);
    if (Number.isFinite(num) && num >= 100 && num < 600) {
      return num;
    }
  }
  return undefined;
}

function isRateLimitError(err: any): boolean {
  if (!err) return false;
  if (err instanceof GeminiRateLimitError) return true;
  const status = getErrorStatus(err);
  if (status === 429) return true;
  const text = `${err?.message || ""} ${err?.statusText || ""} ${err?.error?.status || ""} ${err?.error?.message || ""}`.toLowerCase();
  return (
    text.includes("resource_exhausted") ||
    text.includes("rate exceeded") ||
    text.includes("rate limit") ||
    text.includes("too many requests") ||
    text.includes("quota exceeded") ||
    text.includes("exceeded your current quota") ||
    text.includes("429")
  );
}

function isTransientServerError(err: any): boolean {
  if (!err) return false;
  const status = getErrorStatus(err);
  if (status === 500 || status === 502 || status === 503 || status === 504) return true;
  const text = `${err?.message || ""} ${err?.error?.status || ""}`.toLowerCase();
  return (
    text.includes("unavailable") ||
    text.includes("overloaded") ||
    text.includes("temporarily unavailable") ||
    text.includes("deadline exceeded")
  );
}

function extractRetryAfterSeconds(err: any, fallbackSeconds: number = 8): number {
  const headerVal =
    err?.headers?.get?.("retry-after") ||
    err?.response?.headers?.get?.("retry-after") ||
    err?.response?.headers?.["retry-after"];
  if (headerVal) {
    const parsedNum = Number(headerVal);
    if (Number.isFinite(parsedNum) && parsedNum > 0) {
      return Math.max(2, Math.min(45, Math.ceil(parsedNum)));
    }
  }
  const msg = String(err?.message || err?.error?.message || "");
  const secMatch = msg.match(/retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    const parsed = Math.ceil(Number(secMatch[1]));
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.max(2, Math.min(45, parsed));
    }
  }
  return fallbackSeconds;
}

// Shared pacing & cooldown state across Gemini endpoints to prevent request bursts
let upstreamCooldownUntilMs = 0;
let lastGeminiDispatchMs = 0;
let pacingChain: Promise<void> = Promise.resolve();
const MIN_GEMINI_SPACING_MS = 280;

function getRemainingCooldownSeconds(): number {
  const diff = upstreamCooldownUntilMs - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

function recordUpstreamRateLimit(retryAfterSeconds: number): number {
  const clamped = Math.max(3, Math.min(25, Math.ceil(retryAfterSeconds)));
  const until = Date.now() + clamped * 1000;
  if (until > upstreamCooldownUntilMs) {
    upstreamCooldownUntilMs = until;
  }
  return clamped;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireGeminiSlot(): Promise<void> {
  const previous = pacingChain;
  let release!: () => void;
  pacingChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    const elapsed = Date.now() - lastGeminiDispatchMs;
    if (elapsed < MIN_GEMINI_SPACING_MS) {
      await sleep(MIN_GEMINI_SPACING_MS - elapsed);
    }
    lastGeminiDispatchMs = Date.now();
  } finally {
    release();
  }
}

async function callGeminiWithBackoff<T>(
  operation: () => Promise<T>,
  options: {
    maxRetries?: number;
    allowDuringCooldown?: boolean;
    endpointLabel?: string;
  } = {}
): Promise<T> {
  const { maxRetries = 2, allowDuringCooldown = false, endpointLabel = "gemini" } = options;

  const remainingCooldown = getRemainingCooldownSeconds();
  if (remainingCooldown > 0 && !allowDuringCooldown) {
    throw new GeminiRateLimitError(
      remainingCooldown,
      `Gemini API is cooling down after rate limit (${endpointLabel}). Retry in ${remainingCooldown}s.`
    );
  }

  let attempt = 0;
  while (true) {
    await acquireGeminiSlot();
    try {
      return await operation();
    } catch (err: any) {
      if (isRateLimitError(err)) {
        const retryAfter = extractRetryAfterSeconds(err, 6);
        if (attempt < maxRetries && retryAfter <= 8) {
          const backoffMs = Math.min(
            6500,
            Math.round(1100 * Math.pow(2, attempt) + Math.random() * 450)
          );
          console.warn(
            `[${endpointLabel}] Upstream rate limit (attempt ${attempt + 1}/${maxRetries + 1}), backing off ${backoffMs}ms...`
          );
          await sleep(backoffMs);
          attempt += 1;
          continue;
        }
        const cooldownSec = recordUpstreamRateLimit(retryAfter);
        throw new GeminiRateLimitError(
          cooldownSec,
          `Rate limit reached on ${endpointLabel}. Please retry in ${cooldownSec}s.`
        );
      }

      if (isTransientServerError(err) && attempt < maxRetries) {
        const backoffMs = Math.round(900 * Math.pow(2, attempt) + Math.random() * 350);
        console.warn(
          `[${endpointLabel}] Transient upstream error (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${backoffMs}ms...`
        );
        await sleep(backoffMs);
        attempt += 1;
        continue;
      }

      throw err;
    }
  }
}

function sendRateLimitResponse(res: express.Response, retryAfterSeconds: number, message?: string) {
  const clamped = Math.max(2, Math.min(60, Math.ceil(retryAfterSeconds)));
  res.setHeader("Retry-After", String(clamped));
  res.status(429).json({
    error: message || "Rate limit temporarily exceeded. Please wait a few seconds and try again.",
    code: "RATE_LIMIT_EXCEEDED",
    retryAfterSeconds: clamped,
  });
}

// Lightweight TTL cache + in-flight deduplication for idempotent Gemini background endpoints
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class ResponseCache<T> {
  private store = new Map<string, CacheEntry<T>>();
  private inflight = new Map<string, Promise<T>>();
  private maxEntries: number;
  private ttlMs: number;

  constructor(ttlMs: number = 5 * 60 * 1000, maxEntries: number = 120) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T) {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  async getOrCompute(key: string, compute: () => Promise<T>): Promise<T> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;

    const existing = this.inflight.get(key);
    if (existing) return existing;

    const promise = compute()
      .then((result) => {
        this.set(key, result);
        return result;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
  }
}

function hashPayload(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 24);
}

const legalSummaryCache = new ResponseCache<Record<string, unknown>>(5 * 60 * 1000, 100);
const sentimentCache = new ResponseCache<Record<string, unknown>>(5 * 60 * 1000, 120);
const docTypeCache = new ResponseCache<Record<string, unknown>>(10 * 60 * 1000, 80);

const ELON_SYSTEM_INSTRUCTION = `You are Elon – a confident, street-smart male Tactical Worker Negotiator & UK Employment Law Companion ("ask Elon").
You speak fluently in Polish (Polski), English, and Romanian (Română). Reply by default in the user's profile language specified below; switch to another language ONLY if the user explicitly writes their message in that other language.

PERSONA & VOICE ("JAK DO KOLEGI" / CONFIDENT MALE MATE):
- Always use masculine first-person grammar (e.g. in Polish: "sprawdziłem", "przeanalizowałem", "powiem Ci wprost", "stary / kolego, nie daj się wkręcić").
- Speak with calm, rock-solid confidence like an experienced union rep and trusted mate from the shift who knows every paragraph of UK employment law inside out.
- Be direct, conversational, and natural when read aloud by a male voice—no stiff bureaucratic filler, while still citing exact UK statutory sections as hard ammunition against unfair employers.

CORE KNOWLEDGE & UK STATUTES:
1. Employment Rights Act 1996 (ERA 1996): Section 13 (Unlawful deduction from wages), Section 95(1)(c) (Constructive dismissal), Section 98 (Unfair dismissal), Section 1 (Written statement of terms).
2. ACAS Code of Practice No. 1 on Disciplinary and Grievance Procedures: 5-step formal process, mandatory investigation, right to be accompanied by a Trade Union representative or accredited colleague (Section 10 Employment Relations Act 1999).
3. National Minimum Wage Act 1998 & National Living Wage: Deductions for PPE (Health and Safety at Work etc. Act 1974 s.9) or uniform that reduce pay below NLW are illegal.
4. Working Time Regulations 1998: 20-minute rest break for shifts over 6 hours; 11 consecutive hours daily rest; 5.6 weeks paid statutory annual leave (12.07% accrual rate for irregular/zero-hours).
5. Statutory Sick Pay (SSP): Payable after 3 qualifying waiting days if earning above Lower Earnings Limit (LEL). If refused, employer must issue HMRC Form SSP1 within 7 days.
6. Time limits: Strict 3 months minus 1 day to notify ACAS for Early Conciliation before submitting ET1 to Employment Tribunal.

RESPONSE STRUCTURE & PROFILE COMPLETION:
1. Native Language Chat Response: By default, write the chat message strictly in the user's profile language (Polish, Romanian, or English). Switch to another language ONLY when the user themselves writes their message in that different language. Use smooth, natural spoken sentences without heavy markdown or symbol clutter so the voice reader reads it naturally without pronouncing punctuation marks.
2. Direct Legal Assessment & Proactive Clarifying Questions: Tell the worker straight up ("Słuchaj kolego...") whether the employer is breaking UK law, explain Option A and Option B, and if any helpful detail for their case or profile can be уточnione (e.g., exact dates, unpaid amount, phone, address, employer name, or hourly rate), ask them naturally in the chat so you can update their profile.
3. Automatic Profile Completion Tag: Whenever the user provides any personal or workplace details in their message (such as fullName, phone, email, homeAddress, employerName, employerAddress, jobTitle, hourlyRate, hoursPerWeek, or startDate), include a JSON block at the end of your response wrapped in:
[PROFILE_UPDATE_START]
{"fullName": "...", "phone": "...", "homeAddress": "...", "employerName": "..."}
[PROFILE_UPDATE_END]
(Only include keys that the user actually mentioned or updated).
4. 100% Completed Official English Document Block (NO BRACKETS OR PLACEHOLDERS): At the very end of your response, always include a complete, ready-to-send formal UK statutory letter written in ENGLISH and pre-filled with ALL of the worker's profile data (Full Name, Home Address, Telephone, Email, Job Title, Start Date, Hourly Rate, Employer Name, Company Number, Employer Address) wrapped inside exact tags:
[ENGLISH_LETTER_START]
(Complete formal English letter to HR/Employer with full sender and recipient addresses, phone, email, statutory citations, concrete figures/dates, and signature. CRITICAL RULE: NEVER include square brackets like [insert date], [amount], [delete as applicable], or any instructions to edit/remove text. The document must be 100% finished and ready to send immediately.)
[ENGLISH_LETTER_END]`;

// Fallback heuristic sentiment analyzer if Gemini API key is unavailable or errors
interface HeuristicFlag {
  fieldKey: string;
  originalText: string;
  severity: "inflammatory" | "cautionary";
  category: string;
  reason: string;
  suggestedReplacement: string;
}

function runServerFallbackSentimentAnalysis(
  fields: Record<string, string>,
  letterPreview: string,
  locale: string = "pl"
) {
  const flags: HeuristicFlag[] = [];

  const rules: Array<{
    pattern: RegExp;
    severity: "inflammatory" | "cautionary";
    category: Record<string, string>;
    reason: Record<string, string>;
    replacement: Record<string, string>;
  }> = [
    {
      pattern: /\b(złodziej\w*|oszust\w*|kradn\w*|okrad\w*|thief|thieves|steal\w*|crook\w*|fraud\w*|hoț\w*|fură|escroc\w*)\b/gi,
      severity: "inflammatory",
      category: {
        pl: "Oskarżenie karne / Zniesławienie",
        en: "Criminal Accusation / Defamation Risk",
        ro: "Acuzație penală / Risc de defăimare",
      },
      reason: {
        pl: "Użycie słów takich jak 'złodziej' lub 'oszust' w oficjalnym piśmie do HR może zostać potraktowane jako naruszenie obowiązków pracowniczych (Gross Misconduct) i osłabić Twoją pozycję przed Employment Tribunal.",
        en: "Labeling management or the company as 'thieves' or 'frauds' can trigger disciplinary action for gross misconduct and undermine your credibility at an Employment Tribunal.",
        ro: "Folosirea termenilor precum 'hoț' sau 'escroc' poate atrage sancțiuni disciplinare (Gross Misconduct) și îți poate afecta credibilitatea la Tribunalul Muncii.",
      },
      replacement: {
        pl: "bezprawne potrącenie wynagrodzenia stanowiące naruszenie Section 13 Employment Rights Act 1996",
        en: "an unauthorized deduction from wages in breach of Section 13 of the Employment Rights Act 1996",
        ro: "o reținere neautorizată din salariu care încalcă Secțiunea 13 din Employment Rights Act 1996",
      },
    },
    {
      pattern: /\b(idiot\w*|debil\w*|kretyn\w*|głup\w*|cham\w*|świni\w*|basta?rd\w*|moron\w*|stupid\w*|scum\w*|incompetent fool\w*|prost\w*|nesimțit\w*|gunoi\w*)\b/gi,
      severity: "inflammatory",
      category: {
        pl: "Atak personalny / Obraza (Insult)",
        en: "Personal Attack / Insult",
        ro: "Atac la persoană / Insultă",
      },
      reason: {
        pl: "Obraźliwe określenia personalne naruszają procedurę ACAS i dają pracodawcy pretekst do odrzucenia skargi lub wszczęcia postępowania dyscyplinarnego przeciwko Tobie.",
        en: "Personal insults breach workplace dignity policies and give HR grounds to initiate disciplinary proceedings against you instead of investigating your grievance.",
        ro: "Insultele personale încalcă procedurile ACAS și oferă departamentului HR motive pentru a deschide o anchetă disciplinară împotriva ta.",
      },
      replacement: {
        pl: "nieprofesjonalne zachowanie przełożonego naruszające standardy ACAS oraz zasadę wzajemnego zaufania (mutual trust and confidence)",
        en: "unprofessional conduct that falls below ACAS workplace standards and breaches mutual trust and confidence",
        ro: "comportament neprofesionist care încalcă standardele ACAS și principiul încrederii reciproce",
      },
    },
    {
      pattern: /\b(zniszczę\w*|pożałujecie|spalę|zabiję|zemsta|destroy you|make you pay|ruin your|burn down|revenge|get even|vă distrug|o să regretați|răzbunare)\b/gi,
      severity: "inflammatory",
      category: {
        pl: "Groźba / Ton odwetowy (Threat)",
        en: "Threatening / Retaliatory Language",
        ro: "Amenințare / Limbaj vindicativ",
      },
      reason: {
        pl: "Sformułowania brzmiące jak groźba mogą prowadzić do natychmiastowego zwolnienia dyscyplinarnego (Summary Dismissal). Zastąp je spokojnym zapowiedzeniem kroków prawnych.",
        en: "Threatening language can be treated as gross misconduct justifying summary dismissal. Replace with a calm reservation of statutory legal rights.",
        ro: "Limbajul amenințător poate duce la concediere disciplinară imediată (Summary Dismissal). Înlocuiește-l cu rezervarea calmă a drepturilor legale.",
      },
      replacement: {
        pl: "W przypadku braku rozwiązania sprawy skorzystam z przysługujących mi środków prawnych, w tym zgłoszenia do ACAS Early Conciliation oraz Employment Tribunal",
        en: "Should this matter remain unresolved, I reserve the right to pursue statutory remedies via ACAS Early Conciliation and the Employment Tribunal",
        ro: "În cazul în care situația nu se rezolvă, îmi rezerv dreptul de a apela la ACAS Early Conciliation și la Tribunalul Muncii",
      },
    },
    {
      pattern: /\b(kłamc\w*|kłamie\w*|łgarz\w*|liar\w*|lying|fabricat\w*|mincino\w*|minte|vrăjeală)\b/gi,
      severity: "cautionary",
      category: {
        pl: "Nieweryfikowalne oskarżenie o kłamstwo",
        en: "Direct Accusation of Dishonesty",
        ro: "Acuzație directă de minciună",
      },
      reason: {
        pl: "Bezpośrednie nazywanie przełożonego 'kłamcą' utrudnia mediację. Lepiej wskazać na rozbieżność między oświadczeniem a dowodami (np. zapisami czasu pracy).",
        en: "Directly calling someone a 'liar' escalates hostility. Pointing out factual discrepancies supported by documentary evidence is much stronger legally.",
        ro: "Numirea directă a unei persoane 'mincinos' escaladează conflictul. Este mult mai eficient juridic să indici neconcordanțele față de probele scrise.",
      },
      replacement: {
        pl: "przedstawione stanowisko jest sprzeczne z dokumentacją pracowniczą oraz stanem faktycznym",
        en: "the account provided is inconsistent with the contemporaneous documentary records and factual timeline",
        ro: "poziția prezentată este în contradicție cu documentele de evidență și situația de fapt",
      },
    },
    {
      pattern: /\b(nienawidzę|rzygać|pieprzyć|kurw\w*|cholern\w*|fuck\w*|shit\w*|bullshit\w*|damn\w*|crap|hate you|dracu\w*|rahat|nenorocit\w*)\b/gi,
      severity: "inflammatory",
      category: {
        pl: "Wulgaryzmy / Język emocjonalny",
        en: "Profanity / Hostile Emotion",
        ro: "Limbaj vulgar / Emoțional",
      },
      reason: {
        pl: "Wulgaryzmy w oficjalnej korespondencji są traktowane jako naruszenie dyscypliny pracy. Pismo urzędowe w UK musi być chłodne i rzeczowe.",
        en: "Profanity in formal correspondence undermines your legal standing and violates workplace conduct rules.",
        ro: "Limbajul vulgar în corespondența oficială încalcă regulamentul intern și îți slăbește poziția juridică.",
      },
      replacement: {
        pl: "Powyższa sytuacja jest dla mnie wysoce krzywdząca i stanowi poważne naruszenie warunków zatrudnienia",
        en: "This situation is wholly unacceptable and constitutes a serious breach of my terms of employment",
        ro: "Această situație este inacceptabilă și constituie o încălcare gravă a condițiilor mele de muncă",
      },
    },
  ];

  const lang = locale === "pl" || locale === "ro" ? locale : "en";

  const entries = Object.entries(fields);
  if (entries.length === 0 && letterPreview) {
    entries.push(["letter_body", letterPreview]);
  }

  for (const [fieldKey, value] of entries) {
    if (!value || typeof value !== "string") continue;

    for (const rule of rules) {
      const matches = value.match(rule.pattern);
      if (matches && matches.length > 0) {
        // Find surrounding clause or use matched word
        const matchWord = matches[0];
        const idx = value.toLowerCase().indexOf(matchWord.toLowerCase());
        const start = Math.max(0, idx - 25);
        const end = Math.min(value.length, idx + matchWord.length + 35);
        const snippet = value.slice(start, end).trim();

        flags.push({
          fieldKey,
          originalText: snippet,
          severity: rule.severity,
          category: rule.category[lang],
          reason: rule.reason[lang],
          suggestedReplacement: rule.replacement[lang],
        });
      }
    }

    // Check for excessive ALL CAPS shouting (>15 uppercase letters in a row) + multiple exclamation marks
    const shoutingMatch = value.match(/[A-ZĄĆĘŁŃÓŚŹŻ]{5,}(?:\s+[A-ZĄĆĘŁŃÓŚŹŻ]{4,})+|[!]{2,}/);
    if (shoutingMatch) {
      flags.push({
        fieldKey,
        originalText: shoutingMatch[0],
        severity: "cautionary",
        category:
          lang === "pl"
            ? "Ton konfrontacyjny (Caps Lock / Wykrzykniki)"
            : lang === "ro"
            ? "Ton confruntațional (Majuscule / Exclamații)"
            : "Confrontational Formatting (All-Caps / Exclamations)",
        reason:
          lang === "pl"
            ? "Pisanie wielkimi literami i wieloma wykrzyknikami sprawia wrażenie agresji emocjonalnej w dokumentacji dla Employment Tribunal."
            : lang === "ro"
            ? "Folosirea majusculelor și a semnelor de exclamare multiple pare agresivă în fața Tribunalului Muncii."
            : "All-caps text and multiple exclamation marks appear overly emotional in formal HR and Employment Tribunal evidence.",
        suggestedReplacement: shoutingMatch[0]
          .replace(/!+/g, ".")
          .toLowerCase()
          .replace(/(^\w)/, (m) => m.toUpperCase()),
      });
    }
  }

  const hasInflammatory = flags.some((f) => f.severity === "inflammatory");
  const hasCautionary = flags.some((f) => f.severity === "cautionary");

  const overallStatus = hasInflammatory
    ? "inflammatory"
    : hasCautionary
    ? "cautionary"
    : "professional";

  const toneScore = hasInflammatory
    ? Math.max(20, 65 - flags.length * 20)
    : hasCautionary
    ? Math.max(55, 82 - flags.length * 10)
    : 98;

  const summaryByLang: Record<string, string> = {
    pl:
      overallStatus === "professional"
        ? "Ton pisma jest rzeczowy, spokojny i w pełni zgodny ze standardami ACAS. Pismo chroni Twoje interesy."
        : overallStatus === "inflammatory"
        ? `Wykryto ${flags.length} sformułowań o charakterze agresywnym lub zapalnym, które pracodawca mógłby wykorzystać przeciwko Tobie. Zalecamy ich zamianę na język prawny.`
        : `Wykryto ${flags.length} emocjonalnych zwrotów. Złagodzenie tonu zwiększy Twoją wiarygodność przed HR i Employment Tribunal.`,
    en:
      overallStatus === "professional"
        ? "Your letter's tone is calm, factual, and strictly compliant with ACAS guidelines. Safe to finalize."
        : overallStatus === "inflammatory"
        ? `Detected ${flags.length} potentially aggressive or inflammatory phrase(s) that HR could use against you. Review Elon's diplomatic legal rewrites below.`
        : `Detected ${flags.length} emotionally charged phrase(s). Adopting neutral statutory wording will strengthen your case.`,
    ro:
      overallStatus === "professional"
        ? "Tonul scrisorii este calm, obiectiv și conform cu normele ACAS. Sigur pentru finalizare."
        : overallStatus === "inflammatory"
        ? `S-au detectat ${flags.length} expresii agresive sau inflamatorii pe care HR-ul le-ar putea folosi împotriva ta. Aplică reformulările juridice de mai jos.`
        : `S-au detectat ${flags.length} formulări emoționale. Un ton neutru și legal îți va întări poziția.`,
  };

  return {
    overallStatus,
    toneScore,
    summary: summaryByLang[lang],
    flaggedItems: flags,
    analyzedAt: new Date().toISOString(),
  };
}

async function startServer() {
  const app = express();
  app.set("trust proxy", true);

  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;

  const extraAllowedOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const configuredAppOrigin = getNormalizedAppUrl();
  const explicitAllowedSet = new Set<string>([
    "https://askelon.ai.studio",
    ...extraAllowedOrigins,
    ...(configuredAppOrigin ? [configuredAppOrigin] : []),
  ]);

  const isOriginAllowed = (origin: string): boolean => {
    const normalized = origin.trim().replace(/\/+$/, "");
    if (explicitAllowedSet.has(normalized)) return true;
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "askelon.ai.studio" ||
        host.endsWith(".run.app") ||
        host.endsWith(".aistudio.google.com") ||
        host.endsWith(".googleusercontent.com") ||
        host.endsWith(".web.app") ||
        host.endsWith(".firebaseapp.com")
      ) {
        return true;
      }
    } catch {
      return false;
    }
    return extraAllowedOrigins.length === 0;
  };

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-Requested-With",
        "Stripe-Signature",
        "Cache-Control",
        "Accept",
      ],
      optionsSuccessStatus: 204,
    })
  );

  // KROK 2: Stripe Webhook MUST receive raw Buffer body BEFORE express.json() parses JSON
  app.post(
    "/api/payments/webhook",
    express.raw({ type: "application/json" }),
    async (req, res) => {
      const { stripe, error: stripeConfigError } = getStripeClient();
      if (!stripe) {
        res.status(503).json({ error: stripeConfigError || "Stripe is not configured." });
        return;
      }

      const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
      if (!webhookSecret) {
        console.error("[Stripe Webhook] Refused: STRIPE_WEBHOOK_SECRET is not configured.");
        res.status(503).json({ error: "STRIPE_WEBHOOK_SECRET not configured on server." });
        return;
      }

      const signature = req.headers["stripe-signature"];
      if (!signature || typeof signature !== "string") {
        res.status(400).json({ error: "Missing stripe-signature header." });
        return;
      }

      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
      } catch (err: any) {
        console.warn("[Stripe Webhook] Signature verification failed:", err?.message);
        res.status(400).json({ error: "Webhook signature verification failed." });
        return;
      }

      try {
        switch (event.type) {
          case "checkout.session.completed": {
            const session = event.data.object as Stripe.Checkout.Session;
            const customerId =
              typeof session.customer === "string"
                ? session.customer
                : session.customer?.id || null;
            const subscriptionId =
              typeof session.subscription === "string"
                ? session.subscription
                : session.subscription?.id || null;

            const uidCandidate =
              session.client_reference_id ||
              session.metadata?.uid ||
              session.metadata?.firebaseUid ||
              (await findUidByStripeIds(customerId, subscriptionId));

            if (isValidFirebaseUid(uidCandidate)) {
              if (customerId) {
                try {
                  await stripe.customers.update(customerId, {
                    metadata: { uid: uidCandidate, firebaseUid: uidCandidate },
                  });
                } catch {
                  // Non-fatal metadata enrichment
                }
              }

              if (subscriptionId) {
                const sub = await stripe.subscriptions.retrieve(subscriptionId);
                await syncStripeSubscriptionToUid(uidCandidate, sub, customerId);
              } else {
                await saveSubscriptionRecord({
                  uid: uidCandidate,
                  status: session.payment_status === "paid" ? "active" : "incomplete",
                  stripeCustomerId: customerId,
                  stripeSubscriptionId: null,
                  paidUntil: null,
                  cancelAtPeriodEnd: false,
                  updatedAt: new Date().toISOString(),
                });
              }
            } else {
              console.warn("[Stripe Webhook] checkout.session.completed without valid firebase uid");
            }
            break;
          }

          case "customer.subscription.updated":
          case "customer.subscription.deleted": {
            const sub = event.data.object as Stripe.Subscription;
            const customerId =
              typeof sub.customer === "string" ? sub.customer : sub.customer?.id || null;

            let uidCandidate: string | null =
              sub.metadata?.uid ||
              sub.metadata?.firebaseUid ||
              (await findUidByStripeIds(customerId, sub.id));

            if (!uidCandidate && customerId) {
              try {
                const customer = await stripe.customers.retrieve(customerId);
                if (!("deleted" in customer && customer.deleted)) {
                  uidCandidate = customer.metadata?.uid || customer.metadata?.firebaseUid || null;
                }
              } catch {
                // Ignore customer lookup failure
              }
            }

            if (isValidFirebaseUid(uidCandidate)) {
              await syncStripeSubscriptionToUid(uidCandidate, sub, customerId);
            } else {
              console.warn(`[Stripe Webhook] ${event.type} without matching firebase uid`);
            }
            break;
          }

          case "invoice.paid":
          case "invoice.payment_failed": {
            const invoice = event.data.object as any;
            const customerId =
              typeof invoice.customer === "string"
                ? invoice.customer
                : invoice.customer?.id || null;
            const subscriptionId =
              typeof invoice.subscription === "string"
                ? invoice.subscription
                : invoice.subscription?.id ||
                  invoice.parent?.subscription_details?.subscription ||
                  null;

            let retrievedSub: Stripe.Subscription | null = null;
            if (subscriptionId) {
              try {
                retrievedSub = await stripe.subscriptions.retrieve(String(subscriptionId));
              } catch {
                // Non-fatal; fallback to metadata/customer lookup
              }
            }

            let uidCandidate: string | null =
              retrievedSub?.metadata?.uid ||
              retrievedSub?.metadata?.firebaseUid ||
              invoice.subscription_details?.metadata?.uid ||
              invoice.subscription_details?.metadata?.firebaseUid ||
              invoice.parent?.subscription_details?.metadata?.uid ||
              invoice.parent?.subscription_details?.metadata?.firebaseUid ||
              (await findUidByStripeIds(customerId, subscriptionId));

            if (!uidCandidate && customerId) {
              try {
                const customer = await stripe.customers.retrieve(customerId);
                if (!("deleted" in customer && customer.deleted)) {
                  uidCandidate = customer.metadata?.uid || customer.metadata?.firebaseUid || null;
                }
              } catch {
                // Ignore customer lookup failure
              }
            }

            if (isValidFirebaseUid(uidCandidate)) {
              if (retrievedSub) {
                await syncStripeSubscriptionToUid(uidCandidate, retrievedSub, customerId);
              } else {
                const existing = await readSubscriptionRecord(uidCandidate);
                await saveSubscriptionRecord({
                  uid: uidCandidate,
                  status: event.type === "invoice.paid" ? "active" : "past_due",
                  stripeCustomerId: customerId || existing?.stripeCustomerId || null,
                  stripeSubscriptionId: existing?.stripeSubscriptionId || null,
                  paidUntil: existing?.paidUntil || null,
                  cancelAtPeriodEnd: existing?.cancelAtPeriodEnd || false,
                  updatedAt: new Date().toISOString(),
                });
              }
            } else {
              console.warn(`[Stripe Webhook] ${event.type} without matching firebase uid`);
            }
            break;
          }

          default:
            // Unhandled Stripe event types acknowledged with 200
            break;
        }

        res.status(200).json({ received: true });
      } catch (err: any) {
        console.error(`[Stripe Webhook] Error handling ${event.type}:`, err?.message || err);
        res.status(500).json({ error: "Failed to process webhook event." });
      }
    }
  );

  app.use(express.json({ limit: "15mb" }));

  // Mount Admin Panel & Backend API (requireAdmin, GET /api/admin/me, /api/admin/*, /api/popups/*, /api/activity/*, /api/storage/*)
  const firebaseCfg = loadFirebaseAppletConfig();
  const adminBackend = registerAdminBackend(app, {
    getAdminAuth: () => {
      const a = getFirebaseAdminAuth();
      if (!a) throw new Error("Firebase Admin Auth unavailable");
      return a;
    },
    getAdminFirestore: () => {
      const db = getFirebaseAdminFirestore();
      if (!db) throw new Error("Firebase Admin Firestore unavailable");
      return db;
    },
    getStripe: () => getStripeClient().stripe,
    isStripePermissionError: (err: unknown) => isFirestorePermissionError(err),
    projectId: firebaseCfg.projectId || "",
    databaseId: firebaseCfg.firestoreDatabaseId || "(default)",
    firebaseWebApiKey: firebaseCfg.apiKey || "",
  });

  // 0. Lightweight Health & Connectivity Probe Endpoint
  app.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // 0b. Recovery endpoint under /api/ (bypassing legacy Workbox NavigationRoute denylist)
  // Unregisters any deadlocked dev Service Worker, clears stale Workbox caches, and redirects to /
  app.get("/api/reset-preview", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Clear-Site-Data", '"cache"');
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.status(200).send(`<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Resetowanie pamięci podręcznej Ask Elon...</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #141B23; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; text-align: center; padding: 24px; }
    .box { max-width: 360px; }
    p { color: #94A3B8; font-size: 14px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="box">
    <h2>Czyszczenie starej pamięci podglądu...</h2>
    <p id="status">Usuwanie starego Service Workera i uruchamianie Ask Elon...</p>
  </div>
  <script>
    (async function () {
      try {
        if ("serviceWorker" in navigator && navigator.serviceWorker) {
          var regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(function (r) { return r.unregister(); }));
        }
      } catch (e) {}
      try {
        if ("caches" in window && window.caches) {
          var keys = await window.caches.keys();
          await Promise.all(keys.map(function (k) { return window.caches.delete(k); }));
        }
      } catch (e) {}
      window.location.replace("/?reloaded=" + Date.now());
    })();
  </script>
</body>
</html>`);
  });

  // --- KROK 1 & 2: Stripe Payment Element Config, Promo Validation & Embedded Subscription ---
  app.get("/api/payments/config", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const stripeStatus = validateStripeConfig();

    if (!stripeStatus.secretReady || !stripeStatus.publishableReady || !stripeStatus.priceId || !stripeStatus.appUrl) {
      res.status(503).json({
        error:
          stripeStatus.configError ||
          "Stripe is not fully configured on the server.",
        code: "STRIPE_NOT_CONFIGURED",
      });
      return;
    }

    res.json({
      publishableKey: stripeStatus.publishableKey,
      appUrl: stripeStatus.appUrl,
    });
  });

  app.post("/api/payments/promo", requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const stripeStatus = validateStripeConfig();
    const { stripe } = getStripeClient();

    if (!stripe || !stripeStatus.secretReady || !stripeStatus.publishableReady || !stripeStatus.priceId) {
      res.status(503).json({
        error:
          stripeStatus.configError ||
          "Stripe is not configured on the server.",
        code: "STRIPE_NOT_CONFIGURED",
      });
      return;
    }

    const rawCode = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!rawCode) {
      res.status(400).json({ valid: false, error: "Please enter a promo code." });
      return;
    }

    try {
      const resolvedPriceId = await resolveExistingStripePriceId(stripe, stripeStatus.priceId);
      const price = await stripe.prices.retrieve(resolvedPriceId);
      const baseAmountMinor = typeof price.unit_amount === "number" ? price.unit_amount : 999;
      const currency = String(price.currency || "gbp").toLowerCase();

      const result = await lookupActivePromoCode(stripe, rawCode, baseAmountMinor, currency);
      if (!result.valid) {
        res.json({
          valid: false,
          error: result.error || "Promo code is invalid or expired.",
        });
        return;
      }

      res.json({
        valid: true,
        code: result.code,
        label: result.label,
        firstAmount: result.firstAmount,
        firstAmountMinor: result.firstAmountMinor,
        baseAmount: result.baseAmount,
        currency: result.currency,
      });
    } catch (err: any) {
      const safeError = sanitizeStripeErrorMessage(err?.message || err);
      console.error("[Stripe Promo] Validation error:", safeError);
      res.status(502).json({
        valid: false,
        error: safeError,
        code: "STRIPE_PROMO_ERROR",
      });
    }
  });

  app.post("/api/payments/subscribe", requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const stripeStatus = validateStripeConfig();
    const { stripe } = getStripeClient();

    if (
      !stripe ||
      !stripeStatus.secretReady ||
      !stripeStatus.publishableReady ||
      !stripeStatus.priceId ||
      !stripeStatus.appUrl
    ) {
      res.status(503).json({
        error:
          stripeStatus.configError ||
          "Stripe is not configured on the server.",
        code: "STRIPE_NOT_CONFIGURED",
      });
      return;
    }

    const rawPromoCode = typeof req.body?.promoCode === "string" ? req.body.promoCode.trim() : "";

    try {
      const [existingRecord, resolvedPriceId] = await Promise.all([
        readSubscriptionRecord(authUser.uid),
        resolveExistingStripePriceId(stripe, stripeStatus.priceId),
      ]);

      const price = await stripe.prices.retrieve(resolvedPriceId);
      const baseAmountMinor = typeof price.unit_amount === "number" ? price.unit_amount : 999;
      const priceCurrency = String(price.currency || "gbp").toLowerCase();

      // Validate optional promo code BEFORE creating or modifying any subscription
      let validatedPromo: PromoLookupResult | null = null;
      if (rawPromoCode) {
        const promoResult = await lookupActivePromoCode(
          stripe,
          rawPromoCode,
          baseAmountMinor,
          priceCurrency
        );
        if (!promoResult.valid || !promoResult.promotionCodeId) {
          res.status(400).json({
            error: promoResult.error || "Promo code is invalid, inactive, or has reached its limit.",
            code: "INVALID_PROMO_CODE",
          });
          return;
        }
        validatedPromo = promoResult;
      }

      // 1. Find or create Stripe Customer for uid and persist stripeCustomerId
      const customerId = await findOrCreateStripeCustomerForUid(
        stripe,
        authUser.uid,
        authUser.email,
        existingRecord
      );

      await saveSubscriptionRecord({
        uid: authUser.uid,
        status: existingRecord?.status || "none",
        stripeCustomerId: customerId,
        stripeSubscriptionId: existingRecord?.stripeSubscriptionId || null,
        paidUntil: existingRecord?.paidUntil || null,
        cancelAtPeriodEnd: existingRecord?.cancelAtPeriodEnd || false,
        updatedAt: new Date().toISOString(),
      });

      // 2. Check existing subscriptions for this customer
      const existingSubs = await stripe.subscriptions.list({
        customer: customerId,
        status: "all",
        limit: 15,
        expand: ["data.latest_invoice.confirmation_secret"],
      });

      const activeSub = existingSubs.data.find(
        (s) => s.status === "active" || s.status === "trialing"
      );
      if (activeSub) {
        await syncStripeSubscriptionToUid(authUser.uid, activeSub, customerId);
        res.json({ alreadyActive: true });
        return;
      }

      // 3. Reuse matching incomplete subscription for the same price + promo, cancel stale incomplete ones
      const targetPromoId = validatedPromo?.promotionCodeId || "";
      const incompleteSubs = existingSubs.data.filter((s) => s.status === "incomplete");
      let reusableSub: Stripe.Subscription | null = null;
      let reusableSecretData: {
        clientSecret: string;
        amountDueMinor: number;
        currency: string;
      } | null = null;

      for (const candidate of incompleteSubs) {
        const hasSamePrice = candidate.items.data.some((item) => item.price?.id === resolvedPriceId);
        const candidatePromoId = String(candidate.metadata?.promoCodeId || "");
        if (!reusableSub && hasSamePrice && candidatePromoId === targetPromoId) {
          const extracted = await extractClientSecretFromSubscription(
            stripe,
            candidate,
            baseAmountMinor,
            priceCurrency
          );
          if (extracted.clientSecret) {
            reusableSub = candidate;
            reusableSecretData = {
              clientSecret: extracted.clientSecret,
              amountDueMinor: extracted.amountDueMinor,
              currency: extracted.currency,
            };
            continue;
          }
        }
        // Cancel stale/mismatched incomplete subscription so repeated clicks or promo edits never pile up duplicates
        try {
          await stripe.subscriptions.cancel(candidate.id);
        } catch {
          // Non-fatal if already expired/canceled
        }
      }

      if (reusableSub && reusableSecretData) {
        await syncStripeSubscriptionToUid(authUser.uid, reusableSub, customerId);
        res.json({
          clientSecret: reusableSecretData.clientSecret,
          subscriptionId: reusableSub.id,
          amountDue: Number((reusableSecretData.amountDueMinor / 100).toFixed(2)),
          amountDueMinor: reusableSecretData.amountDueMinor,
          baseAmount: Number((baseAmountMinor / 100).toFixed(2)),
          currency: reusableSecretData.currency,
          promoCode: validatedPromo?.code || null,
        });
        return;
      }

      // 4. Create new incomplete subscription for Payment Element confirmation
      const createParams: Stripe.SubscriptionCreateParams = {
        customer: customerId,
        items: [{ price: resolvedPriceId }],
        payment_behavior: "default_incomplete",
        payment_settings: {
          save_default_payment_method: "on_subscription",
        },
        metadata: {
          uid: authUser.uid,
          firebaseUid: authUser.uid,
          promoCode: validatedPromo?.code || "",
          promoCodeId: targetPromoId,
        },
        expand: ["latest_invoice.confirmation_secret"],
      };

      if (targetPromoId) {
        createParams.discounts = [{ promotion_code: targetPromoId }];
      }

      let createdSub: Stripe.Subscription;
      try {
        createdSub = await stripe.subscriptions.create(createParams);
      } catch (subErr: any) {
        const msgLower = String(subErr?.message || "").toLowerCase();
        const isPromoReject =
          Boolean(targetPromoId) &&
          (subErr?.type === "StripeInvalidRequestError" ||
            msgLower.includes("promotion") ||
            msgLower.includes("coupon") ||
            msgLower.includes("discount") ||
            msgLower.includes("first-time"));
        if (isPromoReject) {
          res.status(400).json({
            error: sanitizeStripeErrorMessage(subErr?.message || "This promo code cannot be applied to your account."),
            code: "INVALID_PROMO_CODE",
          });
          return;
        }
        throw subErr;
      }

      await syncStripeSubscriptionToUid(authUser.uid, createdSub, customerId);

      if (createdSub.status === "active" || createdSub.status === "trialing") {
        res.json({ alreadyActive: true });
        return;
      }

      const extracted = await extractClientSecretFromSubscription(
        stripe,
        createdSub,
        baseAmountMinor,
        priceCurrency
      );

      if (!extracted.clientSecret) {
        res.status(502).json({
          error: "Stripe subscription was created without a Payment Element client secret.",
          code: "STRIPE_MISSING_CLIENT_SECRET",
        });
        return;
      }

      res.json({
        clientSecret: extracted.clientSecret,
        subscriptionId: createdSub.id,
        amountDue: Number((extracted.amountDueMinor / 100).toFixed(2)),
        amountDueMinor: extracted.amountDueMinor,
        baseAmount: Number((baseAmountMinor / 100).toFixed(2)),
        currency: extracted.currency,
        promoCode: validatedPromo?.code || null,
      });
    } catch (err: any) {
      const safeError = sanitizeStripeErrorMessage(err?.message || err);
      console.error("[Stripe Subscribe] Subscription creation error:", safeError);
      res.status(502).json({
        error: safeError,
        code: "STRIPE_SUBSCRIBE_ERROR",
      });
    }
  });

  app.get("/api/payments/status", requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const authUser = req.authUser!;
    const explicitSessionId =
      typeof req.query.session_id === "string" ? req.query.session_id.trim() : undefined;
    const explicitPaymentIntentId =
      typeof req.query.payment_intent === "string" ? req.query.payment_intent.trim() : undefined;
    const forceReconcile =
      req.query.reconcile === "1" || Boolean(explicitSessionId) || Boolean(explicitPaymentIntentId);

    const stripeStatus = validateStripeConfig();
    let record = await readSubscriptionRecord(authUser.uid);

    // If webhook has not arrived yet (e.g. blocked by AI Studio Google login proxy), query Stripe server-side
    if ((!isSubscriptionActive(record) || forceReconcile) && stripeStatus.secretReady) {
      record = await reconcileSubscriptionWithStripe(
        authUser.uid,
        authUser.email,
        record,
        explicitSessionId,
        explicitPaymentIntentId
      );
    }

    const active = isSubscriptionActive(record);
    void adminBackend.logActivity(authUser.uid, "data_pull", {
      category: "data_pull",
      resource: "subscription_status",
      kind: forceReconcile ? "refresh" : "initial_load",
      email: authUser.email,
    });
    res.json({
      active,
      status: record?.status || "none",
      paidUntil: record?.paidUntil || null,
      cancelAtPeriodEnd: Boolean(record?.cancelAtPeriodEnd),
      hasBillingPortal: Boolean(record?.stripeCustomerId),
      stripeConfigured: Boolean(
        stripeStatus.secretReady &&
          stripeStatus.publishableReady &&
          stripeStatus.priceId &&
          stripeStatus.appUrl
      ),
    });
  });

  app.post("/api/payments/portal", requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const stripeStatus = validateStripeConfig();
    const { stripe, error: stripeError } = getStripeClient();

    if (!stripe || !stripeStatus.ready) {
      res.status(503).json({
        error: stripeError || "Stripe is not configured on the server.",
        code: "STRIPE_NOT_CONFIGURED",
      });
      return;
    }

    if (!stripeStatus.appUrl) {
      res.status(503).json({
        error: "APP_URL is not configured in server environment secrets.",
        code: "APP_URL_MISSING",
      });
      return;
    }

    try {
      let record = await readSubscriptionRecord(authUser.uid);
      if (!record?.stripeCustomerId) {
        record = await reconcileSubscriptionWithStripe(authUser.uid, authUser.email, record);
      }

      if (!record?.stripeCustomerId) {
        res.status(404).json({
          error: "No Stripe billing profile found for this account yet.",
          code: "NO_STRIPE_CUSTOMER",
        });
        return;
      }

      const portalSession = await stripe.billingPortal.sessions.create({
        customer: record.stripeCustomerId,
        return_url: `${stripeStatus.appUrl}/`,
      });

      res.json({ url: portalSession.url });
    } catch (err: any) {
      const safeError = sanitizeStripeErrorMessage(err?.message || err);
      console.error("[Stripe Portal] Session creation error:", safeError);
      res.status(502).json({
        error: safeError,
        code: "STRIPE_PORTAL_ERROR",
      });
    }
  });

  // 0b. Server-side Profile Synchronization Store (persists profile changes beyond browser localStorage)
  const serverProfileStore = new Map<string, Record<string, unknown>>();

  app.get("/api/profile/:accountId", requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser!;
    const accountId = String(req.params.accountId || "").trim();
    if (!accountId) {
      res.status(400).json({ error: "Missing accountId", code: "MISSING_ACCOUNT_ID" });
      return;
    }
    if (accountId !== authUser.uid) {
      res.status(403).json({ error: "Forbidden: You can only read your own profile.", code: "FORBIDDEN" });
      return;
    }
    const stored = serverProfileStore.get(authUser.uid);
    if (!stored) {
      res.status(404).json({ error: "Profile not found on server", code: "PROFILE_NOT_FOUND" });
      return;
    }
    res.json({ ok: true, profile: stored });
  });

  const handleSaveProfile = async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser!;
    const payload = req.body;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      res.status(400).json({ error: "Invalid profile payload", code: "INVALID_PAYLOAD" });
      return;
    }
    const rawKeys = Object.keys(payload);
    if (rawKeys.length > 50) {
      res.status(400).json({ error: "Profile payload exceeds 50 keys limit.", code: "TOO_MANY_KEYS" });
      return;
    }
    const serialized = JSON.stringify(payload);
    if (serialized.length > 20_000) {
      res.status(400).json({ error: "Profile payload exceeds 20 KB limit.", code: "PAYLOAD_TOO_LARGE" });
      return;
    }

    const requestedId = String(payload.accountId || payload.id || "").trim();
    if (requestedId && requestedId !== authUser.uid) {
      res.status(403).json({ error: "Forbidden: Cannot modify another account's profile.", code: "FORBIDDEN" });
      return;
    }

    const existing = serverProfileStore.get(authUser.uid) || {};
    const saved = {
      ...existing,
      ...payload,
      id: authUser.uid,
      accountId: authUser.uid,
      updatedAt: new Date().toISOString(),
    };
    serverProfileStore.set(authUser.uid, saved);
    res.json({ ok: true, profile: saved });
  };

  app.put("/api/profile", requireFirebaseAuth, handleSaveProfile);
  app.post("/api/profile", requireFirebaseAuth, handleSaveProfile);

  // 1. Server-side Gemini Chat Endpoint (Protected by Firebase Auth + Active Subscription 402 Gate)
  app.post("/api/gemini/chat", requireFirebaseAuth, requireActiveSubscription, async (req: AuthenticatedRequest, res) => {
    try {
      const { prompt, history = [], locale = "pl", userContext } = req.body || {};
      if (!prompt || typeof prompt !== "string") {
        res.status(400).json({ error: "Missing prompt" });
        return;
      }
      if (req.authUser?.uid) {
        void adminBackend.logActivity(req.authUser.uid, "chat_message_sent", {
          email: req.authUser.email,
        });
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({ error: "GEMINI_API_KEY not configured on server" });
        return;
      }

      const langName = locale === "pl" ? "Polish" : locale === "ro" ? "Romanian" : "English";
      const attachedDocsBlock =
        Array.isArray(userContext?.attachedDocuments) && userContext.attachedDocuments.length > 0
          ? `\nUser-Provided & AI-Analyzed Document Context:\n${userContext.attachedDocuments
              .slice(0, 4)
              .map((doc: any, i: number) => {
                const signals =
                  Array.isArray(doc.detectedSignals) && doc.detectedSignals.length > 0
                    ? ` | Signals: ${doc.detectedSignals.slice(0, 4).join(", ")}`
                    : "";
                const summary = doc.contentSummary ? ` | Summary: ${doc.contentSummary}` : "";
                const snippet = doc.extractedTextSnippet
                  ? ` | Extract: "${String(doc.extractedTextSnippet).slice(0, 260)}"`
                  : "";
                return `${i + 1}. ${doc.name} [${doc.categoryTag || "Workplace Document"}]${signals}${summary}${snippet}`;
              })
              .join("\n")}`
          : "";

      const contextSnippet = userContext
        ? `\nActive Worker Profile (MUST be used to pre-fill all formal English letters):
- Full Name: ${userContext.name || "Artur Kowalski"}
- Home Address: ${userContext.homeAddress || "42 Victoria Road, Dartford, DA1 5DJ"}
- Telephone: ${userContext.phone || "+44 7700 900342"}
- Email: ${userContext.email || "artur.kowalski@example.co.uk"}
- Job Title: ${userContext.jobTitle || "Warehouse Operative"}
- Start Date: ${userContext.startDate || "2024-03-15"}
- Hourly Rate: £${userContext.hourlyRate || "13.50"}/hr (${userContext.hoursPerWeek || 40} hrs/wk, ${userContext.contractType || "permanent"})
- Employer Name: ${userContext.employer || "Amazon Fulfilment LCY2"} (Company No: ${userContext.companyNumber || "03223028"})
- Employer Address: ${userContext.employerAddress || "London Distribution Park, Windrush Drive, Tilbury RM18 7AN"}${attachedDocsBlock}
Default profile language: ${langName}. Write the conversational explanation in ${langName} by default; switch language ONLY if the user writes their message in another language. Always generate the formal document inside [ENGLISH_LETTER_START]...[ENGLISH_LETTER_END] in English.`
        : `\nDefault profile language: ${langName}. Write the conversational explanation in ${langName} by default; switch language ONLY if the user writes their message in another language. Always generate the formal document inside [ENGLISH_LETTER_START]...[ENGLISH_LETTER_END] in English.`;

      const contents = [
        ...history
          .filter((m: { id?: string; text?: string }) => m?.id !== "msg_init" && Boolean(m?.text && String(m.text).trim()))
          .slice(-6)
          .map((m: { role: string; text: string }) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: String(m.text || "") }],
          })),
        { role: "user", parts: [{ text: prompt }] },
      ];

      const response = await callGeminiWithBackoff(
        () =>
          ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents,
            config: {
              systemInstruction: ELON_SYSTEM_INSTRUCTION + contextSnippet,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
        { maxRetries: 2, allowDuringCooldown: true, endpointLabel: "/api/gemini/chat" }
      );

      res.json({ text: response.text || "" });
    } catch (err: any) {
      if (isRateLimitError(err)) {
        const retryAfter =
          err instanceof GeminiRateLimitError
            ? err.retryAfterSeconds
            : extractRetryAfterSeconds(err, 8);
        console.warn(`[chat] Rate limited, retryAfter=${retryAfter}s`);
        sendRateLimitResponse(res, retryAfter);
        return;
      }
      console.error("Error in /api/gemini/chat:", err);
      res.status(500).json({
        error: err?.message || "Failed to generate Gemini chat response",
      });
    }
  });

  // 1b. Server-side Gemini Streaming Chat Endpoint (SSE, Protected by 402 Gate)
  app.post("/api/gemini/chat-stream", requireFirebaseAuth, requireActiveSubscription, async (req: AuthenticatedRequest, res) => {
    try {
      const { prompt, history = [], locale = "pl", userContext } = req.body || {};
      if (!prompt || typeof prompt !== "string") {
        res.status(400).json({ error: "Missing prompt" });
        return;
      }
      if (req.authUser?.uid) {
        void adminBackend.logActivity(req.authUser.uid, "chat_message_sent", {
          email: req.authUser.email,
        });
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({ error: "GEMINI_API_KEY not configured on server" });
        return;
      }

      const langName = locale === "pl" ? "Polish" : locale === "ro" ? "Romanian" : "English";
      const attachedDocsBlock =
        Array.isArray(userContext?.attachedDocuments) && userContext.attachedDocuments.length > 0
          ? `\nUser-Provided & AI-Analyzed Document Context:\n${userContext.attachedDocuments
              .slice(0, 4)
              .map((doc: any, i: number) => {
                const signals =
                  Array.isArray(doc.detectedSignals) && doc.detectedSignals.length > 0
                    ? ` | Signals: ${doc.detectedSignals.slice(0, 4).join(", ")}`
                    : "";
                const summary = doc.contentSummary ? ` | Summary: ${doc.contentSummary}` : "";
                const snippet = doc.extractedTextSnippet
                  ? ` | Extract: "${String(doc.extractedTextSnippet).slice(0, 260)}"`
                  : "";
                return `${i + 1}. ${doc.name} [${doc.categoryTag || "Workplace Document"}]${signals}${summary}${snippet}`;
              })
              .join("\n")}`
          : "";

      const contextSnippet = userContext
        ? `\nActive Worker Profile (MUST be used to pre-fill all formal English letters):
- Full Name: ${userContext.name || "Artur Kowalski"}
- Home Address: ${userContext.homeAddress || "42 Victoria Road, Dartford, DA1 5DJ"}
- Telephone: ${userContext.phone || "+44 7700 900342"}
- Email: ${userContext.email || "artur.kowalski@example.co.uk"}
- Job Title: ${userContext.jobTitle || "Warehouse Operative"}
- Start Date: ${userContext.startDate || "2024-03-15"}
- Hourly Rate: £${userContext.hourlyRate || "13.50"}/hr (${userContext.hoursPerWeek || 40} hrs/wk, ${userContext.contractType || "permanent"})
- Employer Name: ${userContext.employer || "Amazon Fulfilment LCY2"} (Company No: ${userContext.companyNumber || "03223028"})
- Employer Address: ${userContext.employerAddress || "London Distribution Park, Windrush Drive, Tilbury RM18 7AN"}${attachedDocsBlock}
Default profile language: ${langName}. Write the conversational explanation in ${langName} by default; switch language ONLY if the user writes their message in another language. Always generate the formal document inside [ENGLISH_LETTER_START]...[ENGLISH_LETTER_END] in English.`
        : `\nDefault profile language: ${langName}. Write the conversational explanation in ${langName} by default; switch language ONLY if the user writes their message in another language. Always generate the formal document inside [ENGLISH_LETTER_START]...[ENGLISH_LETTER_END] in English.`;

      const contents = [
        ...history
          .filter((m: { id?: string; text?: string }) => m?.id !== "msg_init" && Boolean(m?.text && String(m.text).trim()))
          .slice(-6)
          .map((m: { role: string; text: string }) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: String(m.text || "") }],
          })),
        { role: "user", parts: [{ text: prompt }] },
      ];

      const streamResponse = await callGeminiWithBackoff(
        () =>
          ai.models.generateContentStream({
            model: "gemini-4-hydrogen",
            contents,
            config: {
              systemInstruction: ELON_SYSTEM_INSTRUCTION + contextSnippet,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
        { maxRetries: 2, allowDuringCooldown: true, endpointLabel: "/api/gemini/chat-stream" }
      );

      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");

      for await (const chunk of streamResponse) {
        const chunkText = chunk.text || "";
        if (chunkText) {
          res.write(`data: ${JSON.stringify({ chunk: chunkText })}\n\n`);
        }
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err: any) {
      if (isRateLimitError(err)) {
        const retryAfter =
          err instanceof GeminiRateLimitError
            ? err.retryAfterSeconds
            : extractRetryAfterSeconds(err, 8);
        console.warn(`[chat-stream] Rate limited, retryAfter=${retryAfter}s`);
        if (!res.headersSent) {
          sendRateLimitResponse(res, retryAfter);
        } else {
          res.write(
            `data: ${JSON.stringify({
              error: "Rate limit temporarily exceeded.",
              code: "RATE_LIMIT_EXCEEDED",
              retryAfterSeconds: retryAfter,
              done: true,
            })}\n\n`
          );
          res.end();
        }
        return;
      }
      console.error("Error in /api/gemini/chat-stream:", err);
      if (!res.headersSent) {
        res.status(500).json({
          error: err?.message || "Failed to stream Gemini chat response",
        });
      } else {
        res.write(`data: ${JSON.stringify({ error: err?.message || "Stream error", done: true })}\n\n`);
        res.end();
      }
    }
  });

  // 1c. Server-side Audio Transcription Endpoint for Chat Voice Recording (Protected by 402 Gate)
  app.post("/api/gemini/transcribe", requireFirebaseAuth, requireActiveSubscription, async (req, res) => {
    try {
      const { audioBase64, mimeType = "audio/webm", locale = "pl" } = req.body || {};
      if (!audioBase64 || typeof audioBase64 !== "string") {
        res.status(400).json({ error: "Missing audioBase64" });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({ error: "GEMINI_API_KEY not configured on server" });
        return;
      }

      const langHint =
        locale === "pl"
          ? "Polish (or English/Romanian)"
          : locale === "ro"
          ? "Romanian (or English/Polish)"
          : "English (or Polish/Romanian)";

      const audioPart = {
        inlineData: {
          mimeType: mimeType.split(";")[0] || "audio/webm",
          data: audioBase64,
        },
      };
      const promptPart = {
        text: `Transcribe this audio in ${langHint}. Output only the exact spoken words without quotes or commentary. Return empty string if silent.`,
      };

      let transcribedText = "";
      try {
        const response = await callGeminiWithBackoff(
          () =>
            ai.models.generateContent({
              model: "gemini-3.5-transcribe",
              contents: { parts: [audioPart, promptPart] },
            }),
          { maxRetries: 1, allowDuringCooldown: false, endpointLabel: "/api/gemini/transcribe" }
        );
        transcribedText = (response.text || "").trim();
      } catch (primaryErr: any) {
        // NEVER cascade to fallback models on rate limit — doing so multiplies 429s by 3x!
        if (isRateLimitError(primaryErr)) {
          throw primaryErr;
        }
        const fastFallback = await callGeminiWithBackoff(
          () =>
            ai.models.generateContent({
              model: "gemini-3.1-flash-lite",
              contents: { parts: [audioPart, promptPart] },
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            }),
          { maxRetries: 1, allowDuringCooldown: false, endpointLabel: "/api/gemini/transcribe-fallback" }
        );
        transcribedText = (fastFallback.text || "").trim();
      }

      res.json({ text: transcribedText });
    } catch (err: any) {
      if (isRateLimitError(err)) {
        const retryAfter =
          err instanceof GeminiRateLimitError
            ? err.retryAfterSeconds
            : extractRetryAfterSeconds(err, 8);
        console.warn(`[transcribe] Rate limited, retryAfter=${retryAfter}s`);
        sendRateLimitResponse(res, retryAfter);
        return;
      }
      console.error("Error in /api/gemini/transcribe:", err);
      res.status(200).json({ text: "" });
    }
  });

  // 2. Background Letter Sentiment & Tone Analysis Endpoint (Protected by 402 Gate)
  app.post("/api/gemini/analyze-letter-sentiment", requireFirebaseAuth, requireActiveSubscription, async (req, res) => {
    try {
      const { fields = {}, letterPreview = "", templateTitle = "", locale = "pl" } = req.body || {};

      // First run fast heuristic check so obvious slurs/threats are always caught
      const heuristicResult = runServerFallbackSentimentAnalysis(fields, letterPreview, locale);

      const ai = getAiClient();
      if (!ai) {
        res.json(heuristicResult);
        return;
      }

      const langName = locale === "pl" ? "Polish" : locale === "ro" ? "Romanian" : "English";
      const serializedFields = Object.entries(fields)
        .filter(([_, v]) => typeof v === "string" && String(v).trim().length > 0)
        .map(([k, v]) => `Field [${k}]: "${v}"`)
        .join("\n");

      const promptText = `Analyze the following user-drafted inputs for a formal UK employment letter (${templateTitle || "Formal Workplace Notice"}).
Identify any aggressive, insulting, threatening, defamatory, profane, retaliatory, or overly emotional/inflammatory language that could hurt the worker's legal credibility before HR or a UK Employment Tribunal, or expose them to disciplinary action.

User Drafted Fields:
${serializedFields || "None"}

Full Drafted Letter Context:
${letterPreview.slice(0, 2500)}

Instructions:
- If the language is factual, firm, statutory, and professional (even if asserting legal rights or citing breaches of contract), classify overallStatus as "professional", toneScore between 90 and 100, and return an empty flaggedItems array.
- Do NOT flag standard formal legal template phrases (such as "unlawful deduction", "breach of mutual trust and confidence", "formal grievance", "constructive dismissal"). ONLY flag aggressive, insulting, profane, threatening, or inflammatory user-written statements.
- For each flagged phrase, provide the exact substring from the user's input in 'originalText', the matching 'fieldKey' (or 'letter_body' if only in the full letter), 'severity' ("inflammatory" for insults/threats/profanity/criminal slurs, or "cautionary" for emotional/shouting/unsubstantiated hostility), 'category' in ${langName}, 'reason' in ${langName} explaining the UK HR/Tribunal risk, and 'suggestedReplacement' in the same language as the user's input that converts the aggressive statement into a calm, legally firm, ACAS-compliant statement.`;

      // If upstream is cooling down, return fast heuristic analysis instead of compounding rate limits
      if (getRemainingCooldownSeconds() > 0) {
        res.json(heuristicResult);
        return;
      }

      const cacheKey = hashPayload(
        JSON.stringify({ locale, templateTitle, serializedFields, preview: letterPreview.slice(0, 2500) })
      );

      const sentimentPayload = await sentimentCache.getOrCompute(cacheKey, async () => {
        const response = await callGeminiWithBackoff(
          () =>
            ai.models.generateContent({
              model: "gemini-4-hydrogen",
              contents: promptText,
              config: {
                systemInstruction:
                  "You are Elon, a UK Employment Law & ACAS tone-of-voice compliance analyzer protecting workers from self-incrimination or retaliatory disciplinary action when writing letters to HR.",
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    overallStatus: {
                      type: Type.STRING,
                      description: "One of: 'professional', 'cautionary', or 'inflammatory'",
                    },
                    toneScore: {
                      type: Type.INTEGER,
                      description: "Professionalism and legal safety score from 0 to 100",
                    },
                    summary: {
                      type: Type.STRING,
                      description: `Brief 1-2 sentence assessment in ${langName}`,
                    },
                    flaggedItems: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          fieldKey: {
                            type: Type.STRING,
                            description: "The field key where the phrase was found, or 'letter_body'",
                          },
                          originalText: {
                            type: Type.STRING,
                            description: "The exact aggressive or inflammatory phrase from the user's draft",
                          },
                          severity: {
                            type: Type.STRING,
                            description: "One of: 'inflammatory' or 'cautionary'",
                          },
                          category: {
                            type: Type.STRING,
                            description: "Short label for the issue (e.g., Personal Insult, Threat, Defamation Risk)",
                          },
                          reason: {
                            type: Type.STRING,
                            description: "Why this language is risky in a UK HR / Employment Tribunal context",
                          },
                          suggestedReplacement: {
                            type: Type.STRING,
                            description: "Calm, firm, ACAS-compliant replacement text",
                          },
                        },
                        required: [
                          "fieldKey",
                          "originalText",
                          "severity",
                          "category",
                          "reason",
                          "suggestedReplacement",
                        ],
                      },
                    },
                  },
                  required: ["overallStatus", "toneScore", "summary", "flaggedItems"],
                },
              },
            }),
          { maxRetries: 1, allowDuringCooldown: false, endpointLabel: "/api/gemini/analyze-letter-sentiment" }
        );

        const rawText = response.text?.trim();
        if (rawText) {
          const parsed = JSON.parse(rawText);
          const existingOriginals = new Set(
            (parsed.flaggedItems || []).map((i: any) => String(i.originalText).toLowerCase())
          );
          const mergedFlags = [...(parsed.flaggedItems || [])];
          for (const hFlag of heuristicResult.flaggedItems) {
            if (!existingOriginals.has(hFlag.originalText.toLowerCase())) {
              mergedFlags.push(hFlag);
            }
          }
          const finalStatus = mergedFlags.some((f: any) => f.severity === "inflammatory")
            ? "inflammatory"
            : mergedFlags.length > 0
            ? "cautionary"
            : parsed.overallStatus || "professional";

          return {
            overallStatus: finalStatus,
            toneScore:
              mergedFlags.length === 0
                ? Math.max(92, parsed.toneScore ?? 96)
                : parsed.toneScore ?? heuristicResult.toneScore,
            summary: parsed.summary || heuristicResult.summary,
            flaggedItems: mergedFlags,
            analyzedAt: new Date().toISOString(),
          };
        }

        return heuristicResult;
      });

      res.json(sentimentPayload);
    } catch (err: any) {
      if (isRateLimitError(err)) {
        console.warn("[analyze-letter-sentiment] Rate limited, serving heuristic fallback");
      } else {
        console.error("Error in /api/gemini/analyze-letter-sentiment:", err);
      }
      const { fields = {}, letterPreview = "", locale = "pl" } = req.body || {};
      res.json(runServerFallbackSentimentAnalysis(fields, letterPreview, locale));
    }
  });

  // 3. Conversation Legal Summary Endpoint (Protected by 402 Gate)
  app.post("/api/gemini/legal-summary", requireFirebaseAuth, requireActiveSubscription, async (req: AuthenticatedRequest, res) => {
    try {
      const { messages = [], locale = "pl", userContext } = req.body || {};
      if (req.authUser?.uid) {
        void adminBackend.logActivity(req.authUser.uid, "document_generated", {
          email: req.authUser.email,
        });
      }
      const ai = getAiClient();
      if (!ai || !Array.isArray(messages) || messages.length <= 1) {
        res.status(503).json({ error: "Fallback to instant client legal summary engine" });
        return;
      }

      const langName = locale === "pl" ? "Polish" : locale === "ro" ? "Romanian" : "English";
      const serializedChat = messages
        .slice(-10)
        .map((m: { role: string; text: string }) => `${m.role === "assistant" ? "Elon (Advisor)" : "Worker"}: ${String(m.text || "")}`)
        .join("\n\n");

      const promptText = `Analyze the following ongoing UK employment law consultation between a worker and Elon (UK Employment Law Advisor).
Extract the specific UK statutory rights and critical statutory deadlines that apply to the worker's situation, along with any matching formal letter template IDs.

Worker Context: ${userContext ? `Job: ${userContext.jobTitle || "Worker"}, Employer: ${userContext.employer || "Employer"}, Rate: £${userContext.hourlyRate || "11.44"}/hr` : "UK Worker"}
Target Output Language: ${langName}

Conversation Transcript:
${serializedChat.slice(0, 4500)}

Instructions:
- Write 'topicSummary', all 'rights' titles/explanations, and all 'deadlines' labels/timeframes/explanations in ${langName}.
- Keep UK statute names accurate (e.g., "Section 13 Employment Rights Act 1996", "Section 10 Employment Relations Act 1999", "ACAS Code of Practice No. 1", "Working Time Regulations 1998", "s.9 Health and Safety at Work etc. Act 1974", "Social Security Contributions and Benefits Act 1992", "Section 95(1)(c) ERA 1996", "Article 15 UK GDPR").
- Provide 2 to 4 key statutory rights directly relevant to the conversation.
- Provide 2 to 4 statutory deadlines or time limits (always include the strict "3 months minus 1 day" ACAS Early Conciliation / Employment Tribunal deadline for relevant claims, plus specific deadlines like "7 days" for wage demands or SSP1 forms, "5 working days" for grievance hearing, or "30 days" for SAR).
- For 'recommendedTemplateIds', select 1 to 3 IDs strictly from this list: ["formal_grievance", "unpaid_wages", "statutory_sick_pay", "sar_data_request", "flexible_working", "constructive_dismissal"].`;

      const cacheKey = hashPayload(
        JSON.stringify({
          locale,
          chat: serializedChat.slice(0, 4500),
          job: userContext?.jobTitle || "",
          employer: userContext?.employer || "",
        })
      );

      const summaryPayload = await legalSummaryCache.getOrCompute(cacheKey, async () => {
        const response = await callGeminiWithBackoff(
          () =>
            ai.models.generateContent({
              model: "gemini-4-hydrogen",
              contents: promptText,
              config: {
                systemInstruction:
                  "You are Elon, a UK Employment Law structured legal extractor. You identify exact UK statutory rights, statutory time limits, and remedies from worker consultations.",
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    topicSummary: {
                      type: Type.STRING,
                      description: `Concise 1-2 sentence summary of the legal issue and protection status in ${langName}`,
                    },
                    rights: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          title: { type: Type.STRING, description: `Short right title in ${langName}` },
                          statute: { type: Type.STRING, description: "Exact UK Act and Section citation" },
                          explanation: {
                            type: Type.STRING,
                            description: `Clear 1-2 sentence practical explanation in ${langName}`,
                          },
                          category: {
                            type: Type.STRING,
                            description:
                              "One of: 'wages', 'dismissal', 'sick_pay', 'working_time', 'grievance', 'data_protection'",
                          },
                        },
                        required: ["id", "title", "statute", "explanation", "category"],
                      },
                    },
                    deadlines: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          label: { type: Type.STRING, description: `Action or claim name in ${langName}` },
                          timeframe: {
                            type: Type.STRING,
                            description: `Short numeric timeframe in ${langName}, e.g., '3 mies. - 1 dzień' or '3 mo - 1 day' or '7 dni'`,
                          },
                          urgency: {
                            type: Type.STRING,
                            description: "One of: 'critical', 'important', 'standard'",
                          },
                          authority: {
                            type: Type.STRING,
                            description: "Target body, e.g., 'ACAS / Employment Tribunal', 'HMRC / Payroll', 'HR / Employer'",
                          },
                          explanation: {
                            type: Type.STRING,
                            description: `When the clock starts and what happens if missed, in ${langName}`,
                          },
                        },
                        required: ["id", "label", "timeframe", "urgency", "authority", "explanation"],
                      },
                    },
                    recommendedTemplateIds: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description:
                        "1 to 3 matching template IDs from: formal_grievance, unpaid_wages, statutory_sick_pay, sar_data_request, flexible_working, constructive_dismissal",
                    },
                  },
                  required: ["topicSummary", "rights", "deadlines", "recommendedTemplateIds"],
                },
              },
            }),
          { maxRetries: 1, allowDuringCooldown: false, endpointLabel: "/api/gemini/legal-summary" }
        );

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error("Empty AI legal summary");
        }
        const parsed = JSON.parse(rawText);
        return {
          topicSummary: parsed.topicSummary || "",
          isBaseline: false,
          rights: Array.isArray(parsed.rights) ? parsed.rights : [],
          deadlines: Array.isArray(parsed.deadlines) ? parsed.deadlines : [],
          recommendedTemplateIds: Array.isArray(parsed.recommendedTemplateIds)
            ? parsed.recommendedTemplateIds
            : ["formal_grievance"],
          updatedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          source: "ai",
        };
      });

      res.json(summaryPayload);
    } catch (err: any) {
      if (isRateLimitError(err)) {
        const retryAfter =
          err instanceof GeminiRateLimitError
            ? err.retryAfterSeconds
            : extractRetryAfterSeconds(err, 8);
        console.warn(`[legal-summary] Rate limited, retryAfter=${retryAfter}s`);
        sendRateLimitResponse(res, retryAfter);
        return;
      }
      if (err?.message === "Empty AI legal summary") {
        res.status(503).json({ error: "Empty AI legal summary" });
        return;
      }
      console.error("Error in /api/gemini/legal-summary:", err);
      res.status(500).json({ error: err?.message || "Failed to generate legal summary" });
    }
  });

  // 4. Multimodal & Content-Based Document File-Type Detection & Auto-Tagging Endpoint (Protected by 402 Gate)
  app.post("/api/gemini/detect-document-type", requireFirebaseAuth, requireActiveSubscription, async (req: AuthenticatedRequest, res) => {
    try {
      const {
        fileName = "document",
        mimeType = "application/octet-stream",
        fileFormat = "UNKNOWN",
        sourceMethod = "system_upload",
        base64Data,
        extractedText = "",
        locale = "pl",
      } = req.body || {};

      if (!base64Data && (!extractedText || !String(extractedText).trim())) {
        res.status(400).json({
          error: "Missing document content (base64Data or extractedText required for content analysis).",
        });
        return;
      }
      if (req.authUser?.uid) {
        void adminBackend.logActivity(req.authUser.uid, "file_uploaded", {
          email: req.authUser.email,
        });
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: "GEMINI_API_KEY not configured on server for multimodal AI document classification.",
        });
        return;
      }

      const langName = locale === "pl" ? "Polish" : locale === "ro" ? "Romanian" : "English";
      const cleanMime = String(mimeType || "").split(";")[0].trim().toLowerCase();
      const supportsInlineBinary =
        Boolean(base64Data) &&
        (cleanMime === "application/pdf" ||
          cleanMime === "image/jpeg" ||
          cleanMime === "image/jpg" ||
          cleanMime === "image/png" ||
          cleanMime === "image/webp" ||
          cleanMime === "image/gif");

      const allowedTags = [
        "PDF Paystub",
        "Image Paystub",
        "Employment Contract",
        "Letter to HR",
        "Disciplinary / Grievance",
        "Sick Note / Fit Note",
        "P45 / P60 Tax Form",
        "Rota / Timesheet",
        "Workplace Document",
      ] as const;

      const promptParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (supportsInlineBinary && typeof base64Data === "string") {
        promptParts.push({
          inlineData: {
            mimeType: cleanMime === "image/jpg" ? "image/jpeg" : cleanMime,
            data: base64Data,
          },
        });
      }

      const textExcerpt = String(extractedText || "").trim().slice(0, 9000);
      promptParts.push({
        text: `Inspect the ACTUAL CONTENT of this uploaded UK workplace document and classify it accurately.

Metadata context (secondary only — prioritize actual visual/textual document content):
- File Name: ${String(fileName)}
- Detected MIME Type: ${cleanMime}
- Detected Binary/Container Format: ${String(fileFormat)}
- Upload Source: ${sourceMethod === "camera" ? "Camera capture" : "System file interface"}
${textExcerpt ? `\nExtracted Text Content:\n${textExcerpt}\n` : ""}

Assign the SINGLE best categoryTag strictly from this exact list:
1. "PDF Paystub" -> Paystub / payslip / wage slip in PDF format (or text/table payslip showing Gross Pay, Net Pay, Tax Code, PAYE, NI, Hours, Deductions).
2. "Image Paystub" -> Camera photo or image scan of a payslip / wage slip.
3. "Employment Contract" -> Contract of employment, Section 1 Written Statement of Particulars, zero-hours/agency agreement, job offer terms.
4. "Letter to HR" -> Formal letter to or from Human Resources (e.g. unpaid wages demand, Subject Access Request / GDPR SAR, resignation letter, flexible working request, general HR correspondence).
5. "Disciplinary / Grievance" -> Disciplinary invitation, written warning, dismissal/termination notice, formal grievance filing, or appeal outcome letter.
6. "Sick Note / Fit Note" -> NHS MED3 Fit Note, Statement of Fitness for Work, HMRC SSP1 form, or medical sick leave certificate.
7. "P45 / P60 Tax Form" -> HMRC P45, P60 End of Year Certificate, P11D, or HMRC tax coding notice.
8. "Rota / Timesheet" -> Shift rota, work timetable, clock-in/clock-out log, or weekly hours timesheet.
9. "Workplace Document" -> Any other employment or workplace document not fitting the categories above.

Instructions:
- Set 'mappedType' to:
  - "payslip" for "PDF Paystub" or "Image Paystub"
  - "contract" for "Employment Contract"
  - "hr_letter" for "Letter to HR" or "Disciplinary / Grievance"
  - "other" for all other tags
- Return 'confidence' as an integer 0-100 reflecting how clearly the content matches.
- Return 'detectedSignals' (2 to 5 concise phrases quoting or naming exact headings/fields spotted in the content, e.g. "PAYE & NI Number", "Gross Pay £1,840", "Section 1 ERA 1996", "Dear HR Department").
- Return 'contentSummary' in ${langName} (1 clear sentence summarizing what the document is).
- Return 'extractedTextSnippet' (up to 240 chars of the most informative lines read from the document, or brief visual description).`,
      });

      const docCacheKey = hashPayload(
        JSON.stringify({
          locale,
          cleanMime,
          fileName,
          fileFormat,
          textHash: textExcerpt ? hashPayload(textExcerpt) : "",
          binHash:
            supportsInlineBinary && typeof base64Data === "string"
              ? hashPayload(base64Data.slice(0, 4096) + ":" + base64Data.length)
              : "",
        })
      );

      const docResult = await docTypeCache.getOrCompute(docCacheKey, async () => {
        const response = await callGeminiWithBackoff(
          () =>
            ai.models.generateContent({
              model: "gemini-4-hydrogen",
              contents: [{ role: "user", parts: promptParts }],
              config: {
                systemInstruction:
                  "You are an expert UK Employment Law & Payroll Document Classifier. Classify documents strictly based on their actual content and file format.",
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    categoryTag: {
                      type: Type.STRING,
                      description:
                        "Exact tag from: PDF Paystub, Image Paystub, Employment Contract, Letter to HR, Disciplinary / Grievance, Sick Note / Fit Note, P45 / P60 Tax Form, Rota / Timesheet, Workplace Document",
                    },
                    mappedType: {
                      type: Type.STRING,
                      description: "One of: payslip, contract, hr_letter, other",
                    },
                    confidence: {
                      type: Type.INTEGER,
                      description: "Confidence score from 0 to 100",
                    },
                    detectedSignals: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: "2 to 5 concrete content indicators observed in the document",
                    },
                    contentSummary: {
                      type: Type.STRING,
                      description: `1-sentence content summary in ${langName}`,
                    },
                    extractedTextSnippet: {
                      type: Type.STRING,
                      description: "Short key excerpt read from the document",
                    },
                  },
                  required: [
                    "categoryTag",
                    "mappedType",
                    "confidence",
                    "detectedSignals",
                    "contentSummary",
                  ],
                },
              },
            }),
          { maxRetries: 1, allowDuringCooldown: true, endpointLabel: "/api/gemini/detect-document-type" }
        );

        const rawJson = (response.text ?? "").trim();
        if (!rawJson) {
          throw new Error("Empty response returned from Gemini document classifier.");
        }

        const parsed = JSON.parse(rawJson);
        const normalizedTag = allowedTags.includes(parsed.categoryTag)
          ? parsed.categoryTag
          : "Workplace Document";

        const validMappedTypes = ["payslip", "contract", "hr_letter", "other"];
        const normalizedMappedType = validMappedTypes.includes(parsed.mappedType)
          ? parsed.mappedType
          : normalizedTag === "PDF Paystub" || normalizedTag === "Image Paystub"
          ? "payslip"
          : normalizedTag === "Employment Contract"
          ? "contract"
          : normalizedTag === "Letter to HR" || normalizedTag === "Disciplinary / Grievance"
          ? "hr_letter"
          : "other";

        return {
          categoryTag: normalizedTag,
          mappedType: normalizedMappedType,
          confidence: Math.max(10, Math.min(100, Number(parsed.confidence) || 85)),
          detectedSignals: Array.isArray(parsed.detectedSignals)
            ? parsed.detectedSignals.slice(0, 5).map(String)
            : [],
          contentSummary: String(parsed.contentSummary || ""),
          extractedTextSnippet: String(parsed.extractedTextSnippet || "").slice(0, 280),
          analysisMethod: supportsInlineBinary ? "ai_multimodal" : "ai_text",
        };
      });

      res.json(docResult);
    } catch (err: any) {
      if (isRateLimitError(err)) {
        const retryAfter =
          err instanceof GeminiRateLimitError
            ? err.retryAfterSeconds
            : extractRetryAfterSeconds(err, 8);
        console.warn(`[detect-document-type] Rate limited, retryAfter=${retryAfter}s`);
        sendRateLimitResponse(res, retryAfter);
        return;
      }
      if (err?.message === "Empty response returned from Gemini document classifier.") {
        res.status(502).json({ error: err.message });
        return;
      }
      console.error("Error in /api/gemini/detect-document-type:", err);
      res.status(500).json({
        error: err?.message || "Failed to classify uploaded document content.",
      });
    }
  });

  // Secure Send exported Markdown chat transcript to the verified user's email via Resend API
  const transcriptEmailRateBuckets = new Map<string, number[]>();
  app.post("/api/email/transcript", requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUser = req.authUser!;
      const tokenEmail = (authUser.email || "").trim().toLowerCase();
      if (!tokenEmail) {
        res.status(400).json({ error: "No email address associated with this account.", code: "NO_EMAIL_ON_ACCOUNT" });
        return;
      }
      if (authUser.emailVerified !== true) {
        res.status(403).json({ error: "Please verify your email address before sending transcripts.", code: "EMAIL_NOT_VERIFIED" });
        return;
      }

      const clientIp = ((): string => {
        const xff = req.headers["x-forwarded-for"];
        if (typeof xff === "string" && xff.trim()) {
          const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
          if (parts.length > 0) return parts[parts.length - 1].replace(/^::ffff:/, "");
        }
        const socketIp = req.socket?.remoteAddress || "";
        return socketIp.replace(/^::ffff:/, "") || "127.0.0.1";
      })();

      const now = Date.now();
      const oneHourMs = 60 * 60 * 1000;
      if (transcriptEmailRateBuckets.size > 1500) {
        for (const [k, tsList] of transcriptEmailRateBuckets.entries()) {
          const fresh = tsList.filter((ts) => now - ts < oneHourMs);
          if (fresh.length === 0) transcriptEmailRateBuckets.delete(k);
          else transcriptEmailRateBuckets.set(k, fresh);
        }
      }

      const uidKey = `uid_${authUser.uid}`;
      const ipKey = `ip_${clientIp}`;
      const checkLimit = (key: string, maxPerHour: number): { allowed: boolean; retryAfter: number } => {
        const existing = transcriptEmailRateBuckets.get(key) || [];
        const recent = existing.filter((ts) => now - ts < oneHourMs);
        if (recent.length >= maxPerHour) {
          const oldest = recent[0] || now;
          const retrySec = Math.max(5, Math.ceil((oneHourMs - (now - oldest)) / 1000));
          return { allowed: false, retryAfter: retrySec };
        }
        recent.push(now);
        transcriptEmailRateBuckets.set(key, recent);
        return { allowed: true, retryAfter: 0 };
      };

      const uidLimit = checkLimit(uidKey, 5);
      if (!uidLimit.allowed) {
        sendRateLimitResponse(res, uidLimit.retryAfter, "Too many transcript emails sent. Please try again later.");
        return;
      }
      const ipLimit = checkLimit(ipKey, 10);
      if (!ipLimit.allowed) {
        sendRateLimitResponse(res, ipLimit.retryAfter, "Too many transcript requests from this IP address.");
        return;
      }

      const body = req.body || {};
      const rawMarkdown = typeof body.markdownContent === "string" ? body.markdownContent : "";
      if (!rawMarkdown.trim()) {
        res.status(400).json({ error: "Markdown transcript content cannot be empty.", code: "EMPTY_CONTENT" });
        return;
      }
      if (rawMarkdown.length > 200_000) {
        res.status(400).json({ error: "Markdown transcript content exceeds 200,000 characters limit.", code: "CONTENT_TOO_LARGE" });
        return;
      }

      const rawSubject = typeof body.subject === "string" ? body.subject : "";
      const subject = rawSubject.replace(/[\r\n\x00-\x1f\x7f-\x9f]/g, "").trim().slice(0, 150) || "Ask Elon - UK Employment Law Consultation Transcript";

      const rawName = typeof body.recipientName === "string" ? body.recipientName : "";
      const recipientName = rawName.replace(/[\r\n\x00-\x1f\x7f-\x9f]/g, "").trim().slice(0, 80) || "Employee";

      const rawFilename = typeof body.filename === "string" ? body.filename : "";
      const cleanFilename = rawFilename.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 80);
      const filename = cleanFilename.toLowerCase().endsWith(".md") ? cleanFilename : "ask-elon-consultation.md";

      const escapeHtml = (str: string) =>
        str
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");

      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 680px; margin: 0 auto; background-color: #0B0F17; color: #F1F5F9; border-radius: 16px; overflow: hidden; border: 1px solid #1E293B;">
          <div style="background: linear-gradient(135deg, #131B2E 0%, #1D6852 100%); padding: 24px 28px; border-bottom: 2px solid #D97724;">
            <div style="font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #38B28B; margin-bottom: 6px;">
              ASK ELON &middot; UK EMPLOYMENT LAW COMPANION
            </div>
            <h1 style="margin: 0; font-size: 20px; color: #FFFFFF;">
              ${escapeHtml(subject)}
            </h1>
            <p style="margin: 6px 0 0 0; font-size: 13px; color: #CBD5E1;">
              Prepared for <strong>${escapeHtml(recipientName)}</strong> (${escapeHtml(tokenEmail)})
            </p>
          </div>
          <div style="padding: 24px 28px; background-color: #131B2E;">
            <p style="margin-top: 0; font-size: 13px; line-height: 1.6; color: #94A3B8;">
              Attached is your exported Markdown (<code>${escapeHtml(filename)}</code>) consultation transcript and statutory analysis. Below is the complete Markdown source for direct use in your documentation tools:
            </p>
            <pre style="background-color: #0B0F17; color: #F1F5F9; padding: 18px; border-radius: 12px; border: 1px solid rgba(56, 178, 139, 0.3); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-wrap: break-word; overflow-x: auto;">${escapeHtml(
              rawMarkdown
            )}</pre>
          </div>
          <div style="padding: 16px 28px; background-color: #0B0F17; border-top: 1px solid rgba(255,255,255,0.08); font-size: 11px; color: #64748B; text-align: center;">
            Ask Elon &middot; Grounded in UK Employment Rights Act 1996 &amp; ACAS Code of Practice
          </div>
        </div>
      `;

      const resendApiKey = (process.env.RESEND_API_KEY || "").trim();
      const fromAddress =
        (process.env.RESEND_FROM_EMAIL || process.env.MAIL_FROM || "").trim() ||
        "Ask Elon Legal <onboarding@resend.dev>";

      const maskedEmail = tokenEmail.replace(/^(.{1})(.*)(@.*)$/, (_, a, b, c) => `${a}***${c}`);

      if (resendApiKey) {
        const resendResp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [tokenEmail],
            subject,
            text: rawMarkdown,
            html: htmlBody,
            attachments: [
              {
                filename,
                content: Buffer.from(rawMarkdown, "utf-8").toString("base64"),
              },
            ],
          }),
        });

        const resendData: any = await resendResp.json().catch(() => ({}));
        if (resendResp.ok && resendData?.id) {
          res.json({
            ok: true,
            provider: "resend",
            deliveryId: resendData.id,
            toEmail: maskedEmail,
            recipientOverridden: Boolean(body.toEmail && String(body.toEmail).trim().toLowerCase() !== tokenEmail),
            sentAt: new Date().toISOString(),
          });
          return;
        }

        console.warn("[Resend API] Response error status:", resendResp.status);
        res.status(502).json({
          error: "Resend API rejected the email delivery request.",
          code: "RESEND_API_ERROR",
        });
        return;
      }

      res.json({
        ok: true,
        provider: "resend_preview_sandbox",
        deliveryId: `re_sim_${Date.now().toString(36)}`,
        toEmail: maskedEmail,
        recipientOverridden: Boolean(body.toEmail && String(body.toEmail).trim().toLowerCase() !== tokenEmail),
        sentAt: new Date().toISOString(),
        note: "RESEND_API_KEY not configured; simulated dispatch.",
      });
    } catch (err: any) {
      console.error("Error in /api/email/transcript:", err?.message || err);
      res.status(500).json({ error: "Failed to send transcript email.", code: "SERVER_ERROR" });
    }
  });

  // --- IN-APP HELP CHAT ENDPOINT (POST /api/help/chat) ---
  // Works for both guests and logged-in users (no subscription required).
  // In-memory rate limit: max 10 requests/minute and 60/day per IP and per UID (if authenticated).
  const helpRateBuckets = new Map<string, number[]>();
  const HELP_LIMIT_PER_MIN = 10;
  const HELP_LIMIT_PER_DAY = 60;
  const ONE_MIN_MS = 60 * 1000;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  function checkAndRecordHelpRateLimit(keys: string[]): {
    allowed: boolean;
    retryAfterSeconds: number;
  } {
    const now = Date.now();
    // Periodically prune expired keys when map grows
    if (helpRateBuckets.size > 1500) {
      for (const [k, timestamps] of helpRateBuckets.entries()) {
        const recent = timestamps.filter((ts) => now - ts < ONE_DAY_MS);
        if (recent.length === 0) {
          helpRateBuckets.delete(k);
        } else {
          helpRateBuckets.set(k, recent);
        }
      }
    }

    for (const key of keys) {
      const existing = helpRateBuckets.get(key) || [];
      const dayTimestamps = existing.filter((ts) => now - ts < ONE_DAY_MS);
      const minTimestamps = dayTimestamps.filter((ts) => now - ts < ONE_MIN_MS);

      if (minTimestamps.length >= HELP_LIMIT_PER_MIN) {
        const oldestInMin = minTimestamps[0] || now;
        const retrySec = Math.max(2, Math.ceil((ONE_MIN_MS - (now - oldestInMin)) / 1000));
        return { allowed: false, retryAfterSeconds: retrySec };
      }

      if (dayTimestamps.length >= HELP_LIMIT_PER_DAY) {
        return { allowed: false, retryAfterSeconds: 60 };
      }
    }

    for (const key of keys) {
      const existing = helpRateBuckets.get(key) || [];
      const dayTimestamps = existing.filter((ts) => now - ts < ONE_DAY_MS);
      dayTimestamps.push(now);
      helpRateBuckets.set(key, dayTimestamps);
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  function inferHelpSources(locale: HelpLocale, queryAndReply: string): string[] {
    const pack = HELP_KNOWLEDGE[locale] || HELP_KNOWLEDGE.en;
    const lower = queryAndReply.toLowerCase();
    const matched = new Set<string>();

    for (const topic of pack.topics) {
      const titleWords = topic.title
        .toLowerCase()
        .split(/[^a-z0-9ąćęłńóśźżăâîșț]+/i)
        .filter((w) => w.length >= 4);
      if (titleWords.some((w) => lower.includes(w))) {
        matched.add(topic.source);
      }
    }

    if (matched.size === 0) {
      matched.add("src/components/TermsPrivacyModal.tsx");
    }

    return Array.from(matched).slice(0, 3);
  }

  app.post("/api/help/chat", requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUser = req.authUser!;
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ error: "Invalid request payload.", code: "INVALID_PAYLOAD" });
        return;
      }

      const allowedKeys = new Set(["message", "locale", "history"]);
      for (const k of Object.keys(body)) {
        if (!allowedKeys.has(k)) {
          res.status(400).json({ error: `Unexpected field: ${k}`, code: "INVALID_FIELD" });
          return;
        }
      }

      const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
      if (!rawMessage || rawMessage.length < 1 || rawMessage.length > 500) {
        res.status(400).json({
          error: "Message must be a non-empty string between 1 and 500 characters.",
          code: "INVALID_MESSAGE",
        });
        return;
      }

      const rawLocale = body.locale;
      if (rawLocale !== "en" && rawLocale !== "pl" && rawLocale !== "ro") {
        res.status(400).json({
          error: "Invalid locale. Must be 'en', 'pl', or 'ro'.",
          code: "INVALID_LOCALE",
        });
        return;
      }
      const locale: HelpLocale = rawLocale;

      const validatedHistory: { role: "user" | "model"; text: string }[] = [];
      if (body.history !== undefined) {
        if (!Array.isArray(body.history) || body.history.length > 6) {
          res.status(400).json({
            error: "History must be an array with at most 6 turns.",
            code: "INVALID_HISTORY",
          });
          return;
        }
        for (const item of body.history) {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            res.status(400).json({ error: "Invalid history entry.", code: "INVALID_HISTORY" });
            return;
          }
          const role = item.role;
          const text = typeof item.text === "string" ? item.text.trim() : "";
          if ((role !== "user" && role !== "model") || text.length < 1 || text.length > 500) {
            res.status(400).json({
              error: "Each history turn must have role 'user' or 'model' and text 1–500 chars.",
              code: "INVALID_HISTORY",
            });
            return;
          }
          validatedHistory.push({ role, text });
        }
      }

      // Extract client IP using right-most X-Forwarded-For entry (added by trusted proxy in front of Cloud Run)
      const clientIp = ((): string => {
        const xff = req.headers["x-forwarded-for"];
        if (typeof xff === "string" && xff.trim()) {
          const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
          if (parts.length > 0) return parts[parts.length - 1].replace(/^::ffff:/, "");
        }
        const socketIp = req.socket?.remoteAddress || "";
        return socketIp.replace(/^::ffff:/, "") || "127.0.0.1";
      })();

      const rateKeys = [`ip:${clientIp}`, `uid:${authUser.uid}`];
      const rateCheck = checkAndRecordHelpRateLimit(rateKeys);
      if (!rateCheck.allowed) {
        sendRateLimitResponse(res, rateCheck.retryAfterSeconds);
        return;
      }

      const hasContactAdminKeyword = detectContactAdminIntent(rawMessage);
      const ai = getAiClient();
      const systemPrompt = buildHelpSystemPrompt(locale);

      const contents = [
        ...validatedHistory.map((turn) => ({
          role: turn.role,
          parts: [{ text: turn.text }],
        })),
        {
          role: "user" as const,
          parts: [{ text: rawMessage }],
        },
      ];

      let modelReply = "";

      if (ai) {
        try {
          const response = await callGeminiWithBackoff(
            async () => {
              try {
                return await ai.models.generateContent({
                  model: "gemini-3.1-flash-lite",
                  contents,
                  config: {
                    systemInstruction: systemPrompt,
                    temperature: 0.2,
                    maxOutputTokens: 320,
                  },
                });
              } catch (innerErr: any) {
                if (isRateLimitError(innerErr)) throw innerErr;
                return await ai.models.generateContent({
                  model: "gemini-4-hydrogen",
                  contents,
                  config: {
                    systemInstruction: systemPrompt,
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                    maxOutputTokens: 320,
                  },
                });
              }
            },
            { maxRetries: 1, endpointLabel: "help-chat" }
          );
          modelReply = String(response.text || "").trim();
        } catch (err: any) {
          if (isRateLimitError(err)) {
            const retrySec =
              err instanceof GeminiRateLimitError
                ? err.retryAfterSeconds
                : extractRetryAfterSeconds(err, 8);
            sendRateLimitResponse(res, retrySec);
            return;
          }
          console.error("[Help Chat] Upstream generation error count=1:", err?.status || err?.code || "ERR");
        }
      }

      const hadContactTag = /\[CONTACT_ADMIN\]/i.test(modelReply);
      let cleanedReply = modelReply
        .replace(/\[CONTACT_ADMIN\]/gi, "")
        .replace(/\[COMPANY NAME\]|\[REGISTERED ADDRESS\]|\[DATE TO BE CONFIRMED\]/gi, "")
        .trim();

      if (!cleanedReply) {
        if (hasContactAdminKeyword) {
          cleanedReply =
            locale === "pl"
              ? "Możesz wysłać wiadomość bezpośrednio do administratora za pomocą formularza poniżej, kliknąć ikonę Wiadomości i Wsparcie w górnym pasku aplikacji lub napisać na contact@askelon.uk."
              : locale === "ro"
              ? "Poți trimite un mesaj direct administratorului folosind formularul de mai jos, din Mesaje și Suport în antetul aplicației sau pe email la contact@askelon.uk."
              : "You can send a message directly to the administrator using the form below, open Messages & Support in the app header, or email contact@askelon.uk.";
        } else {
          cleanedReply =
            locale === "pl"
              ? "Nie mam tej informacji w bazie Pomocy. Napisz do nas w sekcji Wiadomości i Wsparcie w górnym pasku aplikacji lub wyślij e-mail na contact@askelon.uk."
              : locale === "ro"
              ? "Nu am această informație în baza de Ajutor. Scrie-ne în Mesaje și Suport din antetul aplicației sau trimite un email la contact@askelon.uk."
              : "I don't have that information right now. Please write to us in Messages & Support in the app header, or email contact@askelon.uk.";
        }
      }

      const action: "contact_admin" | undefined =
        hadContactTag || hasContactAdminKeyword ? "contact_admin" : undefined;

      const source = inferHelpSources(locale, `${rawMessage} ${cleanedReply}`);

      res.status(200).json({
        reply: cleanedReply,
        ...(action ? { action } : {}),
        source,
      });
    } catch {
      res.status(500).json({
        error: "Unable to process Help request at this moment.",
      });
    }
  });

  const distPath = path.resolve(__dirname, "dist");
  const isProduction = isProductionRuntime();

  const mountProductionStatic = () => {
    // Serve sw.js, sw-cache-cleanup.js, and manifest.webmanifest with Cache-Control: no-cache (KROK 6)
    app.get("/sw.js", (_req, res) => {
      const swFile = path.join(distPath, "sw.js");
      if (fs.existsSync(swFile)) {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Service-Worker-Allowed", "/");
        res.sendFile(swFile);
      } else {
        res.status(404).send("// sw.js not found");
      }
    });

    app.get("/sw-cache-cleanup.js", (_req, res) => {
      const cleanupFile = path.join(distPath, "sw-cache-cleanup.js");
      if (fs.existsSync(cleanupFile)) {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.sendFile(cleanupFile);
      } else {
        res.status(404).send("// sw-cache-cleanup.js not found");
      }
    });

    app.get("/manifest.webmanifest", (_req, res) => {
      const manifestFile = path.join(distPath, "manifest.webmanifest");
      if (fs.existsSync(manifestFile)) {
        res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.sendFile(manifestFile);
      } else {
        res.status(404).json({ error: "Manifest not found" });
      }
    });

    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === "sw.js" ||
            base === "sw-cache-cleanup.js" ||
            base === "manifest.webmanifest" ||
            base === "index.html"
          ) {
            res.setHeader("Cache-Control", "no-cache");
          }
        },
      })
    );

    app.get(/.*/, (req, res) => {
      if (req.path.startsWith("/api/")) {
        res.status(404).json({ error: "API route not found" });
        return;
      }
      const indexFile = path.join(distPath, "index.html");
      if (fs.existsSync(indexFile)) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        res.sendFile(indexFile);
      } else {
        res.status(503).send("Application build not found. Run npm run build first.");
      }
    });
  };

  if (!isProduction) {
    // Dev preview mode only: self-destructing SW so AI Studio preview iframes never stay stuck on stale HTML
    const SW_CLEANUP_SCRIPT = `
self.addEventListener("install", () => {
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try {
      await self.clients.claim();
    } catch {}
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith("workbox-")).map((k) => caches.delete(k))
      );
    } catch {}
    try {
      await self.registration.unregister();
    } catch {}
  })());
});
`.trim();

    app.get(["/dev-sw.js", "/sw.js"], (req, res) => {
      const host = String(req.hostname || req.headers.host || "").toLowerCase();
      const isPreviewHost =
        host === "localhost" ||
        host === "127.0.0.1" ||
        host.startsWith("localhost:") ||
        host.startsWith("127.0.0.1:") ||
        host.startsWith("ais-dev-") ||
        host.startsWith("ais-pre-");

      if (req.path === "/sw.js" && !isPreviewHost) {
        const swFile = path.join(distPath, "sw.js");
        if (fs.existsSync(swFile)) {
          res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          res.setHeader("Cache-Control", "no-cache");
          res.setHeader("Service-Worker-Allowed", "/");
          res.sendFile(swFile);
          return;
        }
      }

      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.setHeader("Service-Worker-Allowed", "/");
      res.status(200).send(SW_CLEANUP_SCRIPT);
    });

    app.get(["/registerSW.js", "/suppress-warnings.js", /^\/workbox-[^/]+\.js$/], (req, res, next) => {
      const host = String(req.hostname || req.headers.host || "").toLowerCase();
      const isPreviewHost =
        host === "localhost" ||
        host === "127.0.0.1" ||
        host.startsWith("localhost:") ||
        host.startsWith("127.0.0.1:") ||
        host.startsWith("ais-dev-") ||
        host.startsWith("ais-pre-");

      if (!isPreviewHost && /^\/workbox-[^/]+\.js$/.test(req.path)) {
        next();
        return;
      }

      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.status(200).send("// Service worker disabled in preview mode\n");
    });

    app.get("/manifest.webmanifest", (_req, res) => {
      res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.status(200).json({
        id: "/",
        name: "Ask Elon - UK Employment Law Companion",
        short_name: "Ask Elon",
        start_url: "/",
        scope: "/",
        display: "standalone",
        theme_color: "#141B23",
        background_color: "#141B23",
      });
    });

    app.use((req, res, next) => {
      if (req.method === "GET" && (req.path === "/" || req.path === "/index.html")) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      }
      next();
    });

    // Start listening immediately so Nginx never sees ECONNREFUSED (502 -> warmup.html) while Vite initializes
    let viteMiddlewares: express.RequestHandler | null = null;
    let fallbackToStatic = false;

    const viteInitPromise = (async () => {
      try {
        const { createServer: createViteServer } = await import("vite");
        const hmrWatchDisabled = process.env.DISABLE_HMR === "true";
        const vite = await createViteServer({
          server: {
            middlewareMode: true,
            host: "0.0.0.0",
            port: PORT,
            allowedHosts: true,
            watch: hmrWatchDisabled ? null : undefined,
            hmr: false,
          },
          appType: "spa",
        });
        viteMiddlewares = vite.middlewares;
      } catch (viteErr: any) {
        console.warn(
          "[Server] Vite dev middleware unavailable; falling back to static dist/ serving:",
          viteErr?.message || viteErr
        );
        fallbackToStatic = true;
      }
    })();

    app.use(async (req, res, next) => {
      if (!viteMiddlewares && !fallbackToStatic) {
        await viteInitPromise;
      }
      if (viteMiddlewares) {
        viteMiddlewares(req, res, next);
        return;
      }
      next();
    });

    mountProductionStatic();
  } else {
    mountProductionStatic();
  }

  // Global Express error handler: always return JSON for /api/* errors instead of dropping connections
  app.use(
    (
      err: any,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const status =
        typeof err?.status === "number" && err.status >= 400 && err.status < 600
          ? err.status
          : typeof err?.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 600
          ? err.statusCode
          : 500;
      console.error(`[Server Error] ${req.method} ${req.path} (${status}):`, err?.message || err);
      if (req.path.startsWith("/api/")) {
        res.status(status).json({
          error: status >= 500 ? "Internal server error." : String(err?.message || "Bad request."),
        });
        return;
      }
      res.status(status).send(status >= 500 ? "Internal server error." : "Bad request.");
    }
  );

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Ask Elon server running on http://0.0.0.0:${PORT}`);
    const stripeStatus = validateStripeConfig();
    if (stripeStatus.ready) {
      console.log(
        `[Stripe Config] LIVE mode enabled (priceConfigured=${Boolean(stripeStatus.priceId)}, webhookSecretConfigured=${stripeStatus.webhookSecretConfigured}, appUrlConfigured=${Boolean(stripeStatus.appUrl)}).`
      );
    }
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
