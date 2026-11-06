"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { DEFAULT_PARTICIPANT_ROLE, DIRECTIONS, ROOT_CAUSES, SEVERITIES, VERDICTS, mergeInvite, sameItem } from "@/lib/fgd/rules";

export interface FGDGroup { id: string; name: string; facilitatorName: string | null; coFacilitatorName: string | null; location: string | null; date: string; time: string; status: string; invited: boolean; observationCount: number }
export interface FGDParticipantRow { id: string; employeeId?: string | null; name: string; department: string | null; jobLevel: string | null; role: string | null; email: string | null; focusGroupId: string | null }
export interface FGDObservation { id: string; focusGroupId: string | null; linkedItemName: string; linkedItemType: string; direction: string; rootCause: string; severity: string; note: string; source: string; lockedBy: string | null }
export interface FGDTheme {
  id: string; name: string; linkedItemType: string; linkedItemName: string; severity: string; rootCause: string;
  evidence: string[]; affected: string | null; departments: string[]; roles: string[]; levels: string[];
  surveyFinding: string | null; focusGroupFinding: string | null; surveyRelation: string | null; status: string; reclassified: boolean;
}

export interface FGDData {
  ai: { available: boolean; reason: string | null; control: string };
  aiExtract: { available: boolean; reason: string | null; control: string };
  canManage: boolean;
  orgName: string;
  cycleName: string;
  participantFile: string | null;
  /** Survey Analysis → focus-group hand-off (Survey.agendaJson). */
  agenda: { question: string; item: string; gap: number | null; criticality: string | null; headcount: number | null; reason: string }[];
  agendaSentAt: string | null;
  probeFindings: string[];
  canonicalItems: string[];
  departments: string[];
  invite: { template: string; durationMinutes: number };
  targetSize: number;
  /** Active employees for the "From employees" picker (empty unless canManage). */
  employees: { id: string; name: string; department: string | null; role: string | null; jobLevel: string | null; email: string | null }[];
  roster: FGDParticipantRow[];
  groups: FGDGroup[];
  observations: FGDObservation[];
  themes: FGDTheme[];
}

type Draft = { linkedItemName: string; direction: string; rootCause: string; severity: string; note: string; modified?: boolean };

const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 7, outline: 0, background: "#fff", width: "100%" };
const lab: React.CSSProperties = { fontSize: 11, color: "var(--muted)", fontWeight: 600, marginBottom: 4 };
const warnBox: React.CSSProperties = { fontSize: 12.5, color: "var(--brass-700)", fontWeight: 600, padding: "10px 12px", background: "var(--brass-050)", border: "1px solid var(--brass-200)", borderRadius: 9 };
const gnum = (g: { name: string }) => g.name.replace(/^Group\s*/i, "") || g.name;
const stCls = (s: string) => s.toLowerCase();

async function fgd(body: Record<string, unknown>): Promise<{ error?: string; needsConfirm?: boolean } & Record<string, unknown>> {
  const res = await fetch("/api/fgd", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ error: `Request failed (HTTP ${res.status})` }));
}

function Kpi({ lab: l, val, sub }: { lab: string; val: React.ReactNode; sub: string }) {
  return <div className="kpi"><div className="lab">{l}</div><div className="val">{val}<small> {sub}</small></div></div>;
}
function Msg({ err, msg }: { err: string | null; msg: string | null }) {
  return <>
    {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
    {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ fontWeight: 700, color: "var(--g-ok)" }}>✓ {msg}</span></div>}
  </>;
}

export function FGDClient({ data }: { data: FGDData }) {
  const [tab, setTab] = useState<"participants" | "groups" | "themes">("participants");
  const [group, setGroup] = useState<string | null>(data.groups[0]?.id ?? null);
  const [capture, setCapture] = useState<string | null>(null); // group whose notes are open
  const [showAgenda, setShowAgenda] = useState(false);
  // Local roster so KPIs and member lists update immediately on add / assign (server refresh follows).
  const [roster, setRoster] = useState(data.roster);
  useEffect(() => setRoster(data.roster), [data.roster]);
  const groupId = data.groups.some((g) => g.id === group) ? group : data.groups[0]?.id ?? null;
  const captureGroup = data.groups.find((g) => g.id === capture) ?? null;

  return (
    <>
      <div className="ph"><div><h1 className="serif">Focus Groups</h1><p>The qualitative channel: a client-selected sample of the workforce in mixed cross-functional groups, run in person, then synthesised and triangulated against the survey.</p></div></div>
      <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "var(--brass-200)", flexWrap: "wrap" }}>
        <Icon name="sliders" size={16} />
        <div style={{ flex: 1, minWidth: 240 }}><b>These groups probe the survey&apos;s findings.</b> The survey analysis flagged the gaps; the focus groups test <i>why</i> each exists — confirming (corroborate), reinterpreting (contradict), or adding (extend).</div>
        <button className="btn ghost" style={{ padding: "6px 11px" }} onClick={() => setShowAgenda(!showAgenda)}>Gaps-to-probe agenda{data.agenda.length ? ` · ${data.agenda.length}` : ""} {showAgenda ? "▾" : "▸"}</button>
        <Link href="/survey" className="expandbtn" style={{ textDecoration: "none" }}>Open Survey Analysis ›</Link>
      </div>
      {showAgenda && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Gaps to probe — handed off from Survey Analysis</h3>{data.agendaSentAt ? <span className="chip">sent {data.agendaSentAt}</span> : <span className="chip brass">not yet sent</span>}</div>
          {data.agenda.length === 0
            ? <p style={{ color: "var(--muted)", fontSize: 12.5, margin: 0 }}>No agenda has been handed off yet. Build and send it from <Link href="/survey">Survey Analysis</Link> — its probe questions and the reason each finding was chosen appear here.</p>
            : <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>{data.agenda.map((a, i) => (
              <div key={i} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", background: "#fff" }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--brass)", marginBottom: 4 }}>{a.item}{a.gap != null ? ` · gap ${a.gap}` : ""}{a.criticality ? ` · ${a.criticality}` : ""}{a.headcount != null ? ` · ${a.headcount} people` : ""}</div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)", marginBottom: 6 }}>&ldquo;{a.question}&rdquo;</div>
                {a.reason && <div style={{ fontSize: 12, color: "var(--muted)" }}><b>Why:</b> {a.reason}</div>}
              </div>
            ))}</div>}
        </div>
      )}
      <div className="tabs">
        <button className={tab === "participants" ? "on" : ""} onClick={() => setTab("participants")}>Participants</button>
        <button className={tab === "groups" ? "on" : ""} onClick={() => setTab("groups")}>Groups &amp; schedule</button>
        <button className={tab === "themes" ? "on" : ""} onClick={() => setTab("themes")}>Themes &amp; triangulation</button>
      </div>
      {tab === "participants" ? <ParticipantsTab data={data} roster={roster} setRoster={setRoster} />
        : tab === "groups" ? (captureGroup
          ? <CaptureView data={data} grp={captureGroup} onBack={() => setCapture(null)} />
          : <GroupsTab data={data} roster={roster} groupId={groupId} setGroupId={setGroup} onCapture={setCapture} goParticipants={() => setTab("participants")} />)
        : <ThemesTab data={data} />}
    </>
  );
}

// ------------------------------------------------------------ Participants
function ParticipantsTab({ data, roster, setRoster }: { data: FGDData; roster: FGDParticipantRow[]; setRoster: (r: FGDParticipantRow[]) => void }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"employees" | "bulk" | "manual">("employees");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ file: File; rows: number; valid: number; noName: number; duplicates: number; noEmail: string[] } | null>(null);
  const [person, setPerson] = useState({ name: "", department: "", role: "", email: "" });
  const [target, setTarget] = useState(data.targetSize);

  const N = roster.length;
  const G = data.groups.length;
  const assigned = roster.filter((p) => p.focusGroupId && data.groups.some((g) => g.id === p.focusGroupId)).length;
  const unassigned = N - assigned;
  const targetTotal = (G || Math.max(1, Math.ceil(N / Math.max(1, target)))) * target;
  const needGroups = Math.max(0, Math.ceil(N / Math.max(1, target)) - G);

  // Bulk upload — step 1 validates and reports "N rows detected"; step 2 loads (appends).
  async function upload(f: File, confirm: boolean) {
    setBusy(true); setErr(null); setMsg(null);
    const fd = new FormData(); fd.append("file", f); if (confirm) fd.append("confirm", "true");
    const res = await fetch("/api/fgd/participants", { method: "POST", body: fd });
    const d = await res.json().catch(() => ({ error: `Upload failed (HTTP ${res.status})` }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Upload failed"); setPreview(null); return; }
    if (d.preview) { setPreview({ file: f, rows: d.rows, valid: d.valid, noName: d.noName, duplicates: d.duplicates, noEmail: d.noEmail ?? [] }); return; }
    setPreview(null);
    setMsg(`${d.participants} participants added${d.linked ? ` · ${d.linked} matched to employee records` : ""} — each starts unassigned.`);
    router.refresh();
  }
  function onFile(e: React.ChangeEvent<HTMLInputElement>) { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f, false); }

  async function addPerson() {
    setErr(null); setMsg(null);
    if (!person.name.trim()) { setErr("Name is required — a participant without a name can't be added."); return; }
    if (!person.email.trim()) { setErr("Email is required so the participant can be invited."); return; }
    setBusy(true);
    const d = await fgd({ action: "addParticipant", ...person });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    setRoster([...roster, { id: String(d.id), name: person.name.trim(), department: person.department || null, jobLevel: null, role: person.role.trim() || DEFAULT_PARTICIPANT_ROLE, email: person.email.trim(), focusGroupId: null }]);
    setMsg(`${person.name.trim()} added — unassigned.`);
    setPerson({ name: "", department: person.department, role: "", email: "" });
    router.refresh();
  }
  async function addEmployees(ids: string[]) {
    setBusy(true); setErr(null); setMsg(null);
    const d = await fgd({ action: "addEmployees", employeeIds: ids });
    setBusy(false);
    if (d.error) { setErr(d.error); return false; }
    setMsg(`${d.added} participant${d.added === 1 ? "" : "s"} added${d.skipped ? ` · ${d.skipped} already listed (skipped)` : ""} — each starts unassigned.`);
    router.refresh();
    return true;
  }
  async function assign(pid: string, gid: string) {
    setRoster(roster.map((p) => (p.id === pid ? { ...p, focusGroupId: gid || null } : p)));
    const d = await fgd({ action: "assignParticipant", participantId: pid, focusGroupId: gid });
    if (d.error) setErr(d.error);
    router.refresh();
  }
  async function remove(pid: string) {
    setRoster(roster.filter((p) => p.id !== pid));
    await fgd({ action: "removeParticipant", participantId: pid }); router.refresh();
  }
  async function autoFill() {
    setBusy(true); setErr(null); setMsg(null);
    const d = await fgd({ action: "autoFill" });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    setMsg(`${d.assigned} participants placed across ${G} groups — existing assignments unchanged.`);
    router.refresh();
  }
  async function addGroups(count?: number) {
    setBusy(true); setErr(null);
    const d = await fgd(count ? { action: "createGroups", count } : { action: "addGroup" });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }
  async function saveTarget(n: number) {
    if (n === data.targetSize) return;
    const d = await fgd({ action: "setTargetSize", targetSize: n });
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }

  const numInp: React.CSSProperties = { width: 80, fontFamily: "inherit", fontSize: 14, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8, outline: 0 };

  return (
    <>
      <div className="anchornote"><Icon name="sliders" size={16} /><div><b>Focus groups are a selective sample — not the whole workforce.</b> Add the employees chosen for the focus groups by bulk upload or one by one, then place them into mixed cross-functional groups.</div></div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        <Kpi lab="Participants listed" val={N} sub={`of ${targetTotal} target`} />
        <Kpi lab="Assigned" val={assigned} sub="in a group" />
        <Kpi lab="Unassigned" val={unassigned} sub={unassigned ? "to place" : "all placed"} />
        <Kpi lab="Groups" val={`${G} × ${target}`} sub="target size" />
      </div>
      <Msg err={err} msg={msg} />

      {data.canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Add participants</h3>
            <div className="seg"><button className={mode === "employees" ? "on" : ""} onClick={() => setMode("employees")}>From employees</button><button className={mode === "bulk" ? "on" : ""} onClick={() => setMode("bulk")}>Bulk upload</button><button className={mode === "manual" ? "on" : ""} onClick={() => setMode("manual")}>Manual entry</button></div>
          </div>
          {mode === "employees" ? (
            <EmployeePicker data={data} roster={roster} busy={busy} onAdd={addEmployees} />
          ) : mode === "bulk" ? (
            <>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Excel or CSV with columns <b>name</b>, <b>department</b>, <b>role</b>, <b>email</b>. The file is validated first; nothing loads until you confirm. Uploading adds to the list — existing participants and groups are kept.</p>
              {!preview ? (
                <div style={{ border: "2px dashed var(--line)", borderRadius: 11, padding: 22, textAlign: "center", background: "var(--paper)" }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>Drop the participant file, or browse</div>
                  <div style={{ fontSize: 12.5, color: "var(--muted)" }}>.xlsx / .csv · selected focus-group participants only{data.participantFile ? ` · last: ${data.participantFile}` : ""}</div>
                  <input ref={fileRef} type="file" accept=".xlsx,.csv" style={{ display: "none" }} onChange={onFile} />
                  <button className="btn ghost" style={{ marginTop: 12 }} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? "Checking…" : "Browse files"}</button>
                </div>
              ) : (
                <div style={{ border: "1px solid var(--line)", borderRadius: 11, padding: "14px 16px", background: "var(--pine-050)" }}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{preview.rows} rows detected in {preview.file.name}</div>
                  <div style={{ fontSize: 12.5, color: "#33403a" }}>
                    {preview.valid} new participant{preview.valid !== 1 ? "s" : ""} ready to load
                    {preview.noName ? ` · ${preview.noName} row${preview.noName > 1 ? "s" : ""} without a name skipped` : ""}
                    {preview.duplicates ? ` · ${preview.duplicates} already listed (skipped)` : ""}
                  </div>
                  {preview.noEmail.length > 0 && <div style={{ ...warnBox, marginTop: 8 }}>No email — cannot invite: {preview.noEmail.join(", ")}</div>}
                  <div style={{ display: "flex", gap: 8, marginTop: 12, justifyContent: "flex-end" }}>
                    <button className="btn ghost" disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
                    <button className="btn" disabled={busy || !preview.valid} onClick={() => upload(preview.file, true)}>{busy ? "Loading…" : `Load ${preview.valid} participants`}</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Name and email are required (email is needed for the invitation). Role defaults to &ldquo;Participant&rdquo;. Each person starts unassigned.</p>
              <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1.2fr 1fr 1.4fr auto", gap: 10, alignItems: "end" }}>
                <div><div style={lab}>Name *</div><input style={inp} value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} placeholder="Full name" /></div>
                <div><div style={lab}>Department</div><select style={inp} value={person.department} onChange={(e) => setPerson({ ...person, department: e.target.value })}><option value="">—</option>{data.departments.map((d) => <option key={d}>{d}</option>)}</select></div>
                <div><div style={lab}>Role</div><input style={inp} value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })} placeholder={DEFAULT_PARTICIPANT_ROLE} /></div>
                <div><div style={lab}>Email *</div><input style={inp} type="email" value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} placeholder="name@company.com" /></div>
                <button className="btn" disabled={busy} onClick={addPerson}>+ Add person</button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Groups</h3><span className="chip">{G} group{G !== 1 ? "s" : ""} × {target} target size</span></div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 14, flexWrap: "wrap" }}>
          <div><div style={lab}>Target group size</div><input type="number" min={2} max={50} disabled={!data.canManage} value={target} onChange={(e) => setTarget(Math.max(2, Math.round(+e.target.value || 2)))} onBlur={() => saveTarget(target)} style={numInp} /></div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", paddingBottom: 8 }}>{N} participants → {Math.max(1, Math.ceil(N / Math.max(1, target)))} groups of ~{target}</div>
          {data.canManage && <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            {needGroups > 0 && <button className="btn ghost" disabled={busy} onClick={() => addGroups(G + needGroups)}>Add {needGroups} group{needGroups > 1 ? "s" : ""} to fit</button>}
            <button className="btn ghost" disabled={busy} onClick={() => addGroups()}>+ Add group</button>
          </div>}
        </div>
      </div>

      <div className="card pad0">
        <div style={{ padding: "16px 20px 12px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: 1 }}><h3>Participants &amp; group assignment</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>Pick a group for each person. Unassigned rows are highlighted. Auto-fill places only the unassigned, never moving anyone you placed.</p></div>
          {data.canManage && (unassigned > 0
            ? <button className="btn" disabled={busy || !G} title={G ? "" : "Add a group first"} onClick={autoFill}>Auto-fill {unassigned} remaining (mixed)</button>
            : N > 0 && <span className="chip">all assigned</span>)}
        </div>
        <div style={{ maxHeight: 480, overflow: "auto" }}>
          <table><thead><tr><th>Name</th><th>Department</th><th>Role</th><th>Email</th><th>Group</th><th></th></tr></thead>
            <tbody>{N ? roster.map((p) => {
              const un = !p.focusGroupId || !data.groups.some((g) => g.id === p.focusGroupId);
              return (
                <tr key={p.id} style={un ? { background: "#fdf6e8" } : undefined}>
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td><span className="pill">{p.department || "—"}</span></td>
                  <td style={{ color: "var(--muted)" }}>{p.role || DEFAULT_PARTICIPANT_ROLE}</td>
                  <td style={{ fontSize: 12 }}>{p.email || <span style={{ color: "var(--g-hi)", fontWeight: 600 }}>no email</span>}</td>
                  <td>
                    <select disabled={!data.canManage} value={un ? "" : p.focusGroupId!} onChange={(e) => assign(p.id, e.target.value)} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 9px", border: `1px solid ${un ? "#e8c98a" : "var(--line)"}`, borderRadius: 7, background: un ? "#fdf1dc" : "#fff", outline: 0, cursor: "pointer" }}>
                      <option value="">— Unassigned —</option>
                      {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                  </td>
                  <td style={{ textAlign: "right" }}>{data.canManage && <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => remove(p.id)}>Remove</button>}</td>
                </tr>
              );
            }) : <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 24 }}>No participants yet — pick them from the employee list, or add by bulk upload or manual entry.</td></tr>}</tbody></table>
        </div>
      </div>
    </>
  );
}

// Search / filter the employee list, tick people, add them in one go. Already-listed employees are shown but disabled.
function EmployeePicker({ data, roster, busy, onAdd }: { data: FGDData; roster: FGDParticipantRow[]; busy: boolean; onAdd: (ids: string[]) => Promise<boolean> }) {
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const listedIds = new Set(roster.map((p) => p.employeeId).filter(Boolean));
  const listedEmails = new Set(roster.map((p) => (p.email ?? "").toLowerCase()).filter(Boolean));
  const isListed = (e: FGDData["employees"][number]) => listedIds.has(e.id) || (!!e.email && listedEmails.has(e.email.toLowerCase()));
  const needle = q.trim().toLowerCase();
  const shown = data.employees.filter((e) => (!dept || e.department === dept) && (!needle || [e.name, e.role, e.email, e.jobLevel].some((v) => v?.toLowerCase().includes(needle))));
  const selectable = shown.filter((e) => !isListed(e));
  const allOn = selectable.length > 0 && selectable.every((e) => picked.has(e.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setPicked((s) => { const n = new Set(s); selectable.forEach((e) => (allOn ? n.delete(e.id) : n.add(e.id))); return n; });
  async function add() { if (await onAdd([...picked])) setPicked(new Set()); }

  if (!data.employees.length) return <p style={{ color: "var(--muted)", fontSize: 12.5, margin: 0 }}>No employee records yet — import employees first, or use bulk upload / manual entry.</p>;
  return (
    <>
      <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Search the employee list, tick the people chosen for the focus groups and add them. Each starts unassigned; people already listed can&apos;t be picked again.</p>
      <div style={{ display: "flex", gap: 10, marginBottom: 10, alignItems: "end" }}>
        <div style={{ flex: 2 }}><div style={lab}>Search</div><input style={inp} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, role, email or level" /></div>
        <div style={{ flex: 1 }}><div style={lab}>Department</div><select style={inp} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{data.departments.map((d) => <option key={d}>{d}</option>)}</select></div>
        <button className="btn" disabled={busy || !picked.size} onClick={add}>{busy ? "Adding…" : picked.size ? `Add ${picked.size} selected` : "Add selected"}</button>
      </div>
      <div style={{ maxHeight: 320, overflow: "auto", border: "1px solid var(--line)", borderRadius: 9 }}>
        <table><thead><tr>
          <th style={{ width: 32 }}><input type="checkbox" checked={allOn} disabled={!selectable.length} onChange={toggleAll} title="Select all shown" /></th>
          <th>Name</th><th>Department</th><th>Role</th><th>Level</th><th>Email</th>
        </tr></thead>
          <tbody>{shown.length ? shown.map((e) => {
            const listed = isListed(e);
            return (
              <tr key={e.id} style={{ opacity: listed ? 0.55 : 1 }}>
                <td><input type="checkbox" checked={listed || picked.has(e.id)} disabled={listed} onChange={() => toggle(e.id)} /></td>
                <td style={{ fontWeight: 600 }}>{e.name}{listed && <span className="chip" style={{ marginLeft: 6 }}>listed</span>}</td>
                <td><span className="pill">{e.department || "—"}</span></td>
                <td style={{ color: "var(--muted)" }}>{e.role || "—"}</td>
                <td style={{ color: "var(--muted)" }}>{e.jobLevel || "—"}</td>
                <td style={{ fontSize: 12 }}>{e.email || <span style={{ color: "var(--g-hi)", fontWeight: 600 }}>no email</span>}</td>
              </tr>
            );
          }) : <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 18 }}>No employees match.</td></tr>}</tbody></table>
      </div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>{shown.length} of {data.employees.length} employees shown · {picked.size} selected</div>
    </>
  );
}

// ------------------------------------------------------------ Groups & schedule
function GroupsTab({ data, roster, groupId, setGroupId, onCapture, goParticipants }: { data: FGDData; roster: FGDParticipantRow[]; groupId: string | null; setGroupId: (id: string) => void; onCapture: (id: string) => void; goParticipants: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [noEmail, setNoEmail] = useState<string[]>([]);
  const [editTpl, setEditTpl] = useState(false);
  const [tpl, setTpl] = useState(data.invite.template);
  const [dur, setDur] = useState(data.invite.durationMinutes);

  async function addGroup() {
    setBusy(true); setErr(null);
    const d = await fgd({ action: "addGroup" });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    if (d.id) setGroupId(String(d.id));
    router.refresh();
  }
  const addBtn = data.canManage && <button className="btn ghost" style={{ padding: "6px 10px" }} disabled={busy} onClick={addGroup}>+ Add group</button>;

  if (!data.groups.length) return (
    <div className="card" style={{ textAlign: "center", padding: "44px 20px" }}>
      <div style={{ fontFamily: "'Fraunces',serif", fontSize: 19, fontWeight: 600, marginBottom: 6 }}>No groups yet</div>
      <p style={{ color: "var(--muted)", fontSize: 13, margin: "0 0 16px" }}>Add a group, then place participants into it from the Participants tab.</p>
      <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>{addBtn}<button className="btn" onClick={goParticipants}>Go to participants</button></div>
      {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
    </div>
  );
  const grp = data.groups.find((g) => g.id === groupId) ?? data.groups[0];
  const members = roster.filter((p) => p.focusGroupId === grp.id);
  const depMix = [...new Set(members.map((m) => m.department).filter(Boolean))];
  const missingEmail = members.filter((m) => !m.email).map((m) => m.name);
  const scheduled = !!(grp.date && grp.time && grp.location);
  const facilitator = [grp.facilitatorName, grp.coFacilitatorName].filter(Boolean).join(" & ");
  const ro = !data.canManage;

  async function setField(field: string, value: string) {
    const prev = ({ date: grp.date, time: grp.time, location: grp.location ?? "", facilitatorName: grp.facilitatorName ?? "", coFacilitatorName: grp.coFacilitatorName ?? "" } as Record<string, string>)[field];
    if ((prev ?? "") === value) return;
    const d = await fgd({ action: "scheduleGroup", focusGroupId: grp.id, [field]: value });
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }
  async function invite() {
    setBusy(true); setErr(null); setMsg(null);
    const d = await fgd({ action: "sendInvites", focusGroupId: grp.id });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    setNoEmail((d.noEmail as string[]) ?? []);
    setMsg(`${grp.invited ? "Invites re-sent" : "Invites sent"} to ${d.invited} member${d.invited === 1 ? "" : "s"} of ${grp.name}.`);
    router.refresh();
  }
  async function markDone(done: boolean) {
    setBusy(true); setErr(null);
    const d = await fgd({ action: "markDone", focusGroupId: grp.id, done });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }
  async function removeGroup() {
    const d = await fgd({ action: "deleteGroup", focusGroupId: grp.id });
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }
  async function saveTpl() {
    setBusy(true); setErr(null);
    const d = await fgd({ action: "saveInviteTemplate", template: tpl, durationMinutes: dur });
    setBusy(false);
    if (d.error) { setErr(d.error); return; }
    setEditTpl(false); setMsg("Invite template saved."); router.refresh();
  }
  const preview = mergeInvite(editTpl ? tpl : data.invite.template, { name: "[name]", cycle: data.cycleName, duration: editTpl ? dur : data.invite.durationMinutes, date: grp.date, time: grp.time, location: grp.location ?? "", facilitator });

  return (
    <>
      <Msg err={err} msg={msg} />
      <div className="grid" data-cols style={{ gridTemplateColumns: "300px 1fr", alignItems: "start" }}>
        <div className="card">
          <div className="cardhead"><h3>Groups</h3>{addBtn}</div>
          <div style={{ display: "grid", gap: 8 }}>{data.groups.map((g) => {
            const n = roster.filter((p) => p.focusGroupId === g.id).length;
            return (
              <div key={g.id} className={`groupitem ${g.id === grp.id ? "on" : ""}`} onClick={() => { setGroupId(g.id); setNoEmail([]); setMsg(null); }}>
                <div className="gid">G{gnum(g)}</div>
                <div><div style={{ fontWeight: 600, fontSize: 13 }}>{g.name}</div><div className="gmeta">{n} member{n !== 1 ? "s" : ""} · {g.date || "no date"}</div></div>
                <span className={`stpill ${stCls(g.status)}`}>{g.status}</span>
              </div>
            );
          })}</div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line-2)" }}>{roster.filter((p) => p.focusGroupId).length} of {roster.length} participants placed across {data.groups.length} groups.</div>
        </div>

        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>{grp.name}</h3>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span className={`stpill ${stCls(grp.status)}`}>{grp.status}</span>
                {data.canManage && (grp.status === "Done"
                  ? <button className="expandbtn" disabled={busy} onClick={() => markDone(false)}>Reopen</button>
                  : <button className="btn ghost" style={{ padding: "5px 10px" }} disabled={busy} onClick={() => markDone(true)}>Mark done</button>)}
                <button className="btn" style={{ padding: "5px 11px" }} onClick={() => onCapture(grp.id)}>Capture notes · {grp.observationCount}</button>
              </span>
            </div>
            <div key={grp.id} style={{ display: "contents" }}>
              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1.5fr", gap: 12, marginBottom: 12 }}>
                <div><div style={lab}>Date</div><input type="date" disabled={ro} defaultValue={grp.date} onChange={(e) => setField("date", e.target.value)} style={inp} /></div>
                <div><div style={lab}>Time</div><input type="time" disabled={ro} defaultValue={grp.time} onBlur={(e) => setField("time", e.target.value)} style={inp} /></div>
                <div><div style={lab}>Location (in person)</div><input type="text" disabled={ro} placeholder="e.g. Site A · Board Room" defaultValue={grp.location ?? ""} onBlur={(e) => setField("location", e.target.value)} style={inp} /></div>
              </div>
              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div><div style={lab}>Facilitator</div><input type="text" disabled={ro} placeholder="Facilitator name" defaultValue={grp.facilitatorName ?? ""} onBlur={(e) => setField("facilitatorName", e.target.value)} style={inp} /></div>
                <div><div style={lab}>Co-facilitator <span style={{ color: "var(--muted-2)", fontWeight: 400 }}>· optional</span></div><input type="text" disabled={ro} placeholder="Co-facilitator name" defaultValue={grp.coFacilitatorName ?? ""} onBlur={(e) => setField("coFacilitatorName", e.target.value)} style={inp} /></div>
              </div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>Members</h3><span className="chip">{members.length} members across {depMix.length} departments</span></div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Members are managed from the Participants tab.</p>
            {members.length
              ? <div>{members.map((m) => <span key={m.id} className="memchip">{m.name} <span className="dep">{m.department || "—"}</span></span>)}</div>
              : <div style={{ color: "var(--muted)", fontSize: 12.5 }}>No members yet. {data.canManage && !grp.observationCount && <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={removeGroup}>Remove this empty group</button>}</div>}
          </div>

          <div className="card">
            <div className="cardhead"><h3>Invite</h3>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {grp.invited && <span className="livebadge"><Icon name="bell" size={13} /> Invites sent</span>}
                {data.canManage && !editTpl && <button className="expandbtn" onClick={() => { setTpl(data.invite.template); setDur(data.invite.durationMinutes); setEditTpl(true); }}>Edit template</button>}
              </span>
            </div>
            {!scheduled && <div style={{ ...warnBox, margin: "-6px 0 12px" }}>Set the date, time and location above to enable invites.</div>}
            {editTpl ? (
              <div style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", gap: 12, alignItems: "flex-end", marginBottom: 8 }}>
                  <div><div style={lab}>Session duration (minutes)</div><input type="number" min={15} max={480} value={dur} onChange={(e) => setDur(Math.round(+e.target.value || 60))} style={{ ...inp, width: 110 }} /></div>
                  <div style={{ fontSize: 11.5, color: "var(--muted)", paddingBottom: 8 }}>Placeholders: [name] [cycle] [duration] [date] [time] [location] [facilitator]</div>
                </div>
                <textarea value={tpl} onChange={(e) => setTpl(e.target.value)} style={{ ...inp, minHeight: 190, lineHeight: 1.5, resize: "vertical" }} />
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
                  <button className="btn ghost" onClick={() => setEditTpl(false)}>Cancel</button>
                  <button className="btn" disabled={busy} onClick={saveTpl}>Save template</button>
                </div>
              </div>
            ) : null}
            <div className="emailcard">
              <div className="eh">To: {members.length - missingEmail.length} of {members.length} members · Subject: You&apos;re invited to a focus group — {grp.name}</div>
              <div className="eb" style={{ whiteSpace: "pre-wrap" }}>{preview}</div>
            </div>
            {(noEmail.length > 0 || missingEmail.length > 0) && <div style={{ ...warnBox, marginTop: 12 }}>No email — cannot invite: {(noEmail.length ? noEmail : missingEmail).join(", ")}</div>}
            {data.canManage && (
              <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
                <button className="btn" disabled={!scheduled || busy || members.length === missingEmail.length} onClick={invite}>{grp.invited ? "Resend invites" : "Send invites"}</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------ Capture notes (opened per group)
function ObsFields({ v, set, items }: { v: Draft; set: (d: Draft) => void; items: string[] }) {
  return (
    <>
      <td><select style={inp} value={v.linkedItemName} onChange={(e) => set({ ...v, linkedItemName: e.target.value })}>{!items.includes(v.linkedItemName) && v.linkedItemName !== "net-new" && <option value={v.linkedItemName}>{v.linkedItemName}</option>}{items.map((c) => <option key={c}>{c}</option>)}<option value="net-new">net-new (not in framework)</option></select></td>
      <td><select style={inp} value={v.direction} onChange={(e) => set({ ...v, direction: e.target.value })}>{DIRECTIONS.map((o) => <option key={o}>{o}</option>)}</select></td>
      <td><select style={inp} value={v.rootCause} onChange={(e) => set({ ...v, rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></td>
      <td><select style={inp} value={v.severity} onChange={(e) => set({ ...v, severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></td>
      <td><input style={inp} value={v.note} onChange={(e) => set({ ...v, note: e.target.value })} /></td>
    </>
  );
}

function CaptureView({ data, grp, onBack }: { data: FGDData; grp: FGDGroup; onBack: () => void }) {
  const router = useRouter();
  const [notes, setNotes] = useState("");
  const [obs, setObs] = useState<Draft>({ linkedItemName: data.canonicalItems[0] ?? "net-new", direction: "Gap", rootCause: "Skill or knowledge", severity: "Medium", note: "" });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftEdit, setDraftEdit] = useState<{ i: number; v: Draft } | null>(null);
  const [edit, setEdit] = useState<{ id: string; v: Draft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const groupObs = data.observations.filter((o) => o.focusGroupId === grp.id);

  async function extract() {
    if (notes.trim().length < 15) { setErr("Paste some session notes first."); return; }
    setBusy(true); setErr(null); setMsg(null);
    const res = await fetch("/api/fgd/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes, focusGroupId: grp.id }) });
    const d = await res.json().catch(() => ({ error: `Extract failed (HTTP ${res.status})` }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Extract failed"); return; }
    setDrafts(d.drafts || []); setDraftEdit(null);
    setMsg(`${(d.drafts || []).length} draft observations extracted — Accept, Modify or Discard each.`);
  }
  async function acceptDraft(i: number) {
    const x = drafts[i];
    setErr(null);
    const d = await fgd({ action: "addObservation", focusGroupId: grp.id, ...x, fromAi: true, modified: !!x.modified });
    if (d.error) { setErr(d.error); return; }
    setDrafts(drafts.filter((_, k) => k !== i)); setDraftEdit(null); router.refresh();
  }
  async function acceptAll() {
    setErr(null);
    const d = await fgd({ action: "acceptObservations", focusGroupId: grp.id, items: drafts });
    if (d.error) { setErr(d.error); return; }
    setDrafts([]); setDraftEdit(null); setMsg(`${d.created} observations captured.`); router.refresh();
  }
  async function addObs() {
    if (!obs.linkedItemName || !obs.note.trim()) { setErr("Skill / competency and evidence note are required."); return; }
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
  async function delObs(id: string) {
    const d = await fgd({ action: "deleteObservation", observationId: id });
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }

  const ta: React.CSSProperties = { width: "100%", minHeight: 92, fontFamily: "inherit", fontSize: 12.5, padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 8, outline: 0, resize: "vertical", lineHeight: 1.5 };

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16, flexWrap: "wrap" }}>
        <button className="btn ghost" onClick={onBack}>‹ Back to groups</button>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Capture notes — {grp.name}</div>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{grp.date || "no date"}{grp.time ? ` · ${grp.time}` : ""} · {grp.location || "no location"} · Facilitator: {[grp.facilitatorName, grp.coFacilitatorName].filter(Boolean).join(" & ") || "TBC"}</div>
        </div>
        <span className="chip" style={{ marginLeft: "auto" }}>{groupObs.length} observation{groupObs.length !== 1 ? "s" : ""}</span>
      </div>
      <div className="anchornote"><Icon name="sliders" size={16} /><div>Capture <b>discrete observations</b>, one per point raised. Each maps to a skill or competency and a root cause, and is stamped with this group — that is how themes later trace back to which sessions raised them. <b>No personal names</b> in evidence notes.</div></div>
      <Msg err={err} msg={msg} />

      {data.canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>AI extraction <Icon name="cpu" size={14} style={{ verticalAlign: -2 }} /></h3><span className={`chip ${data.aiExtract.available ? "brass" : ""}`}>{data.aiExtract.available ? `AI · ${data.aiExtract.control}` : "AI unavailable · manual"}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>Paste the raw notes or transcript. The AI returns draft observations — skill/competency, direction, root cause, severity and an evidence note — that you Accept, Modify or Discard.</p>
          {data.aiExtract.reason && <div style={{ ...warnBox, marginBottom: 10 }}>{data.aiExtract.reason}</div>}
          <textarea style={ta} value={notes} disabled={!data.aiExtract.available} onChange={(e) => setNotes(e.target.value)} placeholder={data.aiExtract.available ? "Paste session notes…" : "Unavailable — capture observations manually below."} />
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}><button className="btn" disabled={busy || !data.aiExtract.available} onClick={extract}>{busy ? "Extracting…" : "Extract observations with AI"}</button></div>
          {drafts.length > 0 && (
            <div className="card pad0" style={{ border: "1px solid var(--line)", marginTop: 14 }}>
              <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "space-between" }}><span style={{ fontWeight: 600, fontSize: 13 }}>{drafts.length} draft observations</span><button className="btn" style={{ padding: "5px 11px" }} disabled={!!draftEdit} onClick={acceptAll}>Accept all</button></div>
              <table><thead><tr><th>Skill / competency</th><th>Direction</th><th>Root cause</th><th>Severity</th><th>Evidence note</th><th></th></tr></thead>
                <tbody>{drafts.map((x, i) => draftEdit?.i === i ? (
                  <tr key={i} style={{ background: "var(--brass-050)" }}>
                    <ObsFields v={draftEdit.v} items={data.canonicalItems} set={(v) => setDraftEdit({ i, v })} />
                    <td style={{ whiteSpace: "nowrap" }}><button className="expandbtn" onClick={() => { setDrafts(drafts.map((d, k) => (k === i ? { ...draftEdit.v, modified: true } : d))); setDraftEdit(null); }}>Save</button> <button className="expandbtn" style={{ color: "var(--muted)" }} onClick={() => setDraftEdit(null)}>Cancel</button></td>
                  </tr>
                ) : (
                  <tr key={i} style={{ background: "var(--pine-050)" }}>
                    <td style={{ fontWeight: 600 }}>{x.linkedItemName}{x.modified && <span className="customtag">modified</span>}</td><td><span className="pill">{x.direction}</span></td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{x.rootCause}</td><td>{x.severity}</td><td style={{ color: "#33403a", fontSize: 12.5 }}>{x.note}</td>
                    <td style={{ whiteSpace: "nowrap" }}><button className="expandbtn" onClick={() => acceptDraft(i)}>Accept</button> <button className="expandbtn" onClick={() => setDraftEdit({ i, v: { ...x } })}>Modify</button> <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => setDrafts(drafts.filter((_, k) => k !== i))}>Discard</button></td>
                  </tr>
                ))}</tbody></table>
              <div style={{ padding: "10px 16px", fontSize: 11.5, color: "var(--muted-2)" }}>Each accepted draft becomes a captured observation stamped with {grp.name}. AI is a draft — you confirm each one.</div>
            </div>
          )}
        </div>
      )}

      {data.canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Manual entry</h3></div>
          <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1.2fr .8fr", gap: 10, marginBottom: 10 }}>
            <div><div style={lab}>Skill / competency</div><select style={inp} value={obs.linkedItemName} onChange={(e) => setObs({ ...obs, linkedItemName: e.target.value })}>{data.canonicalItems.map((c) => <option key={c}>{c}</option>)}<option value="net-new">net-new (not in framework)</option></select></div>
            <div><div style={lab}>Direction</div><select style={inp} value={obs.direction} onChange={(e) => setObs({ ...obs, direction: e.target.value })}>{DIRECTIONS.map((o) => <option key={o}>{o}</option>)}</select></div>
            <div><div style={lab}>Root cause</div><select style={inp} value={obs.rootCause} onChange={(e) => setObs({ ...obs, rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></div>
            <div><div style={lab}>Severity</div><select style={inp} value={obs.severity} onChange={(e) => setObs({ ...obs, severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
            <div style={{ flex: 1 }}><div style={lab}>Evidence note (no personal names)</div><input style={inp} value={obs.note} onChange={(e) => setObs({ ...obs, note: e.target.value })} placeholder="What was said / observed" /></div>
            <button className="btn" onClick={addObs}>+ Add observation</button>
          </div>
        </div>
      )}

      <div className="card pad0">
        <div style={{ padding: "16px 20px 12px" }}><h3>Captured observations · {grp.name}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>Editable and deletable until synthesis — once a theme covers an observation&apos;s item it is locked.</p></div>
        <table><thead><tr><th>Skill / competency</th><th>Direction</th><th>Root cause</th><th>Severity</th><th>Evidence note</th><th></th></tr></thead>
          <tbody>{groupObs.length ? groupObs.map((o) => edit?.id === o.id ? (
            <tr key={o.id} style={{ background: "var(--pine-050)" }}>
              <ObsFields v={edit.v} items={data.canonicalItems} set={(v) => setEdit({ id: o.id, v })} />
              <td style={{ whiteSpace: "nowrap" }}><button className="expandbtn" onClick={saveEdit}>Save</button> <button className="expandbtn" style={{ color: "var(--muted)" }} onClick={() => setEdit(null)}>Cancel</button></td>
            </tr>
          ) : (
            <tr key={o.id}>
              <td style={{ fontWeight: 600 }}>{o.linkedItemName}{o.source === "ai" && <span className="customtag">AI</span>}</td><td><span className="pill">{o.direction}</span></td><td style={{ color: "var(--muted)", fontSize: 12.5 }}>{o.rootCause}</td><td>{o.severity}</td><td style={{ color: "#33403a", fontSize: 12.5 }}>{o.note || "—"}</td>
              <td style={{ whiteSpace: "nowrap" }}>{data.canManage && (o.lockedBy
                ? <span title={`Synthesised into "${o.lockedBy}"`} style={{ fontSize: 11, color: "var(--muted-2)" }}>locked · synthesised</span>
                : <><button className="expandbtn" onClick={() => setEdit({ id: o.id, v: { linkedItemName: o.linkedItemName, direction: o.direction, rootCause: o.rootCause, severity: o.severity, note: o.note } })}>Edit</button> <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => delObs(o.id)}>Delete</button></>)}</td>
            </tr>
          )) : <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 28 }}>No observations captured yet for this group.</td></tr>}</tbody></table>
      </div>
    </>
  );
}

// ------------------------------------------------------------ Themes & triangulation
function CohortEditor({ t, departments, onSave, onCancel }: { t: FGDTheme; departments: string[]; onSave: (v: { affectedDepartments: string[]; affectedRoles: string[]; affectedLevels: string[] }) => void; onCancel: () => void }) {
  const [deps, setDeps] = useState<string[]>(t.departments);
  const [roles, setRoles] = useState(t.roles.join(", "));
  const [levels, setLevels] = useState(t.levels.join(", "));
  const all = [...new Set([...departments, ...t.departments])].sort();
  const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  return (
    <div style={{ marginTop: 8, padding: "12px 14px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 10 }}>
      <div style={lab}>Affected departments</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>{all.map((d) => {
        const on = deps.includes(d);
        return <span key={d} className={`fchip ${on ? "on" : ""}`} style={{ fontSize: 11.5, padding: "4px 10px" }} onClick={() => setDeps(on ? deps.filter((x) => x !== d) : [...deps, d])}>{d}</span>;
      })}</div>
      <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div><div style={lab}>Affected roles (comma-separated)</div><input style={inp} value={roles} onChange={(e) => setRoles(e.target.value)} /></div>
        <div><div style={lab}>Affected levels (comma-separated)</div><input style={inp} value={levels} onChange={(e) => setLevels(e.target.value)} /></div>
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
        <button className="btn" onClick={() => onSave({ affectedDepartments: deps, affectedRoles: split(roles), affectedLevels: split(levels) })}>Save</button>
      </div>
    </div>
  );
}

function ThemesTab({ data }: { data: FGDData }) {
  const router = useRouter();
  const [filter, setFilter] = useState<string>("All");
  const [synthBusy, setSynthBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [cohortEdit, setCohortEdit] = useState<string | null>(null);
  const [findingEdit, setFindingEdit] = useState<{ id: string; v: string } | null>(null);
  const [nt, setNt] = useState({ name: "", linkedItemName: data.canonicalItems[0] ?? "net-new", rootCause: "Skill or knowledge", severity: "Medium", surveyRelation: "Corroborates", evidence: "", focusGroupFinding: "" });
  const chips = ["All", ...VERDICTS];
  const counts = (rel: string) => rel === "All" ? data.themes.length : data.themes.filter((t) => t.surveyRelation === rel).length;
  const filtered = data.themes.filter((t) => filter === "All" || t.surveyRelation === filter);
  const groupName = new Map(data.groups.map((g) => [g.id, g.name]));

  async function update(themeId: string, patch: Record<string, unknown>) {
    setErr(null);
    const d = await fgd({ action: "updateTheme", themeId, ...patch });
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }
  async function confirm(themeId: string) { await fgd({ action: "confirmTheme", themeId }); router.refresh(); }
  async function addTheme() {
    if (!nt.name.trim()) { setErr("Give the theme a name."); return; }
    setErr(null);
    const d = await fgd({ action: "addTheme", ...nt });
    if (d.error) { setErr(d.error); return; }
    setAdding(false); setNt({ ...nt, name: "", evidence: "", focusGroupFinding: "" }); router.refresh();
  }
  async function propose(t: FGDTheme) {
    // Hand a net-new / Extends theme to the framework amendments queue (framework module API).
    setErr(null); setMsg(null);
    const res = await fetch("/api/framework/amendments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "propose", itemName: t.linkedItemType === "net-new" ? t.name : t.linkedItemName, themeId: t.id, source: "Focus group" }) });
    const d = await res.json().catch(() => ({ error: `Proposal failed (HTTP ${res.status})` }));
    if (!res.ok) { setErr(d.error || "Proposal failed"); return; }
    setMsg(`Framework amendment proposed for "${t.linkedItemType === "net-new" ? t.name : t.linkedItemName}" — pending review in Framework.`);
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
  const sect = (l: string) => <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--muted-2)", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 4 }}>{l}</div>;

  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 18 }}>
        <Kpi lab="Participants" val={data.roster.length} sub="selected" />
        <Kpi lab="Groups" val={data.groups.length} sub="sessions" />
        <Kpi lab="Observations" val={data.observations.length} sub="captured" />
        <Kpi lab="Themes" val={data.themes.length} sub="synthesised" />
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>How each theme relates to the survey</h3><span className="chip">verdict</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Every focus-group theme is checked against what the survey found and given one of three verdicts (an observation&apos;s <i>direction</i> — Gap / Strength / Emerging need — is separate):</p>
        <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
          {verdict("var(--g-ok)", "Corroborates", <>The group <b>confirms</b> the survey. The gap the numbers flagged is real — the finding stands and can drive a training decision.</>)}
          {verdict("var(--g-hi)", "Contradicts", <>The group <b>challenges</b> the survey. The cause is a tool, a process or staffing — training isn&apos;t the fix, so the need is held.</>)}
          {verdict("var(--brass)", "Extends", <>The group <b>adds something new</b> the survey missed — routed to the framework as a proposed amendment.</>)}
        </div>
      </div>

      {data.canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>Synthesise themes</h3><span className={`chip ${data.ai.available ? "brass" : ""}`}><Icon name="cpu" size={13} style={{ verticalAlign: -2, marginRight: 4 }} />{data.ai.available ? `AI · ${data.ai.control}` : "manual"}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>Cluster all <b>{data.observations.length}</b> captured observations across every group into themes, each tagged to a canonical item with a proposed verdict and the cohort it concerns. Themes are drafts — you confirm each one. Observations lock once synthesised.</p>
          {data.ai.reason && <div style={{ ...warnBox, marginBottom: 10 }}>{data.ai.reason}</div>}
          {synthBusy && <div className="complete" style={{ marginBottom: 10 }}><span style={{ fontWeight: 700 }}>Synthesising…</span><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" disabled={synthBusy || !data.ai.available || data.observations.length === 0} onClick={synthesize}>{synthBusy ? "Synthesising…" : "Synthesise observations into themes"}</button>
            <button className="btn ghost" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Add theme manually"}</button>
          </div>
          {adding && (
            <div style={{ marginTop: 12, padding: "14px 16px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1.3fr 1fr 1fr .8fr", gap: 8, marginBottom: 8 }}>
                <div><div style={lab}>Theme</div><input style={inp} value={nt.name} onChange={(e) => setNt({ ...nt, name: e.target.value })} placeholder="e.g. Dashboards exist but nobody was trained" /></div>
                <div><div style={lab}>Skill / competency</div><select style={inp} value={nt.linkedItemName} onChange={(e) => setNt({ ...nt, linkedItemName: e.target.value })}>{data.canonicalItems.map((c) => <option key={c}>{c}</option>)}<option value="net-new">net-new (not in framework)</option></select></div>
                <div><div style={lab}>Verdict</div><select style={inp} value={nt.surveyRelation} onChange={(e) => setNt({ ...nt, surveyRelation: e.target.value })}>{VERDICTS.map((o) => <option key={o}>{o}</option>)}</select></div>
                <div><div style={lab}>Root cause</div><select style={inp} value={nt.rootCause} onChange={(e) => setNt({ ...nt, rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></div>
                <div><div style={lab}>Severity</div><select style={inp} value={nt.severity} onChange={(e) => setNt({ ...nt, severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "flex-end" }}>
                <div><div style={lab}>Focus-group finding</div><input style={inp} value={nt.focusGroupFinding} onChange={(e) => setNt({ ...nt, focusGroupFinding: e.target.value })} placeholder="What the groups concluded, in one line" /></div>
                <div><div style={lab}>Representative quote (no names)</div><input style={inp} value={nt.evidence} onChange={(e) => setNt({ ...nt, evidence: e.target.value })} placeholder="What was said" /></div>
                <button className="btn" onClick={addTheme}>Add theme</button>
              </div>
            </div>
          )}
        </div>
      )}
      <Msg err={err} msg={msg} />

      {data.themes.length === 0 && <div className="emptybox">No themes yet. Capture observations, then synthesise them or add themes by hand.</div>}
      {data.themes.length > 0 && <div className="chipbar">{chips.map((c) => <span key={c} className={`fchip ${c === filter ? "on" : ""}`} onClick={() => setFilter(c)}>{c} · {counts(c)}</span>)}</div>}
      {filtered.map((t) => {
        const src = data.observations.filter((o) => sameItem(o, t));
        const grps = [...new Set(src.map((o) => o.focusGroupId).filter((x): x is string => !!x))].map((g) => groupName.get(g)).filter(Boolean) as string[];
        const raised = grps.map((g) => g.replace(/^Group\s*/i, "")).join(", ");
        const netNew = t.linkedItemType === "net-new";
        return (
          <div className="theme" key={t.id}>
            <div className="th-top">
              {t.surveyRelation ? <span className={`tag ${DIRCLS[t.surveyRelation]}`}>{t.surveyRelation}</span> : <span className="tag" style={{ background: "#eef1ee", color: "var(--muted)" }}>unclassified</span>}
              <span className="th-nm">{t.name}</span>
              {t.reclassified && <span className="customtag" style={{ color: "var(--brass-700)", background: "var(--brass-050)", borderColor: "var(--brass-200)" }}>reclassified</span>}
              <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
                {data.canManage && t.surveyRelation === "Extends" && <button className="btn ghost" style={{ padding: "5px 11px", fontSize: 12 }} onClick={() => propose(t)}>Propose framework amendment</button>}
                {t.status === "confirmed" ? <span className="livebadge">✓ Confirmed</span> : data.canManage && <button className="btn ghost" style={{ padding: "5px 11px", fontSize: 12 }} onClick={() => confirm(t.id)}>Confirm</button>}
              </span>
            </div>
            <div className="th-meta">
              <span>Item: <b style={{ color: "var(--ink)" }}>{netNew ? "net-new, routed to framework" : t.linkedItemName}</b></span>
              <span className="rootcause">Root cause: {t.rootCause}</span>
              <span className="rootcause">Severity: {t.severity}</span>
            </div>
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line-2)", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
              <b style={{ color: "var(--pine)" }}>Affected departments:</b>
              {t.departments.length ? t.departments.map((d) => <span key={d} className="mixtag">{d}</span>) : <span style={{ color: "var(--muted-2)" }}>{t.affected || "—"}</span>}
              {t.roles.length > 0 && <span style={{ color: "var(--muted)" }}>· roles: {t.roles.join(", ")}</span>}
              {t.levels.length > 0 && <span style={{ color: "var(--muted)" }}>· levels: {t.levels.join(", ")}</span>}
              {data.canManage && cohortEdit !== t.id && <button className="expandbtn" onClick={() => setCohortEdit(t.id)}>Edit</button>}
            </div>
            {cohortEdit === t.id && <CohortEditor t={t} departments={data.departments} onCancel={() => setCohortEdit(null)} onSave={async (v) => { await update(t.id, v); setCohortEdit(null); }} />}
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>
              <b style={{ color: "var(--pine)" }}>Raised in:</b> {grps.length ? `Group ${raised} · ${src.length} observation${src.length !== 1 ? "s" : ""}` : `— · ${src.length} observations`}
            </div>
            <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line-2)" }}>
              <div>{sect("Survey finding tested")}<div style={{ fontSize: 12, color: "#33403a" }}>{t.surveyFinding || <span style={{ color: "var(--muted-2)" }}>{netNew ? "Not measured by the survey" : "—"}</span>}</div></div>
              <div>{sect("Focus-group finding")}
                {findingEdit?.id === t.id
                  ? <div style={{ display: "flex", gap: 6 }}><input style={inp} value={findingEdit.v} onChange={(e) => setFindingEdit({ id: t.id, v: e.target.value })} /><button className="expandbtn" onClick={async () => { await update(t.id, { focusGroupFinding: findingEdit.v }); setFindingEdit(null); }}>Save</button><button className="expandbtn" style={{ color: "var(--muted)" }} onClick={() => setFindingEdit(null)}>Cancel</button></div>
                  : <div style={{ fontSize: 12, color: "#33403a" }}>{t.focusGroupFinding || <span style={{ color: "var(--muted-2)" }}>—</span>} {data.canManage && <button className="expandbtn" onClick={() => setFindingEdit({ id: t.id, v: t.focusGroupFinding ?? "" })}>Edit</button>}</div>}
              </div>
            </div>
            {t.evidence.length > 0 && (
              <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line-2)" }}>
                {sect("What was said")}
                {t.evidence.map((o, i) => <div key={i} style={{ fontSize: 12, color: "#33403a", padding: "2px 0 2px 12px", borderLeft: "2px solid var(--line)", marginBottom: 3 }}>&ldquo;{o}&rdquo;</div>)}
              </div>
            )}
            {data.canManage && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--line-2)", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--muted)" }}>Reclassify:</span>
                <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Verdict <select style={sel} value={t.surveyRelation ?? ""} onChange={(e) => update(t.id, { surveyRelation: e.target.value })}><option value="">—</option>{VERDICTS.map((o) => <option key={o}>{o}</option>)}</select></label>
                <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Root cause <select style={sel} value={t.rootCause} onChange={(e) => update(t.id, { rootCause: e.target.value })}>{ROOT_CAUSES.map((o) => <option key={o}>{o}</option>)}</select></label>
                <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Severity <select style={sel} value={t.severity} onChange={(e) => update(t.id, { severity: e.target.value })}>{SEVERITIES.map((o) => <option key={o}>{o}</option>)}</select></label>
                {data.probeFindings.length > 0 && <label style={{ fontSize: 11.5, color: "var(--muted)" }}>Tested finding <select style={sel} value={t.surveyFinding ?? ""} onChange={(e) => update(t.id, { surveyFinding: e.target.value })}><option value="">—</option>{t.surveyFinding && !data.probeFindings.includes(t.surveyFinding) && <option>{t.surveyFinding}</option>}{data.probeFindings.map((f) => <option key={f}>{f}</option>)}</select></label>}
              </div>
            )}
          </div>
        );
      })}
      {data.themes.length > 0 && <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 6 }}>Contradicted needs are held for review and get no training intervention; net-new themes route to framework review. The verdict is a facilitator judgement — AI-assisted, human-confirmed — and every reclassification is written to the Activity Log.</p>}
    </>
  );
}
