// UI languages for the TNA/TNI app (same 9 as the marketing site).
// English is the source language: every UI string is written in English in the code and that
// English text is the lookup key. lib/i18n/messages/<code>.json maps English -> translation.
// A missing translation falls back to the English text, so nothing ever renders blank.

export const LOCALES = [
  { code: "en", name: "English", dir: "ltr" },
  { code: "de", name: "Deutsch", dir: "ltr" },
  { code: "fr", name: "Français", dir: "ltr" },
  { code: "es", name: "Español", dir: "ltr" },
  { code: "it", name: "Italiano", dir: "ltr" },
  { code: "nl", name: "Nederlands", dir: "ltr" },
  { code: "pt", name: "Português", dir: "ltr" },
  { code: "ar", name: "العربية", dir: "rtl" },
  { code: "ja", name: "日本語", dir: "ltr" },
] as const;

export type Locale = (typeof LOCALES)[number]["code"];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "tna_lang";

/** BCP 47 tag used for dates and numbers (pt = Brazilian Portuguese, as on the website). */
export const INTL_TAG: Record<Locale, string> = {
  en: "en-GB", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", nl: "nl-NL", pt: "pt-BR", ar: "ar", ja: "ja-JP",
};

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && LOCALES.some((l) => l.code === v);
}

export function dirOf(locale: Locale): "ltr" | "rtl" {
  return LOCALES.find((l) => l.code === locale)?.dir ?? "ltr";
}

export type Messages = Record<string, string>;
export type TVars = Record<string, string | number | null | undefined>;
export type TFn = (english: string, vars?: TVars) => string;

/** Look up `english` in the messages and fill {placeholders} from `vars`. */
export function translate(messages: Messages, english: string, vars?: TVars): string {
  const s = messages[english] || english;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars && vars[k] != null ? String(vars[k]) : m));
}

/**
 * Marks a string for translation without translating it yet, for labels kept in shared constants,
 * server data or API messages. The extractor (scripts/i18n-extract.mjs) collects tx(…) and
 * t(…) literals; translate later at render time with t(value).
 */
export function tx<S extends string>(english: S): S {
  return english;
}
