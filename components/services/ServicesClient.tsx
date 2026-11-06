"use client";
import { useState } from "react";
import type { CatalogueGroup } from "@/components/services/catalogue";

export interface ServicesData {
  catalogue: CatalogueGroup[];
  recommended: { nm: string; reason: string }[];
  prefill: string[];
  priorityProgrammes: string[];
  timelines: string[];
  budgets: string[];
  currencyLabel: string;
  defaultContact: string;
  canRequest: boolean;
  previousRequests: number;
}

type Tab = "recommended" | "catalogue" | "request";
interface Summary { id: string; services: string[]; scope: string; timeline: string; budget: string; contact: string; notes: string }

export function ServicesClient({ data }: { data: ServicesData }) {
  const blank = { scope: "", timeline: "", budget: "", contact: data.defaultContact, notes: "" };
  const [tab, setTab] = useState<Tab>("recommended");
  const [selected, setSelected] = useState<string[]>([]);
  const [form, setForm] = useState(blank);
  const [submitted, setSubmitted] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const add = (nm: string) => setSelected((s) => (s.includes(nm) ? s : [...s, nm]));
  const remove = (nm: string) => setSelected((s) => s.filter((x) => x !== nm));
  const prefill = () => setSelected((s) => [...new Set([...s, ...data.prefill])]);

  async function submit() {
    setErr(null);
    if (selected.length === 0) { setErr("Select at least one service."); return; }
    setBusy(true);
    const res = await fetch("/api/services", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ services: selected, ...form }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Failed"); return; }
    setSubmitted({ id: d.id, services: selected, ...form });
  }
  function newRequest() { setSubmitted(null); setSelected([]); setForm(blank); setErr(null); }

  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "9px 11px", border: "1px solid var(--line)", borderRadius: 8, outline: 0, width: "100%", background: "#fff" };
  const lab: React.CSSProperties = { fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 5, display: "block" };
  const AddBtn = ({ nm }: { nm: string }) => selected.includes(nm)
    ? <span className="livebadge" style={{ marginLeft: "auto" }}>✓ Added</span>
    : <button className="btn ghost" style={{ marginLeft: "auto", padding: "5px 11px", fontSize: 12 }} onClick={() => add(nm)}>Add to request</button>;
  const desc = (nm: string) => data.catalogue.flatMap((g) => g.items).find((i) => i.nm === nm)?.desc;

  return (
    <>
      <div className="tabs">
        <button className={tab === "recommended" ? "on" : ""} onClick={() => setTab("recommended")}>Recommended for you</button>
        <button className={tab === "catalogue" ? "on" : ""} onClick={() => setTab("catalogue")}>Service catalogue</button>
        <button className={tab === "request" ? "on" : ""} onClick={() => setTab("request")}>Request services{selected.length ? ` (${selected.length})` : ""}</button>
      </div>

      {tab === "recommended" && (
        <>
          <div className="anchornote"><div><b>Recommended from this cycle&apos;s actual findings.</b> Each suggestion is tied to a real gap, priority programme or focus-group finding — not a generic upsell.</div></div>
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
            {data.recommended.map((r) => (
              <div className="card" key={r.nm}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}><span style={{ fontWeight: 600, fontSize: 14 }}>{r.nm}</span><AddBtn nm={r.nm} /></div>
                <div style={{ fontSize: 12.5, color: "#33403a" }}><b>Why:</b> {r.reason}</div>
                {desc(r.nm) && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{desc(r.nm)}</div>}
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "catalogue" && data.catalogue.map((g) => (
        <div key={g.cat} style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: "0 0 8px" }}>{g.cat}</div>
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
            {g.items.map((it) => (
              <div className="card" key={it.nm}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{it.nm}</span><AddBtn nm={it.nm} /></div>
                <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{it.desc}</div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {tab === "request" && (submitted ? (
        <div className="card" style={{ padding: "30px 28px", maxWidth: 720 }}>
          <div className="serif" style={{ fontSize: 22, fontWeight: 600, marginBottom: 6 }}>Request submitted</div>
          <p style={{ color: "#33403a", fontSize: 13, margin: "0 0 14px" }}>Thank you — Edstellar will follow up within two business days via the contact provided.</p>
          <table><tbody>
            <tr><th style={{ width: 170 }}>Services</th><td>{submitted.services.join(", ")}</td></tr>
            <tr><th>Scope / scale</th><td>{submitted.scope || "—"}</td></tr>
            <tr><th>Timeline</th><td>{submitted.timeline || "—"}</td></tr>
            <tr><th>Indicative budget</th><td>{submitted.budget || "—"}</td></tr>
            <tr><th>Primary contact</th><td>{submitted.contact || "—"}</td></tr>
            <tr><th>Notes</th><td>{submitted.notes || "—"}</td></tr>
          </tbody></table>
          <button className="btn" style={{ marginTop: 14 }} onClick={newRequest}>New request</button>
        </div>
      ) : (
        <div className="card" style={{ maxWidth: 820 }}>
          <h3 style={{ marginBottom: 6 }}>Request services</h3>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>Captured and logged — it does not transact. Edstellar follows up within two business days.</p>
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
              <span style={lab}>SERVICES ({selected.length}) *</span>
              {data.prefill.length > 0 && <button className="btn ghost" style={{ marginLeft: "auto", padding: "4px 11px", fontSize: 12 }} onClick={prefill} title={`Matched to: ${data.priorityProgrammes.slice(0, 5).join(", ")}`}>Prefill from my needs</button>}
            </div>
            {selected.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--muted-2)" }}>None yet — add from Recommended for you or the Service catalogue{data.prefill.length ? ", or prefill from your priority programmes" : ""}.</div>
              : selected.map((s) => <span key={s} className="memchip">{s}<span style={{ cursor: "pointer", color: "var(--muted-2)", fontWeight: 700, marginLeft: 6 }} onClick={() => remove(s)}>×</span></span>)}
            {data.priorityProgrammes.length > 0 && <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)" }}>Priority programmes this cycle: {data.priorityProgrammes.slice(0, 6).join(", ")}{data.priorityProgrammes.length > 6 ? ` +${data.priorityProgrammes.length - 6}` : ""}</div>}
          </div>
          <div style={{ display: "grid", gap: 12 }}>
            <label><span style={lab}>Scope / scale</span><input style={inp} placeholder="e.g. 3 departments, ~400 learners, two sites" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} /></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <label><span style={lab}>Timeline</span>
                <select style={inp} value={form.timeline} onChange={(e) => setForm({ ...form, timeline: e.target.value })}><option value="">Select…</option>{data.timelines.map((t) => <option key={t}>{t}</option>)}</select>
              </label>
              <label><span style={lab}>Indicative budget range ({data.currencyLabel})</span>
                <select style={inp} value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })}><option value="">Select…</option>{data.budgets.map((b) => <option key={b}>{b}</option>)}</select>
              </label>
            </div>
            <label><span style={lab}>Primary contact</span><input style={inp} placeholder="Name, email or phone" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} /></label>
            <label><span style={lab}>Notes</span><textarea style={{ ...inp, minHeight: 70, resize: "vertical" }} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          </div>
          {err && <div className="login-error" style={{ marginTop: 10 }}>{err}</div>}
          {!data.canRequest && <p style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 10 }}>Your role cannot submit a services request.</p>}
          <button className="btn" style={{ marginTop: 14 }} disabled={busy || !data.canRequest} onClick={submit}>{busy ? "Submitting…" : "Submit request"}</button>
        </div>
      ))}
    </>
  );
}
