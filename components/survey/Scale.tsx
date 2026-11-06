// Seven-point proficiency scale presentation (BRD §6.4a, v2.1 decision 12). Every rating surface —
// the self / manager form, the admin preview and the scale reference card — shows the same seven
// points, the same hover text and the same half-step legend. Client-safe (no server imports).
import { PROF7, PROFICIENCY_SCALE, LEVEL_NAME } from "@/lib/constants";

/** Hover text: a whole value shows the level name; a half value "Between <lower> and <upper>". */
export function scaleHover(v: number): string {
  if (Number.isInteger(v)) return LEVEL_NAME[v] || String(v);
  return `Between ${LEVEL_NAME[Math.floor(v)]} and ${LEVEL_NAME[Math.ceil(v)]}`;
}

/** Option label: level name for whole points, the number for half-steps. */
export const scaleLabel = (v: number) => (Number.isInteger(v) ? LEVEL_NAME[v] : String(v));

/** The legend that explains half-steps with the 2.5 example. */
export function ScaleLegend({ style }: { style?: React.CSSProperties }) {
  return (
    <div style={{ fontSize: 11.5, color: "var(--muted)", lineHeight: 1.5, ...style }}>
      <b style={{ color: "#33403a" }}>Seven-point scale.</b> Four levels — {PROFICIENCY_SCALE.map((s) => `${s.level} ${s.name}`).join(", ")} — with a half-step between each.
      A half-step means between two levels: <b style={{ color: "#33403a" }}>2.5 = between Working and Practitioner</b> (an average of exactly 2.5 reads as “Working+”). Hover any point for its meaning.
    </div>
  );
}

/** Static seven-point row (previews). `mark` highlights one value (e.g. the required level in Admin view). */
export function ScaleRow({ mark }: { mark?: number }) {
  return (
    <div className="pv-scale">
      {PROF7.map((o) => <div key={o.value} className={`pv-opt ${mark === o.value ? "req" : ""}`} title={scaleHover(o.value)}>{scaleLabel(o.value)}</div>)}
    </div>
  );
}

/** Scale reference card: the four anchors with descriptors plus the seven rating points. */
export function ScaleReferenceCard() {
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Proficiency scale</h3><span className="chip">seven-point</span></div>
      <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
        {PROFICIENCY_SCALE.map((s) => (
          <div key={s.level} className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">{s.level} · {s.name}</span><span style={{ fontSize: 12.5, color: "#33403a" }}>{s.descriptor}</span></div>
        ))}
      </div>
      <ScaleRow />
      <ScaleLegend style={{ marginTop: 10 }} />
    </div>
  );
}
