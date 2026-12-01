import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  Unsubscribe,
} from "firebase/firestore";
import { db } from "../firebase";

export type SupportMessageStatus = "new" | "read" | "answered";

export interface SupportMessageItem {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  subject: string;
  text: string;
  createdAtMs: number;
  createdAtFormatted: string;
  status: SupportMessageStatus;
  adminReply?: string;
  repliedAtMs?: number;
  repliedAtFormatted?: string;
  userReadReply?: boolean;
}

const SUPPORT_COLLECTION = "support_messages";
const MAX_MESSAGES_PER_DAY = 5;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function formatTimestamp(ms?: number, rawTs?: any): string {
  try {
    let targetMs = typeof ms === "number" && ms > 0 ? ms : 0;
    if (!targetMs && rawTs && typeof rawTs.toMillis === "function") {
      targetMs = rawTs.toMillis();
    }
    if (!targetMs) return "";
    return new Date(targetMs).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function mapDocToSupportMessage(id: string, data: Record<string, any>): SupportMessageItem {
  const createdAtMs =
    typeof data.createdAtMs === "number"
      ? data.createdAtMs
      : typeof data.createdAt?.toMillis === "function"
      ? data.createdAt.toMillis()
      : Date.now();
  const repliedAtMs =
    typeof data.repliedAtMs === "number"
      ? data.repliedAtMs
      : typeof data.repliedAt?.toMillis === "function"
      ? data.repliedAt.toMillis()
      : undefined;

  return {
    id: String(data.id || id),
    uid: String(data.uid || ""),
    email: String(data.email || ""),
    displayName: String(data.displayName || ""),
    subject: String(data.subject || ""),
    text: String(data.text || ""),
    createdAtMs,
    createdAtFormatted: formatTimestamp(createdAtMs, data.createdAt),
    status:
      data.status === "answered" || data.status === "read" ? data.status : "new",
    adminReply: typeof data.adminReply === "string" ? data.adminReply : undefined,
    repliedAtMs,
    repliedAtFormatted: repliedAtMs
      ? formatTimestamp(repliedAtMs, data.repliedAt)
      : undefined,
    userReadReply: Boolean(data.userReadReply),
  };
}

export class SupportMessageDailyLimitError extends Error {
  code = "DAILY_LIMIT_EXCEEDED";
  constructor() {
    super("Daily support message limit (5/day) reached.");
    this.name = "SupportMessageDailyLimitError";
  }
}

export async function sendSupportMessage(params: {
  uid: string;
  email: string;
  displayName: string;
  subject?: string;
  text: string;
}): Promise<SupportMessageItem> {
  const uid = params.uid.trim();
  if (!uid) {
    throw new Error("Authentication required to send a support message.");
  }

  const cleanSubject = (params.subject || "").trim().slice(0, 200);
  const cleanText = params.text.trim();
  if (!cleanText || cleanText.length < 1 || cleanText.length > 2000) {
    throw new Error("Message text must be between 1 and 2000 characters.");
  }

  // Enforce max 5 messages per day per user
  const now = Date.now();
  const userQuery = query(
    collection(db, SUPPORT_COLLECTION),
    where("uid", "==", uid)
  );
  const existingSnap = await getDocs(userQuery);
  const sentLast24h = existingSnap.docs.filter((d) => {
    const data = d.data();
    const ts =
      typeof data.createdAtMs === "number"
        ? data.createdAtMs
        : typeof data.createdAt?.toMillis === "function"
        ? data.createdAt.toMillis()
        : 0;
    return now - ts < ONE_DAY_MS;
  }).length;

  if (sentLast24h >= MAX_MESSAGES_PER_DAY) {
    throw new SupportMessageDailyLimitError();
  }

  const msgId = `sup_${now}_${Math.random().toString(36).slice(2, 8)}`;
  const docRef = doc(db, SUPPORT_COLLECTION, msgId);

  const payload = {
    id: msgId,
    uid,
    email: (params.email || "").trim().slice(0, 254),
    displayName: (params.displayName || "").trim().slice(0, 160),
    subject: cleanSubject,
    text: cleanText,
    createdAt: serverTimestamp(),
    createdAtMs: now,
    status: "new" as const,
  };

  await setDoc(docRef, payload);

  return {
    id: msgId,
    uid,
    email: payload.email,
    displayName: payload.displayName,
    subject: cleanSubject,
    text: cleanText,
    createdAtMs: now,
    createdAtFormatted: formatTimestamp(now),
    status: "new",
  };
}

export function subscribeUserSupportMessages(
  uid: string,
  onUpdate: (messages: SupportMessageItem[]) => void
): Unsubscribe {
  if (!uid) {
    onUpdate([]);
    return () => {};
  }

  const q = query(collection(db, SUPPORT_COLLECTION), where("uid", "==", uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => mapDocToSupportMessage(d.id, d.data()))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    () => {
      // Ignore transient permission/offline snapshot warnings
    }
  );
}

export function subscribeAdminSupportMessages(
  onUpdate: (messages: SupportMessageItem[]) => void
): Unsubscribe {
  const q = query(collection(db, SUPPORT_COLLECTION));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => mapDocToSupportMessage(d.id, d.data()))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    () => {
      // Ignore if current user is not admin
    }
  );
}

export async function replyToSupportMessage(
  messageId: string,
  adminReplyText: string
): Promise<void> {
  const cleanReply = adminReplyText.trim().slice(0, 4000);
  if (!cleanReply) return;

  const docRef = doc(db, SUPPORT_COLLECTION, messageId);
  await updateDoc(docRef, {
    status: "answered",
    adminReply: cleanReply,
    repliedAt: serverTimestamp(),
    repliedAtMs: Date.now(),
    userReadReply: false,
  });
}

export async function markSupportMessageReadByAdmin(
  messageId: string
): Promise<void> {
  const docRef = doc(db, SUPPORT_COLLECTION, messageId);
  await updateDoc(docRef, {
    status: "read",
  });
}

export async function markSupportReplyReadByUser(
  messageId: string
): Promise<void> {
  const docRef = doc(db, SUPPORT_COLLECTION, messageId);
  await updateDoc(docRef, {
    userReadReply: true,
  });
}
