import "server-only";
import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, INTL_TAG, LOCALE_COOKIE, isLocale, translate, type Locale, type Messages, type TFn, type TVars } from "./config";
import de from "./messages/de.json";
import fr from "./messages/fr.json";
import es from "./messages/es.json";
import it from "./messages/it.json";
import nl from "./messages/nl.json";
import pt from "./messages/pt.json";
import ar from "./messages/ar.json";
import ja from "./messages/ja.json";

const ALL: Record<Locale, Messages> = { en: {}, de, fr, es, it, nl, pt, ar, ja };

/** The signed-in browser's UI language: the tna_lang cookie, else the browser's Accept-Language, else English. */
export async function getLocale(): Promise<Locale> {
  try {
    const c = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (isLocale(c)) return c;
    const accept = (await headers()).get("accept-language") ?? "";
    for (const part of accept.split(",")) {
      const code = part.trim().slice(0, 2).toLowerCase();
      if (isLocale(code)) return code;
    }
  } catch {
    // Outside a request (scripts, background jobs): English.
  }
  return DEFAULT_LOCALE;
}

export function getMessages(locale: Locale): Messages {
  return ALL[locale] ?? {};
}

/** Translator for server components, route handlers and server-side labels. */
export async function getT(): Promise<TFn> {
  const m = getMessages(await getLocale());
  return (english: string, vars?: TVars) => translate(m, english, vars);
}

/** Locale-aware date formatting for server output. */
export async function getIntlTag(): Promise<string> {
  return INTL_TAG[await getLocale()];
}
