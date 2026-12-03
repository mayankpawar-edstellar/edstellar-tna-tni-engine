"use client";
import { createContext, useCallback, useContext, useMemo } from "react";
import { INTL_TAG, LOCALE_COOKIE, translate, type Locale, type Messages, type TFn, type TVars } from "@/lib/i18n/config";

interface Ctx { locale: Locale; messages: Messages }
const I18nContext = createContext<Ctx>({ locale: "en", messages: {} });

/** Provided once in the root layout with only the current language's messages. */
export function I18nProvider({ locale, messages, children }: Ctx & { children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, messages }), [locale, messages]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Translator for client components: t(englishText, vars). */
export function useT(): TFn {
  const { messages } = useContext(I18nContext);
  return useCallback((english: string, vars?: TVars) => translate(messages, english, vars), [messages]);
}

export function useLocale(): Locale {
  return useContext(I18nContext).locale;
}

/** BCP 47 tag for toLocaleDateString / Intl.NumberFormat in client components. */
export function useIntlTag(): string {
  return INTL_TAG[useContext(I18nContext).locale];
}

/** Saves the language for this browser (1 year) and reloads so server-rendered text switches too. */
export function setLocaleCookie(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
}
