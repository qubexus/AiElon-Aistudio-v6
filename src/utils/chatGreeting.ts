import { Locale } from "../types";

export function isValidLocale(value?: string | null): value is Locale {
  return value === "pl" || value === "en" || value === "ro";
}

/**
 * Resolves the authoritative `users/{uid}.locale` value during auth sync:
 * - On explicit registration (`forceLocale: true`), saves the chosen registration locale.
 * - On login/reconnect for an existing account, ALWAYS preserves `existingLocale` from Firestore.
 * - If `existingLocale` is missing/invalid, falls back to `optionLocale` (selected on login/register screen)
 *   so it gets persisted to `users/{uid}.locale`.
 */
export function resolveSyncedAccountLocale(
  existingLocale?: string | null,
  optionLocale?: string | null,
  forceLocale: boolean = false
): Locale {
  if (forceLocale && isValidLocale(optionLocale)) {
    return optionLocale;
  }
  if (isValidLocale(existingLocale)) {
    return existingLocale;
  }
  if (isValidLocale(optionLocale)) {
    return optionLocale;
  }
  return "pl";
}

/**
 * Extracts a clean first name from a user's full display name (if present).
 */
export function extractFirstName(fullName?: string | null): string {
  const trimmed = (fullName || "").trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0] || "";
}

/**
 * Builds the static UI greeting shown on a new, empty chat screen in the user's profile language.
 * Pure static UI text — never calls Gemini and consumes zero quota.
 */
export function buildEmptyChatGreeting(locale: Locale, fullName?: string | null): string {
  const firstName = extractFirstName(fullName);

  if (locale === "pl") {
    return firstName
      ? `Cześć ${firstName}! Jestem Elon, Twój kumpel od spraw w pracy. W czym mogę pomóc?`
      : "Cześć! Jestem Elon, Twój kumpel od spraw w pracy. W czym mogę pomóc?";
  }

  if (locale === "ro") {
    return firstName
      ? `Salut, ${firstName}! Sunt Elon, prietenul tău pentru problemele de la muncă. Cu ce te pot ajuta?`
      : "Salut! Sunt Elon, prietenul tău pentru problemele de la muncă. Cu ce te pot ajuta?";
  }

  return firstName
    ? `Hi ${firstName}! I'm Elon, your buddy for workplace issues. How can I help?`
    : "Hi! I'm Elon, your buddy for workplace issues. How can I help?";
}
