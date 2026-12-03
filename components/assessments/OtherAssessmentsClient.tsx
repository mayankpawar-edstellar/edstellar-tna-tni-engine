"use client";
import { useState } from "react";
import Link from "next/link";
import { OTHER_ASSESSMENT_STATUSES, type OtherAssessment, type OtherAssessmentKind } from "@/lib/rules";
import { STANDARD_ASSESSMENTS, EDSTELLAR_ASSESSMENTS, EDSTELLAR_OTHER, DEFAULT_AUDIENCE, type AssessmentOption } from "@/components/assessments/options";
import { useT } from "@/components/i18n/I18nProvider";

type Tab = "plan" | "add" | "edstellar";

export function OtherAssessmentsClient({ initial, canEdit, canRequest, defaultContact }: { initial: OtherAssessment[]; canEdit: boolean; canRequest: boolean; defaultContact: string }) {
  const t = useT();
  const [items, setItems] = useState<OtherAssessment[]>(initial);
  const [tab, setTab] = useState<Tab>(initial.length ? "plan" : "add");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [custom, setCustom] = useState({ name: "", provider: "", purpose: "", audience: DEFAULT_AUDIENCE });
  const [moreOpen, setMoreOpen] = useState(false);

  async function call(body: Record<string, unknown>, key: string): Promise<boolean> {
    setBusy(key); setErr(null); setMsg(null);
    try {
      const res = await fetch("/api/assessments/other", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({} as { error?: string; items?: OtherAssessment[] }));
      if (!res.ok) { setErr(d.error || t("Request failed (HTTP {status}).", { status: res.status })); return false; }
      if (d.items) setItems(d.items);
      return true;
    } catch { setErr(t("Network error — please try again.")); return false; }
    finally { setBusy(null); }
  }

  const planned = (kind: OtherAssessmentKind, name: string) => kind !== "CUSTOM" && items.some((a) => a.kind === kind && a.name.toLowerCase() === name.toLowerCase());
  async function addOption(o: AssessmentOption) {
    if (await call({ action: "add", kind: o.kind, name: o.name, provider: o.provider, purpose: o.purpose, audience: DEFAULT_AUDIENCE }, "add:" + o.name)) setMsg(t("{name} added to the plan.", { name: o.name }));
  }
  async function addCustom() {
    if (!custom.name.trim()) { setErr(t("Give the assessment a name.")); return; }
    if (await call({ action: "add", kind: "CUSTOM", ...custom }, "add:custom")) {
      setMsg(t("{name} added to the plan.", { name: custom.name.trim() }));
      setCustom({ name: "", provider: "", purpose: "", audience: DEFAULT_AUDIENCE });
    }
  }
  async function requestFromEdstellar(a: OtherAssessment) {
    setBusy("req:" + a.id); setErr(null); setMsg(null);
    try {
      const res = await fetch("/api/services", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ services: [a.name], scope: `Other assessment for this cycle. Audience: ${a.audience || DEFAULT_AUDIENCE}.`, contact: defaultContact, notes: a.notes }),
      });
      const d = await res.json().catch(() => ({} as { error?: string; id?: string }));
      if (!res.ok || !d.id) { setErr(d.error || t("Request failed (HTTP {status}).", { status: res.status })); setBusy(null); return; }
      setBusy(null);
      if (await call({ action: "update", id: a.id, serviceRequestId: d.id }, "req:" + a.id)) setMsg(t("Request for {name} sent to Edstellar. They follow up within two business days.", { name: a.name }));
    } catch { setErr(t("Network error — please try again.")); setBusy(null); }
  }

  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8, outline: 0, width: "100%", background: "#fff" };
  const lab: React.CSSProperties = { fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 4, display: "block" };

  const OptionCard = ({ o }: { o: AssessmentOption }) => (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6, margin: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>{t(o.name)}</h3>
        <span className="chip" style={{ marginLeft: "auto" }}>{t(o.tag)}</span>
      </div>
      <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0, flex: 1 }}>{t(o.purpose)}</p>
      <div style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{t("Provider: {provider}", { provider: t(o.provider) })}</div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
        {planned(o.kind, o.name)
          ? <span className="livebadge">{t("✓ In the plan")}</span>
          : <button className="btn ghost" style={{ padding: "5px 12px", fontSize: 12 }} disabled={!canEdit || busy !== null} onClick={() => addOption(o)}>{busy === "add:" + o.name ? t("Adding…") : t("Add to cycle")}</button>}
      </div>
    </div>
  );

  return (
    <>
      <div className="anchornote" style={{ marginBottom: 14 }}><div>
        <b>{t("These assessments run outside the Engine.")}</b> {t("Plan them here, track their status, and record an aggregate summary in the notes. Keep individual profiles in the provider's platform: they don't enter the gap ranking or anyone's rating.")}
      </div></div>

      <div className="tabs">
        <button className={tab === "plan" ? "on" : ""} onClick={() => setTab("plan")}>{items.length ? t("Planned for this cycle ({n})", { n: items.length }) : t("Planned for this cycle")}</button>
        <button className={tab === "add" ? "on" : ""} onClick={() => setTab("add")}>{t("MBTI, DiSC & custom")}</button>
        <button className={tab === "edstellar" ? "on" : ""} onClick={() => setTab("edstellar")}>{t("Edstellar services")}</button>
      </div>

      {err && <div className="login-error" style={{ margin: "12px 0" }}>{err}</div>}
      {msg && <div className="livebadge" style={{ display: "inline-block", margin: "12px 0" }}>{msg}</div>}
      {!canEdit && <div style={{ fontSize: 12, color: "var(--muted)", margin: "10px 0" }}>{t("View only: the Programme Admin or HR Head manages other assessments.")}</div>}

      {tab === "plan" && (
        items.length === 0 ? (
          <div className="emptybox" style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No other assessments planned yet")}</div>
            <div>{t("Add MBTI, DiSC, an Edstellar assessment service or your own assessment.")}</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 10 }}>
              <button className="btn" onClick={() => setTab("add")}>{t("Add MBTI, DiSC or custom")}</button>
              <button className="btn ghost" onClick={() => setTab("edstellar")}>{t("Browse Edstellar services")}</button>
            </div>
          </div>
        ) : (
          <div className="card pad0" style={{ marginTop: 12, overflowX: "auto" }}>
            <table className="rtable" style={{ width: "100%" }}>
              <thead><tr><th>{t("Assessment")}</th><th>{t("Audience")}</th><th>{t("Status")}</th><th>{t("Notes (aggregate only)")}</th><th /></tr></thead>
              <tbody>{items.map((a) => (
                <tr key={a.id}>
                  <td style={{ minWidth: 200 }}>
                    <div style={{ fontWeight: 600, color: "var(--ink)" }}>{a.name}</div>
                    <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{a.provider ? t(a.provider) : (a.kind === "CUSTOM" ? t("Custom") : "")}</div>
                    {a.serviceRequestId && <div style={{ fontSize: 11, color: "var(--pine)", marginTop: 2 }}>{t("Requested from Edstellar")}</div>}
                  </td>
                  <td style={{ minWidth: 170 }}>
                    <input style={inp} defaultValue={a.audience} disabled={!canEdit} aria-label={t("Audience for {name}", { name: a.name })}
                      onBlur={(e) => { const v = e.target.value.trim(); if (v !== a.audience) call({ action: "update", id: a.id, audience: v }, "upd:" + a.id); }} />
                  </td>
                  <td style={{ minWidth: 130 }}>
                    <select style={inp} value={a.status} disabled={!canEdit || busy !== null} aria-label={t("Status of {name}", { name: a.name })}
                      onChange={(e) => call({ action: "update", id: a.id, status: e.target.value }, "upd:" + a.id)}>
                      {OTHER_ASSESSMENT_STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}
                    </select>
                  </td>
                  <td style={{ minWidth: 220 }}>
                    <textarea style={{ ...inp, minHeight: 38, resize: "vertical" }} defaultValue={a.notes} disabled={!canEdit} aria-label={t("Notes for {name}", { name: a.name })}
                      placeholder={t("e.g. 42 of 50 managers completed; team profile shared in the leadership workshop")}
                      onBlur={(e) => { const v = e.target.value.trim(); if (v !== a.notes) call({ action: "update", id: a.id, notes: v }, "upd:" + a.id); }} />
                  </td>
                  <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                    {a.kind === "EDSTELLAR" && !a.serviceRequestId && canRequest && (
                      <button className="btn" style={{ padding: "5px 10px", fontSize: 12, marginRight: 6 }} disabled={busy !== null} onClick={() => requestFromEdstellar(a)}>{busy === "req:" + a.id ? t("Sending…") : t("Request from Edstellar")}</button>
                    )}
                    {canEdit && <button className="btn ghost" style={{ padding: "5px 10px", fontSize: 12 }} disabled={busy !== null} onClick={() => call({ action: "remove", id: a.id }, "rm:" + a.id)}>{t("Remove")}</button>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )
      )}

      {tab === "add" && (
        <>
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 12 }}>
            {STANDARD_ASSESSMENTS.map((o) => <OptionCard key={o.name} o={o} />)}
          </div>
          <div className="card" style={{ marginTop: 14 }}>
            <h3 style={{ marginBottom: 4 }}>{t("Add your own assessment")}</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 10px" }}>{t("For any instrument the Engine doesn't list, for example a 360° review, a technical test or a psychometric tool you already licence.")}</p>
            <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label style={lab} htmlFor="oa-name">{t("Name")}</label><input id="oa-name" style={inp} value={custom.name} disabled={!canEdit} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder={t("e.g. 360° leadership review")} /></div>
              <div><label style={lab} htmlFor="oa-prov">{t("Provider")}</label><input id="oa-prov" style={inp} value={custom.provider} disabled={!canEdit} onChange={(e) => setCustom({ ...custom, provider: e.target.value })} placeholder={t("e.g. internal, or the vendor")} /></div>
              <div><label style={lab} htmlFor="oa-purpose">{t("What it measures")}</label><input id="oa-purpose" style={inp} value={custom.purpose} disabled={!canEdit} onChange={(e) => setCustom({ ...custom, purpose: e.target.value })} /></div>
              <div><label style={lab} htmlFor="oa-aud">{t("Audience")}</label><input id="oa-aud" style={inp} value={custom.audience} disabled={!canEdit} onChange={(e) => setCustom({ ...custom, audience: e.target.value })} /></div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
              <button className="btn" disabled={!canEdit || busy !== null} onClick={addCustom}>{busy === "add:custom" ? t("Adding…") : t("Add to cycle")}</button>
            </div>
          </div>
        </>
      )}

      {tab === "edstellar" && (
        <>
          <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "12px 0" }}>{t("Add an Edstellar service to the plan, then use")} <b>{t("Request from Edstellar")}</b> {t("in the plan to send the request. For other services, see")} <Link href="/services">{t("Edstellar Services")}</Link>.</p>
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            {EDSTELLAR_ASSESSMENTS.map((o) => <OptionCard key={o.name} o={o} />)}
          </div>
          <div style={{ marginTop: 16 }}>
            <button className="btn ghost" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>{moreOpen ? t("Hide more Edstellar services") : t("Show more Edstellar services")}</button>
          </div>
          {moreOpen && EDSTELLAR_OTHER.map((g) => (
            <div key={g.cat} style={{ marginTop: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 8 }}>{t(g.cat)}</div>
              <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                {g.items.map((o) => <OptionCard key={o.name} o={o} />)}
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
