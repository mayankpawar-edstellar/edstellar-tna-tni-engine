"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export interface AccessData {
  canManage: boolean;
  roles: { id: string; label: string; scope: string; portal: string }[];
  matrix: { action: string; label: string; codes: string[] }[];
  users: { id: string; name: string; email: string; role: string; active: boolean; employeeId: string | null; employeeName: string | null; lastLoginAt: string | null }[];
  employees: { id: string; name: string }[];
}

const CODE_STYLE: Record<string, React.CSSProperties> = {
  F: { background: "var(--pine-050)", color: "var(--pine)" },
  A: { background: "#f7e4de", color: "var(--g-hi)" },
  E: { background: "var(--brass-050)", color: "#795618" },
  V: { background: "#eef1ee", color: "var(--muted)" },
};
function codeCell(code: string) {
  if (!code || code === "-") return <span style={{ color: "var(--muted-2)" }}>—</span>;
  const [lvl] = code.split("/");
  return <span style={{ ...CODE_STYLE[lvl], fontSize: 10.5, fontWeight: 700, padding: "2px 6px", borderRadius: 5 }}>{code}</span>;
}

async function users(body: Record<string, unknown>) {
  const res = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return res.json();
}

export function AccessClient({ data }: { data: AccessData }) {
  const router = useRouter();
  const [tab, setTab] = useState<"users" | "matrix">("users");
  const [err, setErr] = useState<string | null>(null);

  async function act(body: Record<string, unknown>) {
    setErr(null);
    const d = await users(body);
    if (d.error) { setErr(d.error); return; }
    router.refresh();
  }

  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };

  return (
    <>
      <div className="tabs">
        <button className={tab === "users" ? "on" : ""} onClick={() => setTab("users")}>Users ({data.users.length})</button>
        <button className={tab === "matrix" ? "on" : ""} onClick={() => setTab("matrix")}>Permission matrix</button>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      {tab === "users" ? (
        <>
          <div className="card pad0">
            <table>
              <thead><tr><th>User</th><th>Role</th><th>Employee record</th><th>Status</th><th>Last login</th></tr></thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td><div style={{ fontWeight: 600 }}>{u.name}</div><div style={{ fontSize: 11, color: "var(--muted-2)" }}>{u.email}</div></td>
                    <td>{data.canManage ? (
                      <select style={sel} value={u.role} onChange={(e) => act({ action: "assignRole", userId: u.id, role: e.target.value })}>{data.roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
                    ) : <span className="pill">{data.roles.find((r) => r.id === u.role)?.label ?? u.role}</span>}</td>
                    <td>{data.canManage ? (
                      <select style={sel} value={u.employeeId ?? ""} onChange={(e) => act({ action: "linkEmployee", userId: u.id, employeeId: e.target.value })}><option value="">— not linked —</option>{data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
                    ) : (u.employeeName ?? "—")}</td>
                    <td><span className="pill" style={u.active ? { color: "var(--g-ok)" } : { color: "var(--muted-2)" }}>{u.active ? "Active" : "Deactivated"}</span></td>
                    <td style={{ fontSize: 12, color: "var(--muted)" }}>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—"}{data.canManage && <button className="expandbtn" style={{ marginLeft: 8 }} onClick={() => act({ action: "toggleActive", userId: u.id })}>{u.active ? "Deactivate" : "Reactivate"}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.canManage && <CreateUser roles={data.roles} onCreate={(b) => act(b)} />}
          <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>Every human also holds an Employee record for their own self-assessment. Row-level data scope is enforced at the data layer, so a role never receives out-of-scope records even through the API.</p>
        </>
      ) : (
        <div className="card pad0" style={{ overflowX: "auto" }}>
          <table className="matrix">
            <thead><tr><th style={{ textAlign: "left" }}>Action</th>{data.roles.map((r) => <th key={r.id}>{r.label}</th>)}</tr></thead>
            <tbody>
              {data.matrix.map((row) => (
                <tr key={row.action}><td>{row.label}</td>{row.codes.map((c, i) => <td key={i}>{codeCell(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <div style={{ padding: "12px 16px", fontSize: 11.5, color: "var(--muted)", borderTop: "1px solid var(--line)" }}>F full · A approve · E edit · V view · then scope O own / T team / D department · — no access. Codes are BRD §11.3, enforced in <code>lib/auth/rbac.ts</code>.</div>
        </div>
      )}
    </>
  );
}

function CreateUser({ roles, onCreate }: { roles: AccessData["roles"]; onCreate: (b: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ name: "", email: "", role: "EMPLOYEE", password: "" });
  const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 };
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3 style={{ marginBottom: 10 }}>Add a user</h3>
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.4fr 1fr 1fr auto", gap: 8, alignItems: "center" }}>
        <input style={inp} placeholder="Full name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input style={inp} placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <select style={{ ...inp, cursor: "pointer" }} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
        <input style={inp} placeholder="Password (default Password123!)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <button className="btn" disabled={!f.name || !f.email} onClick={() => { onCreate({ action: "createUser", ...f }); setF({ name: "", email: "", role: "EMPLOYEE", password: "" }); }}>Create</button>
      </div>
    </div>
  );
}
