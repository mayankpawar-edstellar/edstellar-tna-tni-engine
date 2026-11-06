"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type Admin = { id: string; name: string; email: string; role: string; status: string };
type RoleRow = { id: string; title: string; department: string | null; jobLevel: string | null; mapped: number };

export function GettingStartedClient(p: {
  me: { role: string; isStaff: boolean }; orgName: string; setupComplete: boolean; admins: Admin[]; roles: RoleRow[];
  bands: { code: string; name: string }[];
  employees: { count: number; method: string | null; invited: number; active: number };
  competencies: { count: number; skills: number; cfApplied: boolean; jdApplied: boolean };
  frameworkLocked: boolean; mailOn: boolean;
}) {
  const router = useRouter();
  const canAddAdmins = p.me.role === "SUPER_ADMIN" || p.me.isStaff;
  const steps = [
    { done: p.admins.length > 1, label: "Add admins", optional: true },
    { done: p.setupComplete, label: "Finish organisation setup" },
    { done: p.roles.length > 0, label: "Add job titles" },
    { done: p.employees.count > 1, label: "Add employees" },
    { done: p.competencies.count > 0 || p.competencies.skills > 0, label: "Add competencies" },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <>
      <div className="ph"><div>
        <h1 className="serif">Getting started</h1>
        <p>Set {p.orgName} up for its training-needs cycle. Do these in any order, skip what you don&apos;t need yet, and come back here any time from the menu.</p>
      </div></div>

      <div className="card" style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 13 }}>{doneCount} of {steps.length} done</b>
        {steps.map((s) => <span key={s.label} className={`chip ${s.done ? "" : "brass"}`}>{s.done ? "✓ " : ""}{s.label}{s.optional ? " (optional)" : ""}</span>)}
        <span style={{ flex: 1 }} />
        <Link className="btn ghost" href="/dashboard" style={{ padding: "7px 14px" }}>Go to dashboard →</Link>
      </div>

      <Step n={1} title="Add admins" done={p.admins.length > 1} sub="Admins have full access to every module — they can set up, import, lock and unlock without needing an HR Head or any other role.">
        <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
          {p.admins.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13 }}>
              <b>{a.name}</b><span style={{ color: "var(--muted)" }}>{a.email}</span>
              <span className="chip">{a.role === "SUPER_ADMIN" ? "Super Admin" : "Admin"}</span>
              {a.status !== "Active" && <span className="chip brass">{a.status}</span>}
            </div>
          ))}
        </div>
        {canAddAdmins ? <InviteAdmin mailOn={p.mailOn} onDone={() => router.refresh()} /> : <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>Only the Super Admin can add admins.</p>}
      </Step>

      <Step n={2} title="Finish organisation setup" done={p.setupComplete} sub="You gave us the organisation details when you onboarded. Confirm the structure (job-level bands), the employee fields you collect and your strategy — imports use the job levels and fields set here.">
        <Link className="btn" href="/setup" style={{ padding: "8px 14px" }}>{p.setupComplete ? "Review organisation setup" : "Continue organisation setup"}</Link>
      </Step>

      <Step n={3} title="Add job titles" done={p.roles.length > 0} sub="The roles people hold. Add them here, or upload a Job Descriptions workbook (which also maps each role's skills and competencies).">
        <JobTitles roles={p.roles} bands={p.bands} locked={p.frameworkLocked} onDone={() => router.refresh()} />
        <div style={{ marginTop: 10 }}><Link className="btn ghost" href="/import" style={{ padding: "7px 14px" }}>Upload Job Descriptions workbook</Link></div>
      </Step>

      <Step n={4} title="Add employees" done={p.employees.count > 1} sub="Upload the employee master as Excel / CSV, connect your HRMS (Workday, SuccessFactors, BambooHR or a REST API), or add people manually. Every employee with a work email gets an email to sign in and complete their profile.">
        <div style={{ fontSize: 13, marginBottom: 10 }}>
          <b>{p.employees.count.toLocaleString()}</b> active employee{p.employees.count === 1 ? "" : "s"} on the master{p.employees.method ? ` (last loaded via ${p.employees.method})` : ""} · {p.employees.active} signed in · {p.employees.invited} invitation{p.employees.invited === 1 ? "" : "s"} pending
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="btn" href="/import" style={{ padding: "8px 14px" }}>Upload Excel</Link>
          <Link className="btn ghost" href="/import" style={{ padding: "8px 14px" }}>Link HRMS</Link>
          <Link className="btn ghost" href="/import" style={{ padding: "8px 14px" }}>Add employees manually</Link>
          <Link className="btn ghost" href="/access" style={{ padding: "8px 14px" }}>Manage users & roles</Link>
        </div>
        {!p.setupComplete && <p style={{ fontSize: 12, color: "var(--muted)", margin: "8px 0 0" }}>Tip: finish organisation setup first so the importer checks job levels and your required fields.</p>}
      </Step>

      <Step n={5} title="Add competencies" done={p.competencies.count > 0 || p.competencies.skills > 0} sub="Upload your competency framework (optional) and build the skills framework from the job descriptions, then review and lock it in Framework.">
        <div style={{ fontSize: 13, marginBottom: 10 }}><b>{p.competencies.count}</b> competencies · <b>{p.competencies.skills}</b> skills{p.frameworkLocked ? " · framework locked" : ""}</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="btn" href="/import" style={{ padding: "8px 14px" }}>Upload competency framework</Link>
          <Link className="btn ghost" href="/framework" style={{ padding: "8px 14px" }}>Open Framework</Link>
        </div>
      </Step>
    </>
  );
}

function Step({ n, title, sub, done, children }: { n: number; title: string; sub: string; done: boolean; children: React.ReactNode }) {
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <div style={{ width: 28, height: 28, borderRadius: 999, display: "grid", placeItems: "center", flex: "0 0 auto", fontWeight: 700, fontSize: 13, background: done ? "var(--pine)" : "var(--paper)", color: done ? "#fff" : "var(--ink)", border: "1px solid var(--line)" }}>{done ? "✓" : n}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ margin: "3px 0 2px" }}>{title}</h3>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 12px" }}>{sub}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 13, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", color: "var(--ink)", outline: 0, minWidth: 0 };

function InviteAdmin({ onDone, mailOn }: { onDone: () => void; mailOn: boolean }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; err?: boolean; link?: string } | null>(null);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "inviteAdmin", name, email }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ t: d.error || "Couldn't invite.", err: true }); return; }
    setMsg({ t: d.delivered ? `Invitation emailed to ${email}.` : `Admin added. Email isn't configured, so share this sign-in link with ${email}:`, link: d.delivered ? undefined : d.link });
    setName(""); setEmail(""); onDone();
  }
  return (
    <form onSubmit={add} style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input style={{ ...inp, flex: "1 1 160px" }} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
        <input style={{ ...inp, flex: "2 1 220px" }} type="email" placeholder="Work email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <button className="btn" disabled={busy} style={{ padding: "8px 14px" }}>{busy ? "Inviting…" : "Invite admin"}</button>
      </div>
      {msg && <div className={msg.err ? "login-error" : ""} style={{ fontSize: 12.5 }}>{msg.t}{msg.link && <div style={{ wordBreak: "break-all", marginTop: 4 }}><code>{msg.link}</code></div>}</div>}
      {!mailOn && !msg && <div style={{ fontSize: 11.5, color: "var(--muted)" }}>Email isn&apos;t configured on this server — you&apos;ll get a link to share after inviting.</div>}
    </form>
  );
}

function JobTitles({ roles, bands, locked, onDone }: { roles: RoleRow[]; bands: { code: string; name: string }[]; locked: boolean; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [dept, setDept] = useState("");
  const [level, setLevel] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function call(body: Record<string, unknown>) {
    setBusy(true); setErr(null);
    const res = await fetch("/api/onboarding", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Failed"); return false; }
    onDone(); return true;
  }
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {roles.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {roles.map((r) => (
            <span key={r.id} className="chip" title={[r.department, r.jobLevel, r.mapped ? `${r.mapped} mappings` : ""].filter(Boolean).join(" · ")}>
              {r.title}{r.department ? ` · ${r.department}` : ""}
              {!r.mapped && !locked && <button type="button" onClick={() => call({ action: "removeJobTitle", id: r.id })} disabled={busy} style={{ marginLeft: 6, border: 0, background: "none", cursor: "pointer", color: "var(--muted)" }} aria-label={`Remove ${r.title}`}>×</button>}
            </span>
          ))}
        </div>
      )}
      {locked ? <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>The framework is locked — unlock it in Framework to change job titles.</p> : (
        <form onSubmit={async (e) => { e.preventDefault(); if (await call({ action: "addJobTitle", title, department: dept, jobLevel: level })) setTitle(""); }} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input style={{ ...inp, flex: "2 1 200px" }} placeholder="Job title (or several, separated by ;)" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <input style={{ ...inp, flex: "1 1 140px" }} placeholder="Department (optional)" value={dept} onChange={(e) => setDept(e.target.value)} />
          {bands.length > 0 && <select style={{ ...inp, flex: "0 1 140px" }} value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Level (optional)</option>{bands.map((b) => <option key={b.code} value={b.code}>{b.name && b.name !== b.code ? `${b.code} — ${b.name}` : b.code}</option>)}</select>}
          <button className="btn" disabled={busy} style={{ padding: "8px 14px" }}>Add</button>
        </form>
      )}
      {err && <div className="login-error" style={{ fontSize: 12.5 }}>{err}</div>}
    </div>
  );
}
