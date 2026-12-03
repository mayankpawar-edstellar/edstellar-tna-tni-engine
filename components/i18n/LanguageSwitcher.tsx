"use client";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import { setLocaleCookie, useLocale, useT } from "./I18nProvider";

/**
 * Language picker used in the top bar (compact: globe + code) and on sign-in / profile (full name).
 * The native <select> sits on top, transparent, so keyboard and screen-reader use stay standard.
 */
export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const locale = useLocale();
  const t = useT();
  const current = LOCALES.find((l) => l.code === locale) ?? LOCALES[0];
  return (
    <label className={compact ? "lang-pick compact" : "lang-pick"} title={`${t("Language")}: ${current.name}`}>
      <span className="lang-globe" aria-hidden="true">🌐</span>
      <span className="lang-cur" aria-hidden="true">{compact ? current.code.toUpperCase() : current.name}</span>
      <select value={locale} onChange={(e) => setLocaleCookie(e.target.value as Locale)} aria-label={t("Language")}>
        {LOCALES.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>
        ))}
      </select>
    </label>
  );
}
