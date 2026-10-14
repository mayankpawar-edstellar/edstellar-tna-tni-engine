"use client";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { parseCSV } from "@/lib/csv";
import type { SanitiseResult, CanonRow } from "@/lib/sanitise/engine";
import { isMassDeactivation, MASS_DEACTIVATION_SHARE, type Delta } from "@/lib/hris/delta";
import { HrisPanel, type HrisSheet } from "./HrisPanel";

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
  // HRIS field names arrive as Employee_ID / manager.userId — normalise separators first.
  const h = header.toLowerCase().replace(/[_.]+/g, " ").replace(/\s+/g, " ").trim();
  if (h === "full name" || h === "fullname") return "fullName"; // synthesised from first + last
  // Nested HRIS keys (org.department, contact.email): fall back to the last path segment.
  const leaf = header.includes(".") ? header.split(".").pop()!.trim().toLowerCase().replace(/_+/g, " ") : "";
  return SYNONYMS[h] || (leaf && leaf !== "id" ? SYNONYMS[leaf] : undefined) || "_skip";
}

const EMP_STEPS = ["Method", "Upload & map", "Dry-run & resolve", "Apply"];

export function ImportHub(props: {
  employeeStatus: BatchStatus;
  jdStatus: BatchStatus;
  cfStatus: BatchStatus;
  employeeCount: number;
  frameworkBuilt: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "employee" | "jd" | "cf">(null);
  const [empStatus, setEmpStatus] = useState(props.employeeStatus);
  const [jdStatus, setJdStatus] = useState(props.jdStatus);
  const [cfStatus, setCfStatus] = useState(props.cfStatus);

  // Two required sources (employee master + job descriptions); the competency framework is
  // optional (prototype v2.0) — without it the framework is built from the JDs alone.
  const empDone = empStatus === "applied" || props.employeeCount > 0;
  const jdDone = jdStatus === "applied";
  const cfDone = cfStatus === "applied";
  const reqReady = [empDone, jdDone].filter(Boolean).length;
  const canBuild = empDone && jdDone;
  const [building, setBuilding] = useState(false);
  const [buildErr, setBuildErr] = useState<string | null>(null);

  // Continue to Framework: build it from the uploaded files first if it doesn't exist yet.
  async function goToFramework() {
    if (!canBuild) return;
    if (props.frameworkBuilt) { router.push("/framework"); return; }
    setBuilding(true); setBuildErr(null);
    try {
      const res = await fetch("/api/framework/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ useUploaded: true }) });
      const d = await res.json().catch(() => ({} as { error?: string; jobId?: string }));
      if (!res.ok) { setBuildErr(d.error || `Couldn't build the framework (HTTP ${res.status}).`); setBuilding(false); return; }
      for (let i = 0; i < 160; i++) {
        await new Promise((r) => setTimeout(r, 1200));
        const jr = await fetch(`/api/jobs/${d.jobId}`).then((r) => r.json());
        if (jr.status === "done") break;
        if (jr.status === "error") { setBuildErr(jr.error || "Framework build failed."); setBuilding(false); return; }
      }
      router.push("/framework");
      router.refresh();
    } catch { setBuildErr("Network error — please try again."); setBuilding(false); }
  }

  if (open === "employee")
    return <EmployeeImporter onClose={() => setOpen(null)} onApplied={() => { setEmpStatus("applied"); router.refresh(); }} count={props.employeeCount} />;
  if (open === "jd")
    return <FileUploader source="jd" title="Job Descriptions" hint="Upload one workbook, all roles — the JD summary plus role → skill and role → competency rows · Excel. Free-text JDs can be parsed with AI in the Framework step." accept=".xlsx,.csv,.txt" onClose={() => setOpen(null)} onApplied={() => { setJdStatus("applied"); router.refresh(); }} done={jdStatus === "applied"} />;
  if (open === "cf")
    return <FileUploader source="competencyFramework" title="Competency framework" optional hint="The client's skills taxonomy (domain → skill) and org-wide competency dictionary · Excel. Optional — many organisations don't have one yet." accept=".xlsx,.xls,.csv" onClose={() => setOpen(null)} onApplied={() => { setCfStatus("applied"); router.refresh(); }} done={cfStatus === "applied"} skip={{ enabled: canBuild, busy: building, onSkip: goToFramework, err: buildErr }} />;

  const card = (id: "employee" | "jd" | "cf", icon: string, title: string, desc: string, feeds: string, status: BatchStatus, optional = false) => (
    <div className="card" style={{ marginBottom: 0, cursor: "pointer" }} onClick={() => setOpen(id)}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span style={{ width: 42, height: 42, borderRadius: 10, background: "var(--pine-050)", color: "var(--pine)", display: "grid", placeItems: "center", flex: "0 0 42px" }}><Icon name={icon} size={20} /></span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{title} {optional ? <span className="chip" style={{ marginLeft: 6, verticalAlign: "middle" }}>Optional</span> : <span className="chip brass" style={{ marginLeft: 6, verticalAlign: "middle" }}>Required</span>}</div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{desc}</div>
          <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 4 }}>Feeds → {feeds}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          {status === "applied" ? <span className="ok">✓ Applied</span> : <span style={{ fontSize: 11.5, color: "var(--muted-2)", fontWeight: 700 }}>{optional ? "Not provided" : "Not started"}</span>}
          <div style={{ marginTop: 8 }}><button className="btn ghost" style={{ padding: "6px 12px" }} onClick={(e) => { e.stopPropagation(); setOpen(id); }}>{status === "applied" ? "Review ›" : "Open ›"}</button></div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="ph"><div>
        <h1 className="serif">Data Import</h1>
        <p>The single place all client data comes in. Each source is its own import job — open one to run its flow. People data feeds the analysis; job descriptions feed the framework. The competency framework is optional — add it if you have one.</p>
      </div></div>
      <div className="complete" style={{ marginBottom: 18 }}>
        <span style={{ fontWeight: 700 }}>{reqReady} of 2 required sources ready{cfDone ? " · framework file added" : ""}</span>
        <div className="compbar"><i style={{ width: `${(reqReady / 2) * 100}%` }} /></div>
        <span>{canBuild ? "Both required inputs are in — ready to build the framework." : "Import the employee master and job descriptions to proceed."}</span>
      </div>
      <div style={{ display: "grid", gap: 12 }}>
        {card("employee", "upload", "Employee master", `${props.employeeCount || "—"} employees · Excel / CSV / HRIS · tabular`, "Survey population, gaps, plans", empDone ? "applied" : empStatus)}
        {card("jd", "file", "Job Descriptions", "Upload one workbook, all roles · Excel", "Framework — skills & competencies", jdStatus)}
        {card("cf", "layers", "Competency framework", cfDone ? "Taxonomy & dictionary · Excel" : "Optional — upload the taxonomy & dictionary if you have one · Excel", "Framework — domains, definitions & criticality", cfStatus, true)}
      </div>
      {buildErr && <div className="login-error" style={{ marginTop: 14 }}>{buildErr}</div>}
      <div className="wizfoot" style={{ marginTop: 18 }}>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
          {canBuild ? (cfDone ? "All inputs are in. Job descriptions and the competency framework feed the Framework next." : "Both required inputs are in. You can build the Framework now, or add the optional competency framework first.") : `${2 - reqReady} required source${2 - reqReady > 1 ? "s" : ""} still to import before you can proceed.`}
        </span>
        <button className="btn" style={{ marginLeft: "auto", opacity: !canBuild ? 0.5 : 1, cursor: !canBuild ? "not-allowed" : "pointer" }} disabled={!canBuild || building} onClick={goToFramework}>{building ? "Building framework…" : "Continue to Framework ›"}</button>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- Employee importer
function EmployeeImporter({ onClose, onApplied, count }: { onClose: () => void; onApplied: () => void; count: number }) {
  const [step, setStep] = useState(1);
  const [method, setMethod] = useState<"Excel" | "HRIS sync" | "Manual">("Excel");
  const [parsed, setParsed] = useState<{ headers: string[]; data: string[][] } | null>(null);
  const [xlMapping, setXlMapping] = useState<Record<string, string>>({});
  const [hris, setHris] = useState<HrisSheet | null>(null);
  const [hrisMapping, setHrisMapping] = useState<Record<string, string>>({});
  const [deactivateMissing, setDeactivateMissing] = useState(true);
  const [delta, setDelta] = useState<Delta | null>(null);
  const [confirmMass, setConfirmMass] = useState(false);
  const [manualRows, setManualRows] = useState<CanonRow[]>([]);
  const [dry, setDry] = useState<SanitiseResult | null>(null);
  const [applied, setApplied] = useState<{ created: number; updated: number; deactivated: number; meter: SanitiseResult["meter"] } | null>(null);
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
      setXlMapping(m);
    };
    reader.readAsText(f);
  }

  // Excel and HRIS both produce a sheet (headers + rows) that goes through the same mapping step.
  const isHris = method === "HRIS sync";
  const sheet = isHris ? hris : parsed;
  const mapping = isHris ? hrisMapping : xlMapping;
  const setMapping = isHris ? setHrisMapping : setXlMapping;

  function onHrisPulled(s: HrisSheet) {
    const m: Record<string, string> = {};
    s.headers.forEach((h) => (m[h] = s.mapping[h] || autoMap(h)));
    setHris(s); setHrisMapping(m); setDry(null); setDelta(null); setApplied(null);
  }

  const canonRows = useMemo<CanonRow[]>(() => {
    if (method === "Manual") return manualRows;
    if (!sheet) return [];
    const consentMapped = Object.values(mapping).includes("consent");
    return sheet.data.map((row) => {
      const obj: CanonRow = {};
      sheet.headers.forEach((h, i) => {
        const target = mapping[h];
        if (target && target !== "_skip") (obj as Record<string, unknown>)[target] = row[i];
      });
      // Connector-level consent basis, only when the HRIS itself carries no consent field.
      if (isHris && hris?.defaultConsent && !consentMapped) obj.consent = "true";
      return obj;
    });
  }, [method, manualRows, sheet, mapping, isHris, hris]);

  async function runDryRun() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/import/employees/dryrun", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: canonRows }) });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Dry-run failed"); setBusy(false); return; }
      setDry(data.result); setDelta(data.delta ?? null); setConfirmMass(false); setStep(3);
    } catch { setErr("Network error"); }
    setBusy(false);
  }
  async function apply() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/import/employees/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: canonRows, method, deactivateMissing: isHris && deactivateMissing, confirmMassDeactivation: confirmMass, mapping: isHris ? hrisMapping : undefined }) });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Apply failed"); setBusy(false); return; }
      setApplied({ created: data.created, updated: data.updated, deactivated: data.deactivated, meter: data.meter });
    } catch { setErr("Network error"); }
    setBusy(false);
  }

  // Mirrors the server guard in the apply route: risky deactivations need an explicit tick.
  const needsConfirm = !!(isHris && deactivateMissing && delta && delta.missing > 0 && (isMassDeactivation(delta.missing, delta.activeExisting) || delta.idMismatch));
  const matched = sheet ? Object.values(mapping).filter((v) => v !== "_skip").length : 0;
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
            {([["Excel", "upload", "Drag in an .xlsx or .csv; preview and map columns before anything loads."], ["HRIS sync", "layers", "Connect Workday, SAP SuccessFactors, BambooHR or a REST API; delta-sync on each run."], ["Manual", "clipboard", "Add or correct records by hand, one at a time."]] as const).map(([name, icon, desc]) => (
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
            {isHris && <HrisPanel inp={inp} sheet={hris} onPulled={onHrisPulled} onClear={() => { setHris(null); setHrisMapping({}); }} />}
            {method === "Manual" && <ManualEntry rows={manualRows} setRows={setManualRows} inp={inp} />}
          </div>
        </div>
      )}

      {/* Step 2 — Map */}
      {step === 2 && (
        method === "Manual" ? (
          <div className="card"><h3>Records are already structured</h3><p style={{ color: "var(--muted)", fontSize: 12.5 }}>{manualRows.length} manual record{manualRows.length !== 1 ? "s" : ""} — continue to the dry-run.</p></div>
        ) : !sheet ? (
          <div className="card"><p style={{ color: "var(--muted)" }}>{isHris ? "Sync from the HRIS in the previous step first." : "Upload a file in the previous step first."}</p></div>
        ) : (
          <>
            <div className="complete" style={{ marginBottom: 16 }}><span style={{ fontWeight: 700 }}>Column mapping</span><div className="compbar"><i style={{ width: `${Math.round((matched / sheet.headers.length) * 100)}%` }} /></div><span>{matched} of {sheet.headers.length} {isHris ? "HRIS fields" : "columns"} mapped to your setup fields</span></div>
            <div className="card">
              <div className="cardhead"><h3>{isHris ? `Map ${hris?.provider || "HRIS"} fields to engine fields` : "Map spreadsheet columns to fields"}</h3><span className="chip">against your setup</span></div>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>The importer proposes matches; confirm or change any. Unmapped {isHris ? "fields" : "columns"} are ignored; unmapped required fields block the import.{isHris ? " The mapping is saved with the connector and reused on every sync." : ""}{isHris && hris?.defaultConsent && !Object.values(mapping).includes("consent") ? " Consent is recorded from the connector's lawful-basis setting." : ""}</p>
              <div className="maprow" style={{ borderBottom: "2px solid var(--line)", paddingBottom: 8 }}><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>{isHris ? "HRIS field · sample" : "Spreadsheet column"}</div><div /><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>Engine field</div><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textAlign: "center" }}>Status</div></div>
              {sheet.headers.map((h, hi) => {
                const val = mapping[h] || "_skip";
                const sample = isHris ? sheet.data.find((r) => r[hi])?.[hi] : undefined;
                const status = val === "_skip" ? "unmapped" : "matched";
                return (
                  <div className="maprow" key={h}>
                    <div className="srcname">{h}{sample && <div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sample}</div>}</div>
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
            {delta && <DeltaCard delta={delta} isHris={isHris} deactivate={deactivateMissing} setDeactivate={setDeactivateMissing} confirmMass={confirmMass} setConfirmMass={setConfirmMass} />}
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
          <div className="serif" style={{ fontSize: 22, fontWeight: 600, marginBottom: 6 }}>{applied ? `${isHris ? "Synced" : "Imported"} — ${applied.created} new, ${applied.updated} updated${applied.deactivated ? `, ${applied.deactivated} deactivated` : ""}` : "Ready to apply"}</div>
          <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: "44ch", margin: "0 auto 8px" }}>{applied ? "Clean rows written, changes audited, and the Data Context Meter updated." : "Applies auto-cleaned rows and resolved items, links reporting managers, writes the audit trail, and feeds the data-readiness meter."}</p>
          {(applied?.meter || dry?.meter) && <div style={{ maxWidth: 340, margin: "14px auto 0" }}><MeterBarInline meter={(applied?.meter || dry!.meter)} /></div>}
          {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
          <button className="btn" style={{ marginTop: 18 }} disabled={busy || (!applied && needsConfirm && !confirmMass)} onClick={() => (applied ? (onApplied(), onClose()) : apply())}>{applied ? "✓ Done — back to sources" : busy ? "Applying…" : needsConfirm && !confirmMass ? "Confirm the deactivation above to apply" : "Apply import"}</button>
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

function DeltaCard({ delta, isHris, deactivate, setDeactivate, confirmMass, setConfirmMass }: { delta: Delta; isHris: boolean; deactivate: boolean; setDeactivate: (v: boolean) => void; confirmMass: boolean; setConfirmMass: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const mm = delta.idMismatch;
  const mass = isMassDeactivation(delta.missing, delta.activeExisting);
  const pct = delta.activeExisting ? Math.round((delta.missing / delta.activeExisting) * 100) : 0;
  const warn: React.CSSProperties = { border: "1px solid var(--g-hi)", background: "#fdf3f1", borderRadius: 8, padding: "10px 12px", fontSize: 12.5, marginBottom: 10 };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Changes against the current employee master</h3><span className="chip">{isHris ? "delta sync" : "re-import"}</span></div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 10 }}>
        <div className="kpi"><div className="lab">New</div><div className="val">{delta.created}</div></div>
        <div className="kpi"><div className="lab">Changed</div><div className="val">{delta.updated}</div></div>
        <div className="kpi"><div className="lab">Unchanged</div><div className="val">{delta.unchanged}</div></div>
        <div className="kpi"><div className="lab">Not in source</div><div className="val">{delta.missing}</div>{delta.missing > 0 && <div className="delta down">{isHris ? "leavers?" : "kept as-is"}</div>}</div>
      </div>
      {mm && (
        <div style={warn}>
          <b>Employee IDs may not match.</b> {delta.created} records look new and {delta.missing} existing employees are missing, but {Math.max(mm.emailMatches, mm.looseMatches)} of the &ldquo;new&rdquo; records match people already on file {mm.emailMatches >= mm.looseMatches ? "by work email" : "once prefixes / leading zeros are ignored"}. Applying would create duplicates.
          {mm.examples.length > 0 && <div style={{ marginTop: 6, color: "var(--muted)" }}>e.g. {mm.examples.map((x) => `${x.incoming} ↔ ${x.existing} (${x.name})`).join(" · ")}</div>}
          <div style={{ marginTop: 6 }}>Fix the Employee ID mapping or format in the source so IDs match exactly, then re-run the dry-run.</div>
        </div>
      )}
      {isHris && delta.missing > 0 && (
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, cursor: "pointer", marginBottom: 8 }}>
          <input type="checkbox" checked={deactivate} onChange={(e) => setDeactivate(e.target.checked)} />
          Deactivate the {delta.missing} employee{delta.missing === 1 ? "" : "s"} no longer active in the HRIS <span style={{ color: "var(--muted-2)" }}>(their ratings and history are kept; they drop out of surveys and analysis)</span>
        </label>
      )}
      {isHris && deactivate && delta.missing > 0 && (mass || mm) && (
        <label style={{ ...warn, display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
          <input type="checkbox" checked={confirmMass} onChange={(e) => setConfirmMass(e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            {mass ? <><b>{pct}% of active employees</b> ({delta.missing} of {delta.activeExisting}) would be deactivated — more than the {Math.round(MASS_DEACTIVATION_SHARE * 100)}% safety limit. </> : <><b>Deactivation is blocked while IDs look mismatched.</b> </>}
            This usually means a partial pull (filtered report, missing pagination) or changed Employee IDs, not real leavers. Tick only if you have checked the list and this is intended.
          </span>
        </label>
      )}
      {(delta.changes.length > 0 || delta.missingSample.length > 0) && <button className="expandbtn" onClick={() => setOpen(!open)}>{open ? "Hide details" : "Show details"}</button>}
      {open && (
        <table style={{ marginTop: 8 }}><thead><tr><th>Employee</th><th>Change</th></tr></thead><tbody>
          {delta.changes.map((c) => <tr key={c.code}><td><b>{c.code}</b> · {c.name}</td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{c.fields.join(", ")}</td></tr>)}
          {delta.missingSample.map((c) => <tr key={`m-${c.code}`}><td><b>{c.code}</b> · {c.name}</td><td style={{ fontSize: 12.5, color: "var(--g-hi)" }}>not in source</td></tr>)}
        </tbody></table>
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
function FileUploader({ source, title, hint, accept, onClose, onApplied, done, optional, skip }: { source: "jd" | "competencyFramework"; title: string; hint: string; accept: string; onClose: () => void; onApplied: () => void; done: boolean; optional?: boolean; skip?: { enabled: boolean; busy: boolean; onSkip: () => void; err: string | null } }) {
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
      setUploaded(true); setName(data.summary ? `${data.fileName} · ${data.summary}` : data.fileName); onApplied();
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
        <div className="cardhead"><h3>Upload {title.toLowerCase()}</h3><span className="chip">{optional ? "Optional · " : ""}{accept.replace(/\./g, "").toUpperCase()}</span></div>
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
        {skip && !uploaded && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--line-2)", display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, fontSize: 12, color: "var(--muted)" }}>{skip.enabled ? "No competency framework? You can skip this and build the Framework from the two required files." : "Skipping is available once the employee master and job descriptions are in."}</div>
            <button className="btn ghost" disabled={!skip.enabled || skip.busy} style={!skip.enabled ? { opacity: 0.5, cursor: "not-allowed" } : undefined} onClick={skip.onSkip}>{skip.busy ? "Building…" : "Skip & build framework ›"}</button>
          </div>
        )}
        {skip?.err && <div className="login-error" style={{ marginTop: 10 }}>{skip.err}</div>}
      </div>
      <div className="wizfoot"><button className="btn ghost" onClick={onClose}>‹ Back to sources</button></div>
    </>
  );
}
