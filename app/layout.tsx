import type { Metadata } from "next";
import "../styles/tokens.css";
import "../styles/globals.css";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { dirOf } from "@/lib/i18n/config";
import { I18nProvider } from "@/components/i18n/I18nProvider";

export const metadata: Metadata = {
  title: "Edstellar — TNA / TNI Engine",
  description:
    "Single-cycle Training Needs Analysis & Identification engine (Edstellar). Localhost build.",
};

// Scripts that need their own font (the product fonts, Fraunces and Inter, are Latin only).
const SCRIPT_FONT: Partial<Record<string, string>> = {
  ar: "https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;500;600;700&display=swap",
  ja: "https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;600;700&display=swap",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const font = SCRIPT_FONT[locale];
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <head>{font && <link rel="stylesheet" href={font} />}</head>
      <body>
        <I18nProvider locale={locale} messages={getMessages(locale)}>{children}</I18nProvider>
      </body>
    </html>
  );
}
