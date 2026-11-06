"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PROF7, PROFICIENCY_SCALE, snapHalf } from "@/lib/constants";
import type { CalibrationQueue, CalRow } from "@/lib/analysis/calibration";
import { scaleHover, scaleLabel, ScaleLegend } from "@/components/survey/Scale";

const rowKey = (r: CalRow) => `${r.employeeId}:${r.itemType}:${r.itemKey}`;

// Exact BRD messages (§6.4b, v2.1) — the server enforces the same rules.
const MSG_LEVEL = "Choose a calibrated level.";
const MSG_REASON = "A reason referencing the level anchors is required.";
const MSG_NOTE = "Add a note for the manager.";
const OK_CAL = "Calibration recorded — original kept, manager notified, logged.";
const OK_SEND = "Sent back to the manager to revise.";

// Department Head rating calibration (BRD §6.4b, v2.1). Exception-based and non-blocking:
// nothing here gates the pipeline; every action is attributed, reversible and logged.
export function CalibrationClient({ queue, subjectFilter }: { queue: CalibrationQueue; subjectFilter: string | null }) {
  const router = useRouter();
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState<string | null>(subjectFilter);
  const [edit, setEdit] = useState<{ key: string; mode: "cal" | "send" } | null>(null);
  const [calValue, setCalValue] = useState<number | null>(null);
  const [calReason, setCalReason] = useState("");
  const [sbComment, setSbComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const visible = queue.rows.filter((r) => (all || r.flag || r.calibration) && (!filter || r.employeeName === filter));

  async function act(action: string, r: CalRow, extra: Record<string, unknown> = {}, okMsg?: string) {
    setBusy(true); setErr(null); setToast(null);
    try {
      const res = await fetch("/api/calibration", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, employeeId: r.employeeId, itemType: r.itemType, itemKey: r.itemKey, ...extra }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || "Action failed"); return; }
      setEdit(null); setCalReason(""); setSbComment("");
      setToast(okMsg ?? d.message ?? null);
      router.refresh();
    } catch { setErr("Network error — please try again."); }
    finally { setBusy(false); }
  }

  function saveCal(r: CalRow) {
    if (calValue == null) { setErr(MSG_LEVEL); return; }
    if (calReason.trim().length < 8) { setErr(MSG_REASON); return; }
    void act("calibrate", r, { level: calValue, reason: calReason }, OK_CAL);
  }
  function saveSend(r: CalRow) {
    if (sbComment.trim().length < 5) { setErr(MSG_NOTE); return; }
    void act("send_back", r, { reason: sbComment }, OK_SEND);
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
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select value={filter ?? ""} onChange={(e) => setFilter(e.target.value || null)} style={sel} aria-label="Filter to one employee">
            <option value="">All employees</option>
            {queue.employees.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          {filter && <button className="btn ghost" onClick={() => setFilter(null)}>Clear filter</button>}
          <button className="btn ghost" onClick={() => setAll((a) => !a)}>{all ? "Exceptions only" : "Show all rated items"}</button>
        </div>
      </div>

      <div className="anchornote">
        <div>
          <b>Non-blocking &amp; exception-based.</b> Ratings flow into analysis exactly as the manager submitted them. Calibration never overwrites the manager&apos;s number — it records an <b>attributed adjustment</b>, keeps the original, preserves the self-vs-manager perception gap, notifies the manager, and is written to the audit log. Default action is to send it back to the manager to revise; override is the fallback. An item holds one action at a time.
        </div>
      </div>

      {queue.awaiting.length > 0 && (
        <div className="anchornote" style={{ borderColor: "var(--brass)", background: "var(--brass-050)" }}>
          <div>
            <b>{queue.awaiting.length} {queue.awaiting.length === 1 ? "employee is" : "employees are"} still awaiting manager ratings.</b> Calibration opens for a person only once their manager has submitted — a rating that hasn&apos;t been given can&apos;t be calibrated. Waiting on: {queue.awaiting.map((a) => `${a.name} (manager: ${a.manager})`).join(", ")}.
          </div>
        </div>
      )}

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {kpi("Flagged awaiting review", queue.counts.flagged, "need a look")}
        {kpi("Calibrated", queue.counts.calibrated, "attributed overrides")}
        {kpi("Sent back", queue.counts.sentBack, "to managers")}
        {kpi("Awaiting manager", queue.counts.awaiting, "not yet ratable")}
      </div>

      {toast && <div className="anchornote" style={{ borderColor: "var(--pine)" }}><div><b>{toast}</b></div></div>}
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      {filter && filteredAwaiting ? (
        <div className="card" style={{ textAlign: "center", color: "var(--muted)", padding: 30 }}>
          <b style={{ color: "var(--ink)" }}>{filter}’s manager hasn’t submitted ratings yet</b>
          <div style={{ marginTop: 4 }}>There is nothing to calibrate until the manager completes their assessment.</div>
        </div>
      ) : visible.length === 0 ? (
        <div className="card" style={{ textAlign: "center", color: "var(--muted)", padding: 30 }}>
          <b style={{ color: "var(--ink)" }}>Nothing flagged — switch to Show all rated items</b>
          {!all && <div style={{ marginTop: 8 }}><button className="btn ghost" onClick={() => setAll(true)}>Show all rated items</button></div>}
        </div>
      ) : (
        <div className="card pad0">
          <table>
            <thead><tr><th>Employee</th><th>Manager</th><th>Item</th><th>Self</th><th>Mgr (orig)</th><th>Req</th><th>Flag reason · Δ</th><th style={{ minWidth: 260 }}>Calibration</th></tr></thead>
            <tbody>
              {visible.map((r) => {
                const key = rowKey(r);
                const editing = edit?.key === key ? edit.mode : null;
                return (
                  <tr key={key}>
                    <td style={{ fontWeight: 600 }}>{r.employeeName}</td>
                    <td style={{ color: "var(--muted)" }}>{r.managerName}</td>
                    <td>{r.name} <span className={`kindtag ${r.itemType}`}>{r.itemType}</span></td>
                    <td title={r.self != null ? scaleHover(r.self) : undefined}>{r.self ?? "—"}</td>
                    <td title={scaleHover(r.manager)}>{r.manager}</td>
                    <td title={scaleHover(r.required)}>{r.required}</td>
                    <td style={{ fontSize: 11.5, color: r.flag ? "var(--g-hi)" : "var(--muted-2)" }}>
                      {r.why || "—"}
                      <div style={{ color: "var(--muted-2)", fontWeight: 600 }}>Δ self − mgr {r.delta == null ? "—" : `${r.delta > 0 ? "+" : ""}${r.delta}`}</div>
                    </td>
                    <td>
                      {r.calibration?.action === "calibrate" ? (
                        <div style={{ fontSize: 12 }}>
                          <span className="crit" style={{ background: "var(--brass-050)", color: "var(--brass-700)", borderColor: "var(--brass-200)" }}>Calibrated {r.calibration.originalLevel}→{r.calibration.calibratedLevel}</span>{" "}
                          <span style={{ color: "var(--muted-2)" }}>by {r.calibration.byName}, {r.calibration.when}</span>
                          <div style={{ color: "var(--muted)", marginTop: 3 }}>&ldquo;{r.calibration.reason}&rdquo;</div>
                          <button className="expandbtn" disabled={busy} onClick={() => act("undo", r)}>Undo</button>
                        </div>
                      ) : r.calibration?.action === "send_back" ? (
                        <div style={{ fontSize: 12 }}>
                          <span className="crit" style={{ background: "#eef1ee", color: "var(--muted)", borderColor: "#dde3de" }}>Sent back · open</span>{" "}
                          <span style={{ color: "var(--muted-2)" }}>{r.calibration.when}</span>
                          <div style={{ color: "var(--muted)", marginTop: 3 }}>&ldquo;{r.calibration.reason}&rdquo;</div>
                          <div style={{ color: "var(--muted-2)", fontSize: 11, marginTop: 2 }}>Stays open until the manager updates the rating. Can&apos;t be calibrated meanwhile.</div>
                          <button className="expandbtn" disabled={busy} onClick={() => act("clear", r)}>Clear send-back</button>
                        </div>
                      ) : editing === "cal" ? (
                        <div style={{ fontSize: 12, display: "grid", gap: 6 }}>
                          <div style={{ color: "var(--muted)", fontSize: 11, lineHeight: 1.45 }}>
                            <b>Level anchors</b>
                            {PROFICIENCY_SCALE.map((s) => <div key={s.level}>{s.level} {s.name} — {s.descriptor}</div>)}
                          </div>
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                            {PROF7.map((o) => (
                              <button key={o.value} type="button" className={`pv-opt ${calValue === o.value ? "req" : ""}`} style={{ cursor: "pointer", flex: "1 0 auto", minWidth: 44 }} title={scaleHover(o.value)} onClick={() => setCalValue(o.value)}>{scaleLabel(o.value)}</button>
                            ))}
                          </div>
                          <ScaleLegend style={{ fontSize: 10.5 }} />
                          <textarea value={calReason} onChange={(e) => setCalReason(e.target.value)} placeholder="Reason (reference the anchor evidence, e.g. 'work matches Level 2 definition — independent on routine cases only')" style={ta} />
                          <div style={{ display: "flex", gap: 6 }}>
                            <button className="btn" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => saveCal(r)}>Save calibration</button>
                            <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
                          </div>
                        </div>
                      ) : editing === "send" ? (
                        <div style={{ fontSize: 12, display: "grid", gap: 6 }}>
                          <textarea value={sbComment} onChange={(e) => setSbComment(e.target.value)} placeholder="What should the manager reconsider?" style={ta} />
                          <div style={{ display: "flex", gap: 6 }}>
                            <button className="btn" style={{ padding: "6px 12px" }} disabled={busy} onClick={() => saveSend(r)}>Send to manager</button>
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
            The perception gap is always computed on the manager&apos;s original rating, so calibration never hides a genuine self-vs-manager disagreement. Calibrated levels are used as the current level everywhere and marked as calibrated; while an item is sent back the manager&apos;s rating stays in analysis unchanged. Every action here is in the Activity Log and visible to HR.
          </div>
        </div>
      )}
    </>
  );
}

const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, background: "#fff" };
const ta: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, minHeight: 52, resize: "vertical" };
