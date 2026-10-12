"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";

export interface FGDGroup { id: string; name: string; facilitatorName: string | null; coFacilitatorName: string | null; location: string | null; date: string; time: string; status: string; invited: boolean; observationCount: number }
export interface FGDParticipantRow { id: string; name: string; department: string | null; jobLevel: string | null; role: string | null; focusGroupId: string | null }
export interface FGDObservation { id: string; focusGroupId: string | null; linkedItemName: string; linkedItemType: string; direction: string; rootCause: string; severity: string; note: string; source: string }

export interface FGDData {
  ai: { available: boolean; reason: string | null; control: string };
  canManage: boolean;
  orgName: string;
  cycleName: string;
  participantFile: string | null;
  groupsSaved: boolean;
  probeFindings: string[];
  canonicalItems: string[];
  roster: FGDParticipantRow[];
  groups: FGDGroup[];
  observations: FGDObservation[];
  themes: { id: string; name: string; focusGroupId: string | null; linkedItemType: string; linkedItemName: string; domain: string | null; direction: string; severity: string; rootCause: string; evidence: string[]; affected: string | null; surveyFinding: string | null; surveyRelation: string | null; status: string }[];
}

type Draft = { linkedItemName: string; direction: string; rootCause: string; severity: string; note: string; modified?: boolean };

const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };
const REL_OPTS = ["Corroborates", "Contradicts", "Extends"];
const ROOT_CAUSES = ["Skill / knowledge", "Tooling", "Process", "Staffing or capacity", "Leadership or culture", "External"];
const DIRECTIONS = ["Gap", "Strength", "Emerging need"];
const SEVERITIES = ["High", "Medium", "Low"];

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, outline: 0, background: "#fff", width: "100%" };
const lab: React.CSSProperties = { fontSize: 11, color: "var(--muted)", fontWeight: 600, marginBottom: 4 };
const gnum = (g: { name: string }) => g.name.replace(/^Group\s*/i, "") || g.name;
const stLabel = (g: FGDGroup) => (g.invited ? "invited" : g.status === "done" ? "done" : g.date && g.time && g.location ? "scheduled" : "draft");

async function fgd(body: Record<string, unknown>): Promise<{ error?: string; needsConfirm?: boolean } & Record<string, unknown>> {
  const res = await fetch("/api/fgd", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ error: `Request failed (HTTP ${res.status})` }));
}

function Kpi({ lab: l, val, sub }: { lab: string; val: React.ReactNode; sub: string }) {
  return <div className="kpi"><div className="lab">{l}</div><div className="val">{val}<small> {sub}</small></div></div>;
}

export function FGDClient({ data }: { data: FGDData }) {
  const [tab, setTab] = useState<"participants" | "groups" | "capture" | "themes">("participants");
  const [group, setGroup] = useState<string | null>(data.groups[0]?.id ?? null);
  const groupId = data.groups.some((g) => g.id === group) ? group : data.groups[0]?.id ?? null;

  return (
    <>
      <div className="ph"><div><h1 className="serif">Focus Groups</h1><p>The qualitative channel: a client-selected sample of the workforce in mixed cross-functional groups, run in person, then synthesised and triangulated against the survey.</p></div></div>
      <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "#e8d6ad" }}><Icon name="sliders" size={16} /><div><b>These groups probe the survey&apos;s findings.</b> The survey analysis flagged the gaps; the focus groups test <i>why</i> each exists — confirming (corroborate), reinterpreting (contradict), or adding (extend).</div></div>
      <div className="tabs">
        <button className={tab === "participants" ? "on" : ""} onClick={() => setTab("participants")}>Participants</button>
        <button className={tab === "groups" ? "on" : ""} onClick={() => setTab("groups")}>Groups &amp; schedule</button>
        <button className={tab === "capture" ? "on" : ""} onClick={() => setTab("capture")}>Capture notes</button>
        <button className={tab === "themes" ? "on" : ""} onClick={() => setTab("themes")}>Themes &amp; triangulation</button>
      </div>
      {tab === "participants" ? <ParticipantsTab data={data} />
        : tab === "groups" ? <GroupsTab data={data} groupId={groupId} setGroupId={setGroup} goParticipants={() => setTab("participants")} />
        : tab === "capture" ? <CaptureTab data={data} groupId={groupId} setGroupId={setGroup} goParticipants={() => setTab("participants")} />
        : <ThemesTab data={data} />}
    </>
  );
}

function NoGroups({ text, go }: { text: string; go: () => void }) {
  return (
    <div className="card" style={{ textAlign: "center", padding: "44px 20px" }}>
      <div style={{ fontFamily: "'Fraunces',serif", fontSize: 19, fontWeight: 600, marginBottom: 6 }}>No groups yet</div>
      <p style={{ color: "var(--muted)", fontSize: 13, margin: "0 0 16px" }}>{text}</p>
      <button className="btn" onClick={go}>Go to participants</button>
    </div>
  );
}

// ------------------------------------------------------------ Participants
function ParticipantsTab({ data }: { data: FGDData }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const N = data.roster.length;
  const uploaded = N > 0;
  const created = data.groups.length > 0;
  const [numGroups, setNumGroups] = useState(() => Math.max(1, created ? data.groups.length : Math.ceil(N / 10)));
  const G = Math.max(1, Math.min(Math.max(1, N), numGroups));
  const per = uploaded ? Math.ceil(N / G) : 10;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [confirmRecreate, setConfirmRecreate] = useState(false);

  async function upload(f: File, confirm = false) {
    setBusy(true); setErr(null); setMsg(null);
    const fd = new FormData(); fd.append("file", f); if (confirm) fd.append("confirm", "true");
    const res = await fetch("/api/fgd/participants", { method: "POST", body: fd });
    const d = await res.json().catch(() => ({ error: `Upload failed (HTTP ${res.status})` }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Upload failed"); setPendingFile(d.needsConfirm ? f : null); return; }
    setPendingFile(null);
    setNumGroups(Math.max(1, Math.ceil(d.participants / 10)));
    setMsg(`${d.participants} participants loaded${d.linked ? ` · ${d.linked} matched to employee records` : ""}.`);
    router.refresh();
  }
  function onFile(e: React.ChangeEvent<HTMLInputElement>) { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }

  async function createGroups(confirm = false) {
    setBusy(true); setErr(null); setMsg(null);
    const d = await fgd({ action: "createGroups", count: G, confirm });
    setBusy(false);
    if (d.error) { setErr(d.error); setConfirmRecreate(!!d.needsConfirm); return; }
    setConfirmRecreate(false); router.refresh();
  }
  async function assign(pid: string, gid: string) { await fgd({ action: "assignParticipant", participantId: pid, focusGroupId: gid }); router.refresh(); }
  async function remove(pid: string) { await fgd({ action: "removeParticipant", participantId: pid }); router.refresh(); }
  async function save() { setBusy(true); const d = await fgd({ action: "saveGroups" }); setBusy(false); if (d.error) { setErr(d.error); return; } router.refresh(); }

  const numInp: React.CSSProperties = { width: 90, fontFamily: "inherit", fontSize: 14, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8, outline: 0 };
  const unassigned = data.roster.filter((p) => !p.focusGroupId).length;

  return (
    <>
      <div className="anchornote"><Icon name="sliders" size={16} /><div><b>Focus groups are a selective sample — not the whole workforce.</b> Upload the list of employees chosen for the focus groups, choose how many groups and how many people per group, then create the groups. Adjust who sits where and save for scheduling.</div></div>
      {err && (
        <div className="login-error" style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>{err}</span>
          {pendingFile && <button className="btn ghost" style={{ padding: "5px 11px" }} onClick={() => upload(pendingFile, true)}>Replace anyway</button>}
          {confirmRecreate && <button className="btn ghost" style={{ padding: "5px 11px" }} onClick={() => createGroups(true)}>Recreate anyway</button>}
        </div>
      )}
      {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>1 · Upload focus-group participants</h3>{uploaded ? <span className="chip">{N} uploaded</span> : <span className="chip brass">not uploaded</span>}</div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Upload only the employees selected for the focus groups — not the full workforce. Excel or CSV with columns: <b>Name</b>, <b>Department</b>, <b>Job level</b>, <b>Role</b>.</p>
        <div style={{ border: "2px dashed var(--line)", borderRadius: 11, padding: 24, textAlign: "center", background: "var(--paper)" }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Drop the participant file, or browse</div>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>.xlsx / .csv · selected FGD participants only</div>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" style={{ display: "none" }} onChange={onFile} />
          {data.canManage && <button className="btn ghost" style={{ marginTop: 12 }} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? "Working…" : uploaded ? "Replace file" : "Browse files"}</button>}
        </div>
        {uploaded && <div style={{ fontSize: 12.5, color: "var(--g-ok)", fontWeight: 600, marginTop: 10 }}>✓ {N} participants loaded{data.participantFile ? ` from ${data.participantFile}` : ""}</div>}
      </div>

      <div className="card" style={{ marginBottom: 16, ...(uploaded ? {} : { opacity: 0.55, pointerEvents: "none" }) }}>
        <div className="cardhead"><h3>2 &amp; 3 · Size &amp; create the groups</h3>{created ? <span className="chip">{data.groups.length} groups · {N} participants</span> : <span className="chip brass">not yet created</span>}</div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginTop: 4 }}>
          <div><div style={lab}>Number of groups</div><input type="number" min={1} max={Math.max(1, N)} value={G} onChange={(e) => setNumGroups(Math.max(1, Math.round(+e.target.value || 1)))} style={numInp} /></div>
          <div><div style={lab}>People per group</div><input type="number" min={1} max={Math.max(1, N)} value={per} onChange={(e) => { const P = Math.max(1, Math.min(Math.max(1, N), Math.round(+e.target.value || 1))); setNumGroups(Math.max(1, Math.ceil(N / P))); }} style={numInp} /></div>
          <div style={{ paddingBottom: 2 }}><div style={lab}>From the uploaded list</div><div style={{ fontSize: 13, color: "#33403a" }}><b style={{ fontFamily: "'Fraunces',serif", fontSize: 20 }}>{N}</b> participants → {G} group{G > 1 ? "s" : ""} of ~{per}</div></div>
          {data.canManage && <button className="btn" style={{ marginLeft: "auto" }} disabled={!uploaded || busy} onClick={() => createGroups(false)}>{created ? "Recreate groups" : "Create groups"}</button>}
        </div>
        <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 12 }}>{created ? "Recreating reshuffles everyone across the groups." : "Everyone in the uploaded list is placed into the groups, spread across departments and dealt evenly."}</div>
      </div>

      {created && (
        <div className="card">
          <div className="cardhead"><h3>Adjust &amp; save groups</h3>{data.groupsSaved ? <span className="chip">Saved for scheduling</span> : <span className="chip brass">Draft</span>}</div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{N} participants, evenly placed. Move anyone between groups with their dropdown, or remove them. When it looks right, save the groups for scheduling.</p>
          <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 14 }}>
            <Kpi lab="Participants" val={N} sub="in groups" />
            <Kpi lab="Groups" val={data.groups.length} sub="formed" />
            <Kpi lab="Per group" val={`~${Math.ceil(N / Math.max(1, data.groups.length))}`} sub="people" />
            <Kpi lab="Status" val={data.groupsSaved ? "Saved" : "Draft"} sub={data.groupsSaved ? "ready" : unassigned ? `${unassigned} unassigned` : "unsaved"} />
          </div>
          <div className="card pad0" style={{ border: "1px solid var(--line)", maxHeight: 440, overflow: "auto" }}>
            <table><thead><tr><th>Name</th><th>Department</th><th>Job level</th><th>Role</th><th>Group</th><th></th></tr></thead>
              <tbody>{data.roster.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td><span className="pill">{p.department || "—"}</span></td>
                  <td>{p.jobLevel || "—"}</td>
                  <td style={{ color: "var(--muted)" }}>{p.role || "—"}</td>
                  <td>
                    <select disabled={!data.canManage} value={p.focusGroupId ?? ""} onChange={(e) => assign(p.id, e.target.value)} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 9px", border: `1px solid ${p.focusGroupId ? "var(--line)" : "#e8c98a"}`, borderRadius: 7, background: p.focusGroupId ? "#fff" : "#fdf1dc", outline: 0, cursor: "pointer" }}>
                      <option value="">Unassigned</option>
                      {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                  </td>
                  <td style={{ textAlign: "right" }}>{data.canManage && <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => remove(p.id)}>Remove</button>}</td>
                </tr>
              ))}</tbody></table>
          </div>
          {data.canManage && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14, justifyContent: "flex-end" }}>
              {data.groupsSaved && <span style={{ fontSize: 12, color: "var(--g-ok)", fontWeight: 600 }}>✓ Saved — available in Groups &amp; schedule</span>}
              <button className="btn" disabled={busy || data.groupsSaved} onClick={save}>{data.groupsSaved ? "Saved ✓" : "Save groups for scheduling"}</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------ Groups & schedule
function GroupsTab({ data, groupId, setGroupId, goParticipants }: { data: FGDData; groupId: string | null; setGroupId: (id: string) => void; goParticipants: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data.groups.length) return <NoGroups text="Upload the focus-group participants and create the groups first." go={goParticipants} />;
  const grp = data.groups.find((g) => g.id === groupId) ?? data.groups[0];
  const members = data.roster.filter((p) => p.focusGroupId === grp.id);
  const depMix = [...new Set(members.map((m) => m.department).filter(Boolean))];
  const scheduled = !!(grp.date && grp.time && grp.location);
  const allInvited = data.groups.every((g) => g.invited);

  async function setField(field: string, value: string) {
    const prev = ({ date: grp.date, time: grp.time, location: grp.location ?? "", facilitatorName: grp.facilitatorName ?? "", coFacilitatorName: grp.coFacilitatorName ?? "" } as Record<string, string>)[field];
    if ((prev ?? "") === value) return;
    const d = await fgd({ action: "scheduleGroup", focusGroupId: grp.id, [field]: value });
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }
  async function invite(all: boolean) {
    setBusy(true); setErr(null); setMsg(null);
    const d = await fgd(all ? { action: "inviteAll" } : { action: "inviteGroup", focusGroupId: grp.id });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    setMsg(all ? `Invites sent to ${d.invited} participants across ${d.groups} groups${d.skipped ? ` · ${d.skipped} not yet scheduled` : ""}.` : `Invites sent to ${d.invited} members of ${grp.name}.`);
    router.refresh();
  }
  const ro = !data.canManage;

  return (
    <>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}
      {!data.groupsSaved && <div className="anchornote"><Icon name="sliders" size={16} /><div>The groups haven&apos;t been saved yet — finalise them on the Participants tab before sending invites.</div></div>}
      <div className="grid" data-cols style={{ gridTemplateColumns: "300px 1fr", alignItems: "start" }}>
        <div className="card">
          <div className="cardhead"><h3>Groups</h3>{data.canManage && <button className="btn ghost" style={{ padding: "6px 10px" }} disabled={busy || allInvited} onClick={() => invite(true)}>{allInvited ? "All invited" : "Invite all scheduled"}</button>}</div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{data.groups.length} groups · {data.roster.length} participants. Schedule each group, then send invites.</p>
          <div>{data.groups.map((g) => {
            const st = stLabel(g);
            const n = data.roster.filter((p) => p.focusGroupId === g.id).length;
            return (
              <div key={g.id} className={`groupitem ${g.id === grp.id ? "on" : ""}`} onClick={() => setGroupId(g.id)}>
                <div className="gid">G{gnum(g)}</div>
                <div><div style={{ fontWeight: 600, fontSize: 13 }}>{g.name}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{n} people{g.date ? ` · ${g.date}` : ""}</div></div>
                <span className={`stpill ${st}`}>{st}</span>
              </div>
            );
          })}</div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line-2)" }}>{data.roster.length} participants across {data.groups.length} groups.</div>
        </div>

        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>Schedule — {grp.name}</h3><span className={`stpill ${stLabel(grp)}`} style={{ marginLeft: 0 }}>{stLabel(grp)}</span></div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>Set when and where this group meets. Facilitator and co-facilitator are optional. Date, time and location are needed before invites can go out.</p>
            <div key={grp.id} style={{ display: "contents" }}>
              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1.5fr", gap: 12, marginBottom: 12 }}>
                <div><div style={lab}>Date</div><input type="date" disabled={ro} defaultValue={grp.date} onChange={(e) => setField("date", e.target.value)} style={inp} /></div>
                <div><div style={lab}>Time</div><input type="time" disabled={ro} defaultValue={grp.time} onBlur={(e) => setField("time", e.target.value)} style={inp} /></div>
                <div><div style={lab}>Location</div><input type="text" disabled={ro} placeholder="e.g. Site A · Board Room" defaultValue={grp.location ?? ""} onBlur={(e) => setField("location", e.target.value)} style={inp} /></div>
              </div>
              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div><div style={lab}>FGD facilitator <span style={{ color: "var(--muted-2)", fontWeight: 400 }}>· optional</span></div><input type="text" disabled={ro} placeholder="Facilitator name" defaultValue={grp.facilitatorName ?? ""} onBlur={(e) => setField("facilitatorName", e.target.value)} style={inp} /></div>
                <div><div style={lab}>Co-facilitator <span style={{ color: "var(--muted-2)", fontWeight: 400 }}>· optional</span></div><input type="text" disabled={ro} placeholder="Co-facilitator name" defaultValue={grp.coFacilitatorName ?? ""} onBlur={(e) => setField("coFacilitatorName", e.target.value)} style={inp} /></div>
              </div>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 14 }}>{members.length} members across {depMix.length} departments.</div>
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>Members — {grp.name}</h3><span className="chip">{members.length} people</span></div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>The finalised participants of this group — name, department, job level and job role. To move or remove anyone, use the Participants tab.</p>
            <div className="card pad0" style={{ border: "1px solid var(--line)", maxHeight: 360, overflow: "auto" }}>
              <table><thead><tr><th>Name</th><th>Department</th><th>Job level</th><th>Job role</th></tr></thead>
                <tbody>{members.length ? members.map((m) => (
                  <tr key={m.id}><td style={{ fontWeight: 600 }}>{m.name}</td><td><span className="pill">{m.department || "—"}</span></td><td>{m.jobLevel || "—"}</td><td style={{ color: "var(--muted)" }}>{m.role || "—"}</td></tr>
                )) : <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--muted)", padding: 22 }}>No members in this group.</td></tr>}</tbody></table>
            </div>
          </div>

          <div className="card">
            <div className="cardhead"><h3>Send invites — {grp.name}</h3>{grp.invited && <span className="livebadge"><Icon name="bell" size={13} /> Invites sent</span>}</div>
            {scheduled
              ? <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Once finalised, send the invite email below to all {members.length} members of this group.</p>
              : <div style={{ fontSize: 12.5, color: "#795618", fontWeight: 600, margin: "-6px 0 12px", padding: "10px 12px", background: "var(--brass-050)", border: "1px solid #e8d6ad", borderRadius: 9 }}>Set the date, time and location above to enable invites.</div>}
            <div className="emailcard">
              <div className="eh">To: {members.length} participants · Subject: You&apos;re invited to a {data.orgName} skills focus group</div>
              <div className="eb">Hi [name],<br /><br />You&apos;ve been selected for a 60-minute focus group as part of the {data.cycleName} skills review.<br /><br /><b>When:</b> {grp.date || "[date]"}{grp.time ? ` · ${grp.time}` : ""}<br /><b>Where:</b> {grp.location || "[location]"} (in person)<br /><b>Facilitator:</b> {grp.facilitatorName || "TBC"}{grp.coFacilitatorName ? ` & ${grp.coFacilitatorName}` : ""}<br /><br />No preparation needed — it&apos;s a discussion about skills and ways of working in your area. Please confirm your attendance.</div>
            </div>
            {data.canManage && (
              <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
                <button className="btn" disabled={!scheduled || busy || !members.length} style={scheduled ? undefined : { opacity: 0.45, cursor: "not-allowed" }} onClick={() => invite(false)}>{grp.invited ? "Resend invite emails" : "Send invite emails to this group"}</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------ Capture notes
function ObsFields({ v, set, items }: { v: Draft; set: (d: Draft) => void; items: string[] }) {
  return (
    <>
      <td><input list="fgd-canon" style={inp} value={v.linkedItemName} onChange={(e) => set({ ...v, linkedItemName: e.target.value })} /><datalist id="fgd-canon">{items.map((c) => <option key={c} value={c} />)}<option value="net-new" /></datalist></td>
      <td><select style={inp} value={v.direction} onChange={(e) => set({ ...v, direction: e.target.value })}>{DIRECTIONS.map((o) => <option key={o}>{o}</option>)}</select></td>
      <td><select style={inp} value={v.rootCause} onChange={(e) => set({ ...v, rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></td>
      <td><select style={inp} value={v.severity} onChange={(e) => set({ ...v, severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></td>
      <td><input style={inp} value={v.note} onChange={(e) => set({ ...v, note: e.target.value })} /></td>
    </>
  );
}

function CaptureTab({ data, groupId, setGroupId, goParticipants }: { data: FGDData; groupId: string | null; setGroupId: (id: string) => void; goParticipants: () => void }) {
  const router = useRouter();
  const [notes, setNotes] = useState("");
  const [obs, setObs] = useState<Draft>({ linkedItemName: data.canonicalItems[0] ?? "", direction: "Gap", rootCause: "Skill / knowledge", severity: "Medium", note: "" });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftEdit, setDraftEdit] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ id: string; v: Draft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  if (!data.groups.length) return <NoGroups text="Create and schedule the focus groups first, then capture their notes here." go={goParticipants} />;
  const grp = data.groups.find((g) => g.id === groupId) ?? data.groups[0];
  const groupObs = data.observations.filter((o) => o.focusGroupId === grp.id);

  async function extract() {
    if (notes.trim().length < 15) { setErr("Paste some session notes first."); return; }
    setBusy(true); setErr(null); setMsg(null);
    const res = await fetch("/api/fgd/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes, focusGroupId: grp.id }) });
    const d = await res.json().catch(() => ({ error: `Extract failed (HTTP ${res.status})` }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Extract failed"); return; }
    setDrafts(d.drafts || []); setDraftEdit(null);
    setMsg(`${(d.drafts || []).length} draft observations extracted — Accept, Modify or discard each.`);
  }
  async function acceptDraft(i: number) {
    const x = drafts[i];
    const d = await fgd({ action: "addObservation", focusGroupId: grp.id, ...x, fromAi: true, modified: !!x.modified });
    if (d.error) { setErr(d.error); return; }
    setDrafts(drafts.filter((_, k) => k !== i)); setDraftEdit(null); router.refresh();
  }
  async function acceptAll() {
    const d = await fgd({ action: "acceptObservations", focusGroupId: grp.id, items: drafts });
    if (d.error) { setErr(d.error); return; }
    setDrafts([]); setDraftEdit(null); setMsg(`${d.created} observations captured.`); router.refresh();
  }
  async function addObs() {
    if (!obs.linkedItemName || !obs.note.trim()) { setErr("Item and evidence note are required."); return; }
    setErr(null);
    const d = await fgd({ action: "addObservation", focusGroupId: grp.id, ...obs });
    if (d.error) { setErr(d.error); return; }
    setObs({ ...obs, note: "" }); router.refresh();
  }
  async function saveEdit() {
    if (!edit) return;
    const d = await fgd({ action: "updateObservation", observationId: edit.id, ...edit.v });
    if (d.error) { setErr(d.error); return; }
    setEdit(null); router.refresh();
  }
  async function delObs(id: string) { await fgd({ action: "deleteObservation", observationId: id }); router.refresh(); }

  const ta: React.CSSProperties = { width: "100%", minHeight: 92, fontFamily: "inherit", fontSize: 12.5, padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 8, outline: 0, resize: "vertical", lineHeight: 1.5 };

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <select value={grp.id} onChange={(e) => { setGroupId(e.target.value); setDrafts([]); setEdit(null); }} style={{ fontFamily: "inherit", fontSize: 13, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer", fontWeight: 600 }}>
          {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <div><div style={{ fontWeight: 600 }}>Capture notes — {grp.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{[grp.date || "not scheduled", grp.time, grp.location, grp.facilitatorName].filter(Boolean).join(" · ")}</div></div>
        <span className={`stpill ${stLabel(grp)}`} style={{ marginLeft: "auto" }}>{groupObs.length} observations</span>
      </div>
      <div className="anchornote"><Icon name="sliders" size={16} /><div>Capture <b>discrete observations</b>, one per point raised. Each maps to a skill or competency and a root cause, and is stamped with this group — that is how themes later trace back to which sessions raised them. No personal identifiers.</div></div>
      {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      {data.canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>1 · Observations by the facilitators</h3></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>The facilitator logs each point raised in the session as a discrete observation — skill/competency, direction, root cause and severity.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1.2fr .8fr", gap: 10, marginBottom: 10 }}>
            <div className="sel"><label>Skill / competency</label><select style={inp} value={obs.linkedItemName} onChange={(e) => setObs({ ...obs, linkedItemName: e.target.value })}>{data.canonicalItems.map((c) => <option key={c}>{c}</option>)}<option value="net-new">net-new (not in framework)</option></select></div>
            <div className="sel"><label>Direction</label><select style={inp} value={obs.direction} onChange={(e) => setObs({ ...obs, direction: e.target.value })}>{DIRECTIONS.map((o) => <option key={o}>{o}</option>)}</select></div>
            <div className="sel"><label>Root cause</label><select style={inp} value={obs.rootCause} onChange={(e) => setObs({ ...obs, rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></div>
            <div className="sel"><label>Severity</label><select style={inp} value={obs.severity} onChange={(e) => setObs({ ...obs, severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
            <div className="sel" style={{ flex: 1 }}><label>Evidence note (no names)</label><input style={inp} value={obs.note} onChange={(e) => setObs({ ...obs, note: e.target.value })} placeholder="What was said / observed" /></div>
            <button className="btn" onClick={addObs}>+ Add observation</button>
          </div>
        </div>
      )}

      {data.canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>2 · AI extract from session notes <Icon name="cpu" size={14} style={{ verticalAlign: -2 }} /></h3><span className={`chip ${data.ai.available ? "brass" : ""}`}>{data.ai.available ? `AI · ${data.ai.control}` : "AI off · manual"}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>Paste the facilitator&apos;s notes or transcript. The AI extracts discrete observations — skill/competency, direction, root cause and severity — as drafts you Accept, Modify or discard.</p>
          {data.ai.reason && <div style={{ fontSize: 12.5, color: "#795618", fontWeight: 600, marginBottom: 10, padding: "10px 12px", background: "var(--brass-050)", border: "1px solid #e8d6ad", borderRadius: 9 }}>{data.ai.reason}</div>}
          <textarea style={ta} value={notes} disabled={!data.ai.available} onChange={(e) => setNotes(e.target.value)} placeholder="Paste session notes…" />
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}><button className="btn" disabled={busy || !data.ai.available} onClick={extract}>{busy ? "Extracting…" : "Extract observations with AI"}</button></div>
          {drafts.length > 0 && (
            <div className="card pad0" style={{ border: "1px solid var(--line)", marginTop: 14 }}>
              <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "space-between" }}><span style={{ fontWeight: 600, fontSize: 13 }}>{drafts.length} draft observations extracted</span><button className="expandbtn" onClick={acceptAll}>Accept all ✓</button></div>
              <table><thead><tr><th>Skill / competency</th><th>Direction</th><th>Root cause</th><th>Severity</th><th>Note</th><th></th></tr></thead>
                <tbody>{drafts.map((x, i) => draftEdit === i ? (
                  <tr key={i} style={{ background: "var(--brass-050)" }}>
                    <ObsFields v={x} items={data.canonicalItems} set={(v) => setDrafts(drafts.map((d, k) => (k === i ? { ...v, modified: true } : d)))} />
                    <td style={{ whiteSpace: "nowrap" }}><button className="expandbtn" onClick={() => acceptDraft(i)}>Save &amp; accept</button> <button className="expandbtn" style={{ color: "var(--muted)" }} onClick={() => setDraftEdit(null)}>Done</button></td>
                  </tr>
                ) : (
                  <tr key={i} style={{ background: "var(--pine-050)" }}>
                    <td style={{ fontWeight: 600 }}>{x.linkedItemName}{x.modified && <span className="customtag">modified</span>}</td><td><span className="pill">{x.direction}</span></td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{x.rootCause}</td><td>{x.severity}</td><td style={{ color: "#33403a", fontSize: 12.5 }}>{x.note}</td>
                    <td style={{ whiteSpace: "nowrap" }}><button className="expandbtn" onClick={() => acceptDraft(i)}>Accept</button> <button className="expandbtn" onClick={() => setDraftEdit(i)}>Modify</button> <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => setDrafts(drafts.filter((_, k) => k !== i))}>Discard</button></td>
                  </tr>
                ))}</tbody></table>
              <div style={{ padding: "10px 16px", fontSize: 11.5, color: "var(--muted-2)" }}>Each accepted draft becomes a captured observation below, mapped to its skill/competency and stamped with this group. AI is a draft — you confirm each one; Modify lets you correct a field before it&apos;s captured.</div>
            </div>
          )}
        </div>
      )}

      <div className="card pad0">
        <div style={{ padding: "16px 20px 12px" }}><h3>3 · Final observations · {grp.name}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>Editable. These feed theme synthesis and triangulation against the survey.</p></div>
        <table><thead><tr><th>Skill / competency</th><th>Direction</th><th>Root cause</th><th>Severity</th><th>Note</th><th></th></tr></thead>
          <tbody>{groupObs.length ? groupObs.map((o) => edit?.id === o.id ? (
            <tr key={o.id} style={{ background: "var(--pine-050)" }}>
              <ObsFields v={edit.v} items={data.canonicalItems} set={(v) => setEdit({ id: o.id, v })} />
              <td style={{ whiteSpace: "nowrap" }}><button className="expandbtn" onClick={saveEdit}>Save</button> <button className="expandbtn" style={{ color: "var(--muted)" }} onClick={() => setEdit(null)}>Cancel</button></td>
            </tr>
          ) : (
            <tr key={o.id}>
              <td style={{ fontWeight: 600 }}>{o.linkedItemName}{o.source === "ai" && <span className="customtag">AI</span>}</td><td><span className="pill">{o.direction}</span></td><td style={{ color: "var(--muted)", fontSize: 12.5 }}>{o.rootCause}</td><td>{o.severity}</td><td style={{ color: "#33403a", fontSize: 12.5 }}>{o.note || "—"}</td>
              <td style={{ whiteSpace: "nowrap" }}>{data.canManage && <><button className="expandbtn" onClick={() => setEdit({ id: o.id, v: { linkedItemName: o.linkedItemName, direction: o.direction, rootCause: o.rootCause, severity: o.severity, note: o.note } })}>Edit</button> <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => delObs(o.id)}>Delete</button></>}</td>
            </tr>
          )) : <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 28 }}>No observations captured yet for this group.</td></tr>}</tbody></table>
      </div>
    </>
  );
}

// ------------------------------------------------------------ Themes & triangulation
function ThemesTab({ data }: { data: FGDData }) {
  const router = useRouter();
  const [filter, setFilter] = useState<string>("All");
  const [synthBusy, setSynthBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [nt, setNt] = useState({ name: "", linkedItemName: data.canonicalItems[0] ?? "net-new", rootCause: "Skill / knowledge", severity: "Medium", surveyRelation: "Corroborates", evidence: "" });
  const chips = ["All", "Corroborates", "Contradicts", "Extends"];
  const counts = (rel: string) => data.themes.filter((t) => t.surveyRelation === rel).length;
  const filtered = data.themes.filter((t) => filter === "All" || t.surveyRelation === filter);
  const groupName = new Map(data.groups.map((g) => [g.id, g.name]));

  async function update(themeId: string, patch: Record<string, unknown>) { await fgd({ action: "updateTheme", themeId, ...patch }); router.refresh(); }
  async function confirm(themeId: string) { await fgd({ action: "confirmTheme", themeId }); router.refresh(); }
  async function addTheme() {
    if (!nt.name.trim()) { setErr("Give the theme a name."); return; }
    setErr(null);
    const d = await fgd({ action: "addTheme", ...nt });
    if (d.error) { setErr(d.error); return; }
    setAdding(false); setNt({ ...nt, name: "", evidence: "" }); router.refresh();
  }
  async function synthesize() {
    if (data.observations.length === 0) { setErr("Capture some observations first."); return; }
    setSynthBusy(true); setErr(null); setMsg(null); setProgress(5);
    const res = await fetch("/api/fgd/synthesize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    const d = await res.json().catch(() => ({ error: `Synthesis failed (HTTP ${res.status})` }));
    if (!res.ok) { setErr(d.error || "Synthesis failed"); setSynthBusy(false); return; }
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const jr = await fetch(`/api/jobs/${d.jobId}`).then((r) => r.json());
      setProgress(jr.progress || 0);
      if (jr.status === "done") { setMsg(`Synthesised ${jr.result.created} draft themes — review and confirm each below.`); setSynthBusy(false); router.refresh(); return; }
      if (jr.status === "error") { setErr(jr.error || "Failed"); setSynthBusy(false); return; }
    }
    setErr("Timed out"); setSynthBusy(false);
  }

  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };
  const verdict = (c: string, title: string, body: React.ReactNode) => (
    <div style={{ border: "1px solid var(--line)", borderLeft: `3px solid ${c}`, borderRadius: 10, padding: "12px 14px", background: "#fff" }}>
      <div style={{ fontWeight: 700, fontSize: 13, color: c, marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 12, color: "#33403a" }}>{body}</div>
    </div>
  );

  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 18 }}>
        <Kpi lab="Participants" val={data.roster.length} sub="selected" />
        <Kpi lab="Groups" val={data.groups.length} sub="scheduled" />
        <Kpi lab="Observations" val={data.observations.length} sub="captured" />
        <Kpi lab="Themes" val={data.themes.length} sub="synthesised" />
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>How each theme relates to the survey</h3><span className="chip">triangulation</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Every focus-group theme is checked against what the survey found. It lands in one of three verdicts:</p>
        <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
          {verdict("var(--g-ok)", "Corroborates", <>The group <b>confirms</b> the survey. The gap the numbers flagged is real and the room agrees on it — the finding stands and can drive a training decision.</>)}
          {verdict("var(--g-hi)", "Contradicts", <>The group <b>challenges</b> the survey. The gap isn&apos;t really a skills gap — the cause is a tool, a process or staffing — so training isn&apos;t the right fix and the finding is set aside or reframed.</>)}
          {verdict("var(--brass)", "Extends", <>The group <b>adds something new</b> the survey missed — a need that wasn&apos;t in the framework or ratings. It&apos;s captured as a net-new need to feed back into the framework.</>)}
        </div>
      </div>

      {data.canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Synthesise themes</h3><span className={`chip ${data.ai.available ? "brass" : ""}`}><Icon name="cpu" size={13} style={{ verticalAlign: -2, marginRight: 4 }} />{data.ai.available ? `AI · ${data.ai.control}` : "manual"}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>Cluster all <b>{data.observations.length}</b> captured observations across every group into themes, each tagged to a canonical item with a proposed triangulation verdict. Themes are drafts — you confirm each one. You can also add a theme by hand.</p>
          {data.ai.reason && <div style={{ fontSize: 12.5, color: "#795618", fontWeight: 600, marginBottom: 10, padding: "10px 12px", background: "var(--brass-050)", border: "1px solid #e8d6ad", borderRadius: 9 }}>{data.ai.reason}</div>}
          {synthBusy && <div className="complete" style={{ marginBottom: 10 }}><span style={{ fontWeight: 700 }}>Synthesising…</span><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
          {msg && <div className="complete" style={{ marginBottom: 10 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}
          {err && <div className="login-error" style={{ marginBottom: 10 }}>{err}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" disabled={synthBusy || !data.ai.available || data.observations.length === 0} onClick={synthesize}>{synthBusy ? "Synthesising…" : "Synthesise observations into themes"}</button>
            <button className="btn ghost" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Add theme manually"}</button>
          </div>
          {adding && (
            <div style={{ marginTop: 12, padding: "14px 16px", background: "var(--pine-050)", border: "1px solid #cfe0d6", borderRadius: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1.3fr 1fr 1fr .8fr", gap: 8, marginBottom: 8 }}>
                <div><div style={lab}>Theme</div><input style={inp} value={nt.name} onChange={(e) => setNt({ ...nt, name: e.target.value })} placeholder="e.g. Dashboards exist but nobody was trained" /></div>
                <div><div style={lab}>Skill / competency</div><select style={inp} value={nt.linkedItemName} onChange={(e) => setNt({ ...nt, linkedItemName: e.target.value })}>{data.canonicalItems.map((c) => <option key={c}>{c}</option>)}<option value="net-new">net-new (not in framework)</option></select></div>
                <div><div style={lab}>Verdict</div><select style={inp} value={nt.surveyRelation} onChange={(e) => setNt({ ...nt, surveyRelation: e.target.value })}>{REL_OPTS.map((o) => <option key={o}>{o}</option>)}</select></div>
                <div><div style={lab}>Root cause</div><select style={inp} value={nt.rootCause} onChange={(e) => setNt({ ...nt, rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></div>
                <div><div style={lab}>Severity</div><select style={inp} value={nt.severity} onChange={(e) => setNt({ ...nt, severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                <div style={{ flex: 1 }}><div style={lab}>Evidence (no names)</div><input style={inp} value={nt.evidence} onChange={(e) => setNt({ ...nt, evidence: e.target.value })} placeholder="What the groups said" /></div>
                <button className="btn" onClick={addTheme}>Add theme</button>
              </div>
            </div>
          )}
        </div>
      )}

      {data.themes.length === 0 && <div className="emptybox">No themes yet. Capture observations, then synthesise them or add themes by hand.</div>}
      {data.themes.length > 0 && <div className="chipbar">{chips.map((c) => <span key={c} className={`fchip ${c === filter ? "on" : ""}`} onClick={() => setFilter(c)}>{c}{c !== "All" ? ` · ${counts(c)}` : ""}</span>)}</div>}
      {filtered.map((t) => {
        const src = data.observations.filter((o) => o.linkedItemName.toLowerCase() === t.linkedItemName.toLowerCase());
        const grps = [...new Set(src.map((o) => o.focusGroupId).filter((x): x is string => !!x))].map((g) => groupName.get(g)).filter(Boolean);
        return (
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
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line-2)" }}>
              <b style={{ color: "var(--pine)" }}>Raised in:</b> {grps.length ? `${grps.join(", ")} · ${src.length} observation${src.length > 1 ? "s" : ""}` : "—"}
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
                <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Verdict <select style={sel} value={t.surveyRelation ?? ""} onChange={(e) => update(t.id, { surveyRelation: e.target.value })}><option value="">—</option>{REL_OPTS.map((o) => <option key={o}>{o}</option>)}</select></label>
                <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Root cause <select style={sel} value={t.rootCause} onChange={(e) => update(t.id, { rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></label>
                <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Severity <select style={sel} value={t.severity} onChange={(e) => update(t.id, { severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></label>
                {data.probeFindings.length > 0 && <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Tested finding <select style={sel} value={t.surveyFinding ?? ""} onChange={(e) => update(t.id, { surveyFinding: e.target.value })}><option value="">—</option>{data.probeFindings.map((f) => <option key={f}>{f}</option>)}</select></label>}
              </div>
            )}
          </div>
        );
      })}
      {data.themes.length > 0 && <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 6 }}>Contradictions are held for review before they drive spend; net-new themes route to framework review and stay qualitative this cycle. The verdict is a facilitator judgement — AI-assisted, human-confirmed — not a computed result.</p>}
    </>
  );
}
