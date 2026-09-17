"use client";
import { useState } from "react";
import { RatingForm, type FormInstrument, type RatingInitial } from "@/components/survey/RatingForm";

export interface TeamRow { id: string; name: string; role: string; meta: string; selfSubmitted: boolean; mgrSubmitted: boolean }

export function ManagerAssessClient({ rows }: { rows: TeamRow[] }) {
  const [rating, setRating] = useState<{ row: TeamRow; instrument: FormInstrument; initial: RatingInitial; meta: string } | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function openRate(row: TeamRow) {
    setLoading(row.id); setErr(null);
    try {
      const res = await fetch(`/api/survey/instrument?employeeId=${row.id}&raterType=manager`);
      const d = await res.json();
      if (!res.ok) { setErr(d.error || "Failed to load"); setLoading(null); return; }
      setRating({ row, instrument: d.instrument, initial: d.initial, meta: d.employee.meta });
    } catch { setErr("Network error"); }
    setLoading(null);
  }

  if (rating) {
    return (
      <>
        <div style={{ fontSize: 12, color: "var(--brass)", fontWeight: 700, marginBottom: 10, cursor: "pointer" }} onClick={() => setRating(null)}>‹ Team assessments</div>
        <RatingForm
          instrument={rating.instrument} employeeId={rating.row.id} raterType="manager"
          subjectName={rating.row.name} subjectMeta={rating.meta} initial={rating.initial}
        />
      </>
    );
  }

  const done = rows.filter((r) => r.mgrSubmitted).length;
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">To rate</div><div className="val">{rows.length}<small> reports</small></div></div>
        <div className="kpi"><div className="lab">Submitted</div><div className="val">{done}<small> of {rows.length}</small></div></div>
        <div className="kpi"><div className="lab">Outstanding</div><div className="val">{rows.length - done}<small> still to do</small></div></div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="card pad0">
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>My reports</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>Employees complete their own self-assessment; you rate the same items from your view.</p></div>
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Self-assessment</th><th>Your rating</th><th></th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td style={{ fontWeight: 600 }}>{e.name}<div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 500 }}>{e.meta}</div></td>
                <td style={{ color: "var(--muted)" }}>{e.role}</td>
                <td>{e.selfSubmitted ? <span className="ustatus Active">✓ Submitted</span> : <span className="ustatus Invited">Not started</span>}</td>
                <td>{e.mgrSubmitted ? <span className="ustatus Active">✓ Submitted</span> : <span className="ustatus Invited">Not started</span>}</td>
                <td style={{ whiteSpace: "nowrap" }}><button className="btn ghost" style={{ padding: "6px 12px" }} disabled={loading === e.id} onClick={() => openRate(e)}>{loading === e.id ? "…" : e.mgrSubmitted ? "Review ›" : "Rate ›"}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
