"use client";
import { useState } from "react";
import { RatingForm, type FormInstrument, type RatingInitial, type RatingWindow } from "@/components/survey/RatingForm";
import { useT } from "@/components/i18n/I18nProvider";

export interface TeamRow {
  id: string; name: string; role: string; meta: string;
  selfStatus: "Not started" | "In progress" | "Submitted";
  mgrSubmitted: boolean;
  devRequest: { what: string; why: string | null; format: string | null } | null;
  calibrated: number; sentBack: number;
}

export function ManagerAssessClient({ rows, window: win }: { rows: TeamRow[]; window: RatingWindow }) {
  const t = useT();
  const ok = <span className="ustatus Active">{t("✓ Submitted")}</span>;
  const notStarted = <span className="ustatus Invited">{t("Not started")}</span>;
  const [rating, setRating] = useState<{ row: TeamRow; instrument: FormInstrument; initial: RatingInitial; meta: string; window: RatingWindow } | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function openRate(row: TeamRow) {
    setLoading(row.id); setErr(null);
    try {
      const res = await fetch(`/api/survey/instrument?employeeId=${row.id}&raterType=manager`);
      const d = await res.json();
      if (!res.ok) { setErr(d.error || t("Failed to load")); setLoading(null); return; }
      setRating({ row, instrument: d.instrument, initial: d.initial, meta: d.employee.meta, window: d.window ?? win });
    } catch { setErr(t("Network error")); }
    setLoading(null);
  }

  if (rating) {
    return (
      <>
        <div style={{ fontSize: 12, color: "var(--brass)", fontWeight: 700, marginBottom: 10, cursor: "pointer" }} onClick={() => setRating(null)}>{t("‹ Team assessments")}</div>
        <RatingForm
          instrument={rating.instrument} employeeId={rating.row.id} raterType="manager"
          subjectName={rating.row.name} subjectMeta={rating.meta} initial={rating.initial} window={rating.window}
        />
      </>
    );
  }

  const done = rows.filter((r) => r.mgrSubmitted).length;
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">{t("To rate")}</div><div className="val">{rows.length}<small> {t("reports")}</small></div></div>
        <div className="kpi"><div className="lab">{t("Submitted")}</div><div className="val">{done}<small> {t("of {n}", { n: rows.length })}</small></div></div>
        <div className="kpi"><div className="lab">{t("Outstanding")}</div><div className="val">{rows.length - done}<small> {t("still to do")}</small></div></div>
      </div>
      {!win.open && win.reason && <div className="anchornote" style={{ borderColor: "var(--brass)", background: "var(--brass-050)" }}><div><b>{t("Read-only.")}</b> {t(win.reason)}</div></div>}
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="card pad0">
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>{t("My reports")}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{t("Employees complete their own self-assessment; you rate the same items from your view.")}</p></div>
        <table>
          <thead><tr><th>{t("Name")}</th><th>{t("Role")}</th><th>{t("Self-assessment")}</th><th>{t("Your rating")}</th><th>{t("Calibration")}</th><th></th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td style={{ fontWeight: 600 }}>
                  {e.name}<div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 500 }}>{e.meta}</div>
                  {e.devRequest && (
                    <div style={{ fontSize: 11.5, color: "#33403a", fontWeight: 400, marginTop: 5, padding: "6px 8px", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 7, maxWidth: 360 }}>
                      <b>{t("Development request:")}</b> {e.devRequest.what}
                      {e.devRequest.why && <span style={{ color: "var(--muted)" }}> — {e.devRequest.why}</span>}
                      {e.devRequest.format && <span className="chip" style={{ marginLeft: 6, fontSize: 10.5 }}>{t(e.devRequest.format)}</span>}
                    </div>
                  )}
                </td>
                <td style={{ color: "var(--muted)" }}>{e.role}</td>
                <td>{e.selfStatus === "Submitted" ? ok : e.selfStatus === "In progress" ? <span className="ustatus Invited">{t("In progress")}</span> : notStarted}</td>
                <td>{e.mgrSubmitted ? ok : notStarted}</td>
                <td style={{ fontSize: 12 }}>
                  {e.calibrated > 0 && <span className="crit" style={{ background: "var(--brass-050)", color: "var(--brass-700)", borderColor: "var(--brass-200)", marginRight: 4 }}>{t("{n} calibrated", { n: e.calibrated })}</span>}
                  {e.sentBack > 0 && <span className="crit" style={{ background: "#eef1ee", color: "var(--muted)", borderColor: "#dde3de" }}>{t("{n} sent back", { n: e.sentBack })}</span>}
                  {!e.calibrated && !e.sentBack && <span style={{ color: "var(--muted-2)" }}>—</span>}
                </td>
                <td style={{ whiteSpace: "nowrap" }}><button className="btn ghost" style={{ padding: "6px 12px" }} disabled={loading === e.id} onClick={() => openRate(e)}>{loading === e.id ? "…" : e.mgrSubmitted || !win.open ? t("Review ›") : t("Rate ›")}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
