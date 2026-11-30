import { auth } from "../firebase";

export interface SubscriptionStatusResponse {
  active: boolean;
  status: string;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  hasBillingPortal: boolean;
  stripeConfigured: boolean;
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
      cache: "no-store",
    });
  }

  return response;
}

export async function fetchSubscriptionStatus(options?: {
  sessionId?: string;
  reconcile?: boolean;
}): Promise<SubscriptionStatusResponse> {
  const params = new URLSearchParams();
  if (options?.sessionId) {
    params.set("session_id", options.sessionId);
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

export async function createStripeCheckoutSession(): Promise<{ url: string }> {
  const response = await fetchWithFirebaseAuth("/api/payments/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.url) {
    throw new Error(
      data?.error || `Could not start Stripe Checkout (${response.status})`
    );
  }
  return { url: String(data.url) };
}

export async function createBillingPortalSession(): Promise<{ url: string }> {
  const response = await fetchWithFirebaseAuth("/api/payments/portal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.url) {
    throw new Error(
      data?.error || `Could not open Stripe Billing Portal (${response.status})`
    );
  }
  return { url: String(data.url) };
}

/**
 * Safely navigates to an external Stripe Checkout / Billing Portal URL.
 * Returns `false` if running inside a cross-origin iframe where top-level
 * redirect is restricted, allowing the UI to show a direct `<a target="_blank">` link.
 */
export function navigateToStripeUrl(url: string): boolean {
  try {
    if (window.self !== window.top && window.top) {
      window.top.location.href = url;
      return true;
    }
    window.location.assign(url);
    return true;
  } catch {
    // Cross-origin iframe blocked window.top.location; caller should render a direct link
    return false;
  }
}
