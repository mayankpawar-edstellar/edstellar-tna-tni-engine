"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { cfDetectedLine, type JdTables, type CfTables, type JdStats, type CfStats } from "@/lib/framework/tables";

// Framework source intake (BRD v2.1 §6.2) — drop-in for the Data Import hub and the Framework
// Build tab. Upload → parse → review → an explicit, audited confirmation; nothing auto-applies.
//  - <SourceIntake source="jd">: JD workbook (JD Summary / Role-Skill / Role-Competency) or PDF /
//    DOCX parsed by AI into the same three tables. Shows JDs parsed, skill requirements and
//    distinct skills, then "Confirm & hand off". The AI path offers Accept / Modify / Manual.
//  - <SourceIntake source="competencyFramework">: Skills Taxonomy + Competency Dictionary.
//    Confirms "N domains · N skills · N competencies detected", marks each competency "valid" /
//    "missing definition" (a warning, flagged at build) and applies with "Apply to framework".
type Src = "jd" | "competencyFramework";
interface Batch<T, S> { status: string; fileName: string | null; tables: T | null; stats: S | null; mode: "structured" | "ai" | null; parsing: boolean }

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "4px 6px", border: "1px solid var(--line)", borderRadius: 5, width: "100%", outline: 0, background: "#fff" };

export function SourceIntake({ source, canEdit = true, onApplied }: { source: Src; canEdit?: boolean; onApplied?: () => void }) {
  const [batch, setBatch] = useState<Batch<JdTables | CfTables, JdStats | CfStats> | null>(null);
  const [busy, setBusy] = useState<null | "upload" | "parse" | "confirm">(null);
  const [err, setErr] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);
  const [editing, setEditing] = useState<JdTables | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const key = source === "jd" ? "jd" : "cf";

  async function load() {
    const r = await fetch("/api/import/upload").then((x) => x.json()).catch(() => null);
    if (r && r[key]) setBatch(r[key]);
    return r?.[key] as Batch<JdTables | CfTables, JdStats | CfStats> | undefined;
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusy("upload"); setErr(null); setEditing(null);
    try {
      const fd = new FormData();
      fd.append("source", source);
      fd.append("file", f);
      const res = await fetch("/api/import/upload", { method: "POST", body: fd });
      const d = await res.json();
      if (!res.ok) { setErr(d.error || "Upload failed"); setBusy(null); return; }
      if (d.jobId) {
        setBusy("parse");
        for (let i = 0; i < 200; i++) {
          await new Promise((r) => setTimeout(r, 1500));
          const jr = await fetch(`/api/jobs/${d.jobId}`).then((r) => r.json());
          if (jr.status === "done") break;
          if (jr.status === "error") { setErr(jr.error || "AI parsing failed"); break; }
        }
      }
      await load();
      setReplace(false);
    } catch { setErr("Network error"); }
    setBusy(null);
  }

  async function confirm(action: "confirm" | "manual", tables?: JdTables) {
    setBusy("confirm"); setErr(null);
    const res = await fetch("/api/import/upload/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, action, tables }) });
    const d = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setErr(d.error || `Couldn't confirm (HTTP ${res.status})`); return; }
    setEditing(null);
    await load();
    if (action === "confirm") onApplied?.();
  }

  const applied = batch?.status === "applied";
  const pending = batch?.status === "in_progress";
  const showDrop = !batch || batch.status === "not_started" || replace || (!batch.tables && !batch.parsing);
  const jdAccept = ".xlsx,.csv,.pdf,.docx,.txt", cfAccept = ".xlsx,.csv";

  return (
    <div>
      {batch?.fileName && !showDrop && (
        <div className="upl" style={{ borderColor: applied ? "var(--pine-200)" : undefined, background: applied ? "var(--pine-050)" : undefined, marginBottom: 12 }}>
          <Icon name="file" size={16} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{batch.fileName}</div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>{batch.parsing ? "AI parsing…" : applied ? (source === "jd" ? "Handed off to the framework" : "Applied to the framework") : "Parsed — review and confirm below"}{batch.mode === "ai" ? " · AI-parsed" : ""}</div>
          </div>
          {applied ? <span className="ok">✓ Applied</span> : <span className="chip brass">In progress</span>}
          {canEdit && <button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => setReplace(true)}>Replace</button>}
        </div>
      )}

      {showDrop && canEdit && (
        <div style={{ border: "2px dashed var(--line)", borderRadius: 11, padding: 22, textAlign: "center", background: "var(--paper)", marginBottom: 12 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{source === "jd" ? "Drop the JD workbook (or PDF / DOCX job descriptions), or browse" : "Drop the framework workbook, or browse"}</div>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>
            {source === "jd"
              ? "One workbook for all roles: JD Summary (Role ID, Job Title, Department, Level), Role-Skill (Role ID, Job Title, Skill, Required Level 1–4) and Role-Competency (Role ID, Job Title, Competency, Required Level 1–4). PDF / DOCX JDs are parsed by AI into the same three tables."
              : "Skills Taxonomy (Domain, Skill, Domain Definition) and Competency Dictionary (Competency, Definition, plus category and descriptors where supplied)."}
          </div>
          <input ref={ref} type="file" accept={source === "jd" ? jdAccept : cfAccept} style={{ display: "none" }} onChange={upload} />
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12 }}>
            <button className="btn ghost" disabled={!!busy} onClick={() => ref.current?.click()}>{busy === "upload" ? "Uploading…" : busy === "parse" ? "AI parsing…" : "Browse files"}</button>
            {replace && <button className="btn ghost" onClick={() => setReplace(false)}>Cancel</button>}
          </div>
        </div>
      )}
      {(busy === "parse" || batch?.parsing) && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700 }}>JD parsing with AI…</span><span>roles, skills and required levels are being extracted into the three JD tables</span></div>}

      {!showDrop && batch?.tables && source === "jd" && (
        <JdReview tables={editing ?? (batch.tables as JdTables)} stats={batch.stats as JdStats} ai={batch.mode === "ai"} editing={!!editing} applied={applied}
          onEdit={(t) => setEditing(t)} />
      )}
      {!showDrop && batch?.tables && source === "competencyFramework" && <CfReview tables={batch.tables as CfTables} stats={batch.stats as CfStats} />}

      {err && <div className="login-error" style={{ margin: "10px 0" }}>{err}</div>}

      {!showDrop && pending && batch?.tables && canEdit && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line-2)" }}>
          {source === "jd" && batch.mode === "ai" ? (
            editing ? (
              <>
                <button className="btn" disabled={!!busy} onClick={() => confirm("confirm", editing)}>{busy === "confirm" ? "Handing off…" : "Confirm & hand off"}</button>
                <button className="btn ghost" disabled={!!busy} onClick={() => setEditing(null)}>Discard edits</button>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>Modify — your edited tables replace the AI output.</span>
              </>
            ) : (
              <>
                <span style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>AI output:</span>
                <button className="btn" disabled={!!busy} onClick={() => confirm("confirm")}>{busy === "confirm" ? "Handing off…" : "Accept · Confirm & hand off"}</button>
                <button className="btn ghost" disabled={!!busy} onClick={() => setEditing(JSON.parse(JSON.stringify(batch.tables)))}>Modify</button>
                <button className="btn ghost" disabled={!!busy} onClick={() => confirm("manual")}>Manual — use the structured template</button>
              </>
            )
          ) : source === "jd" ? (
            <button className="btn" disabled={!!busy} onClick={() => confirm("confirm")}>{busy === "confirm" ? "Handing off…" : "Confirm & hand off"}</button>
          ) : (
            <button className="btn" disabled={!!busy} onClick={() => confirm("confirm")}>{busy === "confirm" ? "Applying…" : "Apply to framework"}</button>
          )}
        </div>
      )}
    </div>
  );
}

function Kpi({ lab, val, warn }: { lab: string; val: number | string; warn?: boolean }) {
  return <div className="kpi"><div className="lab">{lab}</div><div className="val" style={{ fontSize: 22, color: warn ? "var(--g-hi)" : undefined }}>{val}</div></div>;
}

const PAGE = 25;
function JdReview({ tables, stats, ai, editing, applied, onEdit }: { tables: JdTables; stats: JdStats; ai: boolean; editing: boolean; applied: boolean; onEdit: (t: JdTables) => void }) {
  const [tab, setTab] = useState<"summary" | "skills" | "comps">("skills");
  const [all, setAll] = useState(false);
  const set = <K extends keyof JdTables>(k: K, i: number, field: string, v: string) => {
    const t: JdTables = JSON.parse(JSON.stringify(tables));
    (t[k][i] as unknown as Record<string, unknown>)[field] = field === "requiredLevel" ? (v === "" ? null : Number(v)) : v;
    onEdit(t);
  };
  const cell = (k: keyof JdTables, i: number, field: string, v: string | number | null) =>
    editing ? <input style={inp} value={v ?? ""} onChange={(e) => set(k, i, field, e.target.value)} /> : <>{v ?? ""}</>;
  const lvl = (k: "roleSkills" | "roleComps", i: number, v: number | null, raw?: string) =>
    editing
      ? <select style={inp} value={v ?? ""} onChange={(e) => set(k, i, "requiredLevel", e.target.value)}><option value="">— missing —</option>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>L{l}</option>)}</select>
      : v != null ? <span className="lvlbadge">L{v}</span> : <span className="chip brass" title={raw ? `"${raw}"` : "blank"}>{raw ? "invalid" : "missing"} — flagged</span>;
  const rows = tab === "summary" ? tables.summary : tab === "skills" ? tables.roleSkills : tables.roleComps;
  const shown = all || editing ? rows : rows.slice(0, PAGE);
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 12 }}>
        <Kpi lab="JDs parsed" val={stats.jdsParsed} />
        <Kpi lab="Skill requirements" val={stats.skillRequirements} />
        <Kpi lab="Distinct skills" val={stats.distinctSkills} />
      </div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>
        {stats.competencyRequirements} competency requirements across {stats.distinctCompetencies} competencies
        {stats.levelIssues ? <> · <b style={{ color: "var(--g-hi)" }}>{stats.levelIssues} missing / invalid required level{stats.levelIssues === 1 ? "" : "s"}</b> — flagged for resolution at build, never defaulted</> : null}
        {ai && !applied && <> · <span className="chip brass">AI-parsed · review before hand-off</span></>}
      </div>
      <div className="tabs" style={{ marginBottom: 8 }}>
        <button className={tab === "summary" ? "on" : ""} onClick={() => setTab("summary")}>JD Summary ({tables.summary.length})</button>
        <button className={tab === "skills" ? "on" : ""} onClick={() => setTab("skills")}>Role-Skill ({tables.roleSkills.length})</button>
        <button className={tab === "comps" ? "on" : ""} onClick={() => setTab("comps")}>Role-Competency ({tables.roleComps.length})</button>
      </div>
      <div className="card pad0" style={{ border: "1px solid var(--line)", maxHeight: 360, overflow: "auto" }}>
        <table>
          <thead><tr><th>Role ID</th><th>Job Title</th>{tab === "summary" ? <><th>Department</th><th>Level</th></> : <><th>{tab === "skills" ? "Skill" : "Competency"}</th><th>Required Level</th></>}</tr></thead>
          <tbody>
            {shown.map((r, i) => tab === "summary" ? (
              <tr key={i}><td>{cell("summary", i, "roleId", (r as JdTables["summary"][number]).roleId)}</td><td>{cell("summary", i, "title", r.title)}</td><td>{cell("summary", i, "department", (r as JdTables["summary"][number]).department)}</td><td>{cell("summary", i, "level", (r as JdTables["summary"][number]).level)}</td></tr>
            ) : tab === "skills" ? (
              <tr key={i}><td>{cell("roleSkills", i, "roleId", r.roleId)}</td><td>{cell("roleSkills", i, "title", r.title)}</td><td>{cell("roleSkills", i, "skill", (r as JdTables["roleSkills"][number]).skill)}</td><td>{lvl("roleSkills", i, (r as JdTables["roleSkills"][number]).requiredLevel, (r as JdTables["roleSkills"][number]).raw)}</td></tr>
            ) : (
              <tr key={i}><td>{cell("roleComps", i, "roleId", r.roleId)}</td><td>{cell("roleComps", i, "title", r.title)}</td><td>{cell("roleComps", i, "competency", (r as JdTables["roleComps"][number]).competency)}</td><td>{lvl("roleComps", i, (r as JdTables["roleComps"][number]).requiredLevel, (r as JdTables["roleComps"][number]).raw)}</td></tr>
            ))}
            {!rows.length && <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 14 }}>No rows.</td></tr>}
          </tbody>
        </table>
      </div>
      {!editing && rows.length > PAGE && <button className="expandbtn" style={{ marginTop: 6 }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length} rows`}</button>}
    </>
  );
}

function CfReview({ tables, stats }: { tables: CfTables; stats: CfStats }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {cfDetectedLine(stats)}</span></div>
      {stats.missingDefinitions > 0 && (
        <div className="anchornote" style={{ marginBottom: 12 }}><div><b>{stats.missingDefinitions} competenc{stats.missingDefinitions === 1 ? "y has" : "ies have"} a missing definition.</b> This is a warning, not a blocker — a placeholder is stored and the item goes to the flag-resolution queue when the framework is built.</div></div>
      )}
      <div className="card pad0" style={{ border: "1px solid var(--line)", marginBottom: 8 }}>
        <table>
          <thead><tr><th>Competency</th><th>Definition</th><th>Category</th><th>Validation</th></tr></thead>
          <tbody>{tables.dictionary.map((c, i) => (
            <tr key={i}>
              <td style={{ fontWeight: 600 }}>{c.competency}</td>
              <td style={{ fontSize: 12, color: "var(--muted)", maxWidth: 380 }}>{c.definition || "—"}</td>
              <td style={{ fontSize: 12 }}>{c.category || "—"}</td>
              <td>{c.status === "valid" ? <span className="ok">valid</span> : <span className="chip brass">missing definition</span>}</td>
            </tr>
          ))}{!tables.dictionary.length && <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 14 }}>No Competency Dictionary sheet found — competencies will come from the JD Role-Competency sheet.</td></tr>}</tbody>
        </table>
      </div>
      <button className="expandbtn" onClick={() => setOpen(!open)}>{open ? "Hide taxonomy" : `Show the skills taxonomy (${stats.domains} domains)`}</button>
      {open && (
        <div className="card pad0" style={{ border: "1px solid var(--line)", maxHeight: 320, overflow: "auto", marginTop: 6 }}>
          <table><thead><tr><th>Domain</th><th>Skill</th><th>Domain Definition</th></tr></thead>
            <tbody>{tables.taxonomy.map((t, i) => <tr key={i}><td>{t.domain}</td><td style={{ fontWeight: 600 }}>{t.skill}</td><td style={{ fontSize: 12, color: "var(--muted)" }}>{t.domainDefinition}</td></tr>)}</tbody></table>
        </div>
      )}
      <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Role linkage and required levels come from the JD Role-Competency sheet.</div>
    </>
  );
}
