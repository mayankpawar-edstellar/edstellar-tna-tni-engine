import { PROFICIENCY_SCALE } from "@/lib/constants";

// The framework "reference key" — proficiency-level and criticality legends shown above every
// framework tab (ported from the prototype's fwReference). Applies across the whole spine.
const CRIT: [string, string, string][] = [
  ["C1", "Critical", "Compliance, conduct or business-critical — a gap here carries the highest risk. Scheduled first."],
  ["C2", "High", "Important to role performance — addressed after C1 needs."],
  ["C3", "Standard", "Supports the role — scheduled when capacity allows."],
  ["C4", "Low", "Useful but not a training priority this cycle."],
];

function critPill(c: string) {
  return <span className="crit" style={c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : undefined}>{c}</span>;
}

const sectionLabel: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 8 };
const rowBorder: React.CSSProperties = { padding: "7px 0", borderBottom: "1px solid var(--line-2)", fontSize: 12.5, alignItems: "center" };

export function ReferenceKey() {
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Reference key</h3><span className="chip">applies across every tab</span></div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 26 }}>
        <div>
          <div style={sectionLabel}>Proficiency levels</div>
          {PROFICIENCY_SCALE.map((s) => (
            <div key={s.level} style={{ ...rowBorder, display: "grid", gridTemplateColumns: "52px 108px 1fr", gap: 10 }}>
              <span className="lvlbadge" style={{ textAlign: "center" }}>L{s.level}</span>
              <span style={{ fontWeight: 600 }}>{s.name}</span>
              <span style={{ color: "var(--muted)" }}>{s.descriptor}</span>
            </div>
          ))}
        </div>
        <div>
          <div style={sectionLabel}>Criticality</div>
          {CRIT.map((c) => (
            <div key={c[0]} style={{ ...rowBorder, display: "grid", gridTemplateColumns: "40px 74px 1fr", gap: 10 }}>
              {critPill(c[0])}
              <span style={{ fontWeight: 600 }}>{c[1]}</span>
              <span style={{ color: "var(--muted)" }}>{c[2]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
