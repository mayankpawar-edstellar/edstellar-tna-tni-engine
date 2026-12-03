"use client";
import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LocalDate } from "@/components/common/LocalDate";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

export interface TenantRowView {
  id: string; name: string; status: string; industry: string | null; createdAt: string; legacy: boolean;
  plan: "trial" | "enterprise"; upgradeRequestedAt: string | null; paidAt: string | null; paymentRef: string | null;
  error: string | null; statsError: string | null;
  superAdminName: string | null; superAdminEmail: string | null; superAdminStatus: string | null; superAdminLastLogin: string | null;
  stats: { employees: number; users: number; activeUsers: number; invitedUsers: number; profilesDone: number; setupComplete: boolean; frameworkLocked: boolean; cycleName: string | null } | null;
  details: Record<string, unknown>;
}

const fmt = (iso: string | null, tag: string) => (iso ? new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" }) : "—");
const STATUS_CHIP: Record<string, string> = { active: tx("Active"), suspended: tx("Suspended"), provisioning: tx("Provisioning"), failed: tx("Failed"), pending_payment: tx("Awaiting payment") };
type Action = "enter" | "resendInvite" | "suspend" | "activate" | "confirmPayment" | "upgrade" | "retryProvision";

export function EdstellarClient({ staff, rows, mailOn }: { staff: { name: string; email: string }; rows: TenantRowView[]; mailOn: boolean }) {
  const router = useRouter();
  const t = useT();
  const tag = useIntlTag();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; text: string; link?: string; err?: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return k ? rows.filter((r) => [r.name, r.industry, r.superAdminEmail, r.superAdminName].some((v) => v?.toLowerCase().includes(k))) : rows;
  }, [q, rows]);

  async function act(id: string, action: Action, paymentRef = "") {
    setBusy(id + action); setMsg(null);
    try {
      const res = await fetch("/api/platform/tenants", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, tenantId: id, paymentRef }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ id, text: d.error || t("Failed (HTTP {status})", { status: res.status }), err: true }); setBusy(null); return; }
      if (action === "enter") { router.push(d.redirect || "/dashboard"); router.refresh(); return; }
      if (action === "resendInvite") setMsg({ id, text: d.kind === "invitation"
        ? (d.delivered ? t("New invitation link emailed to {email}.", { email: d.email }) : t("Email isn't configured — share this invitation link with {email} yourself:", { email: d.email }))
        : (d.delivered ? t("New password reset link emailed to {email}.", { email: d.email }) : t("Email isn't configured — share this password reset link with {email} yourself:", { email: d.email })), link: d.delivered ? undefined : d.link });
      else if (action === "confirmPayment" || action === "retryProvision") { setMsg({ id, text: d.delivered ? t("Workspace activated. Sign-in link emailed to {email}.", { email: d.email }) : t("Workspace activated. Email isn't configured — share this sign-in link with {email} yourself:", { email: d.email }), link: d.delivered ? undefined : d.link }); router.refresh(); }
      else if (action === "upgrade") { setMsg({ id, text: t("Upgraded to Enterprise — the full report is unlocked.") }); router.refresh(); }
      else { setMsg({ id, text: action === "suspend" ? t("Organisation suspended — its users can no longer sign in.") : t("Organisation re-activated.") }); router.refresh(); }
    } catch { setMsg({ id, text: t("Network error"), err: true }); }
    setBusy(null);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login"); router.refresh();
  }

  // Whole sentence translated; {link} marks where the /onboard link goes.
  const [onboardPre, onboardPost] = t("New organisations onboard themselves at {link}.").split("{link}");
  const total = rows.filter((r) => r.status === "active").length;
  const awaiting = rows.filter((r) => r.status === "pending_payment" || (r.plan === "trial" && r.upgradeRequestedAt)).length;
  const emps = rows.reduce((n, r) => n + (r.stats?.employees ?? 0), 0);

  return (
    <div className="edst-wrap">
      <div className="edst-top">
        <div className="mark serif">E</div>
        <div><div className="serif" style={{ fontSize: 17, fontWeight: 600 }}>{t("Edstellar portal")}</div><div style={{ fontSize: 11.5, opacity: 0.75 }}>{t("TNA / TNI Engine · organisations")}</div></div>
        <nav style={{ display: "flex", gap: 14, marginLeft: 24, fontSize: 13 }}>
          <span style={{ fontWeight: 700, borderBottom: "2px solid currentColor" }}>{t("Organisations")}</span>
          <a href="/edstellar/library" style={{ color: "inherit", opacity: 0.8 }}>{t("Library")}</a>
        </nav>
        <div className="sp" />
        <span style={{ fontSize: 12.5, opacity: 0.85 }}>{staff.name} · {staff.email}</span>
        <button className="btn ghost" style={{ padding: "6px 12px", background: "transparent", borderColor: "rgba(255,255,255,.4)" }} onClick={logout}>{t("Sign out")}</button>
      </div>
      <div className="edst-main">
        <div className="ph" style={{ marginBottom: 14 }}><div>
          <h1 className="serif">{t("Organisations")}</h1>
          <p>{total === 1 ? t("1 active organisation") : t("{n} active organisations", { n: total })} · {t("{n} employees in scope.", { n: emps.toLocaleString(tag) })} {onboardPre}<a href="/onboard" target="_blank">/onboard</a>{onboardPost}</p>
        </div></div>
        {awaiting > 0 && (
          <div className="ob-ok" style={{ marginBottom: 14 }}>
            <b>{awaiting === 1 ? t("1 organisation is waiting on payment") : t("{n} organisations are waiting on payment", { n: awaiting })}</b> — {t("Enterprise requests and Free trial upgrade requests. Open Details to confirm payment once received.")}
          </div>
        )}
        {!mailOn && (
          <div className="login-error" style={{ marginBottom: 14, background: "var(--brass-050,#fbf4e6)", borderColor: "var(--brass-200,#ecd9b0)", color: "var(--brass-700,#7a5a17)" }}>
            {t("Email is not configured on this server (SMTP_HOST is unset). Sign-in links are printed to the server log; use “Resend link” here to get a link to share.")}
          </div>
        )}
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)" }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search organisation, industry or Super Admin…")} style={{ width: "100%", maxWidth: 380, fontFamily: "inherit", fontSize: 13, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8 }} />
          </div>
          <div className="edst-scroll">
            <table className="edst-table">
              <thead><tr><th>{t("Organisation")}</th><th>{t("Plan")}</th><th>{t("Status")}</th><th>{t("Super Admin")}</th><th>{t("People")}</th><th>{t("Progress")}</th><th>{t("Onboarded")}</th><th></th></tr></thead>
              <tbody>
                {list.length === 0 && <tr><td colSpan={8} style={{ color: "var(--muted)", padding: 24, textAlign: "center" }}>{rows.length ? t("No organisation matches.") : t("No organisations have onboarded yet.")}</td></tr>}
                {list.map((r) => (
                  <Fragment key={r.id}>
                    <tr>
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.name}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{r.industry || "—"}{r.stats?.cycleName ? ` · ${r.stats.cycleName}` : ""}{r.legacy ? ` · ${t("existing")}` : ""}</div>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <span className={`chip ${r.plan === "trial" ? "brass" : ""}`}>{r.plan === "trial" ? t("Free trial") : t("Enterprise")}</span>
                        {r.plan === "trial" && r.upgradeRequestedAt && <div style={{ fontSize: 11.5, color: "var(--brass-700,#7a5a17)", marginTop: 3 }}>{t("Upgrade requested")}</div>}
                      </td>
                      <td><span className={`chip ${r.status === "active" ? "" : "brass"}`}>{STATUS_CHIP[r.status] ? t(STATUS_CHIP[r.status]) : r.status}</span></td>
                      <td>
                        <div>{r.superAdminName || "—"}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{r.superAdminEmail || ""}{r.superAdminStatus ? ` · ${t(r.superAdminStatus)}` : ""}</div>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {r.stats ? <>{t("{n} employees", { n: r.stats.employees.toLocaleString(tag) })}<div style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("{active}/{total} users active · {invited} invited", { active: r.stats.activeUsers, total: r.stats.users, invited: r.stats.invitedUsers })}</div></> : <span style={{ color: "var(--muted)" }}>—</span>}
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {r.stats ? <>
                          <div>{r.stats.setupComplete ? "✓" : "○"} {t("Setup complete")}</div>
                          <div>{t("{done}/{total} profiles filled", { done: r.stats.profilesDone, total: r.stats.users })}</div>
                          <div>{r.stats.frameworkLocked ? "✓" : "○"} {t("Framework locked")}</div>
                        </> : r.error ? <span style={{ color: "var(--g-hi)" }}>{t("Provisioning failed")}</span> : r.statsError ? <span style={{ color: "var(--g-hi)" }}>{t("Unavailable")}</span> : "—"}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{fmt(r.createdAt, tag)}</td>
                      <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                        {r.status === "active" && <button className="btn" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => act(r.id, "enter")}>{busy === r.id + "enter" ? t("Opening…") : t("Open workspace")}</button>}{" "}
                        <button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? t("Hide") : t("Details")}</button>
                      </td>
                    </tr>
                    {(open === r.id || msg?.id === r.id) && (
                      <tr>
                        <td colSpan={8} style={{ background: "var(--paper)" }}>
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

function Details({ r, busy, act }: { r: TenantRowView; busy: string | null; act: (id: string, a: Action, paymentRef?: string) => void }) {
  const t = useT();
  const [ref, setRef] = useState(r.paymentRef ?? "");
  const needsPayment = r.status === "pending_payment" || (r.plan === "trial" && r.status !== "failed" && r.status !== "provisioning");
  const org = (r.details.org ?? {}) as Record<string, unknown>;
  const admin = (r.details.admin ?? {}) as Record<string, unknown>;
  const rows: [string, unknown][] = [
    [t("Employees in scope (declared)"), org.headcount], [t("Company size"), org.sizeBand], [t("Region"), org.region], [t("Currency"), org.currency],
    [t("Cycle"), [org.cycleName, org.cycleStart && org.cycleEnd ? `${org.cycleStart} → ${org.cycleEnd}` : ""].filter(Boolean).join(" · ")],
    [t("Sponsor"), org.sponsor], [t("Programme owner"), org.programmeOwner], [t("Primary contact"), org.primaryContact],
    [t("Super Admin job title"), admin.designation], [t("Super Admin phone"), admin.phone],
    [t("Super Admin last sign-in"), r.superAdminLastLogin ? <LocalDate iso={r.superAdminLastLogin} /> : t("Never")],
    [t("Upgrade requested"), r.upgradeRequestedAt ? <LocalDate iso={r.upgradeRequestedAt} /> : null],
    [t("Payment confirmed"), r.paidAt ? <>{<LocalDate iso={r.paidAt} />}{r.paymentRef ? ` · ${r.paymentRef}` : ""}</> : null],
  ];
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {r.error && <div className="login-error" style={{ whiteSpace: "pre-wrap", fontWeight: 400 }}>{r.error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(230px,1fr))", gap: "6px 18px", fontSize: 12.5 }}>
        {rows.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => (
          <div key={k}><span style={{ color: "var(--muted)" }}>{k}: </span>{typeof v === "object" ? (v as React.ReactNode) : String(v)}</div>
        ))}
        {r.legacy && <div style={{ color: "var(--muted)" }}>{t("Existing organisation (created before self-service onboarding).")}</div>}
      </div>
      {needsPayment && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, background: "#fff" }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>{r.status === "pending_payment" ? t("Enterprise request — awaiting payment") : t("Free trial — locked after Consolidation")}</span>
          <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder={t("Invoice / payment reference")} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 7, minWidth: 220 }} />
          {r.status === "pending_payment"
            ? <button className="btn" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => { if (confirm(t("Confirm payment for {name}? This creates the workspace and emails the Super Admin a sign-in link.", { name: r.name }))) act(r.id, "confirmPayment", ref); }}>{busy === r.id + "confirmPayment" ? t("Activating…") : t("Payment received — activate")}</button>
            : <button className="btn" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => { if (confirm(t("Confirm payment for {name}? This upgrades it to Enterprise and unlocks the full report.", { name: r.name }))) act(r.id, "upgrade", ref); }}>{busy === r.id + "upgrade" ? t("Upgrading…") : t("Payment received — upgrade to Enterprise")}</button>}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {r.status === "failed" && <button className="btn" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => act(r.id, "retryProvision")}>{t("Retry provisioning")}</button>}
        {(r.status === "active" || r.status === "suspended") && r.superAdminEmail && <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => act(r.id, "resendInvite")}>{t("Resend Super Admin link")}</button>}
        {r.status === "active" && <button className="btn ghost" style={{ padding: "6px 12px", color: "var(--g-hi)" }} disabled={!!busy} onClick={() => { if (confirm(t("Suspend {name}? Its users will be signed out and unable to sign in until you re-activate it.", { name: r.name }))) act(r.id, "suspend"); }}>{t("Suspend")}</button>}
        {r.status === "suspended" && <button className="btn" style={{ padding: "6px 12px" }} disabled={!!busy} onClick={() => act(r.id, "activate")}>{t("Re-activate")}</button>}
      </div>
    </div>
  );
}
