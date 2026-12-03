"use client";
// Shared v2.1 gap UI atoms so every surface labels and colours gaps identically (BRD §6.8):
// the anchor formula note, the five-band gap chip/cell, the perception class tag and coverage flag.
import { useT } from "@/components/i18n/I18nProvider";
import { ANCHOR_LABEL, gapBand, perceptionClass, PERCEPTION_HINT, coverageBand, type GapAnchor } from "@/lib/rules";

/** "gap = required − <anchor>" — shown on every gap view. */
export function AnchorNote({ anchor, style }: { anchor: GapAnchor; style?: React.CSSProperties }) {
  const t = useT();
  return <span className="chip" title={t("Set by the Programme Admin (Gap Analysis → anchor). Calibrated values take precedence; self is used where there is no manager rating.")} style={style}>{t("gap = required − {anchor}", { anchor: t(ANCHOR_LABEL[anchor]) })}</span>;
}

/** A gap value coloured by the shared heat band; `cell` renders it as a filled matrix cell. */
export function GapValue({ gap, cell, title }: { gap: number | null | undefined; cell?: boolean; title?: string }) {
  const t = useT();
  if (gap == null) return <span style={{ color: "var(--muted-2)" }}>·</span>;
  const b = gapBand(gap);
  const txt = (Math.round(gap * 10) / 10).toFixed(1);
  if (cell) return <span title={title ?? `${txt} · ${t(b.label)}`} style={{ display: "inline-block", minWidth: 34, padding: "3px 6px", borderRadius: 5, background: b.bg, color: b.color, fontWeight: 600, textAlign: "center" }}>{txt}</span>;
  return <span title={title ?? t(b.label)} style={{ color: b.color, fontWeight: 600 }}>{txt}</span>;
}

export function GapBandChip({ gap }: { gap: number | null | undefined }) {
  const t = useT();
  const b = gapBand(gap);
  return <span className="chip" style={{ color: b.color, borderColor: b.color, background: b.bg }}>{t(b.label)}</span>;
}

/** Legend for the five heat bands. */
export function GapLegend() {
  const t = useT();
  const items: [number, string][] = [[2.4, t("≥ 2.4 Critical")], [1.8, t("1.8–2.39 High")], [1.2, t("1.2–1.79 Moderate")], [0.7, t("0.7–1.19 Low-moderate")], [0, t("< 0.7 OK")]];
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11.5, color: "var(--muted)" }}>
      {items.map(([v, l]) => { const b = gapBand(v); return <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i style={{ width: 11, height: 11, borderRadius: 3, background: b.bg, border: `1px solid ${b.color}` }} />{l}</span>; })}
    </div>
  );
}

/** Aligned / Over-confident / Under-confident at the shared 0.3 threshold. */
export function PerceptionTag({ delta }: { delta: number | null | undefined }) {
  const t = useT();
  const c = perceptionClass(delta);
  if (!c) return <span style={{ color: "var(--muted-2)" }}>—</span>;
  const color = c === "Aligned" ? "var(--g-ok)" : c === "Over-confident" ? "var(--g-hi)" : "var(--brass)";
  return <span className="chip" title={t(PERCEPTION_HINT[c])} style={{ color, borderColor: color }}>{t(c)}</span>;
}

/** Response coverage with the < 60 % low-confidence flag (does not drive spend). */
export function CoverageFlag({ pct }: { pct: number }) {
  const t = useT();
  const b = coverageBand(pct);
  const color = b.key === "good" ? "var(--g-ok)" : b.key === "moderate" ? "var(--g-mod)" : "var(--g-hi)";
  return <span title={b.lowConfidence ? t("Below 60% coverage — low confidence; does not drive spend") : t("{band} coverage", { band: t(b.label) })} style={{ color, fontWeight: 600 }}>{Math.round(pct)}%{b.lowConfidence ? ` · ${t("low confidence")}` : ""}</span>;
}
