"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { LEVEL_NAME, CRITICALITY, PROFICIENCY_SCALE, type Criticality } from "@/lib/constants";
import { FLAG_KIND_LABEL, UNCATEGORISED } from "@/lib/framework/tables";
import { ReferenceKey } from "@/components/framework/ReferenceKey";
import { SourceIntake } from "@/components/framework/SourceIntake";
import { LibraryPanel, OfferToLibrary } from "@/components/framework/LibraryPanel";
import { useT, useIntlTag } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

// Framework (BRD v2.1 §6.2–6.3): Skills · Competencies · Views (role / department / job level) ·
// Governance · Build — the reference key (L1–L4, C1–C4) sits on every tab. Draft actions: Save
// draft, Approve & lock (HR Head). Locked: Unlock & new version (HR Head, reason required) and
// authoring buttons read "Unlock to add".
type Prov = { source: string | null; sourceJds: string[]; canonicalisedFrom: string[]; confirmedBy: string | null; amendment: string | null };
export interface FwData {
  hasFramework: boolean;
  locked: boolean;
  version: string | null;
  versionLabel: string;
  everLocked: boolean;
  surveyExists: boolean;
  aiConfigured: boolean; // the JD-parsing AI step is usable (not Manual, mode endpoint configured)
  aiMode: string;
  aiControl: "Accept" | "Modify" | "Manual";
  canBuild: boolean;
  canAuthor: boolean;
  canResolve: boolean;
  canLock: boolean;
  canPropose: boolean;
  libraryEnabled: boolean; // the Edstellar library has published items
  sources: {
    setupComplete: boolean;
    employee: { applied: boolean; count: number; meter: { band: string; score: number } | null };
    jd: { status: string; fileName: string | null; stats: { jdsParsed: number; skillRequirements: number; distinctSkills: number; levelIssues: number } | null; mode: string | null };
    cf: { status: string; fileName: string | null; stats: { domains: number; skills: number; competencies: number; missingDefinitions: number } | null; mode: string | null };
  };
  versions: { id: string; version: string; status: string; current: boolean; lockedByName: string | null; lockedByRole: string | null; date: string | null; note: string | null; unlockReason: string | null }[];
  domains: { id: string; name: string; knowledgeArea: string; criticality: string; count: number }[];
  skills: { id: string; name: string; domainId: string | null; domainName: string; knowledgeArea: string | null; criticality: string; ownCriticality: string | null; critDefaulted: boolean; typicalRequired: number | null; people: number; manuallyAdded: boolean; proposedByAi: boolean; confirmed: boolean; roles: { role: string; level: number }[]; addedInVersion: string | null; provenance: Prov; fromLibrary: boolean }[];
  employees: { name: string; role: string; dept: string; level: string }[];
  unfiled: { id: string; name: string; typicalRequired: number | null; jds: number }[];
  competencies: { id: string; name: string; definition: string | null; definitionMissing: boolean; category: string | null; criticality: string; requiredLevel: number; manuallyAdded: boolean; addedInVersion: string | null; statements: { text: string; placeholder: boolean }[]; roles: { role: string; level: number }[]; library: { version: number; latest: number | null } | null }[];
  roles: { id: string; title: string; roleCode: string | null; department: string | null; jobLevel: string | null; levelLabel: string | null; type: string | null; skills: { id: string; level: number }[]; comps: { id: string; level: number }[] }[];
  bands: { code: string; label: string }[];
  flags: { id: string; item: string; issue: string; kind: string; options: string[]; source: string | null; suggestedAction: string | null; payload: { targetSkillId?: string; target?: string } }[];
  resolved: { id: string; item: string; kind: string; resolution: string | null; resolvedByName: string | null; resolvedAt: string | null }[];
  kpis: { jds: number; proposed: number; confirmed: number; flagged: number; open: number };
  changes: { retired: { kind: string; name: string; domain: string; reason: string | null; by: string | null; date: string | null }[]; added: { kind: string; name: string; domain: string; version: string | null }[] };
  amendments: { id: string; itemName: string; itemType: string; fromLibrary: boolean; source: string | null; status: string; domainName: string | null; requiredLevel: number; criticality: string; versionCreated: string | null; proposedByName: string | null; decidedByName: string | null; decidedAt: string | null; note: string | null; createdAt: string }[];
}

const SAMPLE_JD = `Role: Shift Supervisor (Operations, Level L4)
Purpose: Run a production shift safely and to plan.
Required skills: Hazard & Risk Assessment (expert), Emergency Response (expert), Permit to Work (practitioner), Root Cause Analysis (practitioner), Statistical Process Control (practitioner), Coaching & Feedback (practitioner).
Competencies: Decision Making, Communication, Accountability.

Role: Process Engineer (Engineering, Level L3)
Purpose: Improve process reliability and safety.
Required skills: Process Hazard Analysis (expert), Predictive Maintenance (expert), Reliability Engineering (practitioner), Data Analytics (practitioner), Hazard & Risk Assessment (expert).
Competencies: Decision Making, Collaboration, Strategic Thinking.`;

const critStyle = (c: string): React.CSSProperties => (c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {});
const Crit = ({ c, title }: { c: string; title?: string }) => <span className="crit" style={critStyle(c)} title={title}>{c}</span>;
const Lvl = ({ l }: { l: number | null }) => {
  const t = useT();
  return l ? <span className="lvlbadge">{t(LEVEL_NAME[l])} (L{l})</span> : <span className="chip brass">{t("level missing")}</span>;
};
const C1_ROW: React.CSSProperties = { background: "#fdf3f0" };
const selSm: React.CSSProperties = { fontFamily: "inherit", fontSize: 11.5, padding: "5px 7px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };
const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, width: "100%", outline: 0, background: "#fff" };
const lab: React.CSSProperties = { fontSize: 10.5, color: "var(--muted)", fontWeight: 600, marginBottom: 3 };
const LEVELS = [1, 2, 3, 4];

async function post(url: string, body: unknown): Promise<{ ok?: boolean; error?: string; [k: string]: unknown }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  return res.ok ? d : { ...d, error: d.error || `Request failed (HTTP ${res.status})` };
}
const authoring = (action: string, payload: Record<string, unknown>) => post("/api/framework/authoring", { action, payload });

/** "From library" button + drawer: Draft → add (Programme Admin); locked → propose amendments. */
function LibraryButton({ data, kind, onChange, style }: { data: FwData; kind: "competency" | "skill"; onChange: () => void; style?: React.CSSProperties }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!data.libraryEnabled || !(data.locked ? data.canPropose : data.canAuthor)) return null;
  return (
    <>
      <button className="btn ghost" style={{ padding: "6px 12px", ...style }} onClick={() => setOpen(true)}><Icon name="layers" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{data.locked ? t("Propose from library") : t("Add from library")}</button>
      {open && <LibraryPanel mode="add" initialKind={kind} locked={data.locked} onClose={() => setOpen(false)} onChange={onChange} />}
    </>
  );
}
const LibTag = () => {
  const t = useT();
  return <span className="customtag" title={t("Copied from the Edstellar library")} style={{ background: "var(--pine-050)", color: "var(--pine)" }}>{t("library")}</span>;
};

export function FrameworkClient({ data }: { data: FwData }) {
  const t = useT();
  const router = useRouter();
  const [tab, setTab] = useState(data.hasFramework ? "skills" : "build");
  const refresh = () => router.refresh();
  const flagsN = data.flags.length;

  return (
    <>
      <div className="ph">
        <div>
          <h1 className="serif">{t("Framework")}</h1>
          <p>{t("Built from the job descriptions and the competency framework, then confirmed, locked and versioned as the reference spine.")}</p>
        </div>
        <HeaderActions data={data} onChange={refresh} />
      </div>

      <div className="tabs">
        {data.hasFramework && <>
          <button className={tab === "skills" ? "on" : ""} onClick={() => setTab("skills")}>{t("Skills ({n})", { n: data.skills.length })}</button>
          <button className={tab === "comps" ? "on" : ""} onClick={() => setTab("comps")}>{t("Competencies ({n})", { n: data.competencies.length })}</button>
          <button className={tab === "views" ? "on" : ""} onClick={() => setTab("views")}>{t("Views")}</button>
          <button className={tab === "gov" ? "on" : ""} onClick={() => setTab("gov")}>{flagsN ? (flagsN > 1 ? t("Governance · {n} flags", { n: flagsN }) : t("Governance · 1 flag")) : t("Governance")}</button>
        </>}
        <button className={tab === "build" ? "on" : ""} onClick={() => setTab("build")}>{t("Build")}</button>
      </div>

      <ReferenceKey />

      {tab === "build" && <BuildPanel data={data} onDone={() => { refresh(); setTab("skills"); }} onChange={refresh} />}
      {tab === "skills" && <SkillsTab data={data} onChange={refresh} />}
      {tab === "comps" && <CompsTab data={data} onChange={refresh} />}
      {tab === "views" && <ViewsTab data={data} />}
      {tab === "gov" && <GovTab data={data} onChange={refresh} />}
    </>
  );
}

// --------------------------------------------------------------------------- header: version + actions
function HeaderActions({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string } | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [reason, setReason] = useState("");
  const open = data.flags.length;
  const placeholders = data.competencies.filter((c) => c.statements.some((s) => s.placeholder)).length;
  const lockBlock = open ? t("Resolve the {n} flagged items before locking.", { n: open }) : placeholders ? (placeholders === 1 ? t("Complete the placeholder behavioural statements for 1 competency before locking.") : t("Complete the placeholder behavioural statements for {n} competencies before locking.", { n: placeholders })) : null;

  async function act(action: "save" | "lock" | "unlock") {
    setBusy(true); setMsg(null);
    const r = await post("/api/framework/lock", { action, reason: action === "unlock" ? reason : undefined });
    setBusy(false);
    if (r.error) { setMsg({ err: r.error }); return; }
    if (action === "unlock") { setUnlocking(false); setReason(""); }
    setMsg({ ok: action === "save" ? t("Draft {version} saved", { version: data.version }) : action === "lock" ? t("Framework {version} approved and locked", { version: data.version }) : t("New draft {version} opened", { version: String(r.version) }) });
    onChange();
    if (action === "lock") router.push("/survey");
  }

  if (!data.version) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
        <span className={`chip ${data.locked ? "" : "brass"}`}>{data.locked ? t("Framework {version} · Locked", { version: data.versionLabel }) : t("Framework {version} · Draft", { version: data.versionLabel })}</span>
        {!data.locked && data.canAuthor && <button className="btn ghost" disabled={busy} onClick={() => act("save")}>{t("Save draft")}</button>}
        {!data.locked && data.canLock && (
          <button className="btn" disabled={busy || !!lockBlock} title={lockBlock ?? ""} style={lockBlock ? { opacity: 0.55, cursor: "not-allowed" } : undefined} onClick={() => act("lock")}>{t("Approve & lock")}</button>
        )}
        {data.locked && data.canLock && <button className="btn ghost" disabled={busy} onClick={() => setUnlocking(!unlocking)}>{t("Unlock & new version")}</button>}
      </div>
      {!data.locked && lockBlock && <div style={{ fontSize: 11.5, color: "var(--g-hi)" }}>{lockBlock}</div>}
      {!data.locked && !data.canLock && <div style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{t("Approve & lock is the HR Head's decision (BRD §11.5).")}</div>}
      {unlocking && (
        <div className="card" style={{ width: 380, margin: 0, padding: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>{t("Unlock {version} and open a new draft version", { version: data.version })}</div>
          <textarea style={{ ...inp, minHeight: 64, resize: "vertical" }} placeholder={t("Reason (required — stored and logged)")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div style={{ display: "flex", gap: 8, marginTop: 8, justifyContent: "flex-end" }}>
            <button className="btn ghost" onClick={() => setUnlocking(false)}>{t("Cancel")}</button>
            <button className="btn" disabled={busy || !reason.trim()} onClick={() => act("unlock")}>{busy ? t("Unlocking…") : t("Unlock & new version")}</button>
          </div>
        </div>
      )}
      {msg?.err && <div className="login-error" style={{ margin: 0, maxWidth: 420 }}>{msg.err}</div>}
      {msg?.ok && <div style={{ fontSize: 12, color: "var(--g-ok)", fontWeight: 600 }}>✓ {msg.ok}</div>}
    </div>
  );
}

// --------------------------------------------------------------------------- Build
async function pollJob(jobId: string, onProgress: (p: number) => void): Promise<Record<string, number>> {
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const jr = await fetch(`/api/jobs/${jobId}`).then((r) => r.json());
    onProgress(jr.progress || 0);
    if (jr.status === "done") return jr.result || {};
    if (jr.status === "error") throw new Error(jr.error || tx("Build failed"));
  }
  throw new Error(tx("Build timed out."));
}

function BuildPanel({ data, onDone, onChange }: { data: FwData; onDone: () => void; onChange: () => void }) {
  const t = useT();
  const s = data.sources;
  const [jd, setJd] = useState(SAMPLE_JD);
  const [busy, setBusy] = useState<null | "files" | "ai">(null);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  const [show, setShow] = useState<null | "jd" | "cf">(null);
  const [pack, setPack] = useState(false);
  const tag = useIntlTag();
  const manual = data.aiControl === "Manual";
  const band = s.employee.meter?.band;
  const allApplied = s.employee.applied && s.jd.status === "applied" && s.cf.status === "applied";
  const meterOk = band !== "Not ready" && (band !== "Review" || ack);
  const rebuildBlocked = data.everLocked ? t("The framework has been locked this cycle — it can't be rebuilt. Use Unlock & new version to change it.") : data.surveyExists ? t("A survey has been built from this framework — it can't be rebuilt this cycle.") : null;

  async function build(kind: "files" | "ai") {
    if (!data.canBuild) { setErr(t("Only the Programme Admin can trigger the framework build.")); return; }
    setBusy(kind); setErr(null); setResult(null); setProgress(5);
    try {
      const body = kind === "files" ? { useUploaded: true, acknowledgedReview: ack, confirmRebuild: data.hasFramework && confirmRebuild } : { jdText: jd };
      const r = await post("/api/framework/build", body);
      if (r.error) throw new Error(r.error);
      const st = await pollJob(String(r.jobId), setProgress);
      setResult(`${kind === "files" ? (data.hasFramework ? t("Rebuilt v1 (draft)") : t("Built v1 (draft)")) : t("Merged")}: ${t("{n} skills", { n: st.skills })}${st.uncategorised ? ` ${t("({n} to file)", { n: st.uncategorised })}` : ""}, ${t("{n} roles", { n: st.roles })}, ${t("{n} competencies", { n: st.competencies })}${st.flags ? `, ${t("{n} flags", { n: st.flags })}` : ""}.`);
      setBusy(null); setConfirmRebuild(false); setTimeout(onDone, 900);
    } catch (e) { setErr(e instanceof Error ? t(e.message) : t("Build failed")); setBusy(null); }
  }

  const srcRow = (label: string, ok: boolean, detail: string, key?: "jd" | "cf") => (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--line-2)" }}>
      <span style={{ width: 18, color: ok ? "var(--g-ok)" : "var(--muted-2)", fontWeight: 700 }}>{ok ? "✓" : "○"}</span>
      <span style={{ fontWeight: 600, fontSize: 13, minWidth: 170 }}>{label}</span>
      <span style={{ fontSize: 12, color: "var(--muted)", flex: 1 }}>{detail}</span>
      {key && <button className="expandbtn" onClick={() => setShow(show === key ? null : key)}>{show === key ? t("Hide") : ok ? t("Review / replace") : t("Open")}</button>}
    </div>
  );
  // Sentences with a bold phrase spliced in, so word order can change per language.
  const meterNote = t("The Data Context Meter is at {status}. I have reviewed the remaining data issues and want to continue.").split("{status}");
  const rebuildNote = t("{bold} (filed skills, added items, flag resolutions) and recreates v1 (draft).").split("{bold}");
  const ta: React.CSSProperties = { width: "100%", minHeight: 150, fontFamily: "inherit", fontSize: 12.5, padding: 12, border: "1px solid var(--line)", borderRadius: 9, background: "#fff", outline: 0, resize: "vertical", lineHeight: 1.5 };

  return (
    <>
      <div className="card" style={{ marginBottom: 16, borderLeft: "3px solid var(--pine)" }}>
        <div className="cardhead"><h3>{t("Build from imports")}</h3><span className="chip">{t("runs once per cycle · rules-based")}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 10px" }}>
          {t("The framework is built from all three applied sources. The org-level required level of each skill or competency is the highest any role requires; role department and level come from the JD Summary; skills not in your taxonomy are filed under “{domain}” for you to place. Initial criticality follows required level (4 = C1, 3 = C2, 2 = C3, 1 = C4); missing levels and definitions are flagged, never defaulted.", { domain: UNCATEGORISED })}
        </p>
        {srcRow(t("Employee master"), s.employee.applied, s.employee.applied ? `${t("{n} employees", { n: s.employee.count.toLocaleString(tag) })}${s.employee.meter ? ` · ${t("Data Context Meter {band} ({score}%)", { band: t(s.employee.meter.band), score: s.employee.meter.score })}` : ""}` : t("Not applied — import it in Data Import"))}
        {srcRow(t("Job descriptions"), s.jd.status === "applied", s.jd.stats ? `${s.jd.fileName} · ${t("{n} JDs parsed", { n: s.jd.stats.jdsParsed })} · ${t("{n} skill requirements", { n: s.jd.stats.skillRequirements })} · ${t("{n} distinct skills", { n: s.jd.stats.distinctSkills })}${s.jd.status !== "applied" ? ` · ${t("awaiting Confirm & hand off")}` : ""}` : t("Not uploaded"), "jd")}
        {show === "jd" && <div style={{ padding: "10px 0" }}><SourceIntake source="jd" canEdit={data.canBuild} onApplied={onChange} /></div>}
        {srcRow(t("Competency framework"), s.cf.status === "applied", s.cf.stats ? `${s.cf.fileName} · ${t("{n} domains", { n: s.cf.stats.domains })} · ${t("{n} skills", { n: s.cf.stats.skills })} · ${t("{n} competencies detected", { n: s.cf.stats.competencies })}${s.cf.status !== "applied" ? ` · ${t("awaiting Apply to framework")}` : ""}` : t("Not uploaded"), "cf")}
        {show === "cf" && <div style={{ padding: "10px 0" }}><SourceIntake source="competencyFramework" canEdit={data.canBuild} onApplied={onChange} /></div>}
        {data.libraryEnabled && data.canBuild && !rebuildBlocked && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0 8px 28px", borderBottom: "1px solid var(--line-2)", fontSize: 12 }}>
            <span style={{ color: "var(--muted)", flex: 1 }}>{s.cf.status === "applied" ? t("Add Edstellar library competencies and skills to this source.") : t("No competency framework workbook? Build the source from the Edstellar library instead.")}</span>
            <button className="expandbtn" onClick={() => setPack(true)}>{s.cf.status === "applied" ? t("Add from library") : t("Use Edstellar library")}</button>
          </div>
        )}
        {pack && <LibraryPanel mode="pack" locked={false} onClose={() => setPack(false)} onChange={onChange} />}

        {band === "Review" && (
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, marginTop: 12, cursor: "pointer" }}>
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} style={{ marginTop: 2 }} />
            <span>{meterNote[0]}<b>{t("Review ({score}%)", { score: s.employee.meter!.score })}</b>{meterNote[1]}</span>
          </label>
        )}
        {band === "Not ready" && <div className="login-error" style={{ marginTop: 12 }}>{t("The Data Context Meter is Not ready ({score}%). Fix the employee data in Data Import before building.", { score: s.employee.meter!.score })}</div>}

        {data.hasFramework && !rebuildBlocked && (
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, marginTop: 12, cursor: "pointer", color: "var(--g-hi)" }}>
            <input type="checkbox" checked={confirmRebuild} onChange={(e) => setConfirmRebuild(e.target.checked)} style={{ marginTop: 2 }} />
            <span>{t("The framework has already been built this cycle.")} {rebuildNote[0]}<b>{t("Rebuilding discards every Draft edit")}</b>{rebuildNote[1]}</span>
          </label>
        )}
        {busy === "files" && <div className="complete" style={{ margin: "12px 0" }}><span style={{ fontWeight: 700 }}>{t("Building…")}</span><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
        <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <button className="btn" disabled={!!busy || !data.canBuild || !allApplied || !meterOk || (data.hasFramework && (!confirmRebuild || !!rebuildBlocked))} onClick={() => build("files")}>
            {busy === "files" ? t("Building…") : data.hasFramework ? t("Rebuild framework") : t("Build framework")}
          </button>
          {!allApplied && <span style={{ fontSize: 12, color: "var(--muted)" }}>{t("All three sources must be applied first.")}</span>}
          {rebuildBlocked && data.hasFramework && <span style={{ fontSize: 12, color: "var(--muted)" }}>{rebuildBlocked}</span>}
          {!data.canBuild && <span style={{ fontSize: 12, color: "var(--muted)" }}>{t("Only the Programme Admin can trigger the build.")}</span>}
        </div>
      </div>

      {data.hasFramework && !data.locked && (
        <div className="card">
          <div className="cardhead"><h3>{t("Merge more job descriptions with AI")}</h3><span className={`chip ${data.aiConfigured ? "brass" : ""}`}><Icon name="cpu" size={13} style={{ verticalAlign: -2, marginRight: 4 }} />{data.aiConfigured ? `${t("AI")} · ${t(data.aiMode)} · ${t(data.aiControl)}` : manual ? t("JD parsing · Manual") : t("AI unavailable · {mode}", { mode: t(data.aiMode) })}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 14px" }}>
            {t("Paste free-text job descriptions to add roles and skills to the Draft framework. Nothing existing is overwritten; new skills land in “{domain}” and anything the AI can't confidently map goes to the flag-resolution queue.", { domain: UNCATEGORISED })}
          </p>
          {manual ? (
            <div className="anchornote" style={{ marginBottom: 0 }}><div><b>{data.aiMode === "No-AI" ? t("JD parsing is Manual (No-AI mode).") : t("JD parsing is Manual.")}</b> {t("The AI isn't called for this step. Use the structured JD workbook, or add skills and competencies by hand.")}</div></div>
          ) : (
            <>
              <textarea style={ta} value={jd} onChange={(e) => setJd(e.target.value)} />
              {busy === "ai" && <div className="complete" style={{ margin: "12px 0" }}><span style={{ fontWeight: 700 }}>{t("Parsing with AI…")}</span><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
              <button className="btn ghost" style={{ marginTop: 10 }} disabled={!!busy || !data.canBuild || !data.aiConfigured} onClick={() => build("ai")}>{busy === "ai" ? t("Parsing…") : t("Parse & merge with AI")}</button>
              {!data.aiConfigured && <span style={{ marginLeft: 12, fontSize: 12, color: "var(--g-hi)" }}>{t("No model endpoint for {mode} — see AI & Deployment.", { mode: t(data.aiMode) })}</span>}
            </>
          )}
        </div>
      )}
      {result && <div className="complete" style={{ marginTop: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {result}</span></div>}
      {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
    </>
  );
}

// --------------------------------------------------------------------------- Skills
function SkillsTab({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const [dom, setDom] = useState(data.domains.find((d) => d.name !== UNCATEGORISED)?.id ?? data.domains[0]?.id ?? "");
  const [adding, setAdding] = useState(false);
  const [manage, setManage] = useState(false);
  const [drill, setDrill] = useState<string | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const locked = data.locked;
  const editable = !locked && data.canAuthor;

  const domSkills = data.skills.filter((s) => s.domainId === dom);
  const current = data.domains.find((d) => d.id === dom);
  const fileTargets = data.domains.filter((d) => d.name !== UNCATEGORISED);

  return (
    <>
      {data.unfiled.length > 0 && editable && (
        <div className="card" style={{ marginBottom: 16, borderLeft: "3px solid var(--brass)" }}>
          <div className="cardhead"><h3>{t("Skills awaiting a domain")}</h3><span className="chip brass">{t("{n} to file", { n: data.unfiled.length })}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("Parsed from JDs but not in your taxonomy. A JD names the skill; the domain is your taxonomy, so you place it. Filing keeps the parsed level and JD provenance.")}</p>
          {fileErr && <div className="login-error" style={{ marginBottom: 8 }}>{fileErr}</div>}
          {data.unfiled.map((s) => (
            <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: "1px solid var(--line-2)" }}>
              <span style={{ fontWeight: 600, fontSize: 13 }}>{s.name}</span>
              <Lvl l={s.typicalRequired} />
              <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{s.jds === 1 ? t("1 JD") : t("{n} JDs", { n: s.jds })}</span>
              <select style={{ ...selSm, marginLeft: "auto", fontSize: 12, padding: "6px 9px" }} defaultValue=""
                onChange={async (e) => { if (e.target.value) { const r = await authoring("fileSkill", { skillId: s.id, domainId: e.target.value }); if (r.error) setFileErr(r.error); else onChange(); } }}>
                <option value="">{t("File into domain…")}</option>
                {fileTargets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      {manage && editable && <ManageDomains data={data} onChange={onChange} />}

      <div className="grid" data-cols style={{ gridTemplateColumns: "260px 1fr" }}>
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <h3 style={{ margin: 0 }}>{t("Domains")}</h3>
            {locked ? <span className="chip">{t("Unlock to add")}</span> : editable && <button className="expandbtn" onClick={() => setManage(!manage)}>{manage ? t("Done") : t("Manage domains")}</button>}
          </div>
          <p style={{ color: "var(--muted)", fontSize: 12, margin: "0 0 12px" }}>{t("Domain → knowledge area → skill.")}</p>
          <div className="domlist">
            {data.domains.map((d) => (
              <div key={d.id} className={`domitem ${d.id === dom ? "on" : ""}`} onClick={() => setDom(d.id)}>
                <div><div>{d.name}</div><div style={{ fontSize: 10.5, color: "var(--muted-2)", fontWeight: 500 }}>{d.knowledgeArea}</div></div>
                <span className="c">{d.count}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card pad0">
          <div style={{ padding: "16px 20px 0", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h3>{current?.name ?? "—"}</h3>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>
                {t("Knowledge area:")} <b>{current?.knowledgeArea ?? "—"}</b> · {t("default criticality")} <Crit c={current?.criticality ?? "C2"} /> · {t("click a skill for its detail.")}
              </p>
            </div>
            <span style={{ display: "flex", gap: 8, margin: "14px 0 0" }}>
              <LibraryButton data={data} kind="skill" onChange={onChange} />
              {locked ? <span className="chip" style={{ alignSelf: "center" }}>{t("Unlock to add")}</span> : editable && <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setAdding(!adding)}>{adding ? t("Cancel") : t("+ Add skill")}</button>}
            </span>
          </div>
          {adding && editable && <AddSkill domains={fileTargets.length ? fileTargets : data.domains} defaultDomain={current?.name === UNCATEGORISED ? fileTargets[0]?.id ?? dom : dom} onDone={() => { setAdding(false); onChange(); }} />}
          <table>
            <thead><tr><th>{t("Skill")}</th><th>{t("Typical required")}</th><th>{t("Criticality")}</th><th>{t("Roles")}</th><th>{t("People")}</th></tr></thead>
            <tbody>
              {domSkills.length === 0 ? <tr><td colSpan={5} style={{ color: "var(--muted)", padding: 18 }}>{t("No skills in this domain.")}</td></tr> :
                domSkills.map((s) => (
                  <tr key={s.id} className="clickrow" onClick={() => setDrill(s.id)}>
                    <td style={{ fontWeight: 600 }}>{s.name}{s.fromLibrary ? <LibTag /> : s.manuallyAdded && <span className="customtag">{t("manual")}</span>}</td>
                    <td><Lvl l={s.typicalRequired} /></td>
                    <td><Crit c={s.criticality} title={s.ownCriticality ? "" : t("inherited from the domain default")} />{!s.ownCriticality && <span style={{ fontSize: 10.5, color: "var(--muted-2)", marginLeft: 4 }}>{t("inherited")}</span>}</td>
                    <td>{s.roles.length}</td>
                    <td>{s.people}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {drill && data.skills.find((x) => x.id === drill) && <SkillDrill skill={data.skills.find((x) => x.id === drill)!} data={data} onClose={() => setDrill(null)} onChange={onChange} />}
    </>
  );
}

function AddSkill({ domains, defaultDomain, onDone }: { domains: FwData["domains"]; defaultDomain: string; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState(defaultDomain);
  const [level, setLevel] = useState(3); // BRD default L3 (Practitioner)
  const [crit, setCrit] = useState<Criticality>("C2"); // BRD default C2
  const [err, setErr] = useState<string | null>(null);
  async function add() {
    setErr(null);
    const r = await authoring("addSkill", { name, domainId, requiredLevel: level, criticality: crit });
    if (r.error) { setErr(r.error); return; }
    onDone();
  }
  return (
    <div style={{ margin: "0 20px 14px", padding: "14px 16px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--pine)", marginBottom: 10 }}>{t("New skill — added to the framework, tagged as manually added")}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr 1fr 1fr auto", gap: 8, alignItems: "end" }}>
        <div><div style={lab}>{t("Skill name")}</div><input style={inp} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. Incident Investigation")} /></div>
        <div><div style={lab}>{t("Domain")}</div><select style={{ ...inp, cursor: "pointer" }} value={domainId} onChange={(e) => setDomainId(e.target.value)}>{domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><div style={lab}>{t("Required level")}</div><select style={{ ...inp, cursor: "pointer" }} value={level} onChange={(e) => setLevel(Number(e.target.value))}>{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select></div>
        <div><div style={lab}>{t("Criticality")}</div><select style={{ ...inp, cursor: "pointer" }} value={crit} onChange={(e) => setCrit(e.target.value as Criticality)}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select></div>
        <button className="btn" onClick={add} disabled={!name.trim()}>{t("Add")}</button>
      </div>
      {err && <div className="login-error" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}

function ManageDomains({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [crit, setCrit] = useState<Criticality>("C2");
  const [err, setErr] = useState<string | null>(null);
  const run = async (action: string, payload: Record<string, unknown>) => { setErr(null); const r = await authoring(action, payload); if (r.error) { setErr(r.error); return false; } onChange(); return true; };
  const s: React.CSSProperties = { ...inp, width: "100%" };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("Manage domains")}</h3><span className="chip">{t("your taxonomy")}</span></div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("Domains are your organising language — rename them, edit the knowledge area in place, set the default criticality a skill inherits, add new ones and remove empty ones.")}</p>
      {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1.4fr 90px 60px auto", gap: 8, fontSize: 10.5, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".04em", paddingBottom: 4 }}>
        <span>{t("Domain")}</span><span>{t("Knowledge area")}</span><span>{t("Default")}</span><span style={{ textAlign: "center" }}>{t("Skills")}</span><span />
      </div>
      {data.domains.map((d) => (
        <div key={d.id + d.name + d.knowledgeArea} style={{ display: "grid", gridTemplateColumns: "1.4fr 1.4fr 90px 60px auto", gap: 8, alignItems: "center", padding: "6px 0", borderBottom: "1px solid var(--line-2)" }}>
          <input style={s} defaultValue={d.name} onBlur={async (e) => { if (e.target.value.trim() !== d.name) { if (!(await run("renameDomain", { domainId: d.id, name: e.target.value }))) e.target.value = d.name; } }} />
          <input style={s} defaultValue={d.knowledgeArea} placeholder={d.name} onBlur={async (e) => { if (e.target.value.trim() !== d.knowledgeArea) await run("setDomainKA", { domainId: d.id, knowledgeArea: e.target.value }); }} />
          <select style={selSm} value={d.criticality} onChange={(e) => run("setDomainCriticality", { domainId: d.id, criticality: e.target.value })}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select>
          <span style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center" }}>{d.count}</span>
          {d.count === 0
            ? <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => run("removeDomain", { domainId: d.id })}>{t("Remove")}</button>
            : <span style={{ fontSize: 11, color: "var(--muted-2)" }} title={t("Move its skills out first — a domain must be empty to remove")}>—</span>}
        </div>
      ))}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 90px auto", gap: 8, alignItems: "center", marginTop: 12 }}>
        <input style={s} placeholder={t("New domain name (knowledge area defaults to the name)")} value={name} onChange={(e) => setName(e.target.value)} />
        <select style={selSm} value={crit} onChange={(e) => setCrit(e.target.value as Criticality)}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select>
        <button className="btn" disabled={!name.trim()} onClick={async () => { if (await run("addDomain", { name, criticality: crit })) setName(""); }}>{t("+ Add domain")}</button>
      </div>
    </div>
  );
}

function RetireBox({ label, onRetire }: { label: string; onRetire: (reason: string) => Promise<string | null> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const retireLabel = label === "skill" ? t("Retire skill") : label === "competency" ? t("Retire competency") : t("Retire {item}", { item: label });
  return (
    <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line-2)" }}>
      {!open ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, fontSize: 12, color: "var(--muted)" }}>{t("No longer required? Retiring removes it from the spine; it stays listed in the change history and is logged.")}</div>
          <button className="btn ghost" style={{ color: "var(--g-hi)", borderColor: "#e8cdc4" }} onClick={() => setOpen(true)}>{retireLabel}</button>
        </div>
      ) : (
        <>
          <div style={lab}>{t("Reason for retiring (required)")}</div>
          <textarea style={{ ...inp, minHeight: 56, resize: "vertical" }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("e.g. No longer part of any role after the process change")} />
          {err && <div className="login-error" style={{ marginTop: 6 }}>{err}</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 8, justifyContent: "flex-end" }}>
            <button className="btn ghost" onClick={() => setOpen(false)}>{t("Cancel")}</button>
            <button className="btn" style={{ background: "var(--g-hi)" }} disabled={!reason.trim()} onClick={async () => setErr(await onRetire(reason))}>{retireLabel}</button>
          </div>
        </>
      )}
    </div>
  );
}

function AddRoleMap({ roles, onAdd }: { roles: { id: string; title: string }[]; onAdd: (roleId: string, level: number) => Promise<string | null> }) {
  const t = useT();
  const [roleId, setRoleId] = useState("");
  const [level, setLevel] = useState(3);
  const [err, setErr] = useState<string | null>(null);
  if (!roles.length) return null;
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
      <select style={{ ...selSm, minWidth: 200 }} value={roleId} onChange={(e) => setRoleId(e.target.value)}><option value="">{t("Add a role requirement…")}</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select>
      <select style={selSm} value={level} onChange={(e) => setLevel(Number(e.target.value))}>{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select>
      <button className="btn ghost" style={{ padding: "5px 10px" }} disabled={!roleId} onClick={async () => { const e = await onAdd(roleId, level); setErr(e); if (!e) setRoleId(""); }}>{t("Add")}</button>
      {err && <span style={{ fontSize: 12, color: "var(--g-hi)" }}>{err}</span>}
    </div>
  );
}

function SkillDrill({ skill, data, onClose, onChange }: { skill: FwData["skills"][number]; data: FwData; onClose: () => void; onChange: () => void }) {
  const t = useT();
  const editable = !data.locked && data.canAuthor;
  const [err, setErr] = useState<string | null>(null);
  const reqByRole = new Map(skill.roles.map((r) => [r.role, r.level]));
  const emps = data.employees.filter((e) => reqByRole.has(e.role)).sort((a, b) => (a.dept + a.role + a.name).localeCompare(b.dept + b.role + b.name));
  const p = skill.provenance;
  async function edit(action: string, payload: Record<string, unknown>) {
    setErr(null);
    const r = await authoring(action, { skillId: skill.id, ...payload });
    if (r.error) { setErr(r.error); return r.error; }
    onChange();
    return null;
  }
  const unmapped = data.roles.filter((r) => !reqByRole.has(r.title));
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill">
        <div className="dh">
          <div>
            <div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{t("SKILL")} · {skill.domainName}{skill.knowledgeArea && skill.knowledgeArea !== skill.domainName ? ` · ${skill.knowledgeArea}` : ""}</div>
            <h3>{skill.name}{skill.fromLibrary ? <LibTag /> : skill.manuallyAdded && <span className="customtag">{t("manual")}</span>}</h3>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{t("Typical required {level}", { level: skill.typicalRequired ? `${t(LEVEL_NAME[skill.typicalRequired])} (L${skill.typicalRequired})` : t("— (flagged)") })} · {t("criticality {c}", { c: skill.criticality })}{skill.ownCriticality ? "" : ` ${t("(inherited)")}`} · {skill.roles.length === 1 ? t("1 role") : t("{n} roles", { n: skill.roles.length })}</div>
          </div>
          <button className="xbtn" onClick={onClose}>×</button>
        </div>
        <div className="db">
          {editable && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 14px", padding: "10px 12px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 9, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--pine)" }}>{t("Draft · edit")}</span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{t("Criticality")}</span>
              <select style={selSm} value={skill.ownCriticality ?? "inherit"} onChange={(e) => edit("setSkillCriticality", { criticality: e.target.value })}>
                <option value="inherit">{t("Inherit domain default")}</option>
                {CRITICALITY.map((c) => <option key={c}>{c}</option>)}
              </select>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{t("Domain")}</span>
              <select style={selSm} value={skill.domainId ?? ""} onChange={(e) => e.target.value && edit("fileSkill", { domainId: e.target.value })}>{data.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </div>
          )}
          {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}

          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "0 0 8px" }}>{t("Provenance")}</h4>
          <div className="provbox">
            {skill.manuallyAdded ? (
              <><b>{p.amendment ? t("Added by mid-cycle amendment.") : t("Added manually.")}</b> {t("Tagged as manually added")}{p.amendment ? ` — ${p.amendment}` : ""}{skill.addedInVersion ? ` ${t("(in {version})", { version: skill.addedInVersion })}` : ""}.</>
            ) : (
              <><b>{p.source || t("Ingested from job descriptions")}.</b> {t("Source JDs ({n}):", { n: p.sourceJds.length })} {p.sourceJds.length ? p.sourceJds.join(", ") : "—"}.</>
            )}
            <div style={{ marginTop: 6 }}>{t("Canonicalisation:")} {p.canonicalisedFrom.length ? <>{t("collapsed from {list}", { list: p.canonicalisedFrom.map((c) => `“${c}”`).join(", ") })}</> : t("no spelling variants")}.</div>
            <div style={{ marginTop: 4 }}>{t("Owner confirmation:")} {skill.confirmed ? (p.confirmedBy ? t("confirmed by {name}", { name: p.confirmedBy }) : skill.proposedByAi ? t("confirmed") : t("owner-supplied (structured workbook)")) : t("proposed by AI — confirmed at Approve & lock")}.</div>
          </div>

          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "16px 0 8px" }}>{t("Level descriptors")}</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
            {PROFICIENCY_SCALE.map((s) => {
              const on = s.level === skill.typicalRequired;
              return (
                <div key={s.level} style={{ display: "grid", gridTemplateColumns: "52px 110px 1fr auto", gap: 10, padding: "8px 14px", borderBottom: "1px solid var(--line-2)", alignItems: "center", fontSize: 12.5, background: on ? "var(--pine-050)" : undefined, fontWeight: on ? 600 : undefined }}>
                  <span className="lvlbadge" style={{ textAlign: "center" }}>L{s.level}</span><span>{t(s.name)}</span><span style={{ color: "var(--muted)" }}>{t(s.descriptor)}</span>
                  {on ? <span className="chip">{t("typical required")}</span> : <span />}
                </div>
              );
            })}
          </div>

          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "18px 0 8px" }}>{t("Required by role")}</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
            <table><thead><tr><th>{t("Role")}</th><th>{t("Required level")}</th></tr></thead>
              <tbody>{skill.roles.length ? skill.roles.map((r) => (
                <tr key={r.role}><td style={{ fontWeight: 600 }}>{r.role}</td><td>{editable
                  ? <select style={selSm} value={r.level} onChange={(e) => edit("setRoleSkillLevel", { role: r.role, requiredLevel: Number(e.target.value) })}>{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select>
                  : <Lvl l={r.level} />}</td></tr>
              )) : <tr><td colSpan={2} style={{ color: "var(--muted)", padding: 16 }}>{t("No role requires this skill yet.")}</td></tr>}</tbody></table>
          </div>
          {editable && <AddRoleMap roles={unmapped} onAdd={(roleId, level) => edit("addRoleSkill", { roleId, requiredLevel: level })} />}

          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "18px 0 8px" }}>{t("Employees requiring this skill")} <span style={{ fontFamily: "inherit", fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>{emps.length === 1 ? t("1 person") : t("{n} people", { n: emps.length })}</span></h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
            <div style={{ maxHeight: 260, overflow: "auto" }}>
              <table><thead><tr><th>{t("Employee")}</th><th>{t("Role")}</th><th>{t("Department")}</th><th>{t("Job level")}</th><th>{t("Required")}</th></tr></thead>
                <tbody>{emps.length ? emps.map((e, i) => <tr key={e.name + i}><td style={{ fontWeight: 600 }}>{e.name}</td><td>{e.role}</td><td><span className="pill">{e.dept}</span></td><td>{e.level}</td><td><Lvl l={reqByRole.get(e.role)!} /></td></tr>)
                  : <tr><td colSpan={5} style={{ color: "var(--muted)", padding: 16 }}>{t("No imported employee holds a role that requires this skill.")}</td></tr>}</tbody></table>
            </div>
          </div>
          {editable && <RetireBox label="skill" onRetire={async (reason) => { const e = await edit("retireSkill", { reason }); if (!e) onClose(); return e; }} />}
          {data.canAuthor && <OfferToLibrary itemType="skill" itemId={skill.id} alreadyFromLibrary={skill.fromLibrary} />}
        </div>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- Competencies
function CompsTab({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [drill, setDrill] = useState<string | null>(null);
  const editable = !data.locked && data.canAuthor;
  const placeholders = data.competencies.filter((c) => c.statements.some((s) => s.placeholder)).length;
  const updates = data.competencies.filter((c) => c.library?.latest && c.library.latest > c.library.version).length;
  return (
    <>
      <div className="cardhead" style={{ marginBottom: 12 }}>
        <div><h3 style={{ margin: 0 }}>{t("Competencies")}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{t("Behavioural competencies — each with exactly three behavioural statements and an org-level required level. Click one for its detail.")}</p></div>
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <LibraryButton data={data} kind="competency" onChange={onChange} />
          {data.locked ? <span className="chip">{t("Unlock to add")}</span> : editable && <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setAdding(!adding)}>{adding ? t("Cancel") : t("+ Add competency")}</button>}
        </span>
      </div>
      {updates > 0 && editable && <div className="anchornote" style={{ marginBottom: 12 }}><div><b>{updates === 1 ? t("1 library competency has a newer version in the Edstellar library.") : t("{n} library competencies have a newer version in the Edstellar library.", { n: updates })}</b> {updates === 1 ? t("Open it to review and take the update.") : t("Open each one to review and take the update.")}</div></div>}
      {placeholders > 0 && !data.locked && <div className="anchornote" style={{ marginBottom: 12 }}><div><b>{placeholders === 1 ? t("1 competency has placeholder statements.") : t("{n} competencies have placeholder statements.", { n: placeholders })}</b> {t("Complete them before the framework can be locked.")}</div></div>}
      {adding && editable && <AddCompetency onDone={() => { setAdding(false); onChange(); }} />}
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
        {data.competencies.map((c) => (
          <div className="card clickrow" key={c.id} style={{ cursor: "pointer" }} onClick={() => setDrill(c.id)}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</span>
              {c.library ? <LibTag /> : c.manuallyAdded && <span className="customtag">{t("manual")}</span>}
              {c.library?.latest && c.library.latest > c.library.version && <span className="chip brass">{t("update available")}</span>}
              {c.definitionMissing && <span className="chip brass">{t("missing definition")}</span>}
              <Crit c={c.criticality} />
              <span style={{ marginLeft: "auto" }}><Lvl l={c.requiredLevel} /></span>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>{c.category ? `${c.category} · ` : ""}{c.definition || t("Definition to be confirmed.")}</div>
            <div style={{ display: "grid", gap: 5 }}>
              {c.statements.map((s, i) => <div key={i} style={{ fontSize: 12.5, color: s.placeholder ? "var(--muted-2)" : "#33403a", fontStyle: s.placeholder ? "italic" : undefined, display: "flex", gap: 8 }}><span style={{ color: "var(--brass)", fontWeight: 700 }}>{i + 1}</span>{s.text}</div>)}
            </div>
          </div>
        ))}
      </div>
      {drill && data.competencies.find((x) => x.id === drill) && <CompDrill comp={data.competencies.find((x) => x.id === drill)!} data={data} onClose={() => setDrill(null)} onChange={onChange} />}
    </>
  );
}

function StatementInputs({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const t = useT();
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {[0, 1, 2].map((i) => (
        <input key={i} style={inp} placeholder={t("Behavioural statement {n} (blank = placeholder, must be completed before lock)", { n: i + 1 })} value={value[i] || ""}
          onChange={(e) => { const v = [...value]; v[i] = e.target.value; onChange(v); }} />
      ))}
    </div>
  );
}

function AddCompetency({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [level, setLevel] = useState(3); // BRD default L3
  const [crit, setCrit] = useState<Criticality>("C2"); // BRD default C2
  const [definition, setDefinition] = useState("");
  const [statements, setStatements] = useState<string[]>(["", "", ""]);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="card" style={{ marginBottom: 14, background: "var(--pine-050)", border: "1px solid var(--pine-200)" }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--pine)", marginBottom: 10 }}>{t("New competency — tagged as manually added")}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr 1fr", gap: 8, marginBottom: 8 }}>
        <div><div style={lab}>{t("Competency name")}</div><input style={inp} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><div style={lab}>{t("Required level")}</div><select style={{ ...inp, cursor: "pointer" }} value={level} onChange={(e) => setLevel(Number(e.target.value))}>{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select></div>
        <div><div style={lab}>{t("Criticality")}</div><select style={{ ...inp, cursor: "pointer" }} value={crit} onChange={(e) => setCrit(e.target.value as Criticality)}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select></div>
      </div>
      <div style={lab}>{t("Definition")}</div>
      <input style={{ ...inp, marginBottom: 8 }} value={definition} onChange={(e) => setDefinition(e.target.value)} placeholder={t("One-line definition (blank = placeholder)")} />
      <div style={lab}>{t("Behavioural statements (exactly three)")}</div>
      <StatementInputs value={statements} onChange={setStatements} />
      {err && <div className="login-error" style={{ marginTop: 8 }}>{err}</div>}
      <button className="btn" style={{ marginTop: 10 }} disabled={!name.trim()} onClick={async () => { setErr(null); const r = await authoring("addCompetency", { name, requiredLevel: level, criticality: crit, definition, statements }); if (r.error) setErr(r.error); else onDone(); }}>{t("Add competency")}</button>
    </div>
  );
}

function CompDrill({ comp, data, onClose, onChange }: { comp: FwData["competencies"][number]; data: FwData; onClose: () => void; onChange: () => void }) {
  const t = useT();
  const editable = !data.locked && data.canAuthor;
  const [err, setErr] = useState<string | null>(null);
  const [statements, setStatements] = useState<string[]>(comp.statements.map((s) => (s.placeholder ? "" : s.text)));
  const [definition, setDefinition] = useState(comp.definition || "");
  async function edit(action: string, payload: Record<string, unknown>) {
    setErr(null);
    const r = await authoring(action, { competencyId: comp.id, ...payload });
    if (r.error) { setErr(r.error); return r.error; }
    onChange();
    return null;
  }
  const mapped = new Set(comp.roles.map((r) => r.role));
  // One sentence with the bold phrase spliced in, so word order can change per language.
  const libNote = t("{bold} (your copy is v{version}). Taking it replaces this definition and the three statements with the library's; your level, criticality and role mappings stay.", { version: comp.library?.version ?? 0 }).split("{bold}");
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill">
        <div className="dh">
          <div>
            <div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{t("COMPETENCY")}{comp.category ? ` · ${comp.category}` : ""}</div>
            <h3>{comp.name}{comp.library ? <LibTag /> : comp.manuallyAdded && <span className="customtag">{t("manual")}</span>}</h3>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{t("Required {level}", { level: `${t(LEVEL_NAME[comp.requiredLevel])} (L${comp.requiredLevel})` })} · {t("criticality {c}", { c: comp.criticality })} · {comp.roles.length === 1 ? t("1 role") : t("{n} roles", { n: comp.roles.length })}</div>
          </div>
          <button className="xbtn" onClick={onClose}>×</button>
        </div>
        <div className="db">
          {editable && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 14px", padding: "10px 12px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 9 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--pine)" }}>{t("Draft · edit")}</span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{t("Criticality")}</span>
              <select style={selSm} value={comp.criticality} onChange={(e) => edit("setCompCriticality", { criticality: e.target.value })}>{CRITICALITY.map((x) => <option key={x}>{x}</option>)}</select>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{t("Required level")}</span>
              <select style={selSm} value={comp.requiredLevel} onChange={(e) => edit("setCompLevel", { requiredLevel: Number(e.target.value) })}>{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select>
            </div>
          )}
          {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
          {editable && comp.library?.latest && comp.library.latest > comp.library.version && (
            <div className="anchornote" style={{ marginBottom: 14 }}><div>
              {libNote[0]}<b>{t("Edstellar library v{version} is available", { version: comp.library.latest })}</b>{libNote[1]}
              <div style={{ marginTop: 6 }}><button className="btn ghost" style={{ padding: "5px 10px" }} onClick={async () => { setErr(null); const r = await post("/api/library", { action: "applyUpdate", competencyId: comp.id }); if (r.error) setErr(r.error); else { onChange(); onClose(); } }}>{t("Take the update")}</button></div>
            </div></div>
          )}
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "0 0 8px" }}>{t("Definition")} {comp.definitionMissing && <span className="chip brass">{t("missing definition")}</span>}</h4>
          {editable ? (
            <div style={{ display: "flex", gap: 8 }}>
              <input style={inp} value={definition} onChange={(e) => setDefinition(e.target.value)} placeholder={t("Definition to be confirmed by the framework owner.")} />
              <button className="btn ghost" disabled={!definition.trim() || definition === comp.definition} onClick={() => edit("setCompDefinition", { definition })}>{t("Save")}</button>
            </div>
          ) : <div style={{ fontSize: 12.5 }}>{comp.definition || "—"}</div>}

          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "18px 0 8px" }}>{t("Behavioural statements")}</h4>
          {editable ? (
            <>
              <StatementInputs value={statements} onChange={setStatements} />
              <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => edit("setCompStatements", { statements })}>{t("Save statements")}</button>
            </>
          ) : (
            <div style={{ display: "grid", gap: 5 }}>{comp.statements.map((s, i) => <div key={i} style={{ fontSize: 12.5, fontStyle: s.placeholder ? "italic" : undefined, color: s.placeholder ? "var(--muted-2)" : undefined }}>{i + 1}. {s.text}</div>)}</div>
          )}

          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "18px 0 8px" }}>{t("Required by role")}</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
            <div style={{ maxHeight: 280, overflow: "auto" }}>
              <table><thead><tr><th>{t("Role")}</th><th>{t("Required level")}</th></tr></thead>
                <tbody>{comp.roles.length ? comp.roles.map((r) => <tr key={r.role}><td style={{ fontWeight: 600 }}>{r.role}</td><td><Lvl l={r.level} /></td></tr>)
                  : <tr><td colSpan={2} style={{ color: "var(--muted)", padding: 16 }}>{t("No role requires this competency yet.")}</td></tr>}</tbody></table>
            </div>
          </div>
          {editable && <AddRoleMap roles={data.roles.filter((r) => !mapped.has(r.title))} onAdd={(roleId, level) => edit("addRoleComp", { roleId, requiredLevel: level })} />}
          {editable && <RetireBox label="competency" onRetire={async (reason) => { const e = await edit("retireCompetency", { reason }); if (!e) onClose(); return e; }} />}
          {data.canAuthor && <OfferToLibrary itemType="competency" itemId={comp.id} alreadyFromLibrary={!!comp.library} />}
        </div>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- Views (role / department / job level)
function ViewsTab({ data }: { data: FwData }) {
  const t = useT();
  const [mode, setMode] = useState<"role" | "dept" | "level">("role");
  const depts = useMemo(() => [...new Set(data.roles.map((r) => r.department).filter((d): d is string => !!d))].sort(), [data.roles]);
  const levels = useMemo(() => {
    const used = new Set(data.roles.map((r) => r.jobLevel).filter((l): l is string => !!l));
    const banded = data.bands.filter((b) => used.has(b.code)).map((b) => ({ key: b.code, label: b.label }));
    const extra = [...used].filter((l) => !data.bands.some((b) => b.code === l)).sort().map((l) => ({ key: l, label: data.roles.find((r) => r.jobLevel === l)?.levelLabel || l }));
    return [...banded, ...extra];
  }, [data.roles, data.bands]);
  const [roleId, setRoleId] = useState(data.roles[0]?.id ?? "");
  const [dept, setDept] = useState(depts[0] ?? "");
  const [level, setLevel] = useState(levels[0]?.key ?? "");

  const selected = mode === "role" ? data.roles.filter((r) => r.id === roleId) : mode === "dept" ? data.roles.filter((r) => r.department === dept) : data.roles.filter((r) => r.jobLevel === level);
  const skillById = new Map(data.skills.map((s) => [s.id, s]));
  const compById = new Map(data.competencies.map((c) => [c.id, c]));
  // Combined roles: each item's required level is the HIGHEST across those roles.
  const maxBy = (items: { id: string; level: number }[]) => { const m = new Map<string, number>(); items.forEach((i) => m.set(i.id, Math.max(m.get(i.id) || 0, i.level))); return m; };
  const sk = [...maxBy(selected.flatMap((r) => r.skills))].map(([id, lv]) => ({ s: skillById.get(id), lv })).filter((x) => x.s).sort((a, b) => b.lv - a.lv || a.s!.name.localeCompare(b.s!.name));
  const cp = [...maxBy(selected.flatMap((r) => r.comps))].map(([id, lv]) => ({ c: compById.get(id), lv })).filter((x) => x.c).sort((a, b) => b.lv - a.lv || a.c!.name.localeCompare(b.c!.name));
  const c1 = sk.filter((x) => x.s!.criticality === "C1").length + cp.filter((x) => x.c!.criticality === "C1").length;
  const role = mode === "role" ? selected[0] : null;
  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer", minWidth: 220 };

  return (
    <>
      <div className="card" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div className="tabs" style={{ margin: 0 }}>
          <button className={mode === "role" ? "on" : ""} onClick={() => setMode("role")}>{t("By role")}</button>
          <button className={mode === "dept" ? "on" : ""} onClick={() => setMode("dept")}>{t("By department")}</button>
          <button className={mode === "level" ? "on" : ""} onClick={() => setMode("level")}>{t("By job level")}</button>
        </div>
        {mode === "role" && <select style={{ ...sel, marginLeft: "auto" }} value={roleId} onChange={(e) => setRoleId(e.target.value)}>{data.roles.map((r) => <option key={r.id} value={r.id}>{r.title}{r.roleCode ? ` (${r.roleCode})` : ""}</option>)}</select>}
        {mode === "dept" && <select style={{ ...sel, marginLeft: "auto" }} value={dept} onChange={(e) => setDept(e.target.value)}>{depts.map((d) => <option key={d}>{d}</option>)}</select>}
        {mode === "level" && <select style={{ ...sel, marginLeft: "auto" }} value={level} onChange={(e) => setLevel(e.target.value)}>{levels.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select>}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div className="serif" style={{ fontSize: 20, fontWeight: 600 }}>{mode === "role" ? role?.title ?? "—" : mode === "dept" ? dept || "—" : levels.find((l) => l.key === level)?.label ?? "—"}</div>
        {role && <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{[role.department, role.levelLabel, role.type].filter(Boolean).join(" · ")}</span>}
        {mode !== "role" && <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{selected.length === 1 ? t("1 role combined — each item at the highest level any of them requires") : t("{n} roles combined — each item at the highest level any of them requires", { n: selected.length })}</span>}
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">{t("Skills")}</div><div className="val" style={{ fontSize: 22 }}>{sk.length}</div></div>
        <div className="kpi"><div className="lab">{t("Competencies")}</div><div className="val" style={{ fontSize: 22 }}>{cp.length}</div></div>
        <div className="kpi"><div className="lab">{t("Critical (C1) items")}</div><div className="val" style={{ fontSize: 22 }}>{c1}</div></div>
        <div className="kpi"><div className="lab">{t("Total requirements")}</div><div className="val" style={{ fontSize: 22 }}>{sk.length + cp.length}</div></div>
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "1.3fr 1fr", alignItems: "start" }}>
        <div className="card pad0">
          <div style={{ padding: "16px 20px 10px" }}><h3>{t("Skills")}</h3></div>
          <div style={{ maxHeight: 520, overflow: "auto" }}>
            <table><thead><tr><th>{t("Skill")}</th><th>{t("Domain")}</th><th>{t("Required")}</th><th>{t("Criticality")}</th></tr></thead>
              <tbody>{sk.length ? sk.map(({ s, lv }) => (
                <tr key={s!.id} style={s!.criticality === "C1" ? C1_ROW : undefined}><td style={{ fontWeight: 600 }}>{s!.name}</td><td style={{ fontSize: 12, color: "var(--muted)" }}>{s!.domainName}</td><td><Lvl l={lv} /></td><td><Crit c={s!.criticality} /></td></tr>
              )) : <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>{t("No skills mapped.")}</td></tr>}</tbody></table>
          </div>
        </div>
        <div className="card pad0">
          <div style={{ padding: "16px 20px 10px" }}><h3>{t("Competencies")}</h3></div>
          <table><thead><tr><th>{t("Competency")}</th><th>{t("Required")}</th><th>{t("Criticality")}</th></tr></thead>
            <tbody>{cp.length ? cp.map(({ c, lv }) => (
              <tr key={c!.id} style={c!.criticality === "C1" ? C1_ROW : undefined}><td style={{ fontWeight: 600 }}>{c!.name}</td><td><Lvl l={lv} /></td><td><Crit c={c!.criticality} /></td></tr>
            )) : <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>{t("No competencies mapped.")}</td></tr>}</tbody></table>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 10 }}>{t("Critical (C1) rows are highlighted. Job levels use the setup band labels.")}</div>
    </>
  );
}

// --------------------------------------------------------------------------- Governance
function GovTab({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const k = data.kpis;
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">{t("JDs ingested")}</div><div className="val" style={{ fontSize: 22 }}>{k.jds}</div></div>
        <div className="kpi"><div className="lab">{t("Skills proposed by AI")}</div><div className="val" style={{ fontSize: 22 }}>{k.proposed}</div></div>
        <div className="kpi"><div className="lab">{t("Skills confirmed")}</div><div className="val" style={{ fontSize: 22 }}>{k.confirmed}<span style={{ fontSize: 13, color: "var(--muted)" }}>{` ${t("of {n}", { n: k.proposed })}`}</span></div></div>
        <div className="kpi"><div className="lab">{t("Items flagged for resolution")}</div><div className="val" style={{ fontSize: 22 }}>{k.flagged}<span style={{ fontSize: 13, color: "var(--muted)" }}>{` · ${t("{n} open", { n: k.open })}`}</span></div></div>
      </div>
      <FlagQueue data={data} onChange={onChange} />
      <Amendments data={data} onChange={onChange} />
      <HrEditCard data={data} onChange={onChange} />
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "start" }}>
        <VersionHistory data={data} />
        <ChangeHistory data={data} />
      </div>
    </>
  );
}

function FlagQueue({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const [err, setErr] = useState<string | null>(null);
  const [target, setTarget] = useState<Record<string, string>>({});
  const [text, setText] = useState<Record<string, string>>({});
  const can = data.canResolve && !data.locked;
  async function resolve(f: FwData["flags"][number], resolution: string) {
    setErr(null);
    const needsTarget = resolution === "Map to existing" || (resolution === "Merge into existing" && !f.payload.targetSkillId);
    if (needsTarget && !target[f.id]) { setErr(t("Choose the existing skill for \"{item}\"", { item: f.item })); return; }
    const r = await post("/api/framework/flags", { flagId: f.id, resolution, targetSkillId: target[f.id] || undefined, value: text[f.id] });
    if (r.error) setErr(r.error); else onChange();
  }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("Flag-resolution queue")}</h3><span className={`chip ${data.flags.length ? "brass" : ""}`}>{t("{n} open", { n: data.flags.length })}</span></div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("Items that could not be confidently mapped. Each resolution is applied to the Draft framework and logged. Approve & lock is unavailable while any flag is open.")}</p>
      {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
      {data.flags.length === 0 && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("No open flags.")}</div>}
      {data.flags.length > 0 && (
        <table>
          <thead><tr><th>{t("Item")}</th><th>{t("Source")}</th><th>{t("Issue")}</th><th>{t("Suggested action")}</th><th style={{ textAlign: "right" }}>{t("Resolve")}</th></tr></thead>
          <tbody>{data.flags.map((f) => (
            <tr key={f.id}>
              <td><div style={{ fontWeight: 600 }}>{f.item}</div><div style={{ fontSize: 11, color: "var(--muted-2)" }}>{FLAG_KIND_LABEL[f.kind] ? t(FLAG_KIND_LABEL[f.kind]) : f.kind}</div></td>
              <td style={{ fontSize: 12 }}>{f.source || "—"}</td>
              <td style={{ fontSize: 12, color: "var(--muted)" }}>{f.issue}</td>
              <td style={{ fontSize: 12 }}>{f.suggestedAction || "—"}</td>
              <td style={{ textAlign: "right" }}>
                {can ? (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center" }}>
                    {(f.kind === "new" || (f.kind === "alias" && !f.payload.targetSkillId)) && (
                      <select style={{ ...selSm, maxWidth: 180 }} value={target[f.id] || ""} onChange={(e) => setTarget({ ...target, [f.id]: e.target.value })}>
                        <option value="">{t("Existing skill…")}</option>
                        {data.skills.filter((s) => s.name !== f.item).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    )}
                    {f.kind === "definition" && <input style={{ ...inp, width: 220, padding: "5px 8px" }} placeholder={t("Definition")} value={text[f.id] || ""} onChange={(e) => setText({ ...text, [f.id]: e.target.value })} />}
                    {f.options.map((o) => <button key={o} className="btn ghost" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => resolve(f, o)}>{t(o)}</button>)}
                  </div>
                ) : <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{data.locked ? t("Locked") : t("View only")}</span>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {data.resolved.length > 0 && (
        <>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 14.5, margin: "16px 0 6px" }}>{t("Resolved this session")}</h4>
          <table><thead><tr><th>{t("Item")}</th><th>{t("Type")}</th><th>{t("Decision")}</th><th>{t("By")}</th><th>{t("When")}</th></tr></thead>
            <tbody>{data.resolved.map((r) => <tr key={r.id}><td style={{ fontWeight: 600 }}>{r.item}</td><td style={{ fontSize: 12 }}>{FLAG_KIND_LABEL[r.kind] ? t(FLAG_KIND_LABEL[r.kind]) : r.kind}</td><td style={{ fontSize: 12 }}>{r.resolution ? t(r.resolution) : r.resolution}</td><td style={{ fontSize: 12 }}>{r.resolvedByName || "—"}</td><td style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{r.resolvedAt || "—"}</td></tr>)}</tbody></table>
        </>
      )}
    </div>
  );
}

function Amendments({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const pending = data.amendments.filter((a) => a.status === "Pending");
  const accepted = data.amendments.filter((a) => a.status === "Accepted");
  const rejected = data.amendments.filter((a) => a.status === "Rejected");
  const [name, setName] = useState("");
  const [src, setSrc] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const domains = data.domains.filter((d) => d.name !== UNCATEGORISED);
  const [form, setForm] = useState<Record<string, { domainId: string; level: number; crit: string; note: string }>>({});
  const f = (id: string) => {
    if (form[id]) return form[id];
    const a = data.amendments.find((x) => x.id === id);
    // Library proposals start from the library's suggested level and criticality.
    return a?.fromLibrary ? { domainId: "", level: a.requiredLevel, crit: a.criticality, note: "" } : { domainId: "", level: 3, crit: "C2", note: "" };
  };
  const setF = (id: string, patch: Partial<ReturnType<typeof f>>) => setForm({ ...form, [id]: { ...f(id), ...patch } });
  async function decide(id: string, action: "accept" | "reject") {
    setErr(null);
    const v = f(id);
    const a = data.amendments.find((x) => x.id === id);
    const needsDomain = a?.itemType !== "competency" && !a?.fromLibrary;
    if (action === "accept" && needsDomain && !v.domainId) { setErr(t("Choose a domain")); return; }
    const r = await post("/api/framework/amendments", { action, id, domainId: v.domainId || undefined, requiredLevel: v.level, criticality: v.crit, note: v.note || undefined });
    if (r.error) setErr(r.error); else onChange();
  }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("Mid-cycle amendments")}</h3><span className={`chip ${pending.length ? "brass" : ""}`}>{t("{n} pending", { n: pending.length })}</span></div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("Net-new (Extends) needs from the focus groups enter the locked framework only through an amendment. Items proposed from the Edstellar library arrive the same way. The HR Head sets domain (skills), required level and criticality; each accepted item is added as a manually-added skill or competency and raises the minor version by one (v3 → v3.1 → v3.2).")}</p>
      {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
      {pending.map((a) => (
        <div key={a.id} className="issuebar" style={{ alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ flex: "1 1 220px" }}><span style={{ fontWeight: 600, fontSize: 13 }}>{a.itemName}</span> <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{a.itemType === "competency" ? t("competency") : a.itemType === "skill" ? t("skill") : a.itemType}</span> <span className="chip brass">{t("Pending")}</span><div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{a.source}{a.proposedByName ? ` · ${t("proposed by {name}", { name: a.proposedByName })}` : ""} · {a.createdAt}</div></div>
          {data.canLock ? (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              {a.itemType !== "competency" && <select style={selSm} value={f(a.id).domainId} onChange={(e) => setF(a.id, { domainId: e.target.value })}><option value="">{a.fromLibrary ? t("Library domain") : t("Domain…")}</option>{domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
              <select style={selSm} value={f(a.id).level} onChange={(e) => setF(a.id, { level: Number(e.target.value) })}>{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select>
              <select style={selSm} value={f(a.id).crit} onChange={(e) => setF(a.id, { crit: e.target.value })}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select>
              <button className="btn" style={{ padding: "5px 12px" }} onClick={() => decide(a.id, "accept")}>{t("Accept")}</button>
              <button className="btn ghost" style={{ padding: "5px 12px" }} onClick={() => decide(a.id, "reject")}>{t("Reject")}</button>
            </div>
          ) : <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{t("Awaiting the HR Head")}</span>}
        </div>
      ))}
      {accepted.length > 0 && (
        <>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 14.5, margin: "14px 0 6px" }}>{t("Accepted amendments")}</h4>
          <table><thead><tr><th>{t("Skill")}</th><th>{t("Domain")}</th><th>{t("Level")}</th><th>{t("Criticality")}</th><th>{t("Version created")}</th><th>{t("Decided")}</th></tr></thead>
            <tbody>{accepted.map((a) => <tr key={a.id}><td style={{ fontWeight: 600 }}>{a.itemName}<span className="customtag">{t("manual")}</span></td><td>{a.domainName ?? "—"}</td><td><Lvl l={a.requiredLevel} /></td><td><Crit c={a.criticality} /></td><td><span className="lvlbadge">{a.versionCreated}</span></td><td style={{ fontSize: 12 }}>{a.decidedByName} · {a.decidedAt}</td></tr>)}</tbody></table>
        </>
      )}
      {rejected.length > 0 && (
        <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>{t("Rejected (carried to next cycle's review): {list}", { list: rejected.map((a) => a.itemName).join(", ") })}</div>
      )}
      {data.canPropose && (
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1.4fr auto", gap: 8, alignItems: "center", marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line-2)" }}>
          <input style={inp} placeholder={t("Net-new need, e.g. Hydrogen Handling Safety")} value={name} onChange={(e) => setName(e.target.value)} />
          <input style={inp} placeholder={t("Source / evidence (e.g. Focus group theme T4)")} value={src} onChange={(e) => setSrc(e.target.value)} />
          <button className="btn ghost" disabled={!name.trim()} onClick={async () => { setErr(null); const r = await post("/api/framework/amendments", { action: "propose", itemName: name, source: src || undefined }); if (r.error) setErr(r.error); else { setName(""); setSrc(""); onChange(); } }}>{t("Propose amendment")}</button>
        </div>
      )}
    </div>
  );
}

function VersionHistory({ data }: { data: FwData }) {
  const t = useT();
  return (
    <div className="card">
      <h3 style={{ marginBottom: 10 }}>{t("Version history")}</h3>
      <table><thead><tr><th>{t("Version")}</th><th>{t("Date")}</th><th>{t("Approver")}</th><th>{t("Note")}</th></tr></thead>
        <tbody>{data.versions.map((v) => (
          <tr key={v.id} style={v.current ? { background: "var(--pine-050)" } : undefined}>
            <td><span className="lvlbadge">{v.version}</span> <span style={{ fontSize: 11, color: "var(--muted)" }}>{v.status === "locked" ? t("Locked") : t("Draft")}</span>{v.current && <span className="chip" style={{ marginLeft: 6 }}>{t("current")}</span>}</td>
            <td style={{ fontSize: 12 }}>{v.date || "—"}</td>
            <td style={{ fontSize: 12 }}>{v.lockedByName ? <>{v.lockedByName}{v.lockedByRole ? <span style={{ color: "var(--muted)" }}> · {t(v.lockedByRole)}</span> : null}</> : "—"}</td>
            <td style={{ fontSize: 11.5, color: "var(--muted)" }}>{v.note || "—"}{v.unlockReason && !v.note?.includes(v.unlockReason) ? ` · ${t("unlock reason: {reason}", { reason: v.unlockReason })}` : ""}</td>
          </tr>
        ))}{!data.versions.length && <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 14 }}>{t("No versions yet.")}</td></tr>}</tbody></table>
    </div>
  );
}

function ChangeHistory({ data }: { data: FwData }) {
  const t = useT();
  const { retired, added } = data.changes;
  return (
    <div className="card">
      <h3 style={{ marginBottom: 10 }}>{t("Change history")}</h3>
      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 4 }}>{t("Retired")}</div>
      {retired.length ? (
        <table><thead><tr><th>{t("Item")}</th><th>{t("Domain")}</th><th>{t("Reason")}</th><th>{t("By · date")}</th></tr></thead>
          <tbody>{retired.map((r, i) => <tr key={i}><td><b>{r.name}</b> <span style={{ fontSize: 11, color: "var(--muted-2)" }}>{t(r.kind)}</span></td><td style={{ fontSize: 12 }}>{r.domain}</td><td style={{ fontSize: 12, color: "var(--muted)" }}>{r.reason || "—"}</td><td style={{ fontSize: 11.5 }}>{r.by || "—"} · {r.date || "—"}</td></tr>)}</tbody></table>
      ) : <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 8 }}>{t("Nothing retired.")}</div>}
      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: "12px 0 4px" }}>{t("Manually added")}</div>
      {added.length ? (
        <table><thead><tr><th>{t("Item")}</th><th>{t("Domain")}</th><th>{t("Added in")}</th></tr></thead>
          <tbody>{added.map((a, i) => <tr key={i}><td><b>{a.name}</b> <span style={{ fontSize: 11, color: "var(--muted-2)" }}>{t(a.kind)}</span><span className="customtag">{t("manual")}</span></td><td style={{ fontSize: 12 }}>{a.domain}</td><td>{a.version ? <span className="lvlbadge">{a.version}</span> : "—"}</td></tr>)}</tbody></table>
      ) : <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Nothing added manually.")}</div>}
      <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 10 }}>{t("Every change is also written to the Activity Log (area: Framework) with before and after.")}</div>
    </div>
  );
}

// --------------------------------------------------------------------------- HR Head edit card
// "Edit skills & competencies — HR Head" (prototype v2.0): modify criticality / required level or
// delete the skills and competencies that drive the survey. Draft-only; every change is logged; a
// deletion removes the item from every role's survey.
function HrEditCard({ data, onChange }: { data: FwData; onChange: () => void }) {
  const t = useT();
  const [dom, setDom] = useState(data.domains.find((d) => d.count > 0)?.id ?? data.domains[0]?.id ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (data.locked || !data.canAuthor) return null;
  const domSkills = data.skills.filter((s) => s.domainId === dom);
  async function edit(action: string, payload: Record<string, unknown>) {
    setErr(null);
    const r = await authoring(action, payload);
    if (r.error) setErr(r.error); else onChange();
  }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("Edit skills & competencies")}</h3><button className="expandbtn" onClick={() => setOpen(!open)}>{open ? t("Hide") : t("Open")}</button></div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 0" }}>{t("Bulk-edit criticality and required level, or delete an item from every role's survey. Draft only; every change is logged.")}</p>
      {open && <>
        {err && <div className="login-error" style={{ margin: "10px 0" }}>{err}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "14px 0 10px", flexWrap: "wrap" }}>
          <div style={{ fontWeight: 600, fontSize: 13, flex: 1, minWidth: 160 }}>{t("Skills ({n})", { n: domSkills.length })}</div>
          <select style={{ ...selSm, fontSize: 12, padding: "6px 9px" }} value={dom} onChange={(e) => setDom(e.target.value)}>{data.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </div>
        <div className="card pad0" style={{ border: "1px solid var(--line)", marginBottom: 20 }}>
          <table><thead><tr><th>{t("Skill")}</th><th style={{ width: 150 }}>{t("Criticality")}</th><th style={{ width: 170 }}>{t("Required level")}</th><th style={{ width: 90 }}></th></tr></thead>
            <tbody>{domSkills.length ? domSkills.map((s) => (
              <tr key={s.id}>
                <td style={{ fontWeight: 600 }}>{s.name}{s.manuallyAdded && <span className="customtag">{t("manual")}</span>}</td>
                <td><select style={selSm} value={s.ownCriticality ?? "inherit"} onChange={(e) => edit("setSkillCriticality", { skillId: s.id, criticality: e.target.value })}><option value="inherit">{t("Inherit ({c})", { c: s.criticality })}</option>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select></td>
                <td><select style={selSm} value={s.typicalRequired ?? ""} onChange={(e) => edit("setSkillRequiredLevel", { skillId: s.id, requiredLevel: Number(e.target.value) })}>{s.typicalRequired == null && <option value="">{t("— missing —")}</option>}{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select></td>
                <td style={{ textAlign: "right" }}><button className="btn ghost" style={{ padding: "5px 10px", color: "var(--g-hi)", borderColor: "#e8cdc4" }} onClick={() => edit("deleteSkill", { skillId: s.id })}>{t("Delete")}</button></td>
              </tr>
            )) : <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 16 }}>{t("No skills in this domain.")}</td></tr>}</tbody></table>
        </div>
        <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10 }}>{t("Competencies ({n})", { n: data.competencies.length })}</div>
        <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
          <table><thead><tr><th>{t("Competency")}</th><th style={{ width: 120 }}>{t("Criticality")}</th><th style={{ width: 170 }}>{t("Required level")}</th><th style={{ width: 90 }}></th></tr></thead>
            <tbody>{data.competencies.length ? data.competencies.map((c) => (
              <tr key={c.id}>
                <td style={{ fontWeight: 600 }}>{c.name}{c.manuallyAdded && <span className="customtag">{t("manual")}</span>}</td>
                <td><select style={selSm} value={c.criticality} onChange={(e) => edit("setCompCriticality", { competencyId: c.id, criticality: e.target.value })}>{CRITICALITY.map((x) => <option key={x}>{x}</option>)}</select></td>
                <td><select style={selSm} value={c.requiredLevel} onChange={(e) => edit("setCompLevel", { competencyId: c.id, requiredLevel: Number(e.target.value) })}>{LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_NAME[l])} (L{l})</option>)}</select></td>
                <td style={{ textAlign: "right" }}><button className="btn ghost" style={{ padding: "5px 10px", color: "var(--g-hi)", borderColor: "#e8cdc4" }} onClick={() => edit("deleteCompetency", { competencyId: c.id })}>{t("Delete")}</button></td>
              </tr>
            )) : <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 16 }}>{t("No competencies yet.")}</td></tr>}</tbody></table>
        </div>
      </>}
    </div>
  );
}
