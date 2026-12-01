import { auth } from "../firebase";

export interface SubscriptionStatusResponse {
  active: boolean;
  status: string;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  hasBillingPortal: boolean;
  stripeConfigured: boolean;
}

export interface StripePaymentConfigResponse {
  publishableKey: string;
  appUrl: string;
}

export interface PromoValidationResponse {
  valid: boolean;
  code?: string;
  label?: string;
  firstAmount?: number;
  firstAmountMinor?: number;
  baseAmount?: number;
  currency?: string;
  error?: string;
}

export interface EmbeddedSubscriptionResponse {
  alreadyActive?: boolean;
  clientSecret?: string;
  subscriptionId?: string;
  amountDue?: number;
  amountDueMinor?: number;
  baseAmount?: number;
  currency?: string;
  promoCode?: string | null;
}

export class PaymentRequiredError extends Error {
  status = 402;
  code = "PAYMENT_REQUIRED";

  constructor(message = "Active Ask Elon PRO subscription required.") {
    super(message);
    this.name = "PaymentRequiredError";
  }
}

export const PAYMENT_REQUIRED_EVENT = "ask-elon:payment-required";

export function notifyPaymentRequired(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PAYMENT_REQUIRED_EVENT));
  }
}

export async function getAuthBearerHeaders(
  forceRefresh: boolean = false
): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return {};
  }
  try {
    const idToken = await currentUser.getIdToken(forceRefresh);
    if (idToken) {
      return { Authorization: `Bearer ${idToken}` };
    }
  } catch (err) {
    console.warn("[Auth] Failed to retrieve Firebase ID token:", err);
  }
  return {};
}

async function fetchWithFirebaseAuth(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const authHeaders = await getAuthBearerHeaders(false);
  const mergedHeaders = new Headers(init.headers || {});
  Object.entries(authHeaders).forEach(([k, v]) => mergedHeaders.set(k, v));

  let response = await fetch(url, {
    ...init,
    headers: mergedHeaders,
    credentials: "include",
    cache: "no-store",
  });

  // Retry once with refreshed ID token if token just expired
  if (response.status === 401 && auth.currentUser) {
    const freshHeaders = await getAuthBearerHeaders(true);
    const retryHeaders = new Headers(init.headers || {});
    Object.entries(freshHeaders).forEach(([k, v]) => retryHeaders.set(k, v));
    response = await fetch(url, {
      ...init,
      headers: retryHeaders,
      credentials: "include",
      cache: "no-store",
    });
  }

  return response;
}

export async function fetchStripePaymentConfig(): Promise<StripePaymentConfigResponse> {
  const response = await fetch("/api/payments/config", {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.publishableKey || typeof data.publishableKey !== "string") {
    throw new Error(
      (typeof data?.error === "string" && data.error.trim()) ||
        `Stripe payment configuration unavailable (HTTP ${response.status})`
    );
  }
  return {
    publishableKey: data.publishableKey,
    appUrl: typeof data.appUrl === "string" ? data.appUrl : "",
  };
}

export async function validatePromoCode(code: string): Promise<PromoValidationResponse> {
  const response = await fetchWithFirebaseAuth("/api/payments/promo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: code.trim() }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      valid: false,
      error:
        (typeof data?.error === "string" && data.error.trim()) ||
        `Could not validate promo code (HTTP ${response.status})`,
    };
  }
  return {
    valid: Boolean(data.valid),
    code: typeof data.code === "string" ? data.code : undefined,
    label: typeof data.label === "string" ? data.label : undefined,
    firstAmount: typeof data.firstAmount === "number" ? data.firstAmount : undefined,
    firstAmountMinor: typeof data.firstAmountMinor === "number" ? data.firstAmountMinor : undefined,
    baseAmount: typeof data.baseAmount === "number" ? data.baseAmount : undefined,
    currency: typeof data.currency === "string" ? data.currency : "gbp",
    error: typeof data.error === "string" ? data.error : undefined,
  };
}

export async function createEmbeddedSubscription(
  promoCode?: string
): Promise<EmbeddedSubscriptionResponse> {
  const payload = promoCode && promoCode.trim() ? { promoCode: promoCode.trim() } : {};
  const response = await fetchWithFirebaseAuth("/api/payments/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      (typeof data?.error === "string" && data.error.trim()) ||
      `Could not initialize subscription payment (HTTP ${response.status})`;
    throw new Error(message);
  }

  if (data?.alreadyActive) {
    return { alreadyActive: true };
  }

  if (!data?.clientSecret || typeof data.clientSecret !== "string") {
    throw new Error("Server did not return a valid Stripe Payment Element client secret.");
  }

  return {
    alreadyActive: false,
    clientSecret: data.clientSecret,
    subscriptionId: typeof data.subscriptionId === "string" ? data.subscriptionId : undefined,
    amountDue: typeof data.amountDue === "number" ? data.amountDue : 9.99,
    amountDueMinor: typeof data.amountDueMinor === "number" ? data.amountDueMinor : 999,
    baseAmount: typeof data.baseAmount === "number" ? data.baseAmount : 9.99,
    currency: typeof data.currency === "string" ? data.currency : "gbp",
    promoCode: typeof data.promoCode === "string" ? data.promoCode : null,
  };
}

export async function fetchSubscriptionStatus(options?: {
  sessionId?: string;
  paymentIntentId?: string;
  reconcile?: boolean;
}): Promise<SubscriptionStatusResponse> {
  const params = new URLSearchParams();
  if (options?.sessionId) {
    params.set("session_id", options.sessionId);
  }
  if (options?.paymentIntentId) {
    params.set("payment_intent", options.paymentIntentId);
  }
  if (options?.reconcile) {
    params.set("reconcile", "1");
  }
  const query = params.toString();
  const url = query ? `/api/payments/status?${query}` : "/api/payments/status";

  const response = await fetchWithFirebaseAuth(url, { method: "GET" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `Failed to verify subscription status (${response.status})`);
  }

  return {
    active: Boolean(data.active),
    status: typeof data.status === "string" ? data.status : "none",
    paidUntil: typeof data.paidUntil === "string" ? data.paidUntil : null,
    cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
    hasBillingPortal: Boolean(data.hasBillingPortal),
    stripeConfigured: Boolean(data.stripeConfigured),
  };
}

export async function createBillingPortalSession(): Promise<{ url: string }> {
  const response = await fetchWithFirebaseAuth("/api/payments/portal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.url || typeof data.url !== "string") {
    const message =
      (typeof data?.error === "string" && data.error.trim()) ||
      `Could not open Stripe Billing Portal (HTTP ${response.status})`;
    console.error("[Stripe Portal] API error:", response.status, message);
    throw new Error(message);
  }
  return { url: data.url };
}

export type StripeRedirectResult = "top" | "popup" | "blocked";

/**
 * Navigates to Stripe Billing Portal outside any preview iframe (used for managing active subscriptions).
 */
export function navigateToStripeUrl(url: string): StripeRedirectResult {
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }

  if (!inIframe) {
    window.location.assign(url);
    return "top";
  }

  try {
    if (window.top) {
      window.top.location.href = url;
      return "top";
    }
  } catch {
    // Cross-origin iframe blocked window.top.location — fall back to a new top-level tab
  }

  try {
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (opened) {
      return "popup";
    }
  } catch {
    // Popup blocked by browser
  }

  return "blocked";
}
