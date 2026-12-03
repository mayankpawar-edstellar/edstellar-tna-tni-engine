"use client";
// Hydration-safe dates. `new Date(x).toLocaleString()` during render differs between the server
// (Node's locale/timezone — UTC on Render) and the browser, which makes React reject the SSR HTML.
// These render a deterministic ISO value first, then switch to the viewer's local format once
// mounted in the browser (formatted for the app's UI language).
import { useEffect, useState } from "react";
import { useIntlTag } from "@/components/i18n/I18nProvider";

type Mode = "datetime" | "date";

const stable = (iso: string, mode: Mode) => (mode === "date" ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ") + " UTC");
const local = (iso: string, mode: Mode, tag: string) => {
  const d = new Date(iso);
  return mode === "date" ? d.toLocaleDateString(tag) : d.toLocaleString(tag);
};

/** Formatted date string for attributes such as `title` ("" when `iso` is empty). */
export function useLocalDate(iso: string | null | undefined, mode: Mode = "datetime"): string {
  const tag = useIntlTag(); // the app language, not the browser default
  const [text, setText] = useState(() => (iso ? stable(iso, mode) : ""));
  useEffect(() => { setText(iso ? local(iso, mode, tag) : ""); }, [iso, mode, tag]);
  return text;
}

/** Inline formatted date. */
export function LocalDate({ iso, mode = "datetime" }: { iso: string; mode?: Mode }) {
  return <>{useLocalDate(iso, mode)}</>;
}
