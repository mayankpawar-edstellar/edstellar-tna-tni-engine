"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";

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
  const t = useT();
  const tag = useIntlTag();
  const canAddAdmins = p.me.role === "SUPER_ADMIN" || p.me.isStaff;
  const steps = [
    { done: p.admins.length > 1, label: t("Add admins"), optional: true },
    { done: p.setupComplete, label: t("Finish organisation setup") },
    { done: p.roles.length > 0, label: t("Add job titles") },
    { done: p.employees.count > 1, label: t("Add employees") },
    { done: p.competencies.count > 0 || p.competencies.skills > 0, label: t("Add competencies") },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <>
      <div className="ph"><div>
        <h1 className="serif">{t("Getting started")}</h1>
        <p>{t("Set {org} up for its training-needs cycle. Do these in any order, skip what you don't need yet, and come back here any time from the menu.", { org: p.orgName })}</p>
      </div></div>

      <div className="card" style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 13 }}>{t("{n} of {total} done", { n: doneCount, total: steps.length })}</b>
        {steps.map((s) => <span key={s.label} className={`chip ${s.done ? "" : "brass"}`}>{s.done ? "✓ " : ""}{s.label}{s.optional ? " " + t("(optional)") : ""}</span>)}
        <span style={{ flex: 1 }} />
        <Link className="btn ghost" href="/dashboard" style={{ padding: "7px 14px" }}>{t("Go to dashboard →")}</Link>
      </div>

      <Step n={1} title={t("Add admins")} done={p.admins.length > 1} sub={t("Admins have full access to every module — they can set up, import, lock and unlock without needing an HR Head or any other role.")}>
        <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
          {p.admins.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13 }}>
              <b>{a.name}</b><span style={{ color: "var(--muted)" }}>{a.email}</span>
              <span className="chip">{a.role === "SUPER_ADMIN" ? t("Super Admin") : t("Admin")}</span>
              {a.status !== "Active" && <span className="chip brass">{t(a.status)}</span>}
            </div>
          ))}
        </div>
        {canAddAdmins ? <InviteAdmin mailOn={p.mailOn} onDone={() => router.refresh()} /> : <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>{t("Only the Super Admin can add admins.")}</p>}
      </Step>

      <Step n={2} title={t("Finish organisation setup")} done={p.setupComplete} sub={t("You gave us the organisation details when you onboarded. Confirm the structure (job-level bands), the employee fields you collect and your strategy — imports use the job levels and fields set here.")}>
        <Link className="btn" href="/setup" style={{ padding: "8px 14px" }}>{p.setupComplete ? t("Review organisation setup") : t("Continue organisation setup")}</Link>
      </Step>

      <Step n={3} title={t("Add job titles")} done={p.roles.length > 0} sub={t("The roles people hold. Add them here, or upload a Job Descriptions workbook (which also maps each role's skills and competencies).")}>
        <JobTitles roles={p.roles} bands={p.bands} locked={p.frameworkLocked} onDone={() => router.refresh()} />
        <div style={{ marginTop: 10 }}><Link className="btn ghost" href="/import" style={{ padding: "7px 14px" }}>{t("Upload Job Descriptions workbook")}</Link></div>
      </Step>

      <Step n={4} title={t("Add employees")} done={p.employees.count > 1} sub={t("Upload the employee master as Excel / CSV, connect your HRMS (Workday, SuccessFactors, BambooHR or a REST API), or add people manually. Every employee with a work email gets an email to sign in and complete their profile.")}>
        <div style={{ fontSize: 13, marginBottom: 10 }}>
          <b>{p.employees.count.toLocaleString(tag)}</b> {p.employees.count === 1 ? t("active employee on the master") : t("active employees on the master")}{p.employees.method ? " " + t("(last loaded via {method})", { method: t(p.employees.method) }) : ""} · {t("{n} signed in", { n: p.employees.active })} · {p.employees.invited === 1 ? t("1 invitation pending") : t("{n} invitations pending", { n: p.employees.invited })}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="btn" href="/import" style={{ padding: "8px 14px" }}>{t("Upload Excel")}</Link>
          <Link className="btn ghost" href="/import" style={{ padding: "8px 14px" }}>{t("Link HRMS")}</Link>
          <Link className="btn ghost" href="/import" style={{ padding: "8px 14px" }}>{t("Add employees manually")}</Link>
          <Link className="btn ghost" href="/access" style={{ padding: "8px 14px" }}>{t("Manage users & roles")}</Link>
        </div>
        {!p.setupComplete && <p style={{ fontSize: 12, color: "var(--muted)", margin: "8px 0 0" }}>{t("Tip: finish organisation setup first so the importer checks job levels and your required fields.")}</p>}
      </Step>

      <Step n={5} title={t("Add competencies")} done={p.competencies.count > 0 || p.competencies.skills > 0} sub={t("Upload your competency framework (optional) and build the skills framework from the job descriptions, then review and lock it in Framework.")}>
        <div style={{ fontSize: 13, marginBottom: 10 }}><b>{p.competencies.count}</b> {t("competencies")} · <b>{p.competencies.skills}</b> {t("skills")}{p.frameworkLocked ? " · " + t("framework locked") : ""}</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="btn" href="/import" style={{ padding: "8px 14px" }}>{t("Upload competency framework")}</Link>
          <Link className="btn ghost" href="/framework" style={{ padding: "8px 14px" }}>{t("Open Framework")}</Link>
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
  const t = useT();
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
    if (!res.ok) { setMsg({ t: d.error || t("Couldn't invite."), err: true }); return; }
    setMsg({ t: d.delivered ? t("Invitation emailed to {email}.", { email }) : t("Admin added. Email isn't configured, so share this sign-in link with {email}:", { email }), link: d.delivered ? undefined : d.link });
    setName(""); setEmail(""); onDone();
  }
  return (
    <form onSubmit={add} style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input style={{ ...inp, flex: "1 1 160px" }} placeholder={t("Full name")} value={name} onChange={(e) => setName(e.target.value)} required />
        <input style={{ ...inp, flex: "2 1 220px" }} type="email" placeholder={t("Work email")} value={email} onChange={(e) => setEmail(e.target.value)} required />
        <button className="btn" disabled={busy} style={{ padding: "8px 14px" }}>{busy ? t("Inviting…") : t("Invite admin")}</button>
      </div>
      {msg && <div className={msg.err ? "login-error" : ""} style={{ fontSize: 12.5 }}>{msg.t}{msg.link && <div style={{ wordBreak: "break-all", marginTop: 4 }}><code>{msg.link}</code></div>}</div>}
      {!mailOn && !msg && <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("Email isn't configured on this server — you'll get a link to share after inviting.")}</div>}
    </form>
  );
}

function JobTitles({ roles, bands, locked, onDone }: { roles: RoleRow[]; bands: { code: string; name: string }[]; locked: boolean; onDone: () => void }) {
  const t = useT();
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
    if (!res.ok) { setErr(d.error || t("Failed")); return false; }
    onDone(); return true;
  }
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {roles.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {roles.map((r) => (
            <span key={r.id} className="chip" title={[r.department, r.jobLevel, r.mapped ? t("{n} mappings", { n: r.mapped }) : ""].filter(Boolean).join(" · ")}>
              {r.title}{r.department ? ` · ${r.department}` : ""}
              {!r.mapped && !locked && <button type="button" onClick={() => call({ action: "removeJobTitle", id: r.id })} disabled={busy} style={{ marginLeft: 6, border: 0, background: "none", cursor: "pointer", color: "var(--muted)" }} aria-label={t("Remove {name}", { name: r.title })}>×</button>}
            </span>
          ))}
        </div>
      )}
      {locked ? <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>{t("The framework is locked — unlock it in Framework to change job titles.")}</p> : (
        <form onSubmit={async (e) => { e.preventDefault(); if (await call({ action: "addJobTitle", title, department: dept, jobLevel: level })) setTitle(""); }} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input style={{ ...inp, flex: "2 1 200px" }} placeholder={t("Job title (or several, separated by ;)")} value={title} onChange={(e) => setTitle(e.target.value)} required />
          <input style={{ ...inp, flex: "1 1 140px" }} placeholder={t("Department (optional)")} value={dept} onChange={(e) => setDept(e.target.value)} />
          {bands.length > 0 && <select style={{ ...inp, flex: "0 1 140px" }} value={level} onChange={(e) => setLevel(e.target.value)}><option value="">{t("Level (optional)")}</option>{bands.map((b) => <option key={b.code} value={b.code}>{b.name && b.name !== b.code ? `${b.code} — ${b.name}` : b.code}</option>)}</select>}
          <button className="btn" disabled={busy} style={{ padding: "8px 14px" }}>{t("Add")}</button>
        </form>
      )}
      {err && <div className="login-error" style={{ fontSize: 12.5 }}>{err}</div>}
    </div>
  );
}
