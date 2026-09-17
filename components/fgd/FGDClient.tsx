"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";

export interface FGDData {
  aiConfigured: boolean;
  canManage: boolean;
  employeeCount: number;
  probeFindings: string[];
  canonicalItems: string[];
  groups: { id: string; name: string; facilitatorName: string | null; location: string | null; scheduledAt: string | null; status: string; observationCount: number; participants: { name: string; department: string | null; role: string | null }[] }[];
  observations: { id: string; focusGroupId: string | null; linkedItemName: string; linkedItemType: string; direction: string; rootCause: string; severity: string; note: string; source: string }[];
  themes: { id: string; name: string; linkedItemType: string; linkedItemName: string; domain: string | null; direction: string; severity: string; rootCause: string; evidence: string[]; affected: string | null; surveyFinding: string | null; surveyRelation: string | null; status: string }[];
}

const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };
const REL_OPTS = ["Corroborates", "Contradicts", "Extends"];
const ROOT_CAUSES = ["Skill / knowledge", "Tooling", "Process", "Staffing or capacity", "Leadership or culture", "External"];
const DIRECTIONS = ["Gap", "Strength", "Emerging need"];
const SEVERITIES = ["High", "Medium", "Low"];

async function fgd(body: Record<string, unknown>) {
  const res = await fetch("/api/fgd", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.json();
}

export function FGDClient({ data }: { data: FGDData }) {
  const [tab, setTab] = useState<"groups" | "capture" | "themes">("groups");
  const [captureGroup, setCaptureGroup] = useState<string | null>(data.groups[0]?.id ?? null);
  const confirmed = data.themes.filter((t) => t.status === "confirmed").length;

  function openCapture(groupId: string) { setCaptureGroup(groupId); setTab("capture"); }

  return (
    <>
      <div className="ph"><div><h1 className="serif">Focus Groups</h1><p>The qualitative channel: client-selected participants in mixed cross-functional groups, run in person, then synthesised and triangulated against the survey.</p></div></div>
      <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "#e8d6ad" }}><Icon name="sliders" size={16} /><div><b>These groups probe the survey&apos;s findings.</b> The survey analysis flagged the gaps; the focus groups test <i>why</i> each exists — confirming (corroborate), reinterpreting (contradict), or adding (extend).</div></div>
      <div className="tabs">
        <button className={tab === "groups" ? "on" : ""} onClick={() => setTab("groups")}>Participants &amp; groups ({data.groups.length})</button>
        <button className={tab === "capture" ? "on" : ""} onClick={() => setTab("capture")}>Capture &amp; synthesis ({data.observations.length})</button>
        <button className={tab === "themes" ? "on" : ""} onClick={() => setTab("themes")}>Themes &amp; triangulation ({data.themes.length}{confirmed ? ` · ${confirmed} confirmed` : ""})</button>
      </div>
      {tab === "groups" ? <GroupsTab data={data} onCapture={openCapture} /> : tab === "capture" ? <CaptureTab data={data} groupId={captureGroup} setGroupId={setCaptureGroup} /> : <ThemesTab data={data} />}
    </>
  );
}

// ------------------------------------------------------------ Participants & groups
function GroupsTab({ data, onCapture }: { data: FGDData; onCapture: (id: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const assigned = data.groups.reduce((a, g) => a + g.participants.length, 0);
  const targetSample = Math.max(8, Math.round(data.employeeCount * 0.1));

  async function autoSetup() {
    setBusy(true); setErr(null);
    const d = await fgd({ action: "autoSetup" });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }
  async function addGroup() { if (!name.trim()) return; await fgd({ action: "createGroup", name }); setName(""); router.refresh(); }

  return (
    <>
      {data.canManage && data.groups.length === 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Set up the focus groups</h3><span className="chip">~10% of {data.employeeCount}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Create mixed cross-functional groups and pull a <b>client-selected ~{targetSample}-person sample</b> from the workforce, spread across departments. You can then capture structured notes per group and synthesise themes.</p>
          {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
          <button className="btn" disabled={busy} onClick={autoSetup}>{busy ? "Setting up…" : "Set up focus groups from the population"}</button>
        </div>
      )}

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">Groups</div><div className="val">{data.groups.length}</div></div>
        <div className="kpi"><div className="lab">Participants</div><div className="val">{assigned}</div></div>
        <div className="kpi"><div className="lab">Observations</div><div className="val">{data.observations.length}</div></div>
        <div className="kpi"><div className="lab">Themes</div><div className="val">{data.themes.length}</div></div>
      </div>

      <div className="card">
        <div className="cardhead"><h3>Groups &amp; participants</h3>{data.canManage && <div style={{ display: "flex", gap: 8 }}><input value={name} onChange={(e) => setName(e.target.value)} placeholder="New group name" style={{ fontFamily: "inherit", fontSize: 12.5, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 }} /><button className="btn ghost" style={{ padding: "6px 12px" }} onClick={addGroup}>+ Add group</button></div>}</div>
        {data.groups.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>No focus groups yet.</p> :
          data.groups.map((g) => {
            const depMix = [...new Set(g.participants.map((p) => p.department).filter(Boolean))];
            return (
              <div key={g.id} className="groupitem" style={{ marginBottom: 8, cursor: "default", display: "block" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span className="gid">{g.name.replace(/[^0-9]/g, "") || g.name.slice(0, 2).toUpperCase()}</span>
                  <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13.5 }}>{g.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{[g.facilitatorName, g.location].filter(Boolean).join(" · ") || "unscheduled"} · {g.participants.length} people · {depMix.length} departments</div></div>
                  <span className={`chip ${g.status === "done" ? "" : "brass"}`}>{g.observationCount} obs</span>
                  {data.canManage && <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => onCapture(g.id)}>Capture ›</button>}
                </div>
                {g.participants.length > 0 && <div style={{ marginTop: 8 }}>{g.participants.slice(0, 12).map((p, i) => <span key={i} className="memchip">{p.name}{p.department ? ` · ${p.department}` : ""}</span>)}{g.participants.length > 12 && <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>+{g.participants.length - 12} more</span>}</div>}
              </div>
            );
          })}
      </div>
    </>
  );
}

// ------------------------------------------------------------ Capture & synthesis
function CaptureTab({ data, groupId, setGroupId }: { data: FGDData; groupId: string | null; setGroupId: (id: string) => void }) {
  const router = useRouter();
  const [notes, setNotes] = useState("");
  const [obs, setObs] = useState({ linkedItemName: "", direction: "Gap", rootCause: "Skill / knowledge", severity: "Medium", note: "" });
  const [busy, setBusy] = useState(false);
  const [synthBusy, setSynthBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  if (data.groups.length === 0) return <div className="emptybox">Create focus groups first, under Participants &amp; groups.</div>;
  const group = data.groups.find((g) => g.id === groupId) ?? data.groups[0];
  const groupObs = data.observations.filter((o) => o.focusGroupId === group.id);

  async function extract() {
    if (notes.trim().length < 15) { setErr("Paste some session notes first."); return; }
    if (!data.aiConfigured) { setErr("AI is not configured."); return; }
    setBusy(true); setErr(null); setMsg(null);
    const res = await fetch("/api/fgd/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes, focusGroupId: group.id }) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Extract failed"); return; }
    setMsg(`Extracted ${d.extracted} observations.`); setNotes(""); router.refresh();
  }
  async function addObs() {
    if (!obs.linkedItemName || !obs.note) { setErr("Item and note are required."); return; }
    await fgd({ action: "addObservation", focusGroupId: group.id, ...obs });
    setObs({ ...obs, note: "" }); router.refresh();
  }
  async function delObs(id: string) { await fgd({ action: "deleteObservation", observationId: id }); router.refresh(); }

  async function synthesize() {
    if (data.observations.length === 0) { setErr("Capture some observations first."); return; }
    setSynthBusy(true); setErr(null); setMsg(null); setProgress(5);
    const res = await fetch("/api/fgd/synthesize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    const d = await res.json();
    if (!res.ok) { setErr(d.error || "Synthesis failed"); setSynthBusy(false); return; }
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const jr = await fetch(`/api/jobs/${d.jobId}`).then((r) => r.json());
      setProgress(jr.progress || 0);
      if (jr.status === "done") { setMsg(`Synthesised ${jr.result.created} themes — review them under Themes & triangulation.`); setSynthBusy(false); router.refresh(); return; }
      if (jr.status === "error") { setErr(jr.error || "Failed"); setSynthBusy(false); return; }
    }
    setErr("Timed out"); setSynthBusy(false);
  }

  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, outline: 0, background: "#fff", width: "100%" };
  const ta: React.CSSProperties = { width: "100%", minHeight: 92, fontFamily: "inherit", fontSize: 12.5, padding: 10, border: "1px solid var(--line)", borderRadius: 8, outline: 0, resize: "vertical", lineHeight: 1.5 };

  return (
    <>
      <div className="filters">
        <div className="sel"><label>Focus group</label><select value={group.id} onChange={(e) => setGroupId(e.target.value)}>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name} · {g.participants.length} people</option>)}</select></div>
        <div style={{ marginLeft: "auto", alignSelf: "center", fontSize: 12.5, color: "var(--muted)" }}>{data.observations.length} observations across all groups</div>
      </div>
      <div className="anchornote"><Icon name="sliders" size={16} /><div>Capture <b>discrete observations</b>, one per point raised. Each maps to a skill/competency and a root cause, and is stamped with this group — that is how themes trace back to which sessions raised them. No personal identifiers.</div></div>

      {data.canManage && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>Raw session notes</h3><span className="chip brass"><Icon name="cpu" size={13} style={{ verticalAlign: -2, marginRight: 4 }} />AI extract</span></div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>Paste the facilitator&apos;s notes. The AI extracts discrete observations — item, direction, root cause and severity — as drafts stamped with <b>{group.name}</b>.</p>
            <textarea style={ta} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Paste session notes… e.g. Engineers said the platform team can't get observability data out of the legacy monitoring stack — a tooling gap, not skills. Several mentioned Kubernetes rollouts are slow because few people are certified…" />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}><button className="btn" disabled={busy || !data.aiConfigured} onClick={extract}>{busy ? "Extracting…" : "Extract observations with AI"}</button></div>
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginBottom: 12 }}>Add an observation</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1.2fr .8fr", gap: 10, marginBottom: 10 }}>
              <div className="sel"><label>Skill / competency</label><input list="canon" style={inp} value={obs.linkedItemName} onChange={(e) => setObs({ ...obs, linkedItemName: e.target.value })} placeholder="Type or pick…" /><datalist id="canon">{data.canonicalItems.map((c) => <option key={c} value={c} />)}<option value="net-new" /></datalist></div>
              <div className="sel"><label>Direction</label><select style={inp} value={obs.direction} onChange={(e) => setObs({ ...obs, direction: e.target.value })}>{DIRECTIONS.map((o) => <option key={o}>{o}</option>)}</select></div>
              <div className="sel"><label>Root cause</label><select style={inp} value={obs.rootCause} onChange={(e) => setObs({ ...obs, rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></div>
              <div className="sel"><label>Severity</label><select style={inp} value={obs.severity} onChange={(e) => setObs({ ...obs, severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></div>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
              <div className="sel" style={{ flex: 1 }}><label>Evidence note (no names)</label><input style={inp} value={obs.note} onChange={(e) => setObs({ ...obs, note: e.target.value })} placeholder="What was said / observed" /></div>
              <button className="btn" onClick={addObs}>+ Add observation</button>
            </div>
          </div>
        </>
      )}
      {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      <div className="card pad0" style={{ marginBottom: 16 }}>
        <div style={{ padding: "16px 20px 12px" }}><h3>Captured observations · {group.name} <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>({groupObs.length})</span></h3></div>
        <table><thead><tr><th>Skill / competency</th><th>Direction</th><th>Root cause</th><th>Severity</th><th>Note</th><th></th></tr></thead>
          <tbody>{groupObs.length ? groupObs.map((o) => (
            <tr key={o.id}><td style={{ fontWeight: 600 }}>{o.linkedItemName}{o.source === "ai" && <span className="customtag">AI</span>}</td><td><span className="pill">{o.direction}</span></td><td style={{ color: "var(--muted)", fontSize: 12.5 }}>{o.rootCause}</td><td>{o.severity}</td><td style={{ color: "#33403a", fontSize: 12.5 }}>{o.note}</td><td>{data.canManage && <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => delObs(o.id)}>Delete</button>}</td></tr>
          )) : <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 24 }}>No observations captured yet for this group.</td></tr>}</tbody></table>
      </div>

      {data.canManage && (
        <div className="card">
          <div className="cardhead"><h3>Synthesise themes</h3><span className="chip brass"><Icon name="cpu" size={13} style={{ verticalAlign: -2, marginRight: 4 }} />Claude</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>Cluster all <b>{data.observations.length}</b> captured observations across every group into themes, each tagged to a canonical item with a proposed triangulation direction against the survey findings. You confirm each theme.</p>
          {synthBusy && <div className="complete" style={{ marginBottom: 10 }}><span style={{ fontWeight: 700 }}>Synthesising…</span><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
          <button className="btn" disabled={synthBusy || !data.aiConfigured || data.observations.length === 0} onClick={synthesize}>{synthBusy ? "Synthesising…" : "Synthesise all observations into themes"}</button>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------ Themes & triangulation
function ThemesTab({ data }: { data: FGDData }) {
  const router = useRouter();
  const [filter, setFilter] = useState<string>("All");
  const chips = ["All", "Corroborates", "Contradicts", "Extends"];
  const counts = (rel: string) => data.themes.filter((t) => t.surveyRelation === rel).length;
  const filtered = data.themes.filter((t) => filter === "All" || t.surveyRelation === filter);

  async function update(themeId: string, patch: Record<string, unknown>) { await fgd({ action: "updateTheme", themeId, ...patch }); router.refresh(); }
  async function confirm(themeId: string) { await fgd({ action: "confirmTheme", themeId }); router.refresh(); }

  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };

  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 18 }}>
        <div className="kpi"><div className="lab">Themes</div><div className="val">{data.themes.length}<small> synthesised</small></div></div>
        <div className="kpi"><div className="lab">Corroborates</div><div className="val">{counts("Corroborates")}</div></div>
        <div className="kpi"><div className="lab">Contradicts</div><div className="val">{counts("Contradicts")}<small> non-training</small></div></div>
        <div className="kpi"><div className="lab">Extends</div><div className="val">{counts("Extends")}<small> net-new</small></div></div>
      </div>
      {data.themes.length === 0 && <div className="emptybox">No themes yet. Capture observations and synthesise them under Capture &amp; synthesis.</div>}
      <div className="chipbar">{chips.map((c) => <span key={c} className={`fchip ${c === filter ? "on" : ""}`} onClick={() => setFilter(c)}>{c}{c !== "All" ? ` · ${counts(c)}` : ""}</span>)}</div>
      {filtered.map((t) => (
        <div className="theme" key={t.id}>
          <div className="th-top">
            {t.surveyRelation ? <span className={`tag ${DIRCLS[t.surveyRelation]}`}>{t.surveyRelation}</span> : <span className="tag" style={{ background: "#eef1ee", color: "var(--muted)" }}>unclassified</span>}
            <span className="th-nm">{t.name}</span>
            {t.status === "confirmed" ? <span className="livebadge" style={{ marginLeft: "auto" }}>✓ Confirmed</span> : data.canManage && <button className="btn ghost" style={{ marginLeft: "auto", padding: "5px 11px", fontSize: 12 }} onClick={() => confirm(t.id)}>Confirm</button>}
          </div>
          <div className="th-meta">
            <span>Item: <b style={{ color: "var(--ink)" }}>{t.linkedItemType === "net-new" ? "net-new (routes to framework)" : t.linkedItemName}</b></span>
            <span className="rootcause">Root cause: {t.rootCause}</span>
            <span className="rootcause">Severity: {t.severity}</span>
            <span className="rootcause">{t.direction}</span>
            {t.affected && <span>{t.affected}</span>}
          </div>
          {t.evidence.length > 0 && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line-2)" }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--muted-2)", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 5 }}>What was said</div>
              {t.evidence.map((o, i) => <div key={i} style={{ fontSize: 12, color: "#33403a", padding: "2px 0 2px 12px", borderLeft: "2px solid var(--line)", marginBottom: 3 }}>&ldquo;{o}&rdquo;</div>)}
            </div>
          )}
          {t.surveyFinding && <div style={{ fontSize: 12, color: "#33403a", marginTop: 6 }}><b>Survey finding tested:</b> {t.surveyFinding}</div>}
          {data.canManage && (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--line-2)", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)" }}>Facilitator judgement:</span>
              <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Direction <select style={sel} value={t.surveyRelation ?? ""} onChange={(e) => update(t.id, { surveyRelation: e.target.value })}><option value="">—</option>{REL_OPTS.map((o) => <option key={o}>{o}</option>)}</select></label>
              <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Root cause <select style={sel} value={t.rootCause} onChange={(e) => update(t.id, { rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></label>
              {data.probeFindings.length > 0 && <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Tested finding <select style={sel} value={t.surveyFinding ?? ""} onChange={(e) => update(t.id, { surveyFinding: e.target.value })}><option value="">—</option>{data.probeFindings.map((f) => <option key={f}>{f}</option>)}</select></label>}
            </div>
          )}
        </div>
      ))}
      {data.themes.length > 0 && <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 6 }}>Contradictions are held for review before they drive spend (they become non-training interventions). Net-new (Extends) themes route to framework review. Direction is a facilitator judgement — AI-assisted, confirmed — not a computed verdict.</p>}
    </>
  );
}
