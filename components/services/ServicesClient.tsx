"use client";
import { useState } from "react";

export interface ServicesData {
  catalogue: { cat: string; items: { nm: string; desc: string }[] }[];
  recommended: { nm: string; reason: string }[];
  priorityProgrammes: string[];
}

export function ServicesClient({ data }: { data: ServicesData }) {
  const [tab, setTab] = useState<"recommended" | "catalogue" | "request">("recommended");
  const [selected, setSelected] = useState<string[]>([]);
  const [form, setForm] = useState({ scope: "", timeline: "", budget: "", contact: "" });
  const [submitted, setSubmitted] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function toggle(nm: string) { setSelected((s) => s.includes(nm) ? s.filter((x) => x !== nm) : [...s, nm]); }

  async function submit() {
    setErr(null);
    const res = await fetch("/api/services", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ services: selected, ...form }) });
    const d = await res.json();
    if (!res.ok) { setErr(d.error || "Failed"); return; }
    setSubmitted(true);
  }

  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "9px 11px", border: "1px solid var(--line)", borderRadius: 8, outline: 0, width: "100%" };

  return (
    <>
      <div className="tabs">
        <button className={tab === "recommended" ? "on" : ""} onClick={() => setTab("recommended")}>Recommended for you</button>
        <button className={tab === "catalogue" ? "on" : ""} onClick={() => setTab("catalogue")}>Catalogue</button>
        <button className={tab === "request" ? "on" : ""} onClick={() => setTab("request")}>Request ({selected.length})</button>
      </div>

      {tab === "recommended" && (
        <>
          <div className="anchornote"><div><b>Recommended from this cycle&apos;s actual findings.</b> Each suggestion is tied to a real gap, priority programme or non-training finding — not a generic upsell.</div></div>
          {data.recommended.length === 0 ? <div className="emptybox">Recommendations appear once the cycle has ranked needs.</div> : (
            <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
              {data.recommended.map((r) => (
                <div className="card" key={r.nm}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}><span style={{ fontWeight: 600, fontSize: 14 }}>{r.nm}</span>{selected.includes(r.nm) ? <span className="livebadge" style={{ marginLeft: "auto" }}>✓ selected</span> : <button className="btn ghost" style={{ marginLeft: "auto", padding: "5px 11px" }} onClick={() => toggle(r.nm)}>Add to request</button>}</div>
                  <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Because: {r.reason}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "catalogue" && (
        <>
          {data.catalogue.map((g) => (
            <div key={g.cat} style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: "0 0 8px" }}>{g.cat}</div>
              <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
                {g.items.map((it) => (
                  <div className="card" key={it.nm}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{it.nm}</span>{selected.includes(it.nm) ? <span className="livebadge" style={{ marginLeft: "auto" }}>✓</span> : <button className="btn ghost" style={{ marginLeft: "auto", padding: "4px 10px", fontSize: 12 }} onClick={() => toggle(it.nm)}>Add</button>}</div>
                    <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{it.desc}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {tab === "request" && (
        submitted ? (
          <div className="card" style={{ textAlign: "center", padding: "40px 24px" }}>
            <div className="serif" style={{ fontSize: 22, fontWeight: 600, marginBottom: 6 }}>Request submitted</div>
            <p style={{ color: "var(--muted)", fontSize: 13 }}>Your requirements ({selected.length} service{selected.length !== 1 ? "s" : ""}) have been logged. Edstellar will follow up via the contact provided.</p>
          </div>
        ) : (
          <div className="card">
            <h3 style={{ marginBottom: 6 }}>Requirements request</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 12px" }}>Pre-fillable from your priority programmes. Submission is captured and logged — it does not transact.</p>
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 6 }}>SELECTED SERVICES ({selected.length})</div>
              {selected.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--muted-2)" }}>None yet — add from Recommended or Catalogue.</div> : selected.map((s) => <span key={s} className="memchip">{s}<span style={{ cursor: "pointer", color: "var(--muted-2)", fontWeight: 700, marginLeft: 6 }} onClick={() => toggle(s)}>×</span></span>)}
            </div>
            {data.priorityProgrammes.length > 0 && <div style={{ marginBottom: 12, fontSize: 12, color: "var(--muted)" }}>Priority programmes this cycle: {data.priorityProgrammes.join(", ")}</div>}
            <div style={{ display: "grid", gap: 10 }}>
              <input style={inp} placeholder="Scope / audience" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <input style={inp} placeholder="Timeline" value={form.timeline} onChange={(e) => setForm({ ...form, timeline: e.target.value })} />
                <input style={inp} placeholder="Budget range" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} />
              </div>
              <input style={inp} placeholder="Contact" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
            </div>
            {err && <div className="login-error" style={{ marginTop: 10 }}>{err}</div>}
            <button className="btn" style={{ marginTop: 12 }} disabled={selected.length === 0} onClick={submit}>Submit request</button>
          </div>
        )
      )}
    </>
  );
}
