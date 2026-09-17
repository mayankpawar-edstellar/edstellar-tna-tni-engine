"use client";
import { useMemo, useState } from "react";

export interface ActivityRow { id: string; when: string; actor: string; category: string; action: string }

const CAT_COLOR: Record<string, string> = {
  Framework: "var(--pine)", Survey: "var(--brass)", Report: "var(--g-hi)", Roadmap: "var(--pine)",
  "Focus Groups": "var(--brass)", Assessment: "var(--g-ok)", Budget: "var(--brass)",
  "Data Import": "var(--muted-2)", Setup: "var(--muted-2)", Calendar: "var(--pine)", Access: "var(--g-hi)",
};

export function ActivityClient({ rows }: { rows: ActivityRow[] }) {
  const [cat, setCat] = useState("All");
  const [actor, setActor] = useState("All");
  const cats = useMemo(() => ["All", ...new Set(rows.map((r) => r.category))], [rows]);
  const actors = useMemo(() => ["All", ...new Set(rows.map((r) => r.actor))], [rows]);
  const filtered = rows.filter((r) => (cat === "All" || r.category === cat) && (actor === "All" || r.actor === actor));

  return (
    <>
      <div className="filters">
        <div className="sel"><label>Area</label><select value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="sel"><label>Actor</label><select value={actor} onChange={(e) => setActor(e.target.value)}>{actors.map((a) => <option key={a}>{a}</option>)}</select></div>
        <div style={{ marginLeft: "auto", fontSize: 12.5, color: "var(--muted)", alignSelf: "center" }}>{filtered.length} events</div>
      </div>
      {filtered.length === 0 ? <div className="emptybox">No activity yet.</div> : (
        <div className="card pad0">
          <table>
            <thead><tr><th>When</th><th>Actor</th><th>Area</th><th>Action</th></tr></thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: "nowrap", color: "var(--muted)", fontSize: 12 }}>{new Date(r.when).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                  <td style={{ fontWeight: 600 }}>{r.actor}</td>
                  <td><span className="pill" style={{ color: CAT_COLOR[r.category] || "var(--muted)", borderColor: "var(--line)" }}>{r.category}</span></td>
                  <td>{r.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>Immutable audit trail — actor, timestamp and action for every key mutation (BRD §11.6).</p>
    </>
  );
}
