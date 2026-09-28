"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PROF7, PROFICIENCY_SCALE, snapHalf } from "@/lib/constants";
import type { CalibrationQueue, CalRow } from "@/lib/analysis/calibration";

const anchorHint = PROFICIENCY_SCALE.map((s, i) => `${i + 1} ${s.name} — ${s.descriptor}`).join(" · ");
const rowKey = (r: CalRow) => `${r.employeeId}:${r.itemType}:${r.itemKey}`;

// Department Head rating calibration (BRD §6.4b, v1.9). Exception-based and non-blocking:
// nothing here gates the pipeline; every action is attributed, reversible and logged.
export function CalibrationClient({ queue, subjectFilter }: { queue: CalibrationQueue; subjectFilter: string | null }) {
  const router = useRouter();
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState<string | null>(subjectFilter);
  const [edit, setEdit] = useState<{ key: string; mode: "cal" | "send" } | null>(null);
  const [calValue, setCalValue] = useState<number>(2);
  const [calReason, setCalReason] = useState("");
  const [sbComment, setSbComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const visible = queue.rows.filter((r) => (all || r.flag || r.calibration) && (!filter || r.employeeName === filter));

  async function act(action: string, r: CalRow, extra: Record<string, unknown> = {}) {
    setBusy(true); setErr(null);
    const res = await fetch("/api/calibration", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, employeeId: r.employeeId, itemType: r.itemType, itemKey: r.itemKey, ...extra }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Action failed"); return; }
    setEdit(null); setCalReason(""); setSbComment(""); router.refresh();
  }

  function startCal(r: CalRow) { setEdit({ key: rowKey(r), mode: "cal" }); setCalValue(snapHalf(r.manager)); setCalReason(""); setErr(null); }
  function startSend(r: CalRow) { setEdit({ key: rowKey(r), mode: "send" }); setSbComment(""); setErr(null); }

  const kpi = (l: string, v: number, s: string) => (
    <div className="kpi"><div className="lab">{l}</div><div className="val">{v}<small> {s}</small></div></div>
  );

  const filteredAwaiting = filter ? queue.awaiting.some((a) => a.name === filter) : false;

  return (
    <>
      <div className="ph">
        <div>
          <h1>Rating calibration</h1>
          <p>Review your managers&apos; ratings and calibrate for consistency across teams — fairly, transparently, and on the record. This shapes development plans, not pay or ranking.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {filter && <button className="btn ghost" onClick={() => setFilter(null)}>Clear filter: {filter} ✕</button>}
          <button className="btn ghost" onClick={() => setAll((a) => !a)}>{all ? "Exceptions only" : "Show all rated items"}</button>
        </div>
      </div>

      <div className="anchornote">
        <div>
          <b>Non-blocking &amp; exception-based.</b> Ratings flow into analysis exactly as the manager submitted them. Calibration never overwrites the manager&apos;s number — it records an <b>attributed adjustment</b>, keeps the original, preserves the self-vs-manager perception gap, notifies the manager, and is written to the audit log. Default action is to send it back to the manager to revise; override is the fallback.
        </div>
      </div>

      {queue.awaiting.length > 0 && (
        <div className="anchornote" style={{ borderColor: "var(--brass)", background: "var(--brass-050)" }}>
          <div>
            <b>{queue.awaiting.length} {queue.awaiting.length === 1 ? "employee is" : "employees are"} still awaiting manager ratings.</b> Calibration opens for a person only once their manager has submitted — a rating that hasn&apos;t been given can&apos;t be calibrated. Waiting on: {queue.awaiting.map((a) => `${a.name} (${a.manager})`).join(", ")}.
          </div>
        </div>
      )}

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {kpi("Flagged for review", queue.counts.flagged, "need a look")}
        {kpi("Calibrated", queue.counts.calibrated, "attributed overrides")}
        {kpi("Sent back", queue.counts.sentBack, "to managers")}
        {kpi("Awaiting manager", queue.counts.awaiting, "not yet ratable")}
      </div>

      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      {filter && filteredAwaiting ? (
        <div className="card" style={{ textAlign: "center", color: "var(--muted)", padding: 30 }}>
          <b style={{ color: "var(--ink)" }}>{filter}</b>&apos;s manager hasn&apos;t submitted ratings yet.<br />There is nothing to calibrate until the manager completes their assessment.
        </div>
      ) : visible.length === 0 ? (
        <div className="card" style={{ textAlign: "center", color: "var(--muted)", padding: 30 }}>
          Nothing flagged{filter ? ` for ${filter}` : ""} among submitted ratings.{queue.awaiting.length ? " Some employees are still awaiting manager ratings (see above)." : ""} Switch to &quot;Show all rated items&quot; to review anything specifically.
        </div>
      ) : (
        <div className="card pad0">
          <table>
            <thead><tr><th>Employee</th><th>Manager</th><th>Item</th><th>Self</th><th>Mgr (orig)</th><th>Req</th><th>Why flagged</th><th style={{ minWidth: 230 }}>Calibration</th></tr></thead>
            <tbody>
              {visible.map((r) => {
                const key = rowKey(r);
                const delta = r.self != null ? Math.round((r.self - r.manager) * 10) / 10 : null;
                const editing = edit?.key === key ? edit.mode : null;
                return (
                  <tr key={key}>
                    <td style={{ fontWeight: 600 }}>{r.employeeName}</td>
                    <td style={{ color: "var(--muted)" }}>{r.managerName}</td>
                    <td>{r.name} <span className={`kindtag ${r.itemType}`}>{r.itemType}</span></td>
                    <td>{r.self ?? "—"}</td>
                    <td>{r.manager}</td>
                    <td>{r.required}</td>
                    <td style={{ fontSize: 11.5, color: r.flag ? "var(--g-hi)" : "var(--muted-2)" }}>
                      {r.why || "—"}
                      {delta != null && <div style={{ color: "var(--muted-2)", fontWeight: 600 }}>Δ self−mgr {delta > 0 ? "+" : ""}{delta}</div>}
                    </td>
                    <td>
                      {r.calibration?.action === "calibrate" ? (
                        <div style={{ fontSize: 12 }}>
                          <span className="crit" style={{ background: "var(--brass-050)", color: "#795618", borderColor: "#e8d6ad" }}>Calibrated {r.calibration.originalLevel}→{r.calibration.calibratedLevel}</span>{" "}
                          <span style={{ color: "var(--muted-2)" }}>by {r.calibration.byName}, {r.calibration.when}</span>
                          <div style={{ color: "var(--muted)", marginTop: 3 }}>&ldquo;{r.calibration.reason}&rdquo;</div>
                          <button className="expandbtn" disabled={busy} onClick={() => act("undo", r)}>Undo</button>
                        </div>
                      ) : r.calibration?.action === "send_back" ? (
                        <div style={{ fontSize: 12 }}>
                          <span className="crit" style={{ background: "#eef1ee", color: "var(--muted)", borderColor: "#dde3de" }}>Sent back</span>{" "}
                          <span style={{ color: "var(--muted-2)" }}>{r.calibration.when}</span>
                          <div style={{ color: "var(--muted)", marginTop: 3 }}>&ldquo;{r.calibration.reason}&rdquo;</div>
                          <button className="expandbtn" disabled={busy} onClick={() => act("clear", r)}>Clear</button>
                        </div>
                      ) : editing === "cal" ? (
                        <div style={{ fontSize: 12, display: "grid", gap: 6 }}>
                          <div style={{ color: "var(--muted-2)", fontSize: 10.5, lineHeight: 1.4 }}>Anchors: {anchorHint}</div>
                          <select value={calValue} onChange={(e) => setCalValue(Number(e.target.value))} style={sel}>
                            {PROF7.map((o) => <option key={o.value} value={o.value}>{Number.isInteger(o.value) ? `${o.value} · ${o.name}` : `${o.value} · between levels`}</option>)}
                          </select>
                          <textarea value={calReason} onChange={(e) => setCalReason(e.target.value)} placeholder="Reason (reference the anchor evidence, e.g. 'work matches Level 2 definition — independent on routine cases only')" style={ta} />
                          <div style={{ display: "flex", gap: 6 }}>
                            <button className="btn" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => act("calibrate", r, { level: calValue, reason: calReason })}>Save calibration</button>
                            <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
                          </div>
                        </div>
                      ) : editing === "send" ? (
                        <div style={{ fontSize: 12, display: "grid", gap: 6 }}>
                          <textarea value={sbComment} onChange={(e) => setSbComment(e.target.value)} placeholder="What should the manager reconsider?" style={ta} />
                          <div style={{ display: "flex", gap: 6 }}>
                            <button className="btn" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => act("send_back", r, { reason: sbComment })}>Send to manager</button>
                            <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", gap: 6 }}>
                          <button className="btn ghost" style={{ padding: "6px 11px" }} onClick={() => startSend(r)}>Send back</button>
                          <button className="btn ghost" style={{ padding: "6px 11px" }} onClick={() => startCal(r)}>Calibrate</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div style={{ padding: "12px 20px", fontSize: 11.5, color: "var(--muted-2)", borderTop: "1px solid var(--line)" }}>
            The perception gap is always computed on the manager&apos;s original rating, so calibration never hides a genuine self-vs-manager disagreement. Calibrated levels are used for gap ranking and marked as calibrated. Every action here is in the Activity Log and visible to HR.
          </div>
        </div>
      )}
    </>
  );
}

const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 7 };
const ta: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, minHeight: 52, resize: "vertical" };
