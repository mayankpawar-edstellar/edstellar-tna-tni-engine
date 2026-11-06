"use client";
import { useState } from "react";

type Opt = { code: string; label: string };

// Page 1 of Organisation Setup (industry, organisation details, cycle & ownership) + the Super Admin.
export function OnboardForm({ industries, regions, sizeBands, currencies }: { industries: string[]; regions: string[]; sizeBands: string[]; currencies: Opt[] }) {
  const [org, setOrg] = useState({
    industry: "", name: "", headcount: "", sizeBand: sizeBands[1] ?? "", region: regions[0] ?? "India", currency: "INR",
    cycleName: "", cycleStart: "", cycleEnd: "", sponsor: "", programmeOwner: "", primaryContact: "",
  });
  const [admin, setAdmin] = useState({ name: "", email: "", designation: "", phone: "" });
  const [agree, setAgree] = useState(false);
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; delivered: boolean } | null>(null);

  const o = (k: keyof typeof org) => ({ value: org[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setOrg({ ...org, [k]: e.target.value }) });
  const a = (k: keyof typeof admin) => ({ value: admin[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAdmin({ ...admin, [k]: e.target.value }) });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!org.industry) { setError("Pick the closest industry."); return; }
    const hc = Number(org.headcount.replace(/[,\s]/g, ""));
    if (!Number.isInteger(hc) || hc <= 0) { setError("Employees in scope must be a positive whole number."); return; }
    if (org.cycleStart && org.cycleEnd && org.cycleEnd <= org.cycleStart) { setError("The cycle must end after it starts."); return; }
    if (!agree) { setError("Please confirm you are authorised to onboard this organisation."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/onboard", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ org: { ...org, headcount: hc }, admin, agree, website }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || `Onboarding failed (HTTP ${res.status}).`); setBusy(false); return; }
      setDone({ email: d.email, delivered: d.delivered !== false });
    } catch {
      setError("Network error — please try again.");
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="ob-ok">
        <b>Your organisation is set up.</b>
        <p style={{ margin: "8px 0 0" }}>
          We&apos;ve sent a sign-in link to <b>{done.email}</b>. Open it to set your password and sign in as Super Admin.
          You&apos;ll complete your profile first, then you can add admins, job titles, employees and competencies.
        </p>
        {!done.delivered && <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>If the email doesn&apos;t arrive within a few minutes, contact Edstellar and we&apos;ll resend it.</p>}
        <a className="btn" href="/login" style={{ display: "inline-block", marginTop: 14, padding: "9px 16px" }}>Go to sign in</a>
      </div>
    );
  }

  const R = <span className="req">*</span>;
  return (
    <form onSubmit={submit} className="login-form">
      <div className="ob-sec">What kind of organisation is this? {R}</div>
      <div className="ob-ind">
        {industries.map((i) => <button type="button" key={i} className={org.industry === i ? "on" : ""} onClick={() => setOrg({ ...org, industry: i })}>{i}</button>)}
      </div>

      <div className="ob-sec">Organisation details</div>
      <div className="ob-grid">
        <label className="login-field span2"><span>Organisation name {R}</span><input required {...o("name")} placeholder="e.g. Brightwell Industries" /></label>
        <label className="login-field"><span>Employees in scope {R}</span><input required inputMode="numeric" {...o("headcount")} placeholder="e.g. 1,200" /></label>
        <label className="login-field"><span>Company size</span><select {...o("sizeBand")}>{sizeBands.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="login-field"><span>Region / data residency {R}</span><select {...o("region")}>{regions.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="login-field"><span>Reporting currency {R}</span><select {...o("currency")}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
      </div>

      <div className="ob-sec">Cycle &amp; ownership</div>
      <div className="ob-grid">
        <label className="login-field span2"><span>Cycle name {R}</span><input required {...o("cycleName")} placeholder="e.g. FY27 Skills Review" /></label>
        <label className="login-field"><span>Cycle start</span><input type="date" {...o("cycleStart")} /></label>
        <label className="login-field"><span>Cycle end</span><input type="date" min={org.cycleStart || undefined} {...o("cycleEnd")} /></label>
        <label className="login-field"><span>Programme sponsor</span><input {...o("sponsor")} placeholder="e.g. CHRO" /></label>
        <label className="login-field"><span>Programme owner</span><input {...o("programmeOwner")} placeholder="e.g. L&D lead" /></label>
        <label className="login-field span2"><span>Primary contact <span className="hint">— defaults to you</span></span><input {...o("primaryContact")} placeholder="Client-side point person" /></label>
      </div>

      <div className="ob-sec">You — the organisation&apos;s Super Admin</div>
      <div className="ob-grid">
        <label className="login-field"><span>Full name {R}</span><input required autoComplete="name" {...a("name")} /></label>
        <label className="login-field"><span>Work email {R}</span><input required type="email" autoComplete="email" {...a("email")} placeholder="you@company.com" /></label>
        <label className="login-field"><span>Job title {R}</span><input required {...a("designation")} placeholder="e.g. Head of L&D" /></label>
        <label className="login-field"><span>Phone</span><input type="tel" autoComplete="tel" {...a("phone")} /></label>
      </div>
      <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} />
      <label className="ob-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I am authorised to onboard this organisation and to share its employee data with Edstellar for this training-needs cycle.</label>

      {error && <div className="login-error">{error}</div>}
      <button className="btn" type="submit" disabled={busy} style={{ width: "100%", padding: "11px 15px" }}>
        {busy ? "Setting up your organisation… (this takes a few seconds)" : "Onboard organisation & email my sign-in link"}
      </button>
    </form>
  );
}
