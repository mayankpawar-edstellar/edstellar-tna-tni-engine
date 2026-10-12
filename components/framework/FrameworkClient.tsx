"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { LEVEL_NAME, CRITICALITY, type Criticality } from "@/lib/constants";
import { ReferenceKey } from "@/components/framework/ReferenceKey";

export interface FwData {
  hasFramework: boolean;
  locked: boolean;
  version: string | null;
  aiConfigured: boolean; // the JD-parsing AI step is usable (not Manual, mode endpoint configured)
  aiMode: string;
  aiControl: "Accept" | "Modify" | "Manual";
  canBuild: boolean;
  canAuthor: boolean;
  canLock: boolean;
  jdReady: boolean;
  cfReady: boolean;
  versions: { version: string; status: string; lockedByName: string | null; lockedAt: string | null; note: string | null }[];
  domains: { id: string; name: string; knowledgeArea: string | null; count: number }[];
  skills: { id: string; name: string; domainId: string | null; domainName: string | null; knowledgeArea: string | null; criticality: string; typicalRequired: number | null; minRequired: number | null; people: number; manuallyAdded: boolean; roles: { role: string; level: number }[] }[];
  employees: { name: string; role: string; dept: string; level: string }[];
  unfiled: { id: string; name: string; typicalRequired: number }[];
  competencies: { id: string; name: string; category: string | null; criticality: string; requiredLevel: number; manuallyAdded: boolean; statements: string[] }[];
  roles: { id: string; title: string; department: string | null; jobLevel: string | null; type: string | null; skills: { name: string; level: number }[]; comps: { name: string; level: number }[] }[];
  flags: { id: string; item: string; issue: string; kind: string; options: string[] }[];
}

const SAMPLE_JD = `Role: Shift Supervisor (Operations, Level L4)
Purpose: Run a production shift safely and to plan.
Required skills: Hazard & Risk Assessment (expert), Emergency Response (expert), Permit to Work (practitioner), Root Cause Analysis (practitioner), Statistical Process Control (practitioner), Coaching & Feedback (practitioner).
Competencies: Decision Making, Communication, Accountability.

Role: Process Engineer (Engineering, Level L3)
Purpose: Improve process reliability and safety.
Required skills: Process Hazard Analysis (expert), Predictive Maintenance (expert), Reliability Engineering (practitioner), Data Analytics (practitioner), Hazard & Risk Assessment (expert).
Competencies: Decision Making, Collaboration, Strategic Thinking.

Role: Quality Analyst (Quality, Level L3)
Purpose: Assure product quality and compliance.
Required skills: GMP Documentation (expert), Statistical Process Control (expert), Root Cause Analysis (expert), Data Visualisation (practitioner).
Competencies: Accountability, Customer Focus, Communication.`;

const SAMPLE_CF = `Competency: Decision Making — weighs evidence before deciding; decides within an appropriate timeframe; owns the outcome. Required level: Practitioner. Category: Core.
Competency: Communication — explains complex ideas clearly; listens and checks understanding; tailors the message. Required level: Practitioner. Category: Core.
Competency: Accountability — takes ownership without prompting; meets commitments; raises risks early. Required level: Practitioner. Category: Core.
Competency: Collaboration — shares information openly; supports colleagues; resolves disagreements constructively. Required level: Working. Category: Behavioural.
Competency: Strategic Thinking — connects work to wider goals; anticipates second-order effects; prioritises for long-term value. Required level: Practitioner. Category: Leadership.
Competency: Customer Focus — anticipates needs; improves the experience; balances service with practicality. Required level: Working. Category: Core.`;

const critStyle = (c: string): React.CSSProperties => (c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {});

export function FrameworkClient({ data }: { data: FwData }) {
  const router = useRouter();
  const [tab, setTab] = useState(data.hasFramework ? "skills" : "build");

  const chip = data.locked ? `Framework ${data.version} · locked` : `Framework ${data.version || "draft"} · draft`;

  return (
    <>
      <div className="ph">
        <div>
          <h1 className="serif">Framework</h1>
          <p>Built from the job descriptions (plus the competency framework, if provided), then confirmed, locked and versioned as the reference spine.</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className={`chip ${data.locked ? "" : "brass"}`}>{chip}</span>
        </div>
      </div>

      <div className="tabs">
        {data.hasFramework && <>
          <button className={tab === "skills" ? "on" : ""} onClick={() => setTab("skills")}>Skills ({data.skills.length})</button>
          <button className={tab === "comps" ? "on" : ""} onClick={() => setTab("comps")}>Competencies ({data.competencies.length})</button>
          <button className={tab === "roles" ? "on" : ""} onClick={() => setTab("roles")}>By role ({data.roles.length})</button>
          <button className={tab === "gov" ? "on" : ""} onClick={() => setTab("gov")}>Governance{data.flags.length ? ` · ${data.flags.length} flag${data.flags.length > 1 ? "s" : ""}` : ""}</button>
        </>}
        <button className={tab === "build" ? "on" : ""} onClick={() => setTab("build")}>{data.hasFramework ? "Rebuild / add" : "Build"}</button>
      </div>

      {data.hasFramework && tab !== "build" && <ReferenceKey />}

      {tab === "build" && <BuildPanel data={data} onDone={() => { router.refresh(); setTab("skills"); }} />}
      {tab === "skills" && <SkillsTab data={data} onChange={() => router.refresh()} />}
      {tab === "comps" && <CompsTab data={data} onChange={() => router.refresh()} />}
      {tab === "roles" && <RolesTab data={data} />}
      {tab === "gov" && <GovTab data={data} onChange={() => router.refresh()} />}
    </>
  );
}

// --------------------------------------------------------------------------- Build
// Poll a background build job to completion; resolves to a one-line summary or throws.
async function runBuild(body: Record<string, unknown>, onProgress: (p: number) => void): Promise<string> {
  const res = await fetch("/api/framework/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({} as { error?: string; jobId?: string }));
  if (!res.ok) throw new Error(d.error || `Build failed (HTTP ${res.status})`);
  for (let i = 0; i < 160; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const jr = await fetch(`/api/jobs/${d.jobId}`).then((r) => r.json());
    onProgress(jr.progress || 0);
    if (jr.status === "done") { const st = jr.result; return `Built ${st.skills} skills, ${st.roles} roles, ${st.competencies} competencies${st.flags ? `, ${st.flags} flags` : ""}.`; }
    if (jr.status === "error") throw new Error(jr.error || "Build failed");
  }
  throw new Error("Build timed out.");
}

function BuildPanel({ data, onDone }: { data: FwData; onChange?: () => void; onDone: () => void }) {
  const [jd, setJd] = useState(SAMPLE_JD);
  const [cf, setCf] = useState(SAMPLE_CF);
  const [busy, setBusy] = useState<null | "files" | "ai">(null);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const manual = data.aiControl === "Manual";

  async function build(kind: "files" | "ai") {
    if (!data.canBuild) { setErr("Only the Programme Admin can trigger the framework build."); return; }
    if (kind === "ai" && !data.aiConfigured) { setErr(manual ? `JD parsing is set to Manual (${data.aiMode}) — use the uploaded structured workbooks, or add skills by hand.` : `AI isn't available in ${data.aiMode} mode — configure the model endpoint on AI & Deployment.`); return; }
    setBusy(kind); setErr(null); setResult(null); setProgress(5);
    try {
      const summary = await runBuild(kind === "files" ? { useUploaded: true } : { jdText: jd, compText: cf }, setProgress);
      setResult(summary); setBusy(null); setTimeout(onDone, 900);
    } catch (e) { setErr(e instanceof Error ? e.message : "Build failed"); setBusy(null); }
  }

  const ta: React.CSSProperties = { width: "100%", minHeight: 150, fontFamily: "inherit", fontSize: 12.5, padding: 12, border: "1px solid var(--line)", borderRadius: 9, background: "#fff", outline: 0, resize: "vertical", lineHeight: 1.5 };

  return (
    <>
      <div className="card" style={{ marginBottom: 16, borderLeft: "3px solid var(--pine)" }}>
        <div className="cardhead"><h3>Build from your uploaded files</h3><span className="chip">rules-based · no AI needed</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 12px" }}>
          Joins the job-descriptions workbook (role → skill / competency rows) with the competency framework if you uploaded one. Domains, criticality and definitions come from the framework file; without it, competencies come from the job descriptions and domains / criticality are derived.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <span className={`chip ${data.jdReady ? "" : "brass"}`}>{data.jdReady ? "✓ Job descriptions" : "Job descriptions — required, not uploaded"}</span>
          <span className="chip">{data.cfReady ? "✓ Competency framework" : "Competency framework — optional, not provided"}</span>
        </div>
        {busy === "files" && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700 }}>Building…</span><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
        <button className="btn" disabled={!!busy || !data.canBuild || !data.jdReady} onClick={() => build("files")}>{busy === "files" ? "Building…" : data.hasFramework ? "Rebuild from uploaded files" : "Build framework from uploaded files"}</button>
        {!data.jdReady && <span style={{ marginLeft: 12, fontSize: 12, color: "var(--muted)" }}>Upload the job descriptions in Data Import first.</span>}
      </div>

      <div className="card">
        <div className="cardhead"><h3>Or parse free-text job descriptions with AI</h3><span className={`chip ${data.aiConfigured ? "brass" : ""}`}><Icon name="cpu" size={13} style={{ verticalAlign: -2, marginRight: 4 }} />{data.aiConfigured ? `AI · ${data.aiMode} · ${data.aiControl}` : manual ? "JD parsing · Manual" : `AI unavailable · ${data.aiMode}`}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 14px" }}>
          For unstructured JDs: paste job-description text (and optionally the competency framework). The engine extracts roles, skills (canonicalised), required levels and competencies into the draft spine; anything it can&apos;t confidently map goes to the flag-resolution queue. A sample is pre-filled.
        </p>
        {manual ? (
          <div className="anchornote" style={{ marginBottom: 0 }}><div><b>JD parsing is Manual{data.aiMode === "No-AI" ? " (No-AI mode)" : ""}.</b> The AI isn&apos;t called for this step. Build from the uploaded structured workbooks above, or add skills and competencies by hand on the Skills and Competencies tabs.</div></div>
        ) : (
          <>
            <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", marginBottom: 14 }}>
              <div><div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 5 }}>Job descriptions</div><textarea style={ta} value={jd} onChange={(e) => setJd(e.target.value)} /></div>
              <div><div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)", marginBottom: 5 }}>Competency framework (optional)</div><textarea style={ta} value={cf} onChange={(e) => setCf(e.target.value)} /></div>
            </div>
            {busy === "ai" && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700 }}>Parsing with AI…</span><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
            <button className="btn ghost" disabled={!!busy || !data.canBuild} onClick={() => build("ai")}>{busy === "ai" ? "Building…" : data.hasFramework ? "Parse & merge with AI" : "Parse with AI"}</button>
            {!data.aiConfigured && <span style={{ marginLeft: 12, fontSize: 12, color: "var(--g-hi)" }}>No model endpoint for {data.aiMode} — see AI &amp; Deployment.</span>}
          </>
        )}
      </div>
      {result && <div className="complete" style={{ marginTop: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {result}</span></div>}
      {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
    </>
  );
}

// --------------------------------------------------------------------------- Skills
async function authoring(action: string, payload: Record<string, unknown>): Promise<{ ok?: boolean; error?: string }> {
  const res = await fetch("/api/framework/authoring", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, payload }) });
  return res.json();
}

function SkillsTab({ data, onChange }: { data: FwData; onChange: () => void }) {
  const [dom, setDom] = useState(data.domains[0]?.id ?? "");
  const [adding, setAdding] = useState(false);
  const [manage, setManage] = useState(false);
  const [drill, setDrill] = useState<FwData["skills"][number] | null>(null);
  const locked = data.locked;

  const domSkills = data.skills.filter((s) => s.domainId === dom);
  const domName = data.domains.find((d) => d.id === dom)?.name ?? "—";

  return (
    <>
      {data.unfiled.length > 0 && !locked && (
        <div className="card" style={{ marginBottom: 16, borderLeft: "3px solid var(--brass)" }}>
          <div className="cardhead"><h3>Skills awaiting a domain</h3><span className="chip brass">{data.unfiled.length} to file</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Parsed from JDs but not yet filed under one of your domains. A JD names the skill; the domain is your taxonomy, so you place it.</p>
          {data.unfiled.map((s) => (
            <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: "1px solid var(--line-2)" }}>
              <span style={{ fontWeight: 600, fontSize: 13 }}>{s.name}</span>
              <span className="lvlbadge">{LEVEL_NAME[s.typicalRequired]} (L{s.typicalRequired})</span>
              <select style={{ marginLeft: "auto", fontFamily: "inherit", fontSize: 12, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 7, background: "#fff", cursor: "pointer" }}
                defaultValue="" onChange={async (e) => { if (e.target.value) { await authoring("fileSkill", { skillId: s.id, domainId: e.target.value }); onChange(); } }}>
                <option value="">File into domain…</option>
                {data.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      {manage && !locked && <ManageDomains data={data} onChange={onChange} />}

      <div className="grid" data-cols style={{ gridTemplateColumns: "260px 1fr" }}>
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <h3 style={{ margin: 0 }}>Domains</h3>
            {!locked && <button className="expandbtn" onClick={() => setManage(!manage)}>{manage ? "Done" : "Manage"}</button>}
          </div>
          <p style={{ color: "var(--muted)", fontSize: 12, margin: "0 0 12px" }}>Domain → knowledge area → skill.</p>
          <div className="domlist">
            {data.domains.map((d) => (
              <div key={d.id} className={`domitem ${d.id === dom ? "on" : ""}`} onClick={() => setDom(d.id)}>
                <div><div>{d.name}</div><div style={{ fontSize: 10.5, color: "var(--muted-2)", fontWeight: 500 }}>{d.knowledgeArea || ""}</div></div>
                <span className="c">{d.count}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card pad0">
          <div style={{ padding: "16px 20px 0", display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
            <div><h3>{domName}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>Skills dictionary. Click a skill for its role-by-role required levels.</p></div>
            {locked ? <span className="chip" style={{ margin: "16px 0 0" }}>Unlock to add</span> : <button className="btn ghost" style={{ padding: "6px 12px", margin: "14px 0 0" }} onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Add skill"}</button>}
          </div>
          {adding && !locked && <AddSkill domains={data.domains} defaultDomain={dom} onDone={() => { setAdding(false); onChange(); }} />}
          <table>
            <thead><tr><th>Skill</th><th>Required range</th><th>Criticality</th><th>People</th></tr></thead>
            <tbody>
              {domSkills.length === 0 ? <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 18 }}>No skills in this domain.</td></tr> :
                domSkills.map((s) => (
                  <tr key={s.id} className="clickrow" onClick={() => setDrill(s)}>
                    <td style={{ fontWeight: 600 }}>{s.name}{s.manuallyAdded && <span className="customtag">manual</span>}</td>
                    <td><RangeBadge min={s.minRequired} max={s.typicalRequired} /></td>
                    <td><span className="crit" style={critStyle(s.criticality)}>{s.criticality}</span></td>
                    <td>{s.people}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {drill && <SkillDrill skill={data.skills.find((x) => x.id === drill.id) ?? drill} data={data} onClose={() => setDrill(null)} onChange={onChange} onRetired={() => { setDrill(null); onChange(); }} />}
    </>
  );
}

function AddSkill({ domains, defaultDomain, onDone }: { domains: FwData["domains"]; defaultDomain: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState(defaultDomain);
  const [level, setLevel] = useState(3);
  const [crit, setCrit] = useState<Criticality>("C2");
  const [err, setErr] = useState<string | null>(null);
  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, width: "100%", outline: 0 };
  async function add() {
    const domName = domains.find((d) => d.id === domainId)?.name || "";
    const r = await authoring("addSkill", { name, domain: domName, requiredLevel: level, criticality: crit });
    if (r.error) { setErr(r.error); return; }
    onDone();
  }
  return (
    <div style={{ margin: "0 20px 14px", padding: "14px 16px", background: "var(--pine-050)", border: "1px solid #cfe0d6", borderRadius: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--pine)", marginBottom: 10 }}>New skill — added to the framework, tagged as manually added</div>
      <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr 1fr 1fr auto", gap: 8, alignItems: "end" }}>
        <div><div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600, marginBottom: 3 }}>Skill name</div><input style={inp} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Incident Investigation" /></div>
        <div><div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600, marginBottom: 3 }}>Domain</div><select style={{ ...inp, cursor: "pointer" }} value={domainId} onChange={(e) => setDomainId(e.target.value)}>{domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600, marginBottom: 3 }}>Required level</div><select style={{ ...inp, cursor: "pointer" }} value={level} onChange={(e) => setLevel(Number(e.target.value))}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>{LEVEL_NAME[l]} (L{l})</option>)}</select></div>
        <div><div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 600, marginBottom: 3 }}>Criticality</div><select style={{ ...inp, cursor: "pointer" }} value={crit} onChange={(e) => setCrit(e.target.value as Criticality)}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select></div>
        <button className="btn" onClick={add} disabled={!name}>Add</button>
      </div>
      {err && <div className="login-error" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}

function ManageDomains({ data, onChange }: { data: FwData; onChange: () => void }) {
  const [name, setName] = useState("");
  const [ka, setKa] = useState("");
  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Manage domains</h3><span className="chip">your taxonomy</span></div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Domains are your organising language — rename them, add new ones, remove empty ones.</p>
      {data.domains.map((d) => (
        <div key={d.id} style={{ display: "grid", gridTemplateColumns: "1.4fr 1.4fr 70px auto", gap: 8, alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--line-2)" }}>
          <input style={inp} defaultValue={d.name} onBlur={async (e) => { if (e.target.value !== d.name) { await authoring("renameDomain", { domainId: d.id, name: e.target.value }); onChange(); } }} />
          <input style={inp} defaultValue={d.knowledgeArea || ""} placeholder="knowledge area" onBlur={async (e) => { await authoring("setDomainKA", { domainId: d.id, knowledgeArea: e.target.value }); onChange(); }} />
          <span style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center" }}>{d.count}</span>
          <button className="expandbtn" style={{ color: d.count ? "var(--muted-2)" : "var(--g-hi)" }} disabled={!!d.count} title={d.count ? "empty the domain first" : ""} onClick={async () => { await authoring("removeDomain", { domainId: d.id }); onChange(); }}>Remove</button>
        </div>
      ))}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1.4fr auto", gap: 8, alignItems: "center", marginTop: 12 }}>
        <input style={inp} placeholder="New domain name" value={name} onChange={(e) => setName(e.target.value)} />
        <input style={inp} placeholder="Knowledge area (optional)" value={ka} onChange={(e) => setKa(e.target.value)} />
        <button className="btn" onClick={async () => { if (name) { await authoring("addDomain", { name, knowledgeArea: ka }); setName(""); setKa(""); onChange(); } }}>+ Add domain</button>
      </div>
    </div>
  );
}

// Required level shown as a range across roles (L min–L max), or a single badge.
function RangeBadge({ min, max }: { min: number | null; max: number | null }) {
  if (!max) return <>—</>;
  if (min != null && min !== max) return <span className="lvlbadge" title={`${LEVEL_NAME[min]} (L${min}) to ${LEVEL_NAME[max]} (L${max})`}>L{min}–L{max}</span>;
  return <span className="lvlbadge">{LEVEL_NAME[max]} (L{max})</span>;
}

const selSm: React.CSSProperties = { fontFamily: "inherit", fontSize: 11.5, padding: "5px 7px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };

function SkillDrill({ skill, data, onClose, onChange, onRetired }: { skill: FwData["skills"][number]; data: FwData; onClose: () => void; onChange: () => void; onRetired: () => void }) {
  const editable = !data.locked && data.canAuthor;
  const [err, setErr] = useState<string | null>(null);
  const reqByRole = new Map(skill.roles.map((r) => [r.role, r.level]));
  const emps = data.employees.filter((e) => reqByRole.has(e.role)).sort((a, b) => (a.dept + a.role + a.name).localeCompare(b.dept + b.role + b.name));
  async function edit(action: string, payload: Record<string, unknown>) {
    setErr(null);
    const r = await authoring(action, { skillId: skill.id, ...payload });
    if (r.error) setErr(r.error); else onChange();
  }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill">
        <div className="dh">
          <div>
            <div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>SKILL · {skill.domainName || "unfiled"}</div>
            <h3>{skill.name}</h3>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>Typical required {skill.typicalRequired ? `${LEVEL_NAME[skill.typicalRequired]} (L${skill.typicalRequired})` : "—"} · criticality {skill.criticality}{skill.knowledgeArea ? ` · ${skill.knowledgeArea}` : ""}</div>
          </div>
          <button className="xbtn" onClick={onClose}>×</button>
        </div>
        <div className="db">
          {editable && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 14px", padding: "10px 12px", background: "var(--pine-050)", border: "1px solid #cfe0d6", borderRadius: 9 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--pine)" }}>Governance · edit</span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>Criticality</span>
              <select style={selSm} value={skill.criticality} onChange={(e) => edit("setSkillCriticality", { criticality: e.target.value })}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select>
              <span style={{ fontSize: 11.5, color: "var(--muted-2)", marginLeft: "auto" }}>Each change versions the framework</span>
            </div>
          )}
          {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
          <div className="provbox"><b>{skill.manuallyAdded ? "Added manually." : "Ingested from job descriptions."}</b> {skill.manuallyAdded ? "Tagged as manually added to the framework." : `Surfaced by ${skill.roles.length || "several"} role description(s), canonicalised, and confirmed before lock.`}</div>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>Required by role (the mapping)</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
            <table><thead><tr><th>Role</th><th>Required level</th></tr></thead>
              <tbody>{skill.roles.length ? skill.roles.map((r) => (
                <tr key={r.role}><td style={{ fontWeight: 600 }}>{r.role}</td><td>{editable
                  ? <select style={selSm} value={r.level} onChange={(e) => edit("setRoleSkillLevel", { role: r.role, requiredLevel: Number(e.target.value) })}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>{LEVEL_NAME[l]} (L{l})</option>)}</select>
                  : <span className="lvlbadge">{LEVEL_NAME[r.level]} (L{r.level})</span>}</td></tr>
              )) : <tr><td colSpan={2} style={{ color: "var(--muted)", padding: 16 }}>No role requires this skill directly.</td></tr>}</tbody></table>
          </div>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "18px 0 8px" }}>Employees requiring this skill <span style={{ fontFamily: "inherit", fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>{emps.length} {emps.length === 1 ? "person" : "people"}</span></h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
            <div style={{ maxHeight: 280, overflow: "auto" }}>
              <table><thead><tr><th>Employee</th><th>Role</th><th>Department</th><th>Job level</th><th>Required</th></tr></thead>
                <tbody>{emps.length ? emps.map((e, i) => { const req = reqByRole.get(e.role)!; return (
                  <tr key={e.name + i}><td style={{ fontWeight: 600 }}>{e.name}</td><td>{e.role}</td><td><span className="pill">{e.dept}</span></td><td>{e.level}</td><td><span className="lvlbadge">{LEVEL_NAME[req]} (L{req})</span></td></tr>
                ); }) : <tr><td colSpan={5} style={{ color: "var(--muted)", padding: 16 }}>No imported employee holds a role that requires this skill.</td></tr>}</tbody></table>
            </div>
          </div>
          {editable && (
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line-2)", display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, fontSize: 12, color: "var(--muted)" }}>No longer a role requirement? Deleting removes it from the framework and every role&apos;s survey, and logs it.</div>
              <button className="btn ghost" style={{ color: "var(--g-hi)", borderColor: "#e8cdc4" }} onClick={async () => { await authoring("deleteSkill", { skillId: skill.id }); onRetired(); }}>Delete skill</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- Competencies
function CompsTab({ data, onChange }: { data: FwData; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="cardhead" style={{ marginBottom: 12 }}>
        <div><h3 style={{ margin: 0 }}>Competencies</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>Behavioural competencies with their statements and required level.</p></div>
        {!data.locked && <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Add competency"}</button>}
      </div>
      {adding && !data.locked && <AddCompetency onDone={() => { setAdding(false); onChange(); }} />}
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
        {data.competencies.map((c) => (
          <div className="card" key={c.id}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</span>
              {c.manuallyAdded && <span className="customtag">manual</span>}
              {!data.locked && data.canAuthor ? (
                <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                  <select style={selSm} value={c.criticality} onChange={async (e) => { await authoring("setCompCriticality", { competencyId: c.id, criticality: e.target.value }); onChange(); }}>{CRITICALITY.map((x) => <option key={x}>{x}</option>)}</select>
                  <select style={selSm} value={c.requiredLevel} onChange={async (e) => { await authoring("setCompLevel", { competencyId: c.id, requiredLevel: Number(e.target.value) }); onChange(); }}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>{LEVEL_NAME[l]} (L{l})</option>)}</select>
                </span>
              ) : (
                <>
                  <span className="crit" style={{ ...critStyle(c.criticality), marginLeft: "auto" }}>{c.criticality}</span>
                  <span className="lvlbadge">{LEVEL_NAME[c.requiredLevel]} (L{c.requiredLevel})</span>
                </>
              )}
            </div>
            {c.category && <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 8 }}>{c.category}</div>}
            <div style={{ display: "grid", gap: 5 }}>
              {c.statements.length === 0 && <div style={{ fontSize: 12, color: "var(--muted-2)" }}>No behavioural statements provided — the survey uses generic behaviour items.</div>}
              {c.statements.map((s, i) => <div key={i} style={{ fontSize: 12.5, color: "#33403a", display: "flex", gap: 8 }}><span style={{ color: "var(--brass)", fontWeight: 700 }}>·</span>{s}</div>)}
            </div>
            {!data.locked && data.canAuthor && <div style={{ marginTop: 10, textAlign: "right" }}><button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={async () => { await authoring("deleteCompetency", { competencyId: c.id }); onChange(); }}>Delete</button></div>}
          </div>
        ))}
      </div>
    </>
  );
}

function AddCompetency({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState(3);
  const [crit, setCrit] = useState<Criticality>("C2");
  const [statements, setStatements] = useState("");
  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, width: "100%", outline: 0 };
  return (
    <div className="card" style={{ marginBottom: 14, background: "var(--pine-050)", border: "1px solid #cfe0d6" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr 1fr", gap: 8, marginBottom: 8 }}>
        <input style={inp} placeholder="Competency name" value={name} onChange={(e) => setName(e.target.value)} />
        <select style={{ ...inp, cursor: "pointer" }} value={level} onChange={(e) => setLevel(Number(e.target.value))}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>{LEVEL_NAME[l]} (L{l})</option>)}</select>
        <select style={{ ...inp, cursor: "pointer" }} value={crit} onChange={(e) => setCrit(e.target.value as Criticality)}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <input style={{ ...inp, marginBottom: 8 }} placeholder="Behavioural statements, separated by ;" value={statements} onChange={(e) => setStatements(e.target.value)} />
      <button className="btn" disabled={!name} onClick={async () => { await authoring("addCompetency", { name, requiredLevel: level, criticality: crit, statements: statements.split(";").map((s) => s.trim()).filter(Boolean) }); onDone(); }}>Add competency</button>
    </div>
  );
}

// --------------------------------------------------------------------------- Roles (by-role capability profile)
function critCell(c: string) {
  return <span className="crit" style={c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : undefined}>{c}</span>;
}

function RolesTab({ data }: { data: FwData }) {
  const [roleId, setRoleId] = useState(data.roles[0]?.id ?? "");
  const role = data.roles.find((r) => r.id === roleId) ?? data.roles[0];
  if (!role) return <div className="emptybox">No roles in the framework yet.</div>;

  // Look up criticality + domain for each role item from the framework dictionary.
  const skillMeta = new Map(data.skills.map((s) => [s.name, { criticality: s.criticality, domain: s.domainName }]));
  const compMeta = new Map(data.competencies.map((c) => [c.name, { criticality: c.criticality }]));
  const skills = [...role.skills].sort((a, b) => b.level - a.level);
  const comps = [...role.comps].sort((a, b) => b.level - a.level);
  const c1Count = skills.filter((s) => skillMeta.get(s.name)?.criticality === "C1").length + comps.filter((c) => compMeta.get(c.name)?.criticality === "C1").length;

  return (
    <>
      <div className="card" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>Job role</div><div className="serif" style={{ fontSize: 20, fontWeight: 600 }}>{role.title}</div></div>
        {role.type && <span className="chip" style={{ marginLeft: 4 }}>{role.type}</span>}
        <select value={roleId} onChange={(e) => setRoleId(e.target.value)} style={{ marginLeft: "auto", fontFamily: "inherit", fontSize: 12.5, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer", minWidth: 200 }}>
          {data.roles.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
        {role.jobLevel && <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Typical level {role.jobLevel}</span>}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>The capability profile for this role, from its job description: every skill and competency required, its target level and whether it is critical.</p>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">Skills required</div><div className="val" style={{ fontSize: 22 }}>{skills.length}</div></div>
        <div className="kpi"><div className="lab">Competencies required</div><div className="val" style={{ fontSize: 22 }}>{comps.length}</div></div>
        <div className="kpi"><div className="lab">Critical (C1)</div><div className="val" style={{ fontSize: 22 }}>{c1Count}</div></div>
        <div className="kpi"><div className="lab">Total requirements</div><div className="val" style={{ fontSize: 22 }}>{skills.length + comps.length}</div></div>
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "start" }}>
        <div className="card pad0">
          <div style={{ padding: "16px 20px 10px" }}><h3>Skills</h3></div>
          <table><thead><tr><th>Skill</th><th>Domain</th><th>Required</th><th>Criticality</th></tr></thead>
            <tbody>{skills.length ? skills.map((s) => { const m = skillMeta.get(s.name); const c1 = m?.criticality === "C1"; return (
              <tr key={s.name} style={c1 ? { background: "#fdf3f0" } : undefined}><td style={{ fontWeight: 600 }}>{s.name}</td><td style={{ fontSize: 12, color: "var(--muted)" }}>{m?.domain ?? "—"}</td><td><span className="lvlbadge">{LEVEL_NAME[s.level]} (L{s.level})</span></td><td>{critCell(m?.criticality ?? "C2")}</td></tr>
            ); }) : <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No skills mapped.</td></tr>}</tbody></table>
        </div>
        <div className="card pad0">
          <div style={{ padding: "16px 20px 10px" }}><h3>Competencies</h3></div>
          <table><thead><tr><th>Competency</th><th>Required</th><th>Criticality</th></tr></thead>
            <tbody>{comps.length ? comps.map((c) => { const m = compMeta.get(c.name); const c1 = m?.criticality === "C1"; return (
              <tr key={c.name} style={c1 ? { background: "#fdf3f0" } : undefined}><td style={{ fontWeight: 600 }}>{c.name}</td><td><span className="lvlbadge">{LEVEL_NAME[c.level]} (L{c.level})</span></td><td>{critCell(m?.criticality ?? "C2")}</td></tr>
            ); }) : <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--muted)", padding: 20 }}>No competencies mapped.</td></tr>}</tbody></table>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 10 }}>Critical (C1) requirements are highlighted. Required levels come from the locked framework.</div>
    </>
  );
}

// --------------------------------------------------------------------------- Governance
function GovTab({ data, onChange }: { data: FwData; onChange: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function resolveFlag(flagId: string, resolution: string) {
    await fetch("/api/framework/flags", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ flagId, resolution }) });
    onChange();
  }
  async function lock() {
    // Give clear feedback instead of a silently-disabled button. The API still enforces the
    // rule that only the HR Head may lock (BRD §11.5), so this can't bypass it.
    setErr(null);
    if (!data.canLock) { setErr("Only the HR Head can approve and lock the framework (BRD §11.5 — the person who builds it can't also approve it). Sign in as the HR Head (hr@edstellar.local) to lock it."); return; }
    if (data.flags.length > 0) { setErr(`Resolve the ${data.flags.length} open flag${data.flags.length > 1 ? "s" : ""} above before locking.`); return; }
    setBusy(true);
    const res = await fetch("/api/framework/lock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    const d = await res.json().catch(() => ({} as { error?: string }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || `Couldn't lock the framework (HTTP ${res.status}).`); return; }
    onChange();
    router.push("/survey"); // framework locked → the survey can now be built
  }
  async function unlock() {
    setErr(null);
    if (!data.canLock) { setErr("Only the HR Head can unlock the framework."); return; }
    setBusy(true);
    const res = await fetch("/api/framework/lock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "unlock" }) });
    const d = await res.json().catch(() => ({} as { error?: string }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || `Couldn't unlock the framework (HTTP ${res.status}).`); return; }
    onChange(); // re-opened for editing
  }

  return (
    <>
      <HrEditCard data={data} onChange={onChange} />
      {data.flags.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Flag-resolution queue</h3><span className="chip brass">{data.flags.length} open</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Items the AI could not confidently map. Resolve each before locking (add / map to existing / set level / confirm skill-vs-competency).</p>
          {data.flags.map((f) => (
            <div key={f.id} className="issuebar" style={{ alignItems: "start" }}>
              <div><span style={{ fontWeight: 600, fontSize: 13 }}>{f.item}</span><div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{f.issue}</div></div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                {(f.options.length ? f.options : ["Resolve"]).map((o) => <button key={o} className="btn ghost" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => resolveFlag(f.id, o)}>{o}</button>)}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Version history</h3>
          {data.versions.map((v) => (
            <div key={v.version} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--line-2)" }}>
              <span className="lvlbadge">{v.version}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{v.status === "locked" ? "Locked" : "Draft"}{v.lockedByName ? ` · ${v.lockedByName}` : ""}</div>
                {v.note && <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{v.note}</div>}
              </div>
              {v.lockedAt && <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{v.lockedAt}</span>}
            </div>
          ))}
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Sign-off &amp; lock</h3>
          <p style={{ color: "var(--muted)", fontSize: 12.5 }}>Locking versions the framework as the reference spine. A survey cannot be built until the framework is locked, and only the HR Head can lock it (BRD §11.5). Later edits re-open sign-off for changed items only.</p>
          {data.locked ? (
            <>
              <div className="complete"><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ Framework {data.version} locked</span></div>
              {err && <div className="login-error" style={{ margin: "10px 0" }}>{err}</div>}
              {data.canLock ? (
                <>
                  <p style={{ color: "var(--muted)", fontSize: 12, margin: "12px 0 8px" }}>Need to change the spine? Unlocking re-opens it for editing — you&apos;ll need to lock it again before the survey.</p>
                  <button className="btn ghost" disabled={busy} onClick={unlock}>{busy ? "Unlocking…" : "Unlock framework"}</button>
                </>
              ) : (
                <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Only the HR Head can unlock the framework.</div>
              )}
            </>
          ) : (
            <>
              <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 10 }}>{data.flags.length ? `${data.flags.length} flag(s) still open — resolve them first.` : data.canLock ? "No open flags. Ready to lock." : "No open flags — ready for the HR Head to lock."}</div>
              {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
              <button className="btn" disabled={busy} onClick={lock}>{busy ? "Locking…" : "Approve & lock framework"}</button>
              {!data.canLock && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Only the HR Head can approve and lock the framework (separation of duties, BRD §11.5). Sign in as the HR Head to lock it.</div>}
            </>
          )}
        </div>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- HR Head edit card
// "Edit skills & competencies — HR Head" (prototype v2.0): add, modify (criticality / required
// level) or delete the skills and competencies that drive the survey. Draft-only; every change
// versions the framework (v1 → v1.1 …); a deletion removes the item from every role's survey.
function HrEditCard({ data, onChange }: { data: FwData; onChange: () => void }) {
  const [dom, setDom] = useState(data.domains.find((d) => d.count > 0)?.id ?? data.domains[0]?.id ?? "");
  const [addSkill, setAddSkill] = useState(false);
  const [addComp, setAddComp] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (data.locked) {
    return (
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Edit skills &amp; competencies — HR Head</h3><span className="chip">Locked</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 0" }}>The framework is locked. Unlock below to let the HR Head add, modify or remove skills and competencies — unlocking re-opens sign-off and every change creates a new version.</p>
      </div>
    );
  }
  if (!data.canAuthor) return null;
  const domSkills = data.skills.filter((s) => s.domainId === dom);
  async function edit(action: string, payload: Record<string, unknown>) {
    setErr(null);
    const r = await authoring(action, payload);
    if (r.error) setErr(r.error); else onChange();
  }
  const domName = data.domains.find((d) => d.id === dom)?.name ?? "—";
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Edit skills &amp; competencies — HR Head</h3><span className="chip brass">Draft · editable</span></div>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>As competent authority, the HR Head can add, modify or remove the skills and competencies that drive the survey. Every change versions the framework (currently {data.version || "v1"}); a deletion removes the item from every role&apos;s survey.</p>
      {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ fontWeight: 600, fontSize: 13, flex: 1, minWidth: 160 }}>Skills in <b>{domName}</b> ({domSkills.length})</div>
        <select style={{ ...selSm, fontSize: 12, padding: "6px 9px" }} value={dom} onChange={(e) => setDom(e.target.value)}>{data.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setAddSkill(!addSkill)}>{addSkill ? "Cancel" : "+ Add skill"}</button>
      </div>
      {addSkill && <AddSkill domains={data.domains} defaultDomain={dom} onDone={() => { setAddSkill(false); onChange(); }} />}
      <div className="card pad0" style={{ border: "1px solid var(--line)", marginBottom: 20 }}>
        <table><thead><tr><th>Skill</th><th style={{ width: 120 }}>Criticality</th><th style={{ width: 170 }}>Required level</th><th style={{ width: 90 }}></th></tr></thead>
          <tbody>{domSkills.length ? domSkills.map((s) => (
            <tr key={s.id}>
              <td style={{ fontWeight: 600 }}>{s.name}{s.manuallyAdded && <span className="customtag">manual</span>}</td>
              <td><select style={selSm} value={s.criticality} onChange={(e) => edit("setSkillCriticality", { skillId: s.id, criticality: e.target.value })}>{CRITICALITY.map((c) => <option key={c}>{c}</option>)}</select></td>
              <td><select style={selSm} value={s.typicalRequired ?? 3} onChange={(e) => edit("setSkillRequiredLevel", { skillId: s.id, requiredLevel: Number(e.target.value) })}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>{LEVEL_NAME[l]} (L{l})</option>)}</select></td>
              <td style={{ textAlign: "right" }}><button className="btn ghost" style={{ padding: "5px 10px", color: "var(--g-hi)", borderColor: "#e8cdc4" }} onClick={() => edit("deleteSkill", { skillId: s.id })}>Delete</button></td>
            </tr>
          )) : <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 16 }}>No skills in this domain.</td></tr>}</tbody></table>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ fontWeight: 600, fontSize: 13, flex: 1, minWidth: 160 }}>Competencies ({data.competencies.length})</div>
        <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setAddComp(!addComp)}>{addComp ? "Cancel" : "+ Add competency"}</button>
      </div>
      {addComp && <AddCompetency onDone={() => { setAddComp(false); onChange(); }} />}
      <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
        <table><thead><tr><th>Competency</th><th style={{ width: 120 }}>Criticality</th><th style={{ width: 170 }}>Required level</th><th style={{ width: 90 }}></th></tr></thead>
          <tbody>{data.competencies.length ? data.competencies.map((c) => (
            <tr key={c.id}>
              <td style={{ fontWeight: 600 }}>{c.name}{c.manuallyAdded && <span className="customtag">manual</span>}</td>
              <td><select style={selSm} value={c.criticality} onChange={(e) => edit("setCompCriticality", { competencyId: c.id, criticality: e.target.value })}>{CRITICALITY.map((x) => <option key={x}>{x}</option>)}</select></td>
              <td><select style={selSm} value={c.requiredLevel} onChange={(e) => edit("setCompLevel", { competencyId: c.id, requiredLevel: Number(e.target.value) })}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>{LEVEL_NAME[l]} (L{l})</option>)}</select></td>
              <td style={{ textAlign: "right" }}><button className="btn ghost" style={{ padding: "5px 10px", color: "var(--g-hi)", borderColor: "#e8cdc4" }} onClick={() => edit("deleteCompetency", { competencyId: c.id })}>Delete</button></td>
            </tr>
          )) : <tr><td colSpan={4} style={{ color: "var(--muted)", padding: 16 }}>No competencies yet.</td></tr>}</tbody></table>
      </div>
    </div>
  );
}
