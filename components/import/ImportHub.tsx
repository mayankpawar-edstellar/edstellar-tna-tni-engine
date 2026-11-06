"use client";
import { SourceIntake } from "@/components/framework/SourceIntake";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { readSpreadsheet, locateEmployeeTable, SheetError, UNREADABLE, type StagedTable } from "@/lib/sheet";
import { autoMapAll, mappingProblems, SKIP, UNMAPPED_LABEL, type ImportField } from "@/lib/sanitise/fields";
import type { SanitiseResult, CanonRow, ContextMeter, ReviewItem, Decision } from "@/lib/sanitise/engine";
import type { ImportContext } from "@/lib/sanitise/context";
import { isMassDeactivation, MASS_DEACTIVATION_SHARE, type Delta } from "@/lib/hris/delta";
import { toCsv } from "@/lib/export";
import { bandLabel } from "@/lib/rules";
import { HrisPanel, type HrisSheet } from "./HrisPanel";

export type BatchStatus = "not_started" | "in_progress" | "applied";
export interface SourceSummary { count: string | null; fileName: string | null; updatedAt: string | null; flagged?: number; excluded?: number }
type DryReport = Omit<SanitiseResult, "cleaned"> & { cleanedCount: number };

const STATUS_LABEL: Record<BatchStatus, string> = { not_started: "Not started", in_progress: "In progress", applied: "Applied" };
const EMP_STEPS = ["Method", "Upload & map", "Dry-run & resolve", "Apply"];
const PROBLEM_PREVIEW = 25;

function download(name: string, text: string, mime = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImportHub(props: {
  employeeStatus: BatchStatus;
  jdStatus: BatchStatus;
  cfStatus: BatchStatus;
  employeeCount: number;
  employeeSummary: SourceSummary;
  jdSummary: SourceSummary;
  cfSummary: SourceSummary;
  declaredHeadcount: number | null;
  meter: ContextMeter | null;
  meterAcknowledged: boolean;
  gateReason: string | null;
  frameworkBuilt: boolean;
  context: ImportContext;
  orgName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "employee" | "jd" | "cf">(null);
  const [acking, setAcking] = useState(false);
  const [building, setBuilding] = useState(false);
  const [buildErr, setBuildErr] = useState<string | null>(null);

  // All three sources are required (BRD v2.1 §6.1): "N of 3 sources ready".
  const statuses = [props.employeeStatus, props.jdStatus, props.cfStatus];
  const ready = statuses.filter((s) => s === "applied").length;
  const remaining = 3 - ready;
  const meter = props.meter;
  const meterOk = !!meter && (meter.band === "Ready" || (meter.band === "Review" && props.meterAcknowledged));
  const canBuild = ready === 3 && meterOk;

  const variance = props.employeeStatus === "applied" && props.declaredHeadcount != null && props.declaredHeadcount > 0 && props.employeeCount !== props.declaredHeadcount
    ? props.employeeCount - props.declaredHeadcount : 0;

  async function acknowledge() {
    setAcking(true); setBuildErr(null);
    try {
      const res = await fetch("/api/import/employees/acknowledge", { method: "POST" });
      const d = await res.json().catch(() => ({} as { error?: string }));
      if (!res.ok) setBuildErr(d.error || `Couldn't acknowledge (HTTP ${res.status}).`);
      else router.refresh();
    } catch { setBuildErr("Network error — please try again."); }
    setAcking(false);
  }

  // Continue to Framework: build it from the applied sources first if it doesn't exist yet.
  async function goToFramework() {
    if (!canBuild) return;
    if (props.frameworkBuilt) { router.push("/framework"); return; }
    setBuilding(true); setBuildErr(null);
    try {
      const res = await fetch("/api/framework/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ useUploaded: true, acknowledgedReview: !!props.meterAcknowledged }) });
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
    return <EmployeeImporter ctx={props.context} onClose={() => setOpen(null)} onApplied={() => router.refresh()} existingCount={props.employeeCount} />;
  if (open === "jd")
    return <SourceStep title="Job Descriptions" hint="One workbook for all roles — JD Summary, Role-Skill and Role-Competency sheets — or PDF / DOCX JDs parsed by AI into the same three tables." onClose={() => setOpen(null)}><SourceIntake source="jd" onApplied={() => router.refresh()} /></SourceStep>;
  if (open === "cf")
    return <SourceStep title="Competency framework" hint="The client's Skills Taxonomy (Domain, Skill, Domain Definition) and Competency Dictionary sheets." onClose={() => setOpen(null)}><SourceIntake source="competencyFramework" onApplied={() => router.refresh()} /></SourceStep>;

  const card = (id: "employee" | "jd" | "cf", icon: string, title: string, desc: string, feeds: string, status: BatchStatus, summary: SourceSummary) => (
    <div className="card" style={{ marginBottom: 0, cursor: "pointer" }} onClick={() => setOpen(id)}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span style={{ width: 42, height: 42, borderRadius: 10, background: "var(--pine-050)", color: "var(--pine)", display: "grid", placeItems: "center", flex: "0 0 42px" }}><Icon name={icon} size={20} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{title} <span className="chip brass" style={{ marginLeft: 6, verticalAlign: "middle" }}>Required</span></div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{desc}</div>
          {(summary.count || summary.fileName) && (
            <div style={{ fontSize: 12, marginTop: 4 }}>
              {summary.count && <b>{summary.count}</b>}
              {summary.fileName && <span style={{ color: "var(--muted)" }}>{summary.count ? " · " : ""}{summary.fileName}</span>}
              {!!summary.flagged && <span style={{ color: "var(--brass)" }}> · {summary.flagged} flagged{summary.excluded ? `, ${summary.excluded} excluded from assessment` : ""}</span>}
            </div>
          )}
          <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 4 }}>Feeds → {feeds}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          {status === "applied" ? <span className="ok">✓ Applied</span> : <span style={{ fontSize: 11.5, color: status === "in_progress" ? "var(--brass)" : "var(--muted-2)", fontWeight: 700 }}>{STATUS_LABEL[status]}</span>}
          <div style={{ marginTop: 8 }}><button className="btn ghost" style={{ padding: "6px 12px" }} onClick={(e) => { e.stopPropagation(); setOpen(id); }}>{status === "applied" ? "Review ›" : "Open ›"}</button></div>
        </div>
      </div>
    </div>
  );

  const footMsg = ready < 3
    ? `${remaining} source${remaining === 1 ? "" : "s"} still to apply before you can continue.`
    : !meter ? "Apply the employee master to compute the Data Context Meter."
    : meter.band === "Not ready" ? `Data Context Meter is Not ready (${meter.score}%) — fix the flagged records and re-import the employee master.`
    : meter.band === "Review" && !props.meterAcknowledged ? `Data Context Meter is in Review (${meter.score}%) — acknowledge it above to continue.`
    : "All three sources are applied and the data is ready. Continue to build the Framework.";

  return (
    <>
      <div className="ph"><div>
        <h1 className="serif">Data Import</h1>
        <p>The single place all client data comes in. Each source is its own import job — open one to run its flow. People data feeds the analysis; job descriptions and the competency framework feed the Framework. All three are required.</p>
      </div></div>
      <div className="complete" style={{ marginBottom: 18 }}>
        <span style={{ fontWeight: 700 }}>{ready} of 3 sources ready</span>
        <div className="compbar"><i style={{ width: `${(ready / 3) * 100}%` }} /></div>
        <span>{remaining ? `${remaining} remaining` : "All sources applied"}</span>
      </div>
      {variance !== 0 && (
        <div className="login-error" style={{ marginBottom: 14, background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" }}>
          <b>Headcount variance:</b> {props.employeeCount.toLocaleString()} active employees were applied, but setup declared {props.declaredHeadcount!.toLocaleString()} employees in scope ({variance > 0 ? "+" : ""}{variance.toLocaleString()}, {Math.round((variance / props.declaredHeadcount!) * 100)}%). The applied count is now the cycle population — check the file, or update “Employees in scope” in Organisation Setup.
        </div>
      )}
      <div style={{ display: "grid", gap: 12 }}>
        {card("employee", "upload", "Employee master", "Excel / CSV / HRIS / manual entry · tabular", "Survey population, gaps and plans", props.employeeStatus, props.employeeSummary)}
        {card("jd", "file", "Job Descriptions", "One workbook, all roles · Excel", "Framework skills", props.jdStatus, props.jdSummary)}
        {card("cf", "layers", "Competency framework", "Taxonomy & dictionary · Excel", "Framework competencies", props.cfStatus, props.cfSummary)}
      </div>
      {meter ? (
        <div style={{ marginTop: 16 }}>
          <MeterCard meter={meter} caption="Recalculated from the applied employee master." />
          {meter.band === "Review" && (
            <div className="upl" style={{ marginTop: -6 }}>
              <Icon name="check" size={16} />
              <div style={{ flex: 1, fontSize: 12.5 }}>{props.meterAcknowledged ? <>Review acknowledged at {meter.score}% — you can continue to the Framework.</> : <>The meter is in <b>Review</b>. You may continue once you acknowledge the open data-quality flags (audited).</>}</div>
              {!props.meterAcknowledged && <button className="btn ghost" disabled={acking} onClick={acknowledge}>{acking ? "Saving…" : "Acknowledge Review"}</button>}
            </div>
          )}
        </div>
      ) : (
        <div className="card" style={{ marginTop: 16 }}><div className="cardhead"><h3>Data Context Meter</h3><span className="chip">not computed</span></div><p style={{ color: "var(--muted)", fontSize: 12.5, margin: 0 }}>The meter is computed from the applied employee master — apply it to see the readiness score.</p></div>
      )}
      {buildErr && <div className="login-error" style={{ marginTop: 14 }}>{buildErr}</div>}
      <div className="wizfoot" style={{ marginTop: 18 }}>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{footMsg}</span>
        <button className="btn" style={{ marginLeft: "auto", opacity: !canBuild ? 0.5 : 1, cursor: !canBuild ? "not-allowed" : "pointer" }} disabled={!canBuild || building} title={props.gateReason || undefined} onClick={goToFramework}>{building ? "Building framework…" : "Continue to Framework ›"}</button>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- Employee importer
type Method = "Excel" | "HRIS sync" | "Manual";
interface Applied { created: number; updated: number; deactivated: number; written: number; meter: ContextMeter; activeCount: number; declaredHeadcount: number | null }

function EmployeeImporter({ ctx, onClose, onApplied, existingCount }: { ctx: ImportContext; onClose: () => void; onApplied: () => void; existingCount: number }) {
  const [step, setStep] = useState(1);
  const [method, setMethod] = useState<Method>("Excel");
  const [file, setFile] = useState<{ name: string; table: StagedTable } | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [xlMapping, setXlMapping] = useState<Record<string, string>>({});
  const [xlAuto, setXlAuto] = useState(0);
  const [hris, setHris] = useState<HrisSheet | null>(null);
  const [hrisMapping, setHrisMapping] = useState<Record<string, string>>({});
  const [hrisAuto, setHrisAuto] = useState(0);
  const [deactivateMissing, setDeactivateMissing] = useState(true);
  const [delta, setDelta] = useState<Delta | null>(null);
  const [confirmMass, setConfirmMass] = useState(false);
  const [manualRows, setManualRows] = useState<CanonRow[]>([]);
  const [dry, setDry] = useState<DryReport | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [applied, setApplied] = useState<Applied | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mapErr, setMapErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fields = ctx.fields;

  function resetDownstream() { setDry(null); setDelta(null); setApplied(null); setDecisions({}); setConfirmMass(false); setErr(null); }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setReading(true); setFileErr(null);
    try {
      const sheets = await readSpreadsheet(f);
      const table = locateEmployeeTable(sheets);
      const m = autoMapAll(table.headers, fields, ctx.synonyms);
      setFile({ name: f.name, table });
      setXlMapping(m);
      setXlAuto(Object.values(m).filter((v) => v !== SKIP).length);
      resetDownstream();
    } catch (ex) {
      // Nothing is staged on any read failure.
      setFile(null); setXlMapping({});
      setFileErr(ex instanceof SheetError ? ex.message : UNREADABLE);
    }
    setReading(false);
  }

  // Excel and HRIS both produce a sheet (headers + rows) that goes through the same mapping step.
  const isHris = method === "HRIS sync";
  const sheet = useMemo(() => {
    if (method === "Excel" && file) return { headers: file.table.headers, rows: file.table.rows };
    if (isHris && hris) return { headers: hris.headers, rows: hris.data.map((cells, i) => ({ n: i + 1, cells })) };
    return null;
  }, [method, file, isHris, hris]);
  const mapping = isHris ? hrisMapping : xlMapping;
  const setMapping = isHris ? setHrisMapping : setXlMapping;
  const autoCount = isHris ? hrisAuto : xlAuto;

  function onHrisPulled(s: HrisSheet) {
    const m = autoMapAll(s.headers, fields, ctx.synonyms, s.mapping);
    setHris(s); setHrisMapping(m); setHrisAuto(Object.values(m).filter((v) => v !== SKIP).length); resetDownstream();
  }

  const consentFromConnector = isHris && !!hris?.defaultConsent;
  const canonRows = useMemo<CanonRow[]>(() => {
    if (method === "Manual") return manualRows.map((r, i) => ({ ...r, _row: i + 1 }));
    if (!sheet) return [];
    const consentMapped = Object.values(mapping).includes("consent");
    return sheet.rows.map((row) => {
      const obj: CanonRow = { _row: row.n };
      sheet.headers.forEach((h, i) => {
        const target = mapping[h];
        if (target && target !== SKIP) obj[target] = row.cells[i] ?? "";
      });
      // Connector-level consent basis, only when the HRIS itself carries no consent field.
      if (consentFromConnector && !consentMapped) obj.consent = "true";
      return obj;
    });
  }, [method, manualRows, sheet, mapping, consentFromConnector]);

  const problems = sheet ? mappingProblems(mapping, fields, { consentFromConnector }) : { unmappedRequired: [], duplicates: [] };
  const mapBlocked = problems.unmappedRequired.length > 0 || problems.duplicates.length > 0;
  const sourceName = method === "Manual" ? "Manual" : isHris ? (hris?.provider || "HRIS") : (file?.name || "file");

  async function runDryRun(withDecisions = decisions) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/import/employees/dryrun", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: canonRows, method, decisions: withDecisions }) });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Dry-run failed"); setBusy(false); return; }
      setDry(data.result); setDelta(data.delta ?? null); setConfirmMass(false); setStep(3);
    } catch { setErr("Network error"); }
    setBusy(false);
  }
  async function apply() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/import/employees/apply", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: canonRows, method, sourceName, decisions, deactivateMissing: isHris && deactivateMissing, confirmMassDeactivation: confirmMass, mapping: isHris ? hrisMapping : undefined }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Apply failed"); setBusy(false); return; }
      setApplied({ created: data.created, updated: data.updated, deactivated: data.deactivated, written: data.written, meter: data.meter, activeCount: data.activeCount, declaredHeadcount: data.declaredHeadcount ?? null });
    } catch { setErr("Network error"); }
    setBusy(false);
  }

  function goNext() {
    if (step === 1) { if (canonRows.length) setStep(2); return; }
    if (step === 2) {
      if (method !== "Manual" && mapBlocked) { setMapErr(mapBlockMsg(problems)); return; }
      setMapErr(null); runDryRun(); return;
    }
    setStep(step + 1);
  }

  // Removals: an Excel re-import replaces the master (always confirmed); HRIS when deactivating
  // leavers past the v2 safety limits (mass share or ID mismatch); Manual never removes anyone.
  const removals = delta ? delta.missing : 0;
  const replaceMode = method === "Excel" && existingCount > 0;
  const needsConfirm = !!delta && removals > 0 && (
    method === "Excel" || (isHris && deactivateMissing && (isMassDeactivation(delta.missing, delta.activeExisting) || !!delta.idMismatch))
  );
  const pendingReviews = dry ? dry.reviews.filter((r) => !decisions[r.id]).length : 0;
  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, background: "#fff", outline: 0, width: "100%" };
  const emptyState = (msg: string) => <div className="card"><p style={{ color: "var(--muted)", margin: 0 }}>{msg}</p></div>;

  return (
    <>
      <div className="ph"><div>
        <div style={{ fontSize: 12, color: "var(--brass)", fontWeight: 700, marginBottom: 4 }}><span style={{ cursor: "pointer" }} onClick={onClose}>‹ Data import</span></div>
        <h1 className="serif">Employee master</h1>
        <p>Employees mapped to the fields your setup created, reviewed then applied. Nothing is written until Apply.</p>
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
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>Pick the intake method. Every method goes through the same mapping, dry-run, apply and audit.</p>
          <div className="optgrid">
            {([["Excel", "upload", "Drag in an .xlsx, .xls or .csv; preview and map columns before anything loads."], ["HRIS sync", "layers", "Connect Workday, SAP SuccessFactors, BambooHR or a REST API; delta-sync on each run."], ["Manual", "clipboard", "Add or correct records by hand, one at a time. For small corrections, not bulk loads."]] as const).map(([name, icon, desc]) => (
              <div key={name} className={`methodcard ${name === method ? "on" : ""}`} onClick={() => { setMethod(name); resetDownstream(); }}><div className="mt"><Icon name={icon} size={16} /> {name}</div><div className="md">{desc}</div></div>
            ))}
          </div>
          <div style={{ marginTop: 16 }}>
            {method === "Excel" && (
              <>
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" style={{ display: "none" }} onChange={onFile} />
                {file ? (
                  <div className="upl" style={{ borderColor: "var(--pine-200)", background: "var(--pine-050)" }}>
                    <Icon name="file" size={16} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis" }}>{file.name}</div>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>{file.table.rows.length.toLocaleString()} rows · {file.table.headers.length} columns · sheet “{file.table.sheetName}”, header on row {file.table.headerRow}</div>
                    </div>
                    <span className="ok">✓ Parsed</span>
                    <button className="btn ghost" style={{ padding: "6px 10px" }} disabled={reading} onClick={() => fileRef.current?.click()}>{reading ? "Reading…" : "Replace"}</button>
                  </div>
                ) : (
                  <div style={{ border: "2px dashed var(--line)", borderRadius: 11, padding: 26, textAlign: "center", background: "var(--paper)" }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>Upload the employee master</div>
                    <div style={{ fontSize: 12.5, color: "var(--muted)" }}>.xlsx, .xls or .csv · the sheet named “Employee…” (or the first) · header = the row with an “Employee ID” column</div>
                    <button className="btn ghost" style={{ marginTop: 12 }} disabled={reading} onClick={() => fileRef.current?.click()}>{reading ? "Reading…" : "Browse files"}</button>
                    <div style={{ marginTop: 8 }}><a href="/employee-template.csv" download style={{ fontSize: 12, color: "var(--pine)", fontWeight: 600 }}>Download CSV template</a></div>
                  </div>
                )}
                {fileErr && <div className="login-error" style={{ marginTop: 10 }}>{fileErr}</div>}
              </>
            )}
            {isHris && <HrisPanel inp={inp} sheet={hris} onPulled={onHrisPulled} onClear={() => { setHris(null); setHrisMapping({}); resetDownstream(); }} />}
            {method === "Manual" && <ManualEntry rows={manualRows} setRows={(r) => { setManualRows(r); resetDownstream(); }} inp={inp} ctx={ctx} />}
          </div>
        </div>
      )}

      {/* Step 2 — Map */}
      {step === 2 && (
        method === "Manual" ? (
          manualRows.length ? <div className="card"><h3>Records are already structured</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: 0 }}>{manualRows.length} manual record{manualRows.length !== 1 ? "s" : ""} — continue to the dry-run.</p></div> : emptyState("No records added yet — add them in the previous step.")
        ) : !sheet ? emptyState(isHris ? "Nothing is staged — sync from the HRIS in the previous step first." : "Nothing is staged — upload a file in the previous step first.") : (
          <>
            <div className="complete" style={{ marginBottom: 16 }}>
              <span style={{ fontWeight: 700 }}>Auto-matched {Math.round((autoCount / Math.max(1, sheet.headers.length)) * 100)}%</span>
              <div className="compbar"><i style={{ width: `${Math.round((autoCount / Math.max(1, sheet.headers.length)) * 100)}%` }} /></div>
              <span>{autoCount} of {sheet.headers.length} {isHris ? "HRIS fields" : "columns"} matched from the synonym dictionary · {Object.values(mapping).filter((v) => v !== SKIP).length} mapped now</span>
            </div>
            <div className="card">
              <div className="cardhead"><h3>{isHris ? `Map ${hris?.provider || "HRIS"} fields to your setup fields` : "Map spreadsheet columns to your setup fields"}</h3><span className="chip">{fields.length} target fields</span></div>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>The importer proposes matches; confirm or change any. Unmapped {isHris ? "fields" : "columns"} are ignored. Continue is blocked while a Required field is unmapped or two {isHris ? "fields" : "columns"} map to the same field.{isHris ? " The mapping is saved with the connector and reused on every sync." : ""}{consentFromConnector && !Object.values(mapping).includes("consent") ? " Consent is recorded from the connector's lawful-basis setting." : ""}</p>
              <div className="maprow" style={{ borderBottom: "2px solid var(--line)", paddingBottom: 8 }}><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>{isHris ? "HRIS field · sample" : "Spreadsheet column · sample"}</div><div /><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>Target field</div><div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textAlign: "center" }}>Status</div></div>
              {sheet.headers.map((h, hi) => {
                const val = mapping[h] || SKIP;
                const sample = sheet.rows.find((r) => r.cells[hi])?.cells[hi];
                const dup = val !== SKIP && Object.values(mapping).filter((v) => v === val).length > 1;
                return (
                  <div className="maprow" key={h}>
                    <div className="srcname">{h}{sample && <div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sample}</div>}</div>
                    <div style={{ textAlign: "center", color: "var(--muted-2)" }}>→</div>
                    <select value={val} onChange={(e) => { setMapping((m) => ({ ...m, [h]: e.target.value })); setMapErr(null); resetDownstream(); }} style={dup ? { borderColor: "var(--g-hi)" } : undefined}>
                      <option value={SKIP}>{UNMAPPED_LABEL}</option>
                      {fields.map((t) => <option key={t.key} value={t.key}>{t.label}{t.req === "Required" ? " *" : ""}</option>)}
                    </select>
                    <div className={`mstat ${dup ? "review" : val === SKIP ? "unmapped" : "matched"}`}>{dup ? "Duplicate" : val === SKIP ? "Unmapped" : "Matched"}</div>
                  </div>
                );
              })}
              {mapBlocked && <div className="login-error" style={{ marginTop: 12 }}>{mapBlockMsg(problems)}</div>}
            </div>
          </>
        )
      )}

      {/* Step 3 — Dry-run */}
      {step === 3 && (
        canonRows.length === 0 ? emptyState("Nothing is staged — upload a file, sync the HRIS or add records first.") : !dry ? (
          <div className="card"><p style={{ color: "var(--muted)" }}>Run the dry-run to preview validation and sanitisation. Nothing is written until Apply.</p><button className="btn" onClick={() => runDryRun()} disabled={busy}>{busy ? "Running…" : "Run dry-run"}</button></div>
        ) : (
          <>
            <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
              <div className="kpi"><div className="lab">Rows parsed</div><div className="val">{dry.stats.parsed}<small> rows</small></div></div>
              <div className="kpi"><div className="lab">Clean rows</div><div className="val">{dry.stats.clean}<small> rows</small></div><div className="delta up">clean</div></div>
              <div className="kpi"><div className="lab">Rows needing review</div><div className="val">{dry.stats.needReview}<small> of {dry.stats.parsed}</small></div>{dry.stats.needReview > 0 && <div className="delta down">flagged · still imported</div>}</div>
            </div>
            <MeterCard meter={dry.meter} caption="Recalculated from the staged data (before apply)." />
            {dry.issues.length > 0 && (
              <div className="card" style={{ marginBottom: 16 }}>
                <h3 style={{ marginBottom: 10 }}>Issues by category</h3>
                {dry.issues.map((it) => (
                  <div className="issuebar" key={it.type}><div><span style={{ fontWeight: 600, fontSize: 13 }}>{it.type}</span><span style={{ fontSize: 12, color: "var(--muted)", marginLeft: 8 }}>e.g. {it.ex}</span></div><span className={`act ${it.type.includes("Duplicate") ? "review" : "flag"}`}>{it.n}</span></div>
                ))}
              </div>
            )}
            <ProblemRows dry={dry} />
            {dry.reviews.length > 0 && <ReviewQueue reviews={dry.reviews} decisions={decisions} setDecisions={setDecisions} busy={busy} onRecheck={() => runDryRun(decisions)} />}
            <div className="card pad0">
              <div style={{ padding: "16px 20px 0" }}><h3>Sanitisation dry-run</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>Every proposed change, shown before it is applied. Auto items apply on Apply; Review items need Accept / Skip; Flag items are imported blank and flagged — no default is assigned.</p></div>
              <table className="diff">
                <thead><tr><th>Row</th><th>Original</th><th>Proposed</th><th>Field · Rule</th><th>Action</th></tr></thead>
                <tbody>
                  {dry.dryRun.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No changes needed — data is clean.</td></tr>
                  ) : dry.dryRun.slice(0, 200).map((d, i) => (
                    <tr key={i}><td style={{ color: "var(--muted-2)" }}>{d.row}</td><td className="before">{d.before}</td><td className="after">{d.after}</td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{fieldLabel(fields, d.field)} · {d.rule}</td><td><span className={`act ${d.act}`}>{d.act === "auto" ? "Auto-apply" : d.act === "review" ? "Review" : "Flag"}</span></td></tr>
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
        !dry && !applied ? emptyState(canonRows.length ? "Run the dry-run first — Apply writes what the dry-run validated." : "Nothing is staged — upload a file, sync the HRIS or add records first.") : (
          <>
            {delta && !applied && <DeltaCard delta={delta} method={method} replaceMode={replaceMode} deactivate={deactivateMissing} setDeactivate={setDeactivateMissing} confirm={confirmMass} setConfirm={setConfirmMass} needsConfirm={needsConfirm} />}
            {(applied?.meter || dry?.meter) && <MeterCard meter={(applied?.meter || dry!.meter)} caption={applied ? "Recalculated from the applied data." : "Recalculated from the staged data (before apply)."} />}
            <div className="card" style={{ textAlign: "center", padding: "30px 24px" }}>
              <div style={{ width: 52, height: 52, borderRadius: 13, background: applied ? "#e3efe8" : "var(--pine-050)", color: applied ? "var(--g-ok)" : "var(--pine)", display: "grid", placeItems: "center", margin: "0 auto 14px" }}><Icon name={applied ? "clipboard" : "upload"} size={22} /></div>
              <div className="serif" style={{ fontSize: 22, fontWeight: 600, marginBottom: 6 }}>{applied ? `Applied Employee Master — ${applied.written} rows from ${sourceName}` : "Ready to apply"}</div>
              <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: "52ch", margin: "0 auto 8px" }}>
                {applied
                  ? `${applied.created} new, ${applied.updated} updated${applied.deactivated ? `, ${applied.deactivated} deactivated` : ""}. Flagged records are imported with blank fields and excluded from assessment until fixed. The audit entry is written.`
                  : `Writes every row with an Employee ID and full name (${dry!.stats.parsed - dry!.stats.rejected - dry!.stats.duplicates} of ${dry!.stats.parsed}); missing or invalid values stay blank and flagged — no defaults. Links reporting${fields.some((f) => f.key === "secondaryManager" && f.req === "Required") ? " and dotted-line" : ""} managers and writes the audit trail.`}
              </p>
              {applied && applied.declaredHeadcount != null && applied.declaredHeadcount > 0 && applied.activeCount !== applied.declaredHeadcount && (
                <p style={{ color: "var(--brass-700)", fontSize: 12.5, margin: "0 auto 8px" }}>Variance: {applied.activeCount} active employees vs {applied.declaredHeadcount} declared in setup — shown as a warning on the hub.</p>
              )}
              {!applied && pendingReviews > 0 && <p style={{ color: "var(--brass-700)", fontSize: 12.5, margin: "0 auto 8px" }}>{pendingReviews} review item{pendingReviews === 1 ? "" : "s"} still need Accept / Skip (step 3).</p>}
              {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
              <button className="btn" style={{ marginTop: 14 }} disabled={busy || (!applied && (pendingReviews > 0 || (needsConfirm && !confirmMass)))} onClick={() => (applied ? (onApplied(), onClose()) : apply())}>
                {applied ? "✓ Done — back to sources" : busy ? "Applying…" : pendingReviews > 0 ? "Resolve the review items first" : needsConfirm && !confirmMass ? "Confirm the changes above to apply" : "Apply import"}
              </button>
            </div>
          </>
        )
      )}

      {mapErr && step === 2 && !mapBlocked && <div className="login-error" style={{ marginTop: 14 }}>{mapErr}</div>}
      {err && step !== 4 && <div className="login-error" style={{ marginTop: 14 }}>{err}</div>}

      {/* footer nav */}
      <div className="wizfoot">
        <button className="btn ghost" onClick={() => (step > 1 ? setStep(step - 1) : onClose())}>‹ Back</button>
        {step < 4 && (
          <button className="btn" style={{ marginLeft: "auto" }}
            disabled={busy || canonRows.length === 0 || (step === 2 && method !== "Manual" && mapBlocked) || (step === 3 && !dry)}
            onClick={goNext}>
            {step === 1 ? (method === "Excel" ? "Continue to mapping ›" : "Continue ›") : step === 2 ? (busy ? "Running…" : "Run dry-run ›") : "Continue to Apply ›"}
          </button>
        )}
      </div>
    </>
  );
}

function mapBlockMsg(p: { unmappedRequired: string[]; duplicates: string[] }): string {
  const parts: string[] = [];
  if (p.unmappedRequired.length) parts.push(`Required field${p.unmappedRequired.length === 1 ? "" : "s"} not mapped: ${p.unmappedRequired.join(", ")}`);
  if (p.duplicates.length) parts.push(`Two columns map to the same field: ${p.duplicates.join(", ")} — each field can be mapped once`);
  return parts.join(". ") + ".";
}
const fieldLabel = (fields: ImportField[], key: string) => fields.find((f) => f.key === key)?.label || (key.startsWith("x:") ? key.slice(2) : key);

function ProblemRows({ dry }: { dry: DryReport }) {
  const [all, setAll] = useState(false);
  if (!dry.problems.length) return null;
  const shown = all ? dry.problems : dry.problems.slice(0, PROBLEM_PREVIEW);
  const more = dry.problems.length - PROBLEM_PREVIEW;
  const csv = () => download("employee-import-problems.csv", toCsv([["Row", "Employee ID", "Full name", "Problems"], ...dry.problems.map((p) => [p.row, p.code, p.name, p.problems.join("; ")])]));
  return (
    <div className="card pad0" style={{ marginBottom: 16 }}>
      <div style={{ padding: "16px 20px 0", display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ flex: 1 }}><h3>Rows needing review</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>Each problem row with its spreadsheet row number. They still import — the field is left blank and flagged; a missing Required value excludes the person from assessment until fixed.</p></div>
        <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={csv}>Download full list (CSV)</button>
      </div>
      <table>
        <thead><tr><th>Row</th><th>Employee</th><th>Missing or invalid</th></tr></thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.row + p.code}><td style={{ color: "var(--muted-2)", whiteSpace: "nowrap" }}>Row {p.row}</td><td style={{ whiteSpace: "nowrap" }}><b>{p.code || "—"}</b>{p.name ? ` · ${p.name}` : ""}{p.rejected && <span className="chip" style={{ marginLeft: 6, color: "var(--g-hi)", borderColor: "var(--g-hi)" }}>not imported</span>}</td><td style={{ fontSize: 12.5 }}>{p.problems.join(" · ")}</td></tr>
          ))}
        </tbody>
      </table>
      {more > 0 && !all && <div style={{ padding: "10px 20px", fontSize: 12.5 }}><button className="expandbtn" onClick={() => setAll(true)}>+{more} more</button></div>}
    </div>
  );
}

function ReviewQueue({ reviews, decisions, setDecisions, busy, onRecheck }: { reviews: ReviewItem[]; decisions: Record<string, Decision>; setDecisions: (d: Record<string, Decision>) => void; busy: boolean; onRecheck: () => void }) {
  const set = (id: string, d: Decision) => setDecisions({ ...decisions, [id]: d });
  const all = (d: Decision) => setDecisions(Object.fromEntries(reviews.map((r) => [r.id, d])));
  const decided = reviews.filter((r) => decisions[r.id]).length;
  return (
    <div className="card pad0" style={{ marginBottom: 16 }}>
      <div style={{ padding: "16px 20px 0", display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}><h3>Review — Accept or Skip</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>Ambiguous changes are never auto-applied. Accept applies the change (alias → canonical, merge the duplicate into the earlier row); Skip keeps the original. {decided} of {reviews.length} decided.</p></div>
        <button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => all("accept")}>Accept all</button>
        <button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => all("skip")}>Skip all</button>
        <button className="btn" style={{ padding: "6px 10px" }} disabled={busy || decided === 0} onClick={onRecheck}>{busy ? "Re-checking…" : "Re-run dry-run"}</button>
      </div>
      <table>
        <thead><tr><th>Row</th><th>Type</th><th>Original</th><th>Proposed</th><th style={{ width: 170 }}>Decision</th></tr></thead>
        <tbody>
          {reviews.slice(0, 200).map((r) => (
            <tr key={r.id}>
              <td style={{ color: "var(--muted-2)" }}>Row {r.row}</td>
              <td style={{ fontSize: 12.5 }}>{r.kind === "alias" ? "Alias → canonical" : "Duplicate merge"}<div style={{ fontSize: 11, color: "var(--muted-2)" }}>{r.note}</div></td>
              <td className="before">{r.before}</td><td className="after">{r.after}</td>
              <td>
                <button className={`btn ${decisions[r.id] === "accept" ? "" : "ghost"}`} style={{ padding: "4px 10px", marginRight: 6 }} onClick={() => set(r.id, "accept")}>Accept</button>
                <button className={`btn ${decisions[r.id] === "skip" ? "" : "ghost"}`} style={{ padding: "4px 10px" }} onClick={() => set(r.id, "skip")}>Skip</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {reviews.length > 200 && <div style={{ padding: "10px 20px", fontSize: 12, color: "var(--muted-2)" }}>Showing first 200 of {reviews.length} — use Accept all / Skip all for the rest.</div>}
    </div>
  );
}

// Manual entry (§6.1): small corrections. Department and job level are pick-lists; full name is
// mandatory; Required template / custom fields are captured; same dry-run / apply / audit as files.
function ManualEntry({ rows, setRows, inp, ctx }: { rows: CanonRow[]; setRows: (r: CanonRow[]) => void; inp: React.CSSProperties; ctx: ImportContext }) {
  const blank: CanonRow = { consent: "yes" };
  const [f, setF] = useState<CanonRow>(blank);
  const [msg, setMsg] = useState<string | null>(null);
  const [newDept, setNewDept] = useState(false);
  const depts = useMemo(() => [...new Set([...ctx.lists.departments, ...rows.map((r) => String(r.department || "")).filter(Boolean)])].sort(), [ctx.lists.departments, rows]);
  // Required fields beyond the core form: BU / location (by model), secondary manager (matrix), template + custom.
  const CORE_FORM = new Set(["employeeCode", "fullName", "workEmail", "department", "jobRole", "jobLevel", "manager", "consent"]);
  const extra = ctx.fields.filter((x) => x.req === "Required" && !CORE_FORM.has(x.key));
  const val = (k: string) => (f[k] as string) || "";
  const set = (k: string, v: string) => { setF({ ...f, [k]: v }); setMsg(null); };

  function add() {
    if (!val("fullName").trim()) { setMsg("Full name is required — a record cannot be added without it."); return; }
    if (!val("employeeCode").trim()) { setMsg("Employee ID is required — it is the record's unique key."); return; }
    if (rows.some((r) => String(r.employeeCode).trim() === val("employeeCode").trim())) { setMsg(`Employee ID ${val("employeeCode").trim()} is already in the list — remove it first to change it.`); return; }
    setRows([...rows, f]);
    setF(blank); setNewDept(false); setMsg(null);
  }
  const fieldInput = (x: ImportField) => {
    if (x.dataType === "picklist" && x.options?.length) return <select style={{ ...inp, cursor: "pointer" }} value={val(x.key)} onChange={(e) => set(x.key, e.target.value)}><option value="">{x.label} *</option>{x.options.map((o) => <option key={o}>{o}</option>)}</select>;
    return <input type={x.dataType === "date" ? "date" : x.dataType === "number" ? "number" : "text"} placeholder={`${x.label} *`} title={x.label} style={inp} value={val(x.key)} onChange={(e) => set(x.key, e.target.value)} />;
  };

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr 1.4fr", gap: 8, marginBottom: 8 }}>
        <input placeholder="Employee ID *" style={inp} value={val("employeeCode")} onChange={(e) => set("employeeCode", e.target.value)} />
        <input placeholder="Full name *" style={inp} value={val("fullName")} onChange={(e) => set("fullName", e.target.value)} />
        <input placeholder="Work email" style={inp} value={val("workEmail")} onChange={(e) => set("workEmail", e.target.value)} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 8 }}>
        {newDept || !depts.length ? (
          <div style={{ display: "flex", gap: 6 }}>
            <input placeholder="Department" style={inp} value={val("department")} onChange={(e) => set("department", e.target.value)} />
            {depts.length > 0 && <button className="expandbtn" onClick={() => { setNewDept(false); set("department", ""); }}>List</button>}
          </div>
        ) : (
          <select style={{ ...inp, cursor: "pointer" }} value={val("department")} onChange={(e) => { if (e.target.value === "__new") { setNewDept(true); set("department", ""); } else set("department", e.target.value); }}>
            <option value="">Department…</option>
            {depts.map((d) => <option key={d} value={d}>{d}</option>)}
            <option value="__new">+ New department…</option>
          </select>
        )}
        <input placeholder="Job role" style={inp} value={val("jobRole")} onChange={(e) => set("jobRole", e.target.value)} />
        <select style={{ ...inp, cursor: "pointer" }} value={val("jobLevel")} onChange={(e) => set("jobLevel", e.target.value)}>
          <option value="">Job level…</option>
          {ctx.bands.map((b) => <option key={b.code} value={b.code}>{bandLabel(b.code, b.name)}</option>)}
        </select>
      </div>
      {extra.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 8 }}>
          {extra.map((x) => <div key={x.key}>{fieldInput(x)}</div>)}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr auto", gap: 8, alignItems: "center" }}>
        <input placeholder="Reporting manager (ID or email)" style={inp} value={val("manager")} onChange={(e) => set("manager", e.target.value)} />
        <select style={{ ...inp, cursor: "pointer" }} value={val("consent")} onChange={(e) => set("consent", e.target.value)}><option value="yes">Consent: yes</option><option value="no">Consent: no</option></select>
        <button className="btn" onClick={add}>+ Add record</button>
      </div>
      {msg && <div className="login-error" style={{ marginTop: 10 }}>{msg}</div>}
      <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>* Employee ID and full name are the minimum. Other blanks are flagged in the dry-run, never defaulted.</div>
      {rows.length > 0 && (
        <div className="card pad0" style={{ border: "1px solid var(--line)", marginTop: 14 }}>
          <div style={{ padding: "10px 14px", fontSize: 12.5, fontWeight: 600 }}>{rows.length} record{rows.length === 1 ? "" : "s"} added — not written until Apply</div>
          <table><thead><tr><th>ID</th><th>Name</th><th>Dept</th><th>Role</th><th>Level</th><th></th></tr></thead>
            <tbody>{rows.map((r, i) => {
              const band = ctx.bands.find((b) => b.code === r.jobLevel);
              return (
                <tr key={i}><td style={{ fontWeight: 600 }}>{(r.employeeCode as string) || "—"}</td><td>{r.fullName as string}</td><td><span className="pill">{(r.department as string) || "—"}</span></td><td>{(r.jobRole as string) || "—"}</td><td>{band ? bandLabel(band.code, band.name) : "—"}</td><td><button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => setRows(rows.filter((_, k) => k !== i))}>Remove</button></td></tr>
              );
            })}</tbody></table>
        </div>
      )}
    </div>
  );
}

function DeltaCard({ delta, method, replaceMode, deactivate, setDeactivate, confirm, setConfirm, needsConfirm }: { delta: Delta; method: Method; replaceMode: boolean; deactivate: boolean; setDeactivate: (v: boolean) => void; confirm: boolean; setConfirm: (v: boolean) => void; needsConfirm: boolean }) {
  const [open, setOpen] = useState(replaceMode);
  const isHris = method === "HRIS sync";
  const mm = delta.idMismatch;
  const mass = isMassDeactivation(delta.missing, delta.activeExisting);
  const pct = delta.activeExisting ? Math.round((delta.missing / delta.activeExisting) * 100) : 0;
  const removes = method === "Excel" || (isHris && deactivate);
  const warn: React.CSSProperties = { border: "1px solid var(--g-hi)", background: "#fdf3f1", borderRadius: 8, padding: "10px 12px", fontSize: 12.5, marginBottom: 10 };
  const list = (xs: { code: string; name: string }[], total: number) => <>{xs.map((x) => x.code).join(", ")}{total > xs.length ? ` … +${total - xs.length} more` : ""}</>;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{method === "Excel" ? "This re-import replaces the employee master" : "Changes against the current employee master"}</h3><span className="chip">{isHris ? "delta sync" : method === "Manual" ? "corrections" : "re-import"}</span></div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 10 }}>
        <div className="kpi"><div className="lab">Adds</div><div className="val">{delta.created}</div></div>
        <div className="kpi"><div className="lab">Updates</div><div className="val">{delta.updated}</div></div>
        <div className="kpi"><div className="lab">Unchanged</div><div className="val">{delta.unchanged}</div></div>
        <div className="kpi"><div className="lab">{removes ? "Removals" : "Not in source"}</div><div className="val">{delta.missing}</div>{delta.missing > 0 && <div className="delta down">{removes ? "deactivated" : "kept as-is"}</div>}</div>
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
      {(delta.createdSample.length > 0 || delta.changes.length > 0 || delta.missingSample.length > 0) && <button className="expandbtn" onClick={() => setOpen(!open)}>{open ? "Hide Employee IDs" : "Show Employee IDs"}</button>}
      {open && (
        <div style={{ fontSize: 12.5, display: "grid", gap: 6, margin: "8px 0" }}>
          {delta.created > 0 && <div><b>Adds ({delta.created}):</b> {list(delta.createdSample, delta.created)}</div>}
          {delta.updated > 0 && <div><b>Updates ({delta.updated}):</b> {delta.changes.map((c) => `${c.code} (${c.fields.join(", ")})`).join("; ")}{delta.updated > delta.changes.length ? ` … +${delta.updated - delta.changes.length} more` : ""}</div>}
          {delta.missing > 0 && <div style={{ color: removes ? "var(--g-hi)" : undefined }}><b>{removes ? "Removals — deactivated" : "Not in source — kept"} ({delta.missing}):</b> {list(delta.missingSample, delta.missing)}</div>}
        </div>
      )}
      {needsConfirm && (
        <label style={{ ...warn, display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer", marginTop: 8 }}>
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            {method === "Excel"
              ? <><b>Replace the employee master.</b> {delta.created} add{delta.created === 1 ? "" : "s"}, {delta.updated} update{delta.updated === 1 ? "" : "s"} and {delta.missing} removal{delta.missing === 1 ? "" : "s"} (deactivated — ratings and history are kept). {mass ? `That is ${pct}% of active employees. ` : ""}</>
              : mass ? <><b>{pct}% of active employees</b> ({delta.missing} of {delta.activeExisting}) would be deactivated — more than the {Math.round(MASS_DEACTIVATION_SHARE * 100)}% safety limit. </> : <><b>Deactivation is blocked while IDs look mismatched.</b> </>}
            {method === "Excel" ? "Tick to confirm this replacement." : "This usually means a partial pull (filtered report, missing pagination) or changed Employee IDs, not real leavers. Tick only if you have checked the list and this is intended."}
          </span>
        </label>
      )}
    </div>
  );
}

function MeterCard({ meter, caption }: { meter: ContextMeter; caption?: string }) {
  const color = meter.band === "Ready" ? "var(--g-ok)" : meter.band === "Review" ? "var(--brass)" : "var(--g-hi)";
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Data Context Meter</h3><span className="chip" style={{ color, borderColor: color }}>{meter.band} · {meter.score}%</span></div>
      <div className="hbars">
        {([["Completeness", meter.completeness], ["Validity", meter.validity], ["Duplication", meter.duplication], ["Consent coverage", meter.consent]] as const).map(([l, v]) => (
          <div className="hbar-row" key={l}><span className="hbar-lab">{l}</span><div className="hbar-track"><i style={{ width: `${v}%`, background: v >= 85 ? "var(--g-ok)" : v >= 60 ? "var(--brass)" : "var(--g-hi)" }} /></div><span className="hbar-val">{v}%</span></div>
        ))}
      </div>
      <p style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8, marginBottom: 0 }}>{caption ? caption + " " : ""}Ready ≥ 85 · Review 60–84 · Not ready &lt; 60. Progress to the framework is gated on Ready or an acknowledged Review.</p>
    </div>
  );
}

// --------------------------------------------------------------------------- File uploader (JD / CF)
// Framework sources (JD, competency framework) use the framework module's intake: upload → parse →
// review → explicit, audited "Confirm & hand off" / "Apply to framework" (BRD v2.1 §6.2).
function SourceStep({ title, hint, onClose, children }: { title: string; hint: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <div className="ph"><div>
        <div style={{ fontSize: 12, color: "var(--brass)", fontWeight: 700, marginBottom: 4 }}><span style={{ cursor: "pointer" }} onClick={onClose}>‹ Data import</span></div>
        <h1 className="serif">{title}</h1>
        <p>{hint}</p>
      </div></div>
      {children}
      <div className="wizfoot"><button className="btn ghost" onClick={onClose}>‹ Back to sources</button></div>
    </>
  );
}
