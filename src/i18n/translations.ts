import { Locale } from "../types";
import { en } from "./locales/en";
import { pl } from "./locales/pl";
import { ro } from "./locales/ro";

export const localesByCode: Record<Locale, Record<string, string>> = {
  en,
  pl,
  ro,
};

// Reconstruct legacy translations map for backwards compatibility
export const translations: Record<string, Record<Locale, string>> = Object.keys(
  en
).reduce((acc, key) => {
  acc[key] = {
    en: en[key] || "",
    pl: pl[key] || en[key] || "",
    ro: ro[key] || en[key] || "",
  };
  return acc;
}, {} as Record<string, Record<Locale, string>>);

const loggedMissingKeys = new Set<string>();

function humanizeMissingKey(rawKey: string): string {
  const cleaned = rawKey
    .replace(/^(profile|chat|cases|auth|drawer|sentModal|net)\./i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b(Btn|Label|Heading|Title|Sub|Aria|Toast)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Details";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function getTranslation(key: string, locale: Locale): string {
  const activeDict = localesByCode[locale] || en;
  const localizedValue = activeDict[key];
  if (localizedValue && localizedValue.trim().length > 0) {
    return localizedValue;
  }

  const englishFallback = en[key];
  if (englishFallback && englishFallback.trim().length > 0) {
    if (
      typeof import.meta !== "undefined" &&
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
    ) {
      const logId = `${locale}:${key}`;
      if (!loggedMissingKeys.has(logId)) {
        loggedMissingKeys.add(logId);
        console.warn(
          `[i18n] Missing translation for key "${key}" in locale "${locale}". Falling back to English.`
        );
      }
    }
    return englishFallback;
  }

  if (
    typeof import.meta !== "undefined" &&
    (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
  ) {
    if (!loggedMissingKeys.has(key)) {
      loggedMissingKeys.add(key);
      console.warn(`[i18n] Missing translation key "${key}" across all locales.`);
    }
  }
  return humanizeMissingKey(key);
}

const LOCALE_BCP47: Record<Locale, string> = {
  en: "en-GB",
  pl: "pl-PL",
  ro: "ro-RO",
};

export function formatLocaleNumber(
  value: number,
  locale: Locale,
  fractionDigits: number = 1
): string {
  return new Intl.NumberFormat(LOCALE_BCP47[locale] || "en-GB", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

export function formatStorageQuota(
  usedGb: number,
  totalGb: number,
  locale: Locale
): string {
  const usedStr = formatLocaleNumber(usedGb, locale, 1);
  const totalStr = formatLocaleNumber(totalGb, locale, 0);
  const label = getTranslation("drawerStorageQuotaLabel", locale);
  const ofWord = getTranslation("drawerStorageOfWord", locale);
  return `${label}: ${usedStr} GB ${ofWord} ${totalStr} GB`;
}

export function formatStorageRemaining(
  remainingMb: number,
  locale: Locale
): string {
  const mbStr = formatLocaleNumber(remainingMb, locale, 0);
  const prefix = getTranslation("drawerStorageRemainingPrefix", locale);
  const suffix = getTranslation("drawerStorageRemainingSuffix", locale);
  return `${prefix} ${mbStr} MB ${suffix}`;
}

export function formatLocaleDate(
  dateInput: string | number | Date,
  locale: Locale
): string {
  if (!dateInput) return "";
  const parsed =
    dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) {
    return String(dateInput);
  }
  return new Intl.DateTimeFormat(LOCALE_BCP47[locale] || "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export function normalizeAscii(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0142/g, "l")
    .replace(/\u0141/g, "L")
    .toLowerCase()
    .trim();
}

export function stripTechnicalPrefix(value: string): string {
  if (!value) return "";
  return value
    .replace(
      /^(sprawa|podstawa|firma|employer|pracodawca|odbiorca|recipient|nadawca|sender|do|to|rozmowa|dowod|dow\u00f3d|kategoria|category|case|legal basis|temei legal|caz|companie|angajator)\s*:\s*/i,
      ""
    )
    .replace(/^(profile\.|status_|qa-bot-)/i, "")
    .trim();
}

export function localizeNoteCategory(
  rawCategory: string,
  locale: Locale
): string {
  const cleaned = stripTechnicalPrefix(rawCategory);
  const norm = normalizeAscii(cleaned);
  if (norm.includes("godzin") || norm.includes("grafik") || norm.includes("hour") || norm.includes("rota") || norm.includes("program")) {
    return getTranslation("profileNoteCatHours", locale);
  }
  if (norm.includes("wyplat") || norm.includes("potrac") || norm.includes("wage") || norm.includes("salari")) {
    return getTranslation("profileNoteCatWages", locale);
  }
  if (norm.includes("przelozon") || norm.includes("manager") || norm.includes("supervisor") || norm.includes("superior")) {
    return getTranslation("profileNoteCatManager", locale);
  }
  if (norm.includes("bhp") || norm.includes("wypadek") || norm.includes("zdrow") || norm.includes("safety") || norm.includes("securitate")) {
    return getTranslation("profileNoteCatSafety", locale);
  }
  if (norm.includes("mobbing") || norm.includes("dyskrymin") || norm.includes("nierown") || norm.includes("bully") || norm.includes("hartuir")) {
    return getTranslation("profileNoteCatBullying", locale);
  }
  if (norm.includes("urlop") || norm.includes("holiday") || norm.includes("concediu")) {
    return getTranslation("profileNoteCatLeave", locale);
  }
  if (norm.includes("dyscyplin") || norm.includes("disciplin")) {
    return getTranslation("profileNoteCatDiscipline", locale);
  }
  if (norm.includes("inne") || norm.includes("other") || norm.includes("alte")) {
    return getTranslation("profileNoteCatOther", locale);
  }
  return cleaned;
}

export function localizeLetterTitle(
  rawTitle: string,
  templateId: string | undefined,
  primaryTag: string | undefined,
  locale: Locale
): string {
  const cleaned = stripTechnicalPrefix(rawTitle);
  const norm = normalizeAscii(cleaned);

  if (
    norm.includes("holiday") ||
    norm.includes("urlop") ||
    norm.includes("ekwiwalent") ||
    templateId === "flexible_working"
  ) {
    return getTranslation("drawerLetterTitleHoliday", locale);
  }
  if (
    norm.includes("unlawful deduction") ||
    norm.includes("nadgodzin") ||
    norm.includes("overtime") ||
    norm.includes("wezwanie do zaplaty") ||
    templateId === "unpaid_wages" ||
    primaryTag === "Wages"
  ) {
    return getTranslation("drawerLetterTitleWages", locale);
  }
  if (
    norm.includes("protected settlement") ||
    norm.includes("ugod") ||
    norm.includes("111a") ||
    templateId === "settlement_agreement" ||
    primaryTag === "Settlement"
  ) {
    return getTranslation("drawerLetterTitleSettlement", locale);
  }
  if (
    norm.includes("ssp") ||
    norm.includes("sick pay") ||
    norm.includes("chorobow") ||
    templateId === "statutory_sick_pay" ||
    primaryTag === "Sick Pay"
  ) {
    return getTranslation("drawerLetterTitleSickPay", locale);
  }
  if (
    norm.includes("dismissal") ||
    norm.includes("zwolnien") ||
    norm.includes("odwolan") ||
    templateId === "constructive_dismissal" ||
    primaryTag === "Dismissal"
  ) {
    return getTranslation("drawerLetterTitleDismissal", locale);
  }
  if (
    norm.includes("subject access") ||
    norm.includes("sar") ||
    norm.includes("gdpr") ||
    norm.includes("rodo") ||
    templateId === "sar_data_request" ||
    primaryTag === "Data & GDPR"
  ) {
    return getTranslation("drawerLetterTitleSar", locale);
  }
  if (
    norm.includes("formal written grievance") ||
    norm.includes("formal grievance") ||
    norm.includes("skarga") ||
    templateId === "formal_grievance" ||
    primaryTag === "Grievance"
  ) {
    return getTranslation("drawerLetterTitleGrievance", locale);
  }

  return cleaned;
}
