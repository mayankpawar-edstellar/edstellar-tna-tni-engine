"use client";
import { useState } from "react";
import { useT } from "@/components/i18n/I18nProvider";

type Opt = { code: string; label: string };

// Page 1 of Organisation Setup (industry, organisation details, cycle & ownership) + the Super Admin.
type Plan = "trial" | "enterprise";

export function OnboardForm({ industries, regions, sizeBands, currencies, initialPlan = null }: { industries: string[]; regions: string[]; sizeBands: string[]; currencies: Opt[]; initialPlan?: Plan | null }) {
  const t = useT();
  const [plan, setPlan] = useState<Plan | null>(initialPlan);
  const [org, setOrg] = useState({
    industry: "", name: "", headcount: "", sizeBand: sizeBands[1] ?? "", region: regions[0] ?? "India", currency: "INR",
    cycleName: "", cycleStart: "", cycleEnd: "", sponsor: "", programmeOwner: "", primaryContact: "",
  });
  const [admin, setAdmin] = useState({ name: "", email: "", designation: "", phone: "" });
  const [agree, setAgree] = useState(false);
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; delivered: boolean; pendingPayment: boolean } | null>(null);

  const o = (k: keyof typeof org) => ({ value: org[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setOrg({ ...org, [k]: e.target.value }) });
  const a = (k: keyof typeof admin) => ({ value: admin[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAdmin({ ...admin, [k]: e.target.value }) });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!plan) { setError(t("Choose Free trial or Enterprise.")); return; }
    if (!org.industry) { setError(t("Pick the closest industry.")); return; }
    const hc = Number(org.headcount.replace(/[,\s]/g, ""));
    if (!Number.isInteger(hc) || hc <= 0) { setError(t("Employees in scope must be a positive whole number.")); return; }
    if (org.cycleStart && org.cycleEnd && org.cycleEnd <= org.cycleStart) { setError(t("The cycle must end after it starts.")); return; }
    if (!agree) { setError(t("Please confirm you are authorised to onboard this organisation.")); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/onboard", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ org: { ...org, headcount: hc }, admin, agree, website, plan }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || t("Onboarding failed (HTTP {status}).", { status: res.status })); setBusy(false); return; }
      setDone({ email: d.email, delivered: d.delivered !== false, pendingPayment: !!d.pendingPayment });
    } catch {
      setError(t("Network error — please try again."));
      setBusy(false);
    }
  }

  if (done?.pendingPayment) {
    return (
      <div className="ob-ok">
        <b>{t("Enterprise request received.")}</b>
        <p style={{ margin: "8px 0 0" }}>
          {(() => { const [x, y = ""] = t("Edstellar will contact {email} shortly with the invoice and payment details.").split("{email}"); return <>{x}<b>{done.email}</b>{y}</>; })()}
          {" "}{t("As soon as payment is confirmed your workspace is activated with the full report, and we email you a link to sign in as Super Admin.")}
        </p>
        <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>{t("Want to start now? You can onboard on the Free trial instead and upgrade later — nothing you enter is lost.")}</p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="ob-ok">
        <b>{t("Your organisation is set up.")}</b>
        <p style={{ margin: "8px 0 0" }}>
          {(() => { const [x, y = ""] = t("We've sent a sign-in link to {email}. Open it to set your password and sign in as Super Admin.").split("{email}"); return <>{x}<b>{done.email}</b>{y}</>; })()}
          {" "}{t("You'll complete your profile first, then you can add admins, job titles, employees and competencies.")}
        </p>
        {!done.delivered && <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>{t("If the email doesn't arrive within a few minutes, contact Edstellar and we'll resend it.")}</p>}
        <a className="btn" href="/login" style={{ display: "inline-block", marginTop: 14, padding: "9px 16px" }}>{t("Go to sign in")}</a>
      </div>
    );
  }

  const R = <span className="req">*</span>;
  return (
    <form onSubmit={submit} className="login-form">
      <div className="ob-sec">{t("Choose your plan")} {R}</div>
      <div className="ob-ind" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))" }}>
        <button type="button" className={plan === "trial" ? "on" : ""} onClick={() => setPlan("trial")} style={{ padding: "12px 14px" }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{t("Free trial")}</div>
          <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 400, marginTop: 3 }}>{t("Approved instantly. Run the cycle up to and including Consolidation: setup, import, framework, surveys, focus groups and consolidated needs.")}</div>
        </button>
        <button type="button" className={plan === "enterprise" ? "on" : ""} onClick={() => setPlan("enterprise")} style={{ padding: "12px 14px" }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{t("Enterprise")}</div>
          <div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 400, marginTop: 3 }}>{t("The full report: gap analysis, TNA report, TNI, development plans, learning paths, roadmap and training calendar. Activated after payment.")}</div>
        </button>
      </div>

      <div className="ob-sec">{t("What kind of organisation is this?")} {R}</div>
      <div className="ob-ind">
        {industries.map((i) => <button type="button" key={i} className={org.industry === i ? "on" : ""} onClick={() => setOrg({ ...org, industry: i })}>{t(i)}</button>)}
      </div>

      <div className="ob-sec">{t("Organisation details")}</div>
      <div className="ob-grid">
        <label className="login-field span2"><span>{t("Organisation name")} {R}</span><input required {...o("name")} placeholder={t("e.g. Brightwell Industries")} /></label>
        <label className="login-field"><span>{t("Employees in scope")} {R}</span><input required inputMode="numeric" {...o("headcount")} placeholder={t("e.g. 1,200")} /></label>
        <label className="login-field"><span>{t("Company size")}</span><select {...o("sizeBand")}>{sizeBands.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="login-field"><span>{t("Region / data residency")} {R}</span><select {...o("region")}>{regions.map((s) => <option key={s} value={s}>{t(s)}</option>)}</select></label>
        <label className="login-field"><span>{t("Reporting currency")} {R}</span><select {...o("currency")}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
      </div>

      <div className="ob-sec">{t("Cycle & ownership")}</div>
      <div className="ob-grid">
        <label className="login-field span2"><span>{t("Cycle name")} {R}</span><input required {...o("cycleName")} placeholder={t("e.g. FY27 Skills Review")} /></label>
        <label className="login-field"><span>{t("Cycle start")}</span><input type="date" {...o("cycleStart")} /></label>
        <label className="login-field"><span>{t("Cycle end")}</span><input type="date" min={org.cycleStart || undefined} {...o("cycleEnd")} /></label>
        <label className="login-field"><span>{t("Programme sponsor")}</span><input {...o("sponsor")} placeholder={t("e.g. CHRO")} /></label>
        <label className="login-field"><span>{t("Programme owner")}</span><input {...o("programmeOwner")} placeholder={t("e.g. L&D lead")} /></label>
        <label className="login-field span2"><span>{t("Primary contact")} <span className="hint">— {t("defaults to you")}</span></span><input {...o("primaryContact")} placeholder={t("Client-side point person")} /></label>
      </div>

      <div className="ob-sec">{t("You — the organisation's Super Admin")}</div>
      <div className="ob-grid">
        <label className="login-field"><span>{t("Full name")} {R}</span><input required autoComplete="name" {...a("name")} /></label>
        <label className="login-field"><span>{t("Work email")} {R}</span><input required type="email" autoComplete="email" {...a("email")} placeholder={t("you@company.com")} /></label>
        <label className="login-field"><span>{t("Job title")} {R}</span><input required {...a("designation")} placeholder={t("e.g. Head of L&D")} /></label>
        <label className="login-field"><span>{t("Phone")}</span><input type="tel" autoComplete="tel" {...a("phone")} /></label>
      </div>
      <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} />
      <label className="ob-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> {t("I am authorised to onboard this organisation and to share its employee data with Edstellar for this training-needs cycle.")}</label>

      {error && <div className="login-error">{error}</div>}
      <button className="btn" type="submit" disabled={busy} style={{ width: "100%", padding: "11px 15px" }}>
        {busy ? (plan === "enterprise" ? t("Sending your request…") : t("Setting up your organisation… (this takes a few seconds)"))
          : plan === "enterprise" ? t("Request Enterprise") : t("Start free trial & email my sign-in link")}
      </button>
    </form>
  );
}
