"use client";
import { useState } from "react";
import type { CatalogueGroup } from "@/components/services/catalogue";
import { useT } from "@/components/i18n/I18nProvider";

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
  const t = useT();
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
    if (selected.length === 0) { setErr(t("Select at least one service.")); return; }
    setBusy(true);
    const res = await fetch("/api/services", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ services: selected, ...form }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || t("Failed")); return; }
    setSubmitted({ id: d.id, services: selected, ...form });
  }
  function newRequest() { setSubmitted(null); setSelected([]); setForm(blank); setErr(null); }

  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "9px 11px", border: "1px solid var(--line)", borderRadius: 8, outline: 0, width: "100%", background: "#fff" };
  const lab: React.CSSProperties = { fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 5, display: "block" };
  const AddBtn = ({ nm }: { nm: string }) => selected.includes(nm)
    ? <span className="livebadge" style={{ marginLeft: "auto" }}>{t("✓ Added")}</span>
    : <button className="btn ghost" style={{ marginLeft: "auto", padding: "5px 11px", fontSize: 12 }} onClick={() => add(nm)}>{t("Add to request")}</button>;
  const desc = (nm: string) => data.catalogue.flatMap((g) => g.items).find((i) => i.nm === nm)?.desc;

  return (
    <>
      <div className="tabs">
        <button className={tab === "recommended" ? "on" : ""} onClick={() => setTab("recommended")}>{t("Recommended for you")}</button>
        <button className={tab === "catalogue" ? "on" : ""} onClick={() => setTab("catalogue")}>{t("Service catalogue")}</button>
        <button className={tab === "request" ? "on" : ""} onClick={() => setTab("request")}>{t("Request services")}{selected.length ? ` (${selected.length})` : ""}</button>
      </div>

      {tab === "recommended" && (
        <>
          <div className="anchornote"><div><b>{t("Recommended from this cycle's actual findings.")}</b> {t("Each suggestion is tied to a real gap, priority programme or focus-group finding — not a generic upsell.")}</div></div>
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
            {data.recommended.map((r) => (
              <div className="card" key={r.nm}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}><span style={{ fontWeight: 600, fontSize: 14 }}>{t(r.nm)}</span><AddBtn nm={r.nm} /></div>
                <div style={{ fontSize: 12.5, color: "#33403a" }}><b>{t("Why:")}</b> {r.reason}</div>
                {desc(r.nm) && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{t(desc(r.nm) as string)}</div>}
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "catalogue" && data.catalogue.map((g) => (
        <div key={g.cat} style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: "0 0 8px" }}>{t(g.cat)}</div>
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
            {g.items.map((it) => (
              <div className="card" key={it.nm}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{t(it.nm)}</span><AddBtn nm={it.nm} /></div>
                <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t(it.desc)}</div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {tab === "request" && (submitted ? (
        <div className="card" style={{ padding: "30px 28px", maxWidth: 720 }}>
          <div className="serif" style={{ fontSize: 22, fontWeight: 600, marginBottom: 6 }}>{t("Request submitted")}</div>
          <p style={{ color: "#33403a", fontSize: 13, margin: "0 0 14px" }}>{t("Thank you — Edstellar will follow up within two business days via the contact provided.")}</p>
          <table><tbody>
            <tr><th style={{ width: 170 }}>{t("Services")}</th><td>{submitted.services.map((x) => t(x)).join(", ")}</td></tr>
            <tr><th>{t("Scope / scale")}</th><td>{submitted.scope || "—"}</td></tr>
            <tr><th>{t("Timeline")}</th><td>{submitted.timeline ? t(submitted.timeline) : "—"}</td></tr>
            <tr><th>{t("Indicative budget")}</th><td>{submitted.budget ? t(submitted.budget) : "—"}</td></tr>
            <tr><th>{t("Primary contact")}</th><td>{submitted.contact || "—"}</td></tr>
            <tr><th>{t("Notes")}</th><td>{submitted.notes || "—"}</td></tr>
          </tbody></table>
          <button className="btn" style={{ marginTop: 14 }} onClick={newRequest}>{t("New request")}</button>
        </div>
      ) : (
        <div className="card" style={{ maxWidth: 820 }}>
          <h3 style={{ marginBottom: 6 }}>{t("Request services")}</h3>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>{t("Captured and logged — it does not transact. Edstellar follows up within two business days.")}</p>
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
              <span style={lab}>{t("SERVICES ({n}) *", { n: selected.length })}</span>
              {data.prefill.length > 0 && <button className="btn ghost" style={{ marginLeft: "auto", padding: "4px 11px", fontSize: 12 }} onClick={prefill} title={t("Matched to: {list}", { list: data.priorityProgrammes.slice(0, 5).join(", ") })}>{t("Prefill from my needs")}</button>}
            </div>
            {selected.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--muted-2)" }}>{data.prefill.length ? t("None yet — add from Recommended for you or the Service catalogue, or prefill from your priority programmes.") : t("None yet — add from Recommended for you or the Service catalogue.")}</div>
              : selected.map((s) => <span key={s} className="memchip">{t(s)}<span style={{ cursor: "pointer", color: "var(--muted-2)", fontWeight: 700, marginLeft: 6 }} onClick={() => remove(s)}>×</span></span>)}
            {data.priorityProgrammes.length > 0 && <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)" }}>{t("Priority programmes this cycle:")} {data.priorityProgrammes.slice(0, 6).join(", ")}{data.priorityProgrammes.length > 6 ? ` +${data.priorityProgrammes.length - 6}` : ""}</div>}
          </div>
          <div style={{ display: "grid", gap: 12 }}>
            <label><span style={lab}>{t("Scope / scale")}</span><input style={inp} placeholder={t("e.g. 3 departments, ~400 learners, two sites")} value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} /></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <label><span style={lab}>{t("Timeline")}</span>
                <select style={inp} value={form.timeline} onChange={(e) => setForm({ ...form, timeline: e.target.value })}><option value="">{t("Select…")}</option>{data.timelines.map((x) => <option key={x} value={x}>{t(x)}</option>)}</select>
              </label>
              <label><span style={lab}>{t("Indicative budget range ({currency})", { currency: data.currencyLabel })}</span>
                <select style={inp} value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })}><option value="">{t("Select…")}</option>{data.budgets.map((b) => <option key={b} value={b}>{t(b)}</option>)}</select>
              </label>
            </div>
            <label><span style={lab}>{t("Primary contact")}</span><input style={inp} placeholder={t("Name, email or phone")} value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} /></label>
            <label><span style={lab}>{t("Notes")}</span><textarea style={{ ...inp, minHeight: 70, resize: "vertical" }} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          </div>
          {err && <div className="login-error" style={{ marginTop: 10 }}>{err}</div>}
          {!data.canRequest && <p style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 10 }}>{t("Your role cannot submit a services request.")}</p>}
          <button className="btn" style={{ marginTop: 14 }} disabled={busy || !data.canRequest} onClick={submit}>{busy ? t("Submitting…") : t("Submit request")}</button>
        </div>
      ))}
    </>
  );
}
