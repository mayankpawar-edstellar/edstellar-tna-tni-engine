"use client";
import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

export interface TenantRowView {
  id: string; name: string; status: string; industry: string | null; createdAt: string; legacy: boolean;
  error: string | null; statsError: string | null;
  superAdminName: string | null; superAdminEmail: string | null; superAdminStatus: string | null; superAdminLastLogin: string | null;
  stats: { employees: number; users: number; activeUsers: number; invitedUsers: number; profilesDone: number; setupComplete: boolean; frameworkLocked: boolean; cycleName: string | null } | null;
  details: Record<string, unknown>;
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
const STATUS_CHIP: Record<string, string> = { active: "Active", suspended: "Suspended", provisioning: "Provisioning", failed: "Failed" };

export function EdstellarClient({ staff, rows, mailOn }: { staff: { name: string; email: string }; rows: TenantRowView[]; mailOn: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; text: string; link?: string; err?: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return k ? rows.filter((r) => [r.name, r.industry, r.superAdminEmail, r.superAdminName].some((v) => v?.toLowerCase().includes(k))) : rows;
  }, [q, rows]);

  async function act(id: string, action: "enter" | "resendInvite" | "suspend" | "activate") {
    setBusy(id + action); setMsg(null);
    try {
      const res = await fetch("/api/platform/tenants", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, tenantId: id }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ id, text: d.error || `Failed (HTTP ${res.status})`, err: true }); setBusy(null); return; }
      if (action === "enter") { router.push(d.redirect || "/dashboard"); router.refresh(); return; }
      if (action === "resendInvite") setMsg({ id, text: d.delivered ? `New ${d.kind} link emailed to ${d.email}.` : `Email isn't configured — share this ${d.kind} link with ${d.email} yourself:`, link: d.delivered ? undefined : d.link });
      else { setMsg({ id, text: action === "suspend" ? "Organisation suspended — its users can no longer sign in." : "Organisation re-activated." }); router.refresh(); }
    } catch { setMsg({ id, text: "Network error", err: true }); }
    setBusy(null);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login"); router.refresh();
  }

  const total = rows.filter((r) => r.status === "active").length;
  const emps = rows.reduce((n, r) => n + (r.stats?.employees ?? 0), 0);

  return (
    <div className="edst-wrap">
      <div className="edst-top">
        <div className="mark serif">E</div>
        <div><div className="serif" style={{ fontSize: 17, fontWeight: 600 }}>Edstellar portal</div><div style={{ fontSize: 11.5, opacity: 0.75 }}>TNA / TNI Engine · organisations</div></div>
        <div className="sp" />
        <span style={{ fontSize: 12.5, opacity: 0.85 }}>{staff.name} · {staff.email}</span>
        <button className="btn ghost" style={{ padding: "6px 12px", background: "transparent", borderColor: "rgba(255,255,255,.4)" }} onClick={logout}>Sign out</button>
      </div>
      <div className="edst-main">
        <div className="ph" style={{ marginBottom: 14 }}><div>
          <h1 className="serif">Organisations</h1>
          <p>{total} active organisation{total === 1 ? "" : "s"} · {emps.toLocaleString()} employees in scope. New organisations onboard themselves at <a href="/onboard" target="_blank">/onboard</a>.</p>
        </div></div>
        {!mailOn && (
          <div className="login-error" style={{ marginBottom: 14, background: "var(--brass-050,#fbf4e6)", borderColor: "var(--brass-200,#ecd9b0)", color: "var(--brass-700,#7a5a17)" }}>
            Email is not configured on this server (SMTP_HOST is unset). Sign-in links are printed to the server log; use “Resend link” here to get a link to share.
          </div>
        )}
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)" }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search organisation, industry or Super Admin…" style={{ width: "100%", maxWidth: 380, fontFamily: "inherit", fontSize: 13, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8 }} />
          </div>
          <div className="edst-scroll">
            <table className="edst-table">
              <thead><tr><th>Organisation</th><th>Status</th><th>Super Admin</th><th>People</th><th>Progress</th><th>Onboarded</th><th></th></tr></thead>
              <tbody>
                {list.length === 0 && <tr><td colSpan={7} style={{ color: "var(--muted)", padding: 24, textAlign: "center" }}>{rows.length ? "No organisation matches." : "No organisations have onboarded yet."}</td></tr>}
                {list.map((r) => (
                  <Fragment key={r.id}>
                    <tr>
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.name}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{r.industry || "—"}{r.stats?.cycleName ? ` · ${r.stats.cycleName}` : ""}{r.legacy ? " · existing" : ""}</div>
                      </td>
                      <td><span className={`chip ${r.status === "active" ? "" : "brass"}`}>{STATUS_CHIP[r.status] ?? r.status}</span></td>
                      <td>
                        <div>{r.superAdminName || "—"}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{r.superAdminEmail || ""}{r.superAdminStatus ? ` · ${r.superAdminStatus}` : ""}</div>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {r.stats ? <>{r.stats.employees.toLocaleString()} employees<div style={{ fontSize: 11.5, color: "var(--muted)" }}>{r.stats.activeUsers}/{r.stats.users} users active · {r.stats.invitedUsers} invited</div></> : <span style={{ color: "var(--muted)" }}>—</span>}
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {r.stats ? <>
                          <div>{r.stats.setupComplete ? "✓" : "○"} Setup complete</div>
                          <div>{r.stats.profilesDone}/{r.stats.users} profiles filled</div>
                          <div>{r.stats.frameworkLocked ? "✓" : "○"} Framework locked</div>
                        </> : r.error ? <span style={{ color: "var(--g-hi)" }}>Provisioning failed</span> : r.statsError ? <span style={{ color: "var(--g-hi)" }}>Unavailable</span> : "—"}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{fmt(r.createdAt)}</td>
                      <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                        {r.status === "active" && <button className="btn" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => act(r.id, "enter")}>{busy === r.id + "enter" ? "Opening…" : "Open workspace"}</button>}{" "}
                        <button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Hide" : "Details"}</button>
                      </td>
                    </tr>
                    {(open === r.id || msg?.id === r.id) && (
                      <tr>
                        <td colSpan={7} style={{ background: "var(--paper)" }}>
                          {msg?.id === r.id && (
                            <div className={msg.err ? "login-error" : ""} style={{ marginBottom: 10, fontSize: 12.5 }}>
                              {msg.text}{msg.link && <div style={{ marginTop: 4, wordBreak: "break-all" }}><code>{msg.link}</code></div>}
                            </div>
                          )}
                          {open === r.id && <Details r={r} busy={busy} act={act} />}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function Details({ r, busy, act }: { r: TenantRowView; busy: string | null; act: (id: string, a: "enter" | "resendInvite" | "suspend" | "activate") => void }) {
  const org = (r.details.org ?? {}) as Record<string, unknown>;
  const admin = (r.details.admin ?? {}) as Record<string, unknown>;
  const rows: [string, unknown][] = [
    ["Employees in scope (declared)", org.headcount], ["Company size", org.sizeBand], ["Region", org.region], ["Currency", org.currency],
    ["Cycle", [org.cycleName, org.cycleStart && org.cycleEnd ? `${org.cycleStart} → ${org.cycleEnd}` : ""].filter(Boolean).join(" · ")],
    ["Sponsor", org.sponsor], ["Programme owner", org.programmeOwner], ["Primary contact", org.primaryContact],
    ["Super Admin job title", admin.designation], ["Super Admin phone", admin.phone],
    ["Super Admin last sign-in", r.superAdminLastLogin ? new Date(r.superAdminLastLogin).toLocaleString() : "Never"],
  ];
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {r.error && <div className="login-error" style={{ whiteSpace: "pre-wrap", fontWeight: 400 }}>{r.error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(230px,1fr))", gap: "6px 18px", fontSize: 12.5 }}>
        {rows.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => (
          <div key={k}><span style={{ color: "var(--muted)" }}>{k}: </span>{String(v)}</div>
        ))}
        {r.legacy && <div style={{ color: "var(--muted)" }}>Existing organisation (created before self-service onboarding).</div>}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(r.status === "active" || r.status === "suspended") && r.superAdminEmail && <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => act(r.id, "resendInvite")}>Resend Super Admin link</button>}
        {r.status === "active" && <button className="btn ghost" style={{ padding: "6px 12px", color: "var(--g-hi)" }} disabled={!!busy} onClick={() => { if (confirm(`Suspend ${r.name}? Its users will be signed out and unable to sign in until you re-activate it.`)) act(r.id, "suspend"); }}>Suspend</button>}
        {r.status === "suspended" && <button className="btn" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => act(r.id, "activate")}>Re-activate</button>}
      </div>
    </div>
  );
}
