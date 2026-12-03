// Seven-point proficiency scale presentation (BRD §6.4a, v2.1 decision 12). Every rating surface —
// the self / manager form, the admin preview and the scale reference card — shows the same seven
// points, the same hover text and the same half-step legend. Client component (uses the translator).
"use client";
import { PROF7, PROFICIENCY_SCALE, LEVEL_NAME } from "@/lib/constants";
import { useT } from "@/components/i18n/I18nProvider";
import type { TFn } from "@/lib/i18n/config";

/** Hover text: a whole value shows the level name; a half value "Between <lower> and <upper>". */
export function scaleHover(v: number, t: TFn): string {
  if (Number.isInteger(v)) return LEVEL_NAME[v] ? t(LEVEL_NAME[v]) : String(v);
  return t("Between {lower} and {upper}", { lower: t(LEVEL_NAME[Math.floor(v)]), upper: t(LEVEL_NAME[Math.ceil(v)]) });
}

/** Option label: level name for whole points, the number for half-steps. */
export const scaleLabel = (v: number, t: TFn) => (Number.isInteger(v) ? t(LEVEL_NAME[v]) : String(v));

/** The legend that explains half-steps with the 2.5 example. */
export function ScaleLegend({ style }: { style?: React.CSSProperties }) {
  const t = useT();
  return (
    <div style={{ fontSize: 11.5, color: "var(--muted)", lineHeight: 1.5, ...style }}>
      <b style={{ color: "#33403a" }}>{t("Seven-point scale.")}</b> {t("Four levels — {levels} — with a half-step between each.", { levels: PROFICIENCY_SCALE.map((s) => `${s.level} ${t(s.name)}`).join(", ") })}
      {" "}{t("A half-step means between two levels:")} <b style={{ color: "#33403a" }}>{t("2.5 = between Working and Practitioner")}</b> {t("(an average of exactly 2.5 reads as “Working+”). Hover any point for its meaning.")}
    </div>
  );
}

/** Static seven-point row (previews). `mark` highlights one value (e.g. the required level in Admin view). */
export function ScaleRow({ mark }: { mark?: number }) {
  const t = useT();
  return (
    <div className="pv-scale">
      {PROF7.map((o) => <div key={o.value} className={`pv-opt ${mark === o.value ? "req" : ""}`} title={scaleHover(o.value, t)}>{scaleLabel(o.value, t)}</div>)}
    </div>
  );
}

/** Scale reference card: the four anchors with descriptors plus the seven rating points. */
export function ScaleReferenceCard() {
  const t = useT();
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("Proficiency scale")}</h3><span className="chip">{t("seven-point")}</span></div>
      <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
        {PROFICIENCY_SCALE.map((s) => (
          <div key={s.level} className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">{s.level} · {t(s.name)}</span><span style={{ fontSize: 12.5, color: "#33403a" }}>{t(s.descriptor)}</span></div>
        ))}
      </div>
      <ScaleRow />
      <ScaleLegend style={{ marginTop: 10 }} />
    </div>
  );
}
