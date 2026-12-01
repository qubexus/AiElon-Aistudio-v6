import { Locale } from "../types";
import { auth } from "../firebase";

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

export async function askAppHelpChat(params: {
  message: string;
  locale: Locale;
  history?: HelpChatHistoryTurn[];
}): Promise<HelpChatResponse> {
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

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  try {
    const currentUser = auth.currentUser;
    if (currentUser) {
      const token = await currentUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {
    // Proceed as guest if token unavailable
  }

  const res = await fetch("/api/help/chat", {
    method: "POST",
    headers,
    body: JSON.stringify({
      message: trimmedMsg,
      locale: safeLocale,
      history: safeHistory,
    }),
  });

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
