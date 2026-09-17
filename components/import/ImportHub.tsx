"use client";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { parseCSV } from "@/lib/csv";
import type { SanitiseResult, CanonRow } from "@/lib/sanitise/engine";

export type BatchStatus = "not_started" | "in_progress" | "applied";

// Canonical import targets and the header synonyms that auto-map to them.
const TARGETS: { key: string; label: string }[] = [
  { key: "employeeCode", label: "Employee ID" },
  { key: "fullName", label: "Full name" },
  { key: "workEmail", label: "Work email" },
  { key: "department", label: "Department" },
  { key: "businessUnit", label: "Business Unit" },
  { key: "jobRole", label: "Job role / title" },
  { key: "jobLevel", label: "Job level / band" },
  { key: "manager", label: "Reporting manager" },
  { key: "location", label: "Location / Site" },
  { key: "team", label: "Team" },
  { key: "consent", label: "Consent flag" },
  { key: "_skip", label: "— unmapped —" },
];
const SYNONYMS: Record<string, string> = {
  "employee id": "employeeCode", "emp no": "employeeCode", "emp no.": "employeeCode", "empid": "employeeCode", "id": "employeeCode",
  "full name": "fullName", "name": "fullName", "employee name": "fullName",
  "work email": "workEmail", "email": "workEmail", "email id": "workEmail", "e-mail": "workEmail",
  "department": "department", "dept": "department", "dept.": "department",
  "business unit": "businessUnit", "bu": "businessUnit",
  "job role": "jobRole", "job title": "jobRole", "role": "jobRole", "designation": "jobRole", "title": "jobRole",
  "job level": "jobLevel", "level": "jobLevel", "grade": "jobLevel", "band": "jobLevel",
  "reporting manager": "manager", "manager": "manager", "reports to": "manager", "manager id": "manager",
  "location": "location", "site": "location", "location / site": "location",
  "team": "team", "consent": "consent", "consent flag": "consent",
};
function autoMap(header: string): string {
  const h = header.trim().toLowerCase();
  return SYNONYMS[h] || "_skip";
}

const EMP_STEPS = ["Method", "Upload & map", "Dry-run & resolve", "Apply"];

export function ImportHub(props: {
  employeeStatus: BatchStatus;
  jdStatus: BatchStatus;
  cfStatus: BatchStatus;
  employeeCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "employee" | "jd" | "cf">(null);
  const [empStatus, setEmpStatus] = useState(props.employeeStatus);
  const [jdStatus, setJdStatus] = useState(props.jdStatus);
  const [cfStatus, setCfStatus] = useState(props.cfStatus);

  const ready = [empStatus, jdStatus, cfStatus].filter((s) => s === "applied").length;

  if (open === "employee")
    return <EmployeeImporter onClose={() => setOpen(null)} onApplied={() => { setEmpStatus("applied"); router.refresh(); }} count={props.employeeCount} />;
  if (open === "jd")
    return <FileUploader source="jd" title="Job Descriptions" hint="One JD per role · Excel index + PDF. The engine extracts required skills and levels in the Framework step." accept=".xlsx,.xls,.csv,.pdf,.zip" onClose={() => setOpen(null)} onApplied={() => { setJdStatus("applied"); router.refresh(); }} done={jdStatus === "applied"} />;
  if (open === "cf")
    return <FileUploader source="competencyFramework" title="Competency framework" hint="The client's org-wide competencies with their behavioural statements · Excel." accept=".xlsx,.xls,.csv" onClose={() => setOpen(null)} onApplied={() => { setCfStatus("applied"); router.refresh(); }} done={cfStatus === "applied"} />;

  const card = (id: "employee" | "jd" | "cf", icon: string, title: string, desc: string, feeds: string, status: BatchStatus) => (
    <div className="card" style={{ marginBottom: 0, cursor: "pointer" }} onClick={() => setOpen(id)}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span style={{ width: 42, height: 42, borderRadius: 10, background: "var(--pine-050)", color: "var(--pine)", display: "grid", placeItems: "center", flex: "0 0 42px" }}><Icon name={icon} size={20} /></span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{title}</div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{desc}</div>
          <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 4 }}>Feeds → {feeds}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          {status === "applied" ? <span className="ok">✓ Applied</span> : <span style={{ fontSize: 11.5, color: "var(--muted-2)", fontWeight: 700 }}>Not started</span>}
          <div style={{ marginTop: 8 }}><button className="btn ghost" style={{ padding: "6px 12px" }} onClick={(e) => { e.stopPropagation(); setOpen(id); }}>{status === "applied" ? "Review ›" : "Open ›"}</button></div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="ph"><div>
        <h1 className="serif">Data Import</h1>
        <p>The single place all client data comes in. Each source is its own import job — open one to run its flow. People data feeds the analysis; job descriptions and the competency framework feed the framework.</p>
      </div></div>
      <div className="complete" style={{ marginBottom: 18 }}>
        <span style={{ fontWeight: 700 }}>{ready} of 3 sources ready</span>
        <div className="compbar"><i style={{ width: `${(ready / 3) * 100}%` }} /></div>
        <span>{ready === 3 ? "All client inputs are in — ready to build the framework." : "Import each source to proceed."}</span>
      </div>
      <div style={{ display: "grid", gap: 12 }}>
        {card("employee", "upload", "Employee master", `${props.employeeCount || "—"} employees · Excel / CSV · tabular`, "Survey population, gaps, plans", empStatus)}
        {card("jd", "file", "Job Descriptions", "One JD per role · Excel + PDF", "Framework — skills", jdStatus)}
        {card("cf", "layers", "Competency framework", "Org-wide competencies · Excel", "Framework — competencies", cfStatus)}
      </div>
      <div className="wizfoot" style={{ marginTop: 18 }}>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
          {ready === 3 ? "All client inputs are in. The job descriptions and competency framework feed the Framework next." : `${3 - ready} source${3 - ready > 1 ? "s" : ""} still to import before you can proceed.`}
        </span>
        <button className="btn" style={{ marginLeft: "auto", opacity: ready < 3 ? 0.5 : 1, cursor: ready < 3 ? "not-allowed" : "pointer" }} disabled={ready < 3} onClick={() => router.push("/framework")}>Continue to Framework ›</button>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- Employee importer
function EmployeeImporter({ onClose, onApplied, count }: { onClose: () => void; onApplied: () => void; count: number }) {
  const [step, setStep] = useState(1);
  const [method, setMethod] = useState<"Excel" | "HRIS sync" | "Manual">("Excel");
  const [parsed, setParsed] = useState<{ headers: string[]; data: string[][] } | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [manualRows, setManualRows] = useState<CanonRow[]>([]);
  const [dry, setDry] = useState<SanitiseResult | null>(null);
  const [applied, setApplied] = useState<{ created: number; meter: SanitiseResult["meter"] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { headers, rows } = parseCSV(String(reader.result || ""));
      setParsed({ headers, data: rows });
      const m: Record<string, string> = {};
      headers.forEach((h) => (m[h] = autoMap(h)));
      setMapping(m);
    };
    reader.readAsText(f);
  }

  const canonRows = useMemo<CanonRow[]>(() => {
    if (method === "Manual") return manualRows;
    if (!parsed) return [];
    return parsed.data.map((row) => {
      const obj: CanonRow = {};
      parsed.headers.forEach((h, i) => {
        const target = mapping[h];
        if (target && target !== "_skip") (obj as Record<string, unknown>)[target] = row[i];
      });
      return obj;
    });
  }, [method, manualRows, parsed, mapping]);

  async function runDryRun() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/import/employees/dryrun", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: canonRows }) });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Dry-run failed"); setBusy(false); return; }
      setDry(data.result); setStep(3);
    } catch { setErr("Network error"); }
    setBusy(false);
  }
  async function apply() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/import/employees/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: canonRows }) });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Apply failed"); setBusy(false); return; }
      setApplied({ created: data.created, meter: data.meter });
    } catch { setErr("Network error"); }
    setBusy(false);
  }

  const matched = parsed ? Object.values(mapping).filter((v) => v !== "_skip").length : 0;
  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, background: "#fff", outline: 0, width: "100%" };

  return (
    <>
      <div className="ph"><div>
        <div style={{ fontSize: 12, color: "var(--brass)", fontWeight: 700, marginBottom: 4 }}><span style={{ cursor: "pointer" }} onClick={onClose}>‹ Data import</span></div>
        <h1 className="serif">Employee master</h1>
        <p>Employees mapped to the fields your setup created, reviewed then applied. Nothing commits without review.</p>
      </div></div>

      <div className="stepper">
        {EMP_STEPS.map((l, i) => {
          const n = i + 1; const cls = n === step ? "on" : n < step ? "done" : "";
          return (
            <div key={l} style={{ display: "contents" }}>
              <div className={`st ${cls}`}><div className="sn" style={{ cursor: "pointer" }} onClick={() => setStep(n)}>{n < step ? "✓" : n}</div><div className="sl">{l}</div></div>
              {i < EMP_STEPS.length - 1 && <div className={`rule ${n < step ? "done" : ""}`} />}
            </div>
          );
        })}
      </div>

      {/* Step 1 — Method */}
      {step === 1 && (
        <div className="card">
          <h3 style={{ marginBottom: 4 }}>How is the data coming in?</h3>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>Pick the intake method. Each has a different next step.</p>
          <div className="optgrid">
            {([["Excel", "upload", "Drag in an .xlsx or .csv; preview and map columns before anything loads."], ["HRIS sync", "layers", "Connect Workday, SAP SuccessFactors or BambooHR (coming soon)."], ["Manual", "clipboard", "Add or correct records by hand, one at a time."]] as const).map(([name, icon, desc]) => (
              <div key={name} className={`methodcard ${name === method ? "on" : ""}`} onClick={() => setMethod(name)}><div className="mt"><Icon name={icon} size={16} /> {name}</div><div className="md">{desc}</div></div>
            ))}
          </div>
          <div style={{ marginTop: 16 }}>
            {method === "Excel" && (
              parsed ? (
                <div className="upl" style={{ borderColor: "#cfe0d6", background: "var(--pine-050)" }}><Icon name="file" size={16} /><div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{parsed.data.length} rows · {parsed.headers.length} columns parsed</div><div style={{ fontSize: 12, color: "var(--muted)" }}>ready to map</div></div><span className="ok">✓ Parsed</span><button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => setParsed(null)}>Replace</button></div>
              ) : (
                <div style={{ border: "2px dashed var(--line)", borderRadius: 11, padding: 26, textAlign: "center", background: "var(--paper)" }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>Upload a CSV of the employee master</div>
                  <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Client-provided list · .csv (Employee ID, Name, Email, Department, Role, Level, Manager, Consent…)</div>
                  <input ref={fileRef} type="file" accept=".csv,.tsv,text/csv" style={{ display: "none" }} onChange={onFile} />
                  <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => fileRef.current?.click()}>Browse files</button>
                  <div style={{ marginTop: 8 }}><a href="/employee-template.csv" download style={{ fontSize: 12, color: "var(--pine)", fontWeight: 600 }}>Download CSV template</a></div>
                </div>
              )
            )}
            {method === "HRIS sync" && (
              <div className="upl"><Icon name="layers" size={16} /><div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13 }}>HRIS connector</div><div style={{ fontSize: 12, color: "var(--muted)" }}>Workday / SAP SuccessFactors / BambooHR — connector wiring is a production-scale item; use Excel or Manual on this build.</div></div><span className="soon">Coming soon</span></div>
            )}
            {method === "Manual" && <ManualEntry rows={manualRows} setRows={setManualRows} inp={inp} />}
          </div>
        </div>
      )}

      {/* Step 2 — Map */}
      {step === 2 && (
        method === "Manual" ? (
          <div className="card"><h3>Records are already structured</h3><p style={{ color: "var(--muted)", fontSize: 12.5 }}>{manualRows.length} manual record{manualRows.length !== 1 ? "s" : ""} — continue to the dry-run.</p></div>
        ) : !parsed ? (
          <div className="card"><p style={{ color: "var(--muted)" }}>Upload a file in the previous step first.</p></div>
        ) : (
          <>
            <div className="complete" style={{ marginBottom: 16 }}><span style={{ fontWeight: 700 }}>Column mapping</span><div className="compbar"><i style={{ width: `${Math.round((matched / parsed.headers.length) * 100)}%` }} /></div><span>{matched} of {parsed.headers.length} columns mapped to your setup fields</span></div>
            <div className="card">
              <div className="cardhead"><h3>Map spreadsheet columns to fields</h3><span className="chip">against your setup</span></div>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>The importer proposes matches; confirm or change any. Unmapped columns are ignored; unmapped required fields block the import.</p>
              <div className="maprow" style={{ borderBottom: "2px solid var(--line)", paddingBottom: 8 }}><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>Spreadsheet column</div><div /><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>Engine field</div><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textAlign: "center" }}>Status</div></div>
              {parsed.headers.map((h) => {
                const val = mapping[h] || "_skip";
                const status = val === "_skip" ? "unmapped" : "matched";
                return (
                  <div className="maprow" key={h}>
                    <div className="srcname">{h}</div>
                    <div style={{ textAlign: "center", color: "var(--muted-2)" }}>→</div>
                    <select value={val} onChange={(e) => setMapping((m) => ({ ...m, [h]: e.target.value }))}>
                      {TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                    </select>
                    <div className={`mstat ${status}`}>{status === "matched" ? "Matched" : "Unmapped"}</div>
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {/* Step 3 — Dry-run */}
      {step === 3 && (
        !dry ? (
          <div className="card"><p style={{ color: "var(--muted)" }}>Run the dry-run to preview sanitisation.</p><button className="btn" onClick={runDryRun} disabled={busy || canonRows.length === 0}>{busy ? "Running…" : "Run dry-run"}</button></div>
        ) : (
          <>
            <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
              <div className="kpi"><div className="lab">Rows parsed</div><div className="val">{dry.stats.parsed}<small> employees</small></div></div>
              <div className="kpi"><div className="lab">Auto-cleaned</div><div className="val">{dry.stats.autoCleaned}<small> rows</small></div><div className="delta up">clean</div></div>
              <div className="kpi"><div className="lab">Need review</div><div className="val">{dry.stats.needReview}<small> of {dry.stats.parsed}</small></div>{dry.stats.needReview > 0 && <div className="delta down">to resolve</div>}</div>
            </div>
            <MeterCard meter={dry.meter} />
            {dry.issues.length > 0 && (
              <div className="card" style={{ marginBottom: 16 }}>
                <h3 style={{ marginBottom: 10 }}>Issues by type</h3>
                {dry.issues.map((it) => (
                  <div className="issuebar" key={it.type}><div><span style={{ fontWeight: 600, fontSize: 13 }}>{it.type}</span><span style={{ fontSize: 12, color: "var(--muted)", marginLeft: 8 }}>e.g. {it.ex}</span></div><span className={`act ${it.type.includes("PII") || it.type.includes("Missing") || it.type.includes("Referential") ? "flag" : "review"}`}>{it.n}</span></div>
                ))}
              </div>
            )}
            <div className="card pad0">
              <div style={{ padding: "16px 20px 0" }}><h3>Sanitisation dry-run</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>Every proposed change, shown before it is applied. Auto items apply on Apply; review/flag items are highlighted.</p></div>
              <table className="diff">
                <thead><tr><th>Row</th><th>Original</th><th>Proposed</th><th>Field · Rule</th><th>Action</th></tr></thead>
                <tbody>
                  {dry.dryRun.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No changes needed — data is clean.</td></tr>
                  ) : dry.dryRun.slice(0, 200).map((d, i) => (
                    <tr key={i}><td style={{ color: "var(--muted-2)" }}>{d.row}</td><td className="before">{d.before}</td><td className="after">{d.after}</td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{d.field} · {d.rule}</td><td><span className={`act ${d.act}`}>{d.act === "auto" ? "Auto-apply" : d.act === "review" ? "Review" : "Flag"}</span></td></tr>
                  ))}
                </tbody>
              </table>
              {dry.dryRun.length > 200 && <div style={{ padding: "10px 20px", fontSize: 12, color: "var(--muted-2)" }}>Showing first 200 of {dry.dryRun.length} changes.</div>}
            </div>
          </>
        )
      )}

      {/* Step 4 — Apply */}
      {step === 4 && (
        <div className="card" style={{ textAlign: "center", padding: "36px 24px" }}>
          <div style={{ width: 52, height: 52, borderRadius: 13, background: applied ? "#e3efe8" : "var(--pine-050)", color: applied ? "var(--g-ok)" : "var(--pine)", display: "grid", placeItems: "center", margin: "0 auto 14px" }}><Icon name={applied ? "clipboard" : "upload"} size={22} /></div>
          <div className="serif" style={{ fontSize: 22, fontWeight: 600, marginBottom: 6 }}>{applied ? `${applied.created} employees imported` : "Ready to apply"}</div>
          <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: "44ch", margin: "0 auto 8px" }}>{applied ? "Clean rows written, changes audited, and the Data Context Meter updated." : "Applies auto-cleaned rows and resolved items, links reporting managers, writes the audit trail, and feeds the data-readiness meter."}</p>
          {(applied?.meter || dry?.meter) && <div style={{ maxWidth: 340, margin: "14px auto 0" }}><MeterBarInline meter={(applied?.meter || dry!.meter)} /></div>}
          {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
          <button className="btn" style={{ marginTop: 18 }} disabled={busy} onClick={() => (applied ? (onApplied(), onClose()) : apply())}>{applied ? "✓ Done — back to sources" : busy ? "Applying…" : "Apply import"}</button>
        </div>
      )}

      {err && step !== 4 && <div className="login-error" style={{ marginTop: 14 }}>{err}</div>}

      {/* footer nav */}
      <div className="wizfoot">
        <button className="btn ghost" onClick={() => (step > 1 ? setStep(step - 1) : onClose())}>‹ Back</button>
        {step < 4 && (
          <button className="btn" style={{ marginLeft: "auto" }} disabled={busy || (step === 1 && canonRows.length === 0)}
            onClick={() => { if (step === 2) runDryRun(); else setStep(step + 1); }}>
            {step === 2 ? (busy ? "Running…" : "Run dry-run ›") : "Continue ›"}
          </button>
        )}
      </div>
    </>
  );
}

function ManualEntry({ rows, setRows, inp }: { rows: CanonRow[]; setRows: (r: CanonRow[]) => void; inp: React.CSSProperties }) {
  const [f, setF] = useState<CanonRow>({ consent: "true" });
  function add() {
    if (!f.employeeCode || !f.fullName) return;
    setRows([...rows, f]);
    setF({ consent: "true" });
  }
  const set = (k: keyof CanonRow, v: string) => setF({ ...f, [k]: v });
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr 1.4fr", gap: 8, marginBottom: 8 }}>
        <input placeholder="Employee ID" style={inp} value={(f.employeeCode as string) || ""} onChange={(e) => set("employeeCode", e.target.value)} />
        <input placeholder="Full name" style={inp} value={(f.fullName as string) || ""} onChange={(e) => set("fullName", e.target.value)} />
        <input placeholder="Work email" style={inp} value={(f.workEmail as string) || ""} onChange={(e) => set("workEmail", e.target.value)} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 8 }}>
        <input placeholder="Department" style={inp} value={(f.department as string) || ""} onChange={(e) => set("department", e.target.value)} />
        <input placeholder="Job role" style={inp} value={(f.jobRole as string) || ""} onChange={(e) => set("jobRole", e.target.value)} />
        <input placeholder="Job level (e.g. L3)" style={inp} value={(f.jobLevel as string) || ""} onChange={(e) => set("jobLevel", e.target.value)} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr auto", gap: 8, alignItems: "center" }}>
        <input placeholder="Reporting manager (ID or email)" style={inp} value={(f.manager as string) || ""} onChange={(e) => set("manager", e.target.value)} />
        <select style={{ ...inp, cursor: "pointer" }} value={(f.consent as string) || "true"} onChange={(e) => set("consent", e.target.value)}><option value="true">Consent: yes</option><option value="false">Consent: no</option></select>
        <button className="btn" onClick={add}>+ Add record</button>
      </div>
      {rows.length > 0 && (
        <div className="card pad0" style={{ border: "1px solid var(--line)", marginTop: 14 }}>
          <table><thead><tr><th>ID</th><th>Name</th><th>Dept</th><th>Role</th><th>Level</th><th></th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i}><td style={{ fontWeight: 600 }}>{(r.employeeCode as string) || "—"}</td><td>{r.fullName as string}</td><td><span className="pill">{(r.department as string) || "—"}</span></td><td>{(r.jobRole as string) || "—"}</td><td>{(r.jobLevel as string) || "—"}</td><td><button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => setRows(rows.filter((_, k) => k !== i))}>Remove</button></td></tr>
            ))}</tbody></table>
        </div>
      )}
    </div>
  );
}

function MeterCard({ meter }: { meter: SanitiseResult["meter"] }) {
  const color = meter.band === "Ready" ? "var(--g-ok)" : meter.band === "Review" ? "var(--brass)" : "var(--g-hi)";
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Data Context Meter</h3><span className="chip" style={{ color, borderColor: color }}>{meter.band} · {meter.score}%</span></div>
      <div className="hbars">
        {([["Completeness", meter.completeness], ["Validity", meter.validity], ["Duplication", meter.duplication], ["Consent coverage", meter.consent]] as const).map(([l, v]) => (
          <div className="hbar-row" key={l}><span className="hbar-lab">{l}</span><div className="hbar-track"><i style={{ width: `${v}%`, background: v >= 85 ? "var(--g-ok)" : v >= 60 ? "var(--brass)" : "var(--g-hi)" }} /></div><span className="hbar-val">{v}%</span></div>
        ))}
      </div>
      <p style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8, marginBottom: 0 }}>Ready ≥ 85 · Review 60–84 · Not ready &lt; 60. Progress to the framework is gated on Ready or an acknowledged Review.</p>
    </div>
  );
}
function MeterBarInline({ meter }: { meter: SanitiseResult["meter"] }) {
  return <div className="complete"><span style={{ fontWeight: 700 }}>Data readiness</span><div className="compbar"><i style={{ width: `${meter.score}%` }} /></div><span>{meter.score}% · {meter.band}</span></div>;
}

// --------------------------------------------------------------------------- File uploader (JD / CF)
function FileUploader({ source, title, hint, accept, onClose, onApplied, done }: { source: "jd" | "competencyFramework"; title: string; hint: string; accept: string; onClose: () => void; onApplied: () => void; done: boolean }) {
  const [busy, setBusy] = useState(false);
  const [uploaded, setUploaded] = useState(done);
  const [name, setName] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.append("source", source);
      fd.append("file", f);
      const res = await fetch("/api/import/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Upload failed"); setBusy(false); return; }
      setUploaded(true); setName(data.fileName); onApplied();
    } catch { setErr("Network error"); }
    setBusy(false);
  }

  return (
    <>
      <div className="ph"><div>
        <div style={{ fontSize: 12, color: "var(--brass)", fontWeight: 700, marginBottom: 4 }}><span style={{ cursor: "pointer" }} onClick={onClose}>‹ Data import</span></div>
        <h1 className="serif">{title}</h1>
        <p>{hint}</p>
      </div></div>
      <div className="card">
        <div className="cardhead"><h3>Upload {title.toLowerCase()}</h3><span className="chip">{accept.replace(/\./g, "").toUpperCase()}</span></div>
        {uploaded ? (
          <div className="upl" style={{ borderColor: "#cfe0d6", background: "var(--pine-050)" }}><Icon name="file" size={16} /><div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{name || "File uploaded"}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>Saved · will be parsed in the Framework step</div></div><span className="ok">✓ Applied</span><button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => { setUploaded(false); setName(null); }}>Replace</button></div>
        ) : (
          <div style={{ border: "2px dashed var(--line)", borderRadius: 11, padding: 26, textAlign: "center", background: "var(--paper)" }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Drop the {title.toLowerCase()} file, or browse</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{hint}</div>
            <input ref={ref} type="file" accept={accept} style={{ display: "none" }} onChange={upload} />
            <button className="btn ghost" style={{ marginTop: 12 }} disabled={busy} onClick={() => ref.current?.click()}>{busy ? "Uploading…" : "Browse files"}</button>
          </div>
        )}
        {err && <div className="login-error" style={{ marginTop: 10 }}>{err}</div>}
      </div>
      <div className="wizfoot"><button className="btn ghost" onClick={onClose}>‹ Back to sources</button></div>
    </>
  );
}
