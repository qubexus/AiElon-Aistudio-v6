import { Locale } from "../types";
import { auth } from "../firebase";
import { getAuthBearerHeaders } from "./paymentService";

export interface HelpChatHistoryTurn {
  role: "user" | "model";
  text: string;
}

export interface HelpChatResponse {
  reply: string;
  action?: "contact_admin";
  source?: string[];
}

export class HelpChatRateLimitError extends Error {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number, message?: string) {
    super(message || "Too many Help requests. Please wait a moment.");
    this.name = "HelpChatRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class HelpChatAuthError extends Error {
  constructor(message?: string) {
    super(message || "Please sign in to use Help chat.");
    this.name = "HelpChatAuthError";
  }
}

export async function askAppHelpChat(params: {
  message: string;
  locale: Locale;
  history?: HelpChatHistoryTurn[];
}): Promise<HelpChatResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new HelpChatAuthError("Sign-in required.");
  }

  const trimmedMsg = params.message.trim().slice(0, 500);
  const safeLocale: "en" | "pl" | "ro" =
    params.locale === "pl" || params.locale === "ro" ? params.locale : "en";
  const safeHistory = (params.history || [])
    .slice(-6)
    .map((turn) => ({
      role: turn.role,
      text: turn.text.trim().slice(0, 500),
    }))
    .filter((turn) => turn.text.length > 0);

  let authHeaders: Record<string, string>;
  try {
    authHeaders = await getAuthBearerHeaders();
  } catch (err) {
    throw new HelpChatAuthError("Sign-in required.");
  }

  const res = await fetch("/api/help/chat", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      message: trimmedMsg,
      locale: safeLocale,
      history: safeHistory,
    }),
  });

  if (res.status === 401) {
    throw new HelpChatAuthError("Authentication required.");
  }

  if (res.status === 429) {
    let retrySec = 10;
    try {
      const errBody = await res.json();
      if (typeof errBody?.retryAfterSeconds === "number") {
        retrySec = errBody.retryAfterSeconds;
      }
    } catch {}
    throw new HelpChatRateLimitError(retrySec);
  }

  if (!res.ok) {
    throw new Error(`Help chat HTTP ${res.status}`);
  }

  const data = await res.json();
  return {
    reply: typeof data?.reply === "string" ? data.reply : "",
    action: data?.action === "contact_admin" ? "contact_admin" : undefined,
    source: Array.isArray(data?.source) ? data.source : undefined,
  };
}
