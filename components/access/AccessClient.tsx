"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

type Status = "Invited" | "Active" | "Deactivated";

export interface AccessData {
  canManage: boolean;
  isHr: boolean;
  canSeeUsers: boolean;
  meId: string;
  roles: { id: string; label: string; scope: string; portal: string }[];
  /** Roles the signed-in user may grant (Super Admin is never assignable; Admin only by the Super Admin). */
  assignable: string[];
  roleViews: { id: string; label: string; users: number; scopeText: string; appears: string; groups: { level: string; items: { label: string; code: string; scope: string | null }[] }[] }[];
  matrix: { action: string; label: string; cells: { role: string; def: string; eff: string; locked: string | null; pending: { code: string; by: string } | null }[] }[];
  users: { id: string; name: string; email: string; role: string; status: Status; previousRole: string | null; employeeId: string | null; employeeName: string | null; lastLoginAt: string | null; inviteExpires: string | null }[];
  employees: { id: string; name: string }[];
  settings: { managerRatingVisible: boolean; employeeIdpStatus: "readonly" | "propose" };
  signIn: { ssoEnabled: boolean; mfaAdmin: true; mfaOthers: "optional" | "required" };
  hasOrg: boolean;
}

// Plain-language data scope per role scope kind (BRD §11.2).
const SCOPE_SHORT: Record<string, string> = { org: tx("Whole organisation"), department: tx("Own department"), team: tx("Own team (direct reports)"), own: tx("Own record only"), sessions: tx("Facilitated sessions only") };

const STATUS_TEXT: Record<string, string> = { Invited: tx("Invited"), Active: tx("Active"), Deactivated: tx("Deactivated") };

const CODE_STYLE: Record<string, React.CSSProperties> = {
  F: { background: "var(--pine-050)", color: "var(--pine)" },
  A: { background: "#f7e4de", color: "var(--g-hi)" },
  E: { background: "var(--brass-050)", color: "var(--brass-700)" },
  V: { background: "#eef1ee", color: "var(--muted)" },
};
function codeChip(code: string, extra?: React.CSSProperties) {
  if (!code || code === "-") return <span style={{ color: "var(--muted-2)", ...extra }}>—</span>;
  const [lvl] = code.split("/");
  return <span style={{ ...CODE_STYLE[lvl], fontSize: 10.5, fontWeight: 700, padding: "2px 6px", borderRadius: 5, ...extra }}>{code}</span>;
}
const fmtDate = (iso: string | null, tag: string) => (iso ? new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" }) : "—");

async function post(url: string, body: Record<string, unknown>, method = "POST") {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ error: tx("Request failed") }));
}

type Tab = "users" | "roles" | "permissions" | "settings";

export function AccessClient({ data }: { data: AccessData }) {
  const router = useRouter();
  const t = useT();
  const tag = useIntlTag();
  const [tab, setTab] = useState<Tab>(data.canSeeUsers ? "users" : "roles");
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<{ name: string; url: string; expires: string } | null>(null);

  // Deep link from the notification bell: access?tab=permissions
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("tab");
    if (q === "users" || q === "roles" || q === "permissions" || q === "settings") setTab(q);
  }, []);

  async function act(url: string, body: Record<string, unknown>, method = "POST") {
    setErr(null);
    const d = await post(url, body, method);
    if (d.error) { setErr(d.error); return null; }
    router.refresh();
    return d;
  }
  const userAct = async (body: Record<string, unknown>, name?: string) => {
    const d = await act("/api/users", body);
    if (d?.link) setLink({ name: name ?? "", url: d.link, expires: d.expires });
  };

  const tabs: [Tab, string][] = [
    ...(data.canSeeUsers ? ([["users", t("Users ({n})", { n: data.users.length })]] as [Tab, string][]) : []),
    ["roles", t("Roles & scope")],
    ["permissions", t("Permissions")],
    ...(data.canManage || data.isHr ? ([["settings", t("Sign-in & privacy")]] as [Tab, string][]) : []),
  ];

  return (
    <>
      <div className="tabs">
        {tabs.map(([id, l]) => <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{l}</button>)}
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{t(err)}</div>}
      {link && (
        <div className="card" style={{ marginBottom: 14, borderColor: "var(--brass-200)", background: "var(--brass-050)" }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{link.name ? t("Sign-in link for {name}", { name: link.name }) : t("Sign-in link")}</div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>{t("Recorded as an email notification for the invitee. No mail transport is configured in this build, so copy the link and send it yourself. Expires {date}.", { date: fmtDate(link.expires, tag) })}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <input readOnly value={link.url} style={{ flex: 1, fontFamily: "inherit", fontSize: 12, padding: "7px 9px", border: "1px solid var(--line)", borderRadius: 6 }} onFocus={(e) => e.currentTarget.select()} />
            <button className="btn" onClick={() => navigator.clipboard?.writeText(link.url)}>{t("Copy link")}</button>
            <button className="btn ghost" onClick={() => setLink(null)}>{t("Dismiss")}</button>
          </div>
        </div>
      )}

      {tab === "users" && <UsersTab data={data} onAct={userAct} />}
      {tab === "roles" && <RolesTab data={data} />}
      {tab === "permissions" && <PermissionsTab data={data} onAct={(b) => act("/api/permissions", b)} />}
      {tab === "settings" && <SettingsTab data={data} onAct={act} />}
    </>
  );
}

// ---------------------------------------------------------------- Users
function UsersTab({ data, onAct }: { data: AccessData; onAct: (b: Record<string, unknown>, name?: string) => void }) {
  const t = useT();
  const tag = useIntlTag();
  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };
  const roleOf = (id: string) => data.roles.find((r) => r.id === id);
  const counts = { total: data.users.length, active: data.users.filter((u) => u.status === "Active").length, invited: data.users.filter((u) => u.status === "Invited").length };
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">{t("Total")}</div><div className="val">{counts.total}</div></div>
        <div className="kpi"><div className="lab">{t("Active")}</div><div className="val">{counts.active}</div></div>
        <div className="kpi"><div className="lab">{t("Invited")}</div><div className="val">{counts.invited}</div></div>
      </div>
      {data.canManage && <InviteUser onInvite={(b) => onAct({ action: "invite", ...b }, b.name)} />}
      <div className="card pad0" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>{t("Name")}</th><th>{t("Email")}</th><th>{t("Role")}</th><th>{t("Data scope")}</th><th>{t("Employee record")}</th><th>{t("Status")}</th><th>{t("Last active")}</th>{data.canManage && <th></th>}</tr></thead>
          <tbody>
            {data.users.map((u) => {
              const r = roleOf(u.role);
              const self = u.id === data.meId;
              const editable = data.canManage && !self && u.status !== "Deactivated";
              return (
                <tr key={u.id}>
                  <td style={{ fontWeight: 600 }}>{u.name}{self && <span style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 500 }}> {t("(you)")}</span>}</td>
                  <td style={{ fontSize: 12, color: "var(--muted)" }}>{u.email}</td>
                  <td>{editable && data.assignable.includes(u.role) ? (
                    <select style={sel} value={u.role} onChange={(e) => onAct({ action: "assignRole", userId: u.id, role: e.target.value })}>{data.roles.filter((x) => data.assignable.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                  ) : <span className="pill">{r?.label ?? u.role}</span>}</td>
                  <td style={{ fontSize: 12, color: "var(--muted)" }}>{r ? (SCOPE_SHORT[r.scope] ? t(SCOPE_SHORT[r.scope]) : r.scope) : "—"}</td>
                  <td>{data.canManage && u.status !== "Deactivated" ? (
                    <select style={{ ...sel, maxWidth: 200 }} value={u.employeeId ?? ""} onChange={(e) => onAct({ action: "linkEmployee", userId: u.id, employeeId: e.target.value })}><option value="">{t("— not linked —")}</option>{data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
                  ) : <span style={{ fontSize: 12 }}>{u.employeeName ?? "—"}</span>}</td>
                  <td><span className={`ustatus ${u.status}`}>{t(STATUS_TEXT[u.status] ?? u.status)}</span>{u.status === "Invited" && u.inviteExpires && <div style={{ fontSize: 10.5, color: "var(--muted-2)", marginTop: 3 }}>{t("link expires {date}", { date: fmtDate(u.inviteExpires, tag) })}</div>}</td>
                  <td style={{ fontSize: 12, color: "var(--muted)" }}>{u.lastLoginAt ? fmtDate(u.lastLoginAt, tag) : t("Never")}</td>
                  {data.canManage && (
                    <td style={{ whiteSpace: "nowrap" }}>
                      {u.status === "Invited" && <button className="expandbtn" onClick={() => onAct({ action: "resendInvite", userId: u.id }, u.name)}>{t("New sign-in link")}</button>}
                      {!self && (u.status === "Deactivated"
                        ? <button className="expandbtn" style={{ marginLeft: 6 }} title={u.previousRole ? t("Restores {role}", { role: roleOf(u.previousRole)?.label ?? u.previousRole }) : undefined} onClick={() => onAct({ action: "reactivate", userId: u.id }, u.name)}>{t("Reactivate")}</button>
                        : <button className="expandbtn" style={{ marginLeft: 6 }} onClick={() => { if (confirm(t("Deactivate {name}? Sign-in is revoked immediately; their records and audit history are kept.", { name: u.name }))) onAct({ action: "deactivate", userId: u.id }); }}>{t("Deactivate")}</button>)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>{t("Invite creates an Employee-scope account in Invited status and sends a sign-in link; assign the role and employee record afterwards. Deactivate revokes sign-in immediately but keeps records and audit history; Reactivate restores the previous role. Every change is audited in the Activity Log.")}</p>
    </>
  );
}

function InviteUser({ onInvite }: { onInvite: (b: { name: string; email: string }) => void }) {
  const t = useT();
  const [f, setF] = useState({ name: "", email: "" });
  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 };
  const valid = f.name.trim() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim());
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3 style={{ marginBottom: 4 }}>{t("Invite a user")}</h3>
      <p style={{ color: "var(--muted)", fontSize: 12, margin: "0 0 10px" }}>{t("The account starts as an Employee in Invited status. A sign-in link (valid 7 days) lets them set a password and activate it.")}</p>
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.6fr auto", gap: 8, alignItems: "center" }}>
        <input style={inp} placeholder={t("Full name")} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input style={inp} placeholder={t("Work email")} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <button className="btn" disabled={!valid} onClick={() => { onInvite({ name: f.name.trim(), email: f.email.trim() }); setF({ name: "", email: "" }); }}>{t("Send invite")}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Roles & scope
function RolesTab({ data }: { data: AccessData }) {
  const t = useT();
  return (
    <>
      <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 0 }}>{t("Read-only. Generated from the Section 11.3 permission matrix (including any approved overrides), so it cannot diverge from what the system enforces.")}</p>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(2,1fr)", gap: 14 }}>
        {data.roleViews.map((r) => (
          <div className="card" key={r.id}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <h3 style={{ margin: 0 }}>{r.label}</h3>
              <span className="chip" style={{ marginLeft: "auto" }}>{r.users === 1 ? t("1 user") : t("{n} users", { n: r.users })}</span>
            </div>
            <div style={{ fontSize: 12.5, marginTop: 8 }}><b>{t("Data scope.")}</b> {r.scopeText}</div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}><b>{t("Where it appears.")}</b> {r.appears}</div>
            <div style={{ marginTop: 10 }}>
              {r.groups.length === 0 ? <div style={{ fontSize: 12, color: "var(--muted-2)" }}>{t("No permissions.")}</div> : r.groups.map((g) => (
                <div key={g.level} style={{ marginBottom: 6, fontSize: 12 }}>
                  <span style={{ fontWeight: 600 }}>{g.level}: </span>
                  <span style={{ color: "var(--muted)" }}>{g.items.map((i) => `${i.label}${i.scope ? ` (${i.scope})` : ""}`).join(" · ")}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Permissions
function PermissionsTab({ data, onAct }: { data: AccessData; onAct: (b: Record<string, unknown>) => void }) {
  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 10.5, fontWeight: 700, padding: "2px 3px", border: "1px solid var(--line)", borderRadius: 5, background: "#fff", cursor: "pointer" };
  const pendingAll = data.matrix.flatMap((row) => row.cells.filter((c) => c.pending).map((c) => ({ row, c })));
  const t = useT();
  const roleLabel = (id: string) => data.roles.find((r) => r.id === id)?.label ?? id;
  return (
    <>
      {pendingAll.length > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3 style={{ marginBottom: 8 }}>{t("Widening requests awaiting the HR Head ({n})", { n: pendingAll.length })}</h3>
          <table>
            <thead><tr><th>{t("Permission")}</th><th>{t("Role")}</th><th>{t("Default")}</th><th>{t("Requested")}</th><th>{t("Requested by")}</th><th></th></tr></thead>
            <tbody>{pendingAll.map(({ row, c }) => (
              <tr key={row.action + c.role}>
                <td>{row.label}</td><td>{roleLabel(c.role)}</td><td>{codeChip(c.def)}</td><td>{codeChip(c.pending!.code)}</td><td style={{ fontSize: 12 }}>{c.pending!.by}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {data.isHr && <><button className="btn" style={{ padding: "5px 10px" }} onClick={() => onAct({ op: "approve", row: row.action, role: c.role })}>{t("Approve")}</button> <button className="btn ghost" style={{ padding: "5px 10px" }} onClick={() => onAct({ op: "reject", row: row.action, role: c.role })}>{t("Reject")}</button></>}
                  {data.canManage && <button className="expandbtn" onClick={() => onAct({ op: "reset", row: row.action, role: c.role })}>{t("Withdraw")}</button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="card pad0" style={{ overflowX: "auto" }}>
        <table className="matrix">
          <thead><tr><th style={{ textAlign: "left" }}>{t("Action")}</th>{data.roles.map((r) => <th key={r.id}>{r.label}</th>)}</tr></thead>
          <tbody>
            {data.matrix.map((row) => (
              <tr key={row.action}>
                <td>{row.label}</td>
                {row.cells.map((c) => {
                  const overridden = c.eff !== c.def;
                  const title = c.locked ? t("Locked: {reason}", { reason: c.locked }) : overridden ? t("Overridden — §11.3 default {code}", { code: c.def }) : t("§11.3 default {code}", { code: c.def });
                  return (
                    <td key={c.role} title={title} style={overridden ? { outline: "2px solid var(--brass)", outlineOffset: -3 } : undefined}>
                      {data.canManage && !c.locked ? (
                        <select style={sel} value={c.eff.split("/")[0]} onChange={(e) => onAct({ op: "set", row: row.action, role: c.role, level: e.target.value })}>
                          <option value="-">—</option>
                          {["V", "E", "F"].map((l) => <option key={l} value={l}>{l}{suffix(c.def, c.role)}</option>)}
                        </select>
                      ) : codeChip(c.eff)}
                      {c.locked && <div style={{ fontSize: 8.5, color: "var(--muted-2)", textTransform: "uppercase", letterSpacing: ".04em", marginTop: 2 }}>{t("locked")}</div>}
                      {c.pending && <div style={{ fontSize: 9.5, color: "#8a6f13", marginTop: 2 }}>{t("→ {code} pending", { code: c.pending.code })}</div>}
                      {data.canManage && overridden && <div><button className="expandbtn" style={{ fontSize: 9.5, padding: "0 4px" }} onClick={() => onAct({ op: "reset", row: row.action, role: c.role })}>{t("reset")}</button></div>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ padding: "12px 16px", fontSize: 11.5, color: "var(--muted)", borderTop: "1px solid var(--line)", lineHeight: 1.6 }}>
          {t("F full · A approve · E edit · V view · then scope O own / T team / D department · — no access. Codes are BRD Section 11.3.")}
          {data.canManage ? " " + t("Tightening a cell applies immediately; widening beyond the default waits for HR Head approval. Scope suffixes are kept on edit.") : data.isHr ? " " + t("Approve or reject the Programme Admin's widening requests above.") : ""}
          {" "}{t("Locked cells encode separation of duties — no prepare-and-approve on the same artifact, calibrator ≠ overseer, HR-only locks — and cannot be overridden. Every change is audited (row, role, from → to) and enforced in the screens and the API.")}
        </div>
      </div>
    </>
  );
}

// Suffix shown on the level options (mirrors normaliseCode in rbac.ts).
function suffix(def: string, role: string): string {
  const s = def.split("/")[1];
  if (def !== "-") return s ? `/${s}` : "";
  return role === "DEPT_HEAD" ? "/D" : role === "MANAGER" ? "/T" : role === "EMPLOYEE" ? "/O" : "";
}

// ---------------------------------------------------------------- Settings
function SettingsTab({ data, onAct }: { data: AccessData; onAct: (url: string, b: Record<string, unknown>, method?: string) => Promise<unknown> }) {
  const t = useT();
  const ro = !data.canManage;
  const toggle = (on: boolean, set: (v: boolean) => void, labels: [string, string] = [t("Off"), t("On")]) => (
    <div className="toggle">
      <button className={!on ? "on" : ""} disabled={ro} onClick={() => on && set(false)}>{labels[0]}</button>
      <button className={on ? "on" : ""} disabled={ro} onClick={() => !on && set(true)}>{labels[1]}</button>
    </div>
  );
  const row = (title: string, desc: React.ReactNode, ctl: React.ReactNode) => (
    <div style={{ display: "flex", gap: 16, alignItems: "center", padding: "12px 0", borderTop: "1px solid var(--line)" }}>
      <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div><div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{desc}</div></div>
      <div>{ctl}</div>
    </div>
  );
  const idpNote = <span style={{ fontSize: 11, color: "var(--muted-2)" }}>{t("Requires identity-provider configuration")}</span>;
  if (!data.hasOrg) return <div className="emptybox">{t("Complete organisation setup first.")}</div>;
  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 2 }}>{t("Sign-in (organisation-wide)")}</h3>
        <p style={{ color: "var(--muted)", fontSize: 12, margin: "0 0 6px" }}>{t("Programme Admin. Changes are audited.")}</p>
        {row(t("Single sign-on (SSO)"), <>{t("Users sign in through the organisation's identity provider.")} {idpNote}</>,
          toggle(data.signIn.ssoEnabled, (v) => onAct("/api/auth/settings", { ssoEnabled: v }, "PATCH")))}
        {row(t("MFA for Programme Admin and HR Head"), t("Mandatory — cannot be switched off. Admin-portal users sign in with email and password plus MFA."),
          <span className="chip" title={t("Mandatory")}>{t("Mandatory")}</span>)}
        {row(t("MFA for other roles"), t("Optional by default for Department Heads, Managers, Employees and Facilitators."),
          toggle(data.signIn.mfaOthers === "required", (v) => onAct("/api/auth/settings", { mfaOthers: v ? "required" : "optional" }, "PATCH"), [t("Optional"), t("Required")]))}
        {row(t("Employee and Manager portals without SSO"), t("Sign in by tokenised email link (no stored password)."), idpNote)}
        <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8, lineHeight: 1.5 }}>
          {t("These settings record the organisation's sign-in policy. SSO, MFA enrolment and passwordless email links need an identity provider and a mail transport to be configured for this deployment; until then everyone continues to sign in with email and password, and invitees activate their account through the sign-in link.")}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 2 }}>{t("Employee visibility")}</h3>
        <p style={{ color: "var(--muted)", fontSize: 12, margin: "0 0 6px" }}>{t("Applies to every employee's own screens.")}</p>
        {row(t("Manager-rating visibility"), t("Off by default. While off, the employee's own screens show only their self rating, the required level and the gap band — never the anchored current level or any number that reveals the manager rating."),
          toggle(data.settings.managerRatingVisible, (v) => onAct("/api/settings", { managerRatingVisible: v }, "PATCH"), [t("Hidden"), t("Visible")]))}
        {row(t("Employee development-plan status"), t("Read-only: employees view their plan. Propose: employees may propose a status, which their manager confirms."),
          toggle(data.settings.employeeIdpStatus === "propose", (v) => onAct("/api/settings", { employeeIdpStatus: v ? "propose" : "readonly" }, "PATCH"), [t("Read-only"), t("Propose")]))}
      </div>
    </>
  );
}
