"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";

export function LoginForm() {
  const router = useRouter();
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t("Sign-in failed."));
        setBusy(false);
        return;
      }
      router.push(data.redirect || "/");
      router.refresh();
    } catch {
      setError(t("Network error. Is the server running?"));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="login-form">
      <label className="login-field">
        <span>{t("Work email")}</span>
        <input
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("you@company.com")}
          required
        />
      </label>
      <label className="login-field">
        <span>{t("Password")}</span>
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          required
        />
      </label>
      {error && <div className="login-error">{error}</div>}
      <button className="btn" type="submit" disabled={busy} style={{ width: "100%", padding: "11px 15px" }}>
        {busy ? t("Signing in…") : t("Sign in")}
      </button>
      <div style={{ textAlign: "right", fontSize: 12.5 }}><a href="/login/forgot" style={{ color: "var(--muted)" }}>{t("Forgot password?")}</a></div>
    </form>
  );
}

/** Sign-in link form: the invitee sets a password and is signed in (BRD §11, v2.1). */
export function InviteForm({ token, t: tenantSlug, endpoint = "/api/auth/invite", cta }: { token: string; t: string; endpoint?: string; cta?: string }) {
  const router = useRouter();
  const t = useT();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) { setError(t("Use at least 8 characters.")); return; }
    if (password !== confirm) { setError(t("The two passwords do not match.")); return; }
    setBusy(true);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: tenantSlug, token, password }) });
      const data = await res.json();
      if (!res.ok) { setError(data.error || t("Activation failed.")); setBusy(false); return; }
      router.push(data.redirect || "/");
      router.refresh();
    } catch {
      setError(t("Network error. Is the server running?"));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="login-form">
      <label className="login-field">
        <span>{t("New password")}</span>
        <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("At least 8 characters")} required />
      </label>
      <label className="login-field">
        <span>{t("Confirm password")}</span>
        <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
      </label>
      {error && <div className="login-error">{error}</div>}
      <button className="btn" type="submit" disabled={busy} style={{ width: "100%", padding: "11px 15px" }}>
        {busy ? t("Saving…") : cta ?? t("Activate account & sign in")}
      </button>
    </form>
  );
}

/** Forgot password: request a reset link by email. */
export function ForgotForm() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const data = await res.json();
      if (!res.ok) setError(data.error || t("Something went wrong."));
      else setMsg(data.message);
    } catch { setError(t("Network error. Is the server running?")); }
    setBusy(false);
  }
  if (msg) return <div className="login-error" style={{ background: "var(--paper)", borderColor: "var(--line)", color: "var(--ink)" }}>{msg}</div>;
  return (
    <form onSubmit={onSubmit} className="login-form">
      <label className="login-field">
        <span>{t("Work email")}</span>
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("you@company.com")} required />
      </label>
      {error && <div className="login-error">{error}</div>}
      <button className="btn" type="submit" disabled={busy} style={{ width: "100%", padding: "11px 15px" }}>{busy ? t("Sending…") : t("Email me a reset link")}</button>
    </form>
  );
}
