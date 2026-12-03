"use client";
// AI incident log (governance doc 07): anyone who can open this page reports an incident; the AI
// owner (Programme Admin / org owners / HR Head) records how it was resolved.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AI_STEPS, AI_STEP_META, INCIDENT_SEVERITIES, INCIDENT_TYPES } from "@/lib/ai/steps";
import type { AiIncident } from "@/lib/ai/governance";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

const fmt = (iso: string, tag: string) => new Date(iso).toLocaleString(tag, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
// Incident vocabulary values are stored as-is; these mark them for translation at display.
const VOCAB: Record<string, string> = {
  "Inaccurate output": tx("Inaccurate output"), "Personal data exposure": tx("Personal data exposure"), "Bias or unfair output": tx("Bias or unfair output"),
  "Unavailable / failed": tx("Unavailable / failed"), Misuse: tx("Misuse"), Other: tx("Other"),
  Low: tx("Low"), Medium: tx("Medium"), High: tx("High"), Critical: tx("Critical"), Open: tx("Open"), Resolved: tx("Resolved"),
};
const inp: React.CSSProperties = { width: "100%", padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 8, fontSize: 13, background: "var(--paper, #fff)" };

export function IncidentLog({ incidents, canResolve }: { incidents: AiIncident[]; canResolve: boolean }) {
  const router = useRouter();
  const t = useT();
  const tag = useIntlTag();
  const v = (x: string) => (VOCAB[x] ? t(VOCAB[x]) : x);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ title: "", type: INCIDENT_TYPES[0] as string, severity: "Medium", step: "", description: "" });
  const [resolving, setResolving] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");

  async function post(body: unknown, after: () => void) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({} as { error?: string }));
      if (!res.ok) { setErr(d.error || t("Couldn't save (HTTP {status}).", { status: res.status })); return; }
      after(); router.refresh();
    } catch { setErr(t("Network error — please try again.")); }
    finally { setBusy(false); }
  }

  const openCount = incidents.filter((i) => i.status === "Open").length;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("AI incident log")}</h3>
        <span className={`chip ${openCount ? "brass" : ""}`}>{openCount ? t("{n} open", { n: openCount }) : t("none open")}</span>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("Record anything that went wrong with AI output — inaccurate or unfair drafts, personal data appearing where it shouldn’t, failures. High and Critical incidents notify the organisation owners and HR Head. Model changes are logged automatically in the audit trail below.")}</p>
      {err && <div className="login-error" style={{ marginBottom: 10 }}>{t(err)}</div>}
      {!open ? <button className="btn ghost" onClick={() => setOpen(true)}>{t("Log an AI incident")}</button> : (
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "1fr 1fr", marginBottom: 12 }}>
          <input style={{ ...inp, gridColumn: "1 / -1" }} placeholder={t("Short title")} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <select style={inp} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{INCIDENT_TYPES.map((x) => <option key={x} value={x}>{v(x)}</option>)}</select>
          <select style={inp} value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{INCIDENT_SEVERITIES.map((x) => <option key={x} value={x}>{v(x)}</option>)}</select>
          <select style={{ ...inp, gridColumn: "1 / -1" }} value={f.step} onChange={(e) => setF({ ...f, step: e.target.value })}>
            <option value="">{t("AI step (if known)")}</option>{AI_STEPS.map((s) => <option key={s} value={s}>{t(AI_STEP_META[s].label)}</option>)}
          </select>
          <textarea style={{ ...inp, gridColumn: "1 / -1", minHeight: 80 }} placeholder={t("What happened, where, and what was affected. Don't paste personal data.")} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8 }}>
            <button className="btn" disabled={busy} onClick={() => post({ incident: { ...f, step: f.step || null } }, () => { setOpen(false); setF({ title: "", type: INCIDENT_TYPES[0], severity: "Medium", step: "", description: "" }); })}>{busy ? t("Saving…") : t("Log incident")}</button>
            <button className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      {incidents.length > 0 && (
        <div className="card pad0" style={{ border: "1px solid var(--line)", marginTop: 12 }}>
          <table><thead><tr><th>{t("Incident")}</th><th>{t("Severity")}</th><th>{t("Status")}</th><th>{t("Reported")}</th><th></th></tr></thead>
            <tbody>
              {incidents.map((i) => (
                <tr key={i.id}>
                  <td><div style={{ fontWeight: 600 }}>{i.title}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{v(i.type)}{i.step ? ` · ${i.step}` : ""} — {i.description}</div>
                    {i.resolution && <div style={{ fontSize: 12, marginTop: 4 }}><b>{t("Resolution:")}</b> {i.resolution} <span style={{ color: "var(--muted)" }}>({i.resolvedBy}, {i.resolvedAt ? fmt(i.resolvedAt, tag) : ""})</span></div>}
                    {resolving === i.id && (
                      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                        <input style={inp} placeholder={t("Root cause and action taken")} value={resolution} onChange={(e) => setResolution(e.target.value)} />
                        <button className="btn" disabled={busy} onClick={() => post({ resolveIncident: { id: i.id, resolution } }, () => { setResolving(null); setResolution(""); })}>{t("Save")}</button>
                      </div>
                    )}
                  </td>
                  <td><span className={`chip ${i.severity === "High" || i.severity === "Critical" ? "brass" : ""}`}>{v(i.severity)}</span></td>
                  <td>{v(i.status)}</td>
                  <td style={{ fontSize: 12, color: "var(--muted)" }}>{i.reportedBy}<br />{fmt(i.reportedAt, tag)}</td>
                  <td>{canResolve && i.status === "Open" && resolving !== i.id && <button className="btn ghost" style={{ padding: "4px 10px" }} onClick={() => setResolving(i.id)}>{t("Resolve")}</button>}</td>
                </tr>
              ))}
            </tbody></table>
        </div>
      )}
    </div>
  );
}
