"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";

const NO_MANAGER = "__none__";
type Field = { key: string; label: string; req: string; dataType: string; options?: string[] };
type Lists = { departments: string[]; businessUnits: string[]; sites: string[]; teams: string[]; roles: string[] };

const LIST_FOR: Record<string, keyof Lists> = { department: "departments", businessUnit: "businessUnits", location: "sites", team: "teams", jobRole: "roles" };
const ORDER = ["employeeCode", "fullName", "workEmail", "jobRole", "department", "jobLevel", "manager", "secondaryManager", "businessUnit", "location", "team", "employmentType", "availableTrainingDays"];

export function ProfileForm({ fields, initial, lockedCode, bands, lists, people, editing }: {
  fields: Field[]; initial: Record<string, string | boolean>; lockedCode: boolean; bands: { code: string; name: string }[];
  lists: Lists; people: { id: string; name: string; code: string; dept: string | null }[]; editing: boolean;
}) {
  const router = useRouter();
  const t = useT();
  const [v, setV] = useState<Record<string, string | boolean>>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);

  const shown = fields.filter((f) => f.key !== "consent");
  shown.sort((a, b) => (ORDER.indexOf(a.key) === -1 ? 99 : ORDER.indexOf(a.key)) - (ORDER.indexOf(b.key) === -1 ? 99 : ORDER.indexOf(b.key)));
  const consentField = fields.find((f) => f.key === "consent");
  const set = (k: string, val: string | boolean) => setV((s) => ({ ...s, [k]: val }));
  const str = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const miss = fields.filter((f) => f.req === "Required" && (f.key === "consent" ? v.consent !== true : !str(f.key).trim())).map((f) => f.key);
    setMissing(miss);
    if (miss.length) { setError(t("Please fill: {fields}.", { fields: miss.map((k) => t(fields.find((f) => f.key === k)?.label ?? k)).join(", ") })); return; }
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values: v }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || t("Couldn't save (HTTP {status}).", { status: res.status })); setMissing(d.missing || []); setBusy(false); return; }
      router.push(d.redirect || "/"); router.refresh();
    } catch { setError(t("Network error — please try again.")); setBusy(false); }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login"); router.refresh();
  }

  const input = (f: Field) => {
    const bad = missing.includes(f.key) ? { borderColor: "var(--g-hi)" } : undefined;
    if (f.key === "workEmail") return <input value={str("workEmail")} disabled />;
    if (f.key === "employeeCode") return <input value={str("employeeCode")} disabled={lockedCode} style={bad} onChange={(e) => set(f.key, e.target.value)} placeholder={t("Your employee ID / staff number")} />;
    if (f.key === "jobLevel" && bands.length) {
      return <select value={str(f.key)} style={bad} onChange={(e) => set(f.key, e.target.value)}><option value="">{t("Select…")}</option>{bands.map((b) => <option key={b.code} value={b.code}>{b.name && b.name !== b.code ? `${b.code} — ${b.name}` : b.code}</option>)}</select>;
    }
    if (f.key === "manager" || f.key === "secondaryManager") {
      return (
        <select value={str(f.key)} style={bad} onChange={(e) => set(f.key, e.target.value)}>
          <option value="">{t("Select…")}</option>
          {f.key === "manager" && <option value={NO_MANAGER}>{t("No manager — I am at the top of the organisation")}</option>}
          {f.key === "secondaryManager" && <option value={NO_MANAGER}>{t("None")}</option>}
          {people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.code}{p.dept ? ` · ${p.dept}` : ""}</option>)}
        </select>
      );
    }
    if (f.key === "availableTrainingDays" || f.dataType === "number") return <input type="number" min={0} value={str(f.key)} style={bad} onChange={(e) => set(f.key, e.target.value)} />;
    if (f.dataType === "date") return <input type="date" value={str(f.key)} style={bad} onChange={(e) => set(f.key, e.target.value)} />;
    if (f.dataType === "picklist" && f.options?.length) return <select value={str(f.key)} style={bad} onChange={(e) => set(f.key, e.target.value)}><option value="">{t("Select…")}</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>;
    const list = LIST_FOR[f.key] ? lists[LIST_FOR[f.key]] : [];
    return (
      <>
        <input value={str(f.key)} style={bad} list={list.length ? `dl-${f.key}` : undefined} onChange={(e) => set(f.key, e.target.value)} />
        {list.length > 0 && <datalist id={`dl-${f.key}`}>{list.map((o) => <option key={o} value={o} />)}</datalist>}
      </>
    );
  };

  return (
    <form onSubmit={submit} className="login-form">
      <div className="ob-grid">
        {shown.map((f) => (
          <label key={f.key} className="login-field">
            <span>{t(f.label)}{f.req === "Required" && <span className="req">*</span>}{f.key === "manager" && people.length === 0 && <span className="hint"> — {t("nobody else is on the master yet")}</span>}</span>
            {input(f)}
          </label>
        ))}
      </div>
      {consentField && (
        <label className="ob-check" style={missing.includes("consent") ? { color: "var(--g-hi)" } : undefined}>
          <input type="checkbox" checked={v.consent === true} onChange={(e) => set("consent", e.target.checked)} />
          <span>{t("I consent to my details and assessment data being used for this organisation's training-needs analysis.")}{consentField.req === "Required" && <span className="req" style={{ color: "var(--g-hi)" }}> *</span>}</span>
        </label>
      )}
      {error && <div className="login-error">{error}</div>}
      <button className="btn" type="submit" disabled={busy} style={{ width: "100%", padding: "11px 15px" }}>{busy ? t("Saving…") : editing ? t("Save changes") : t("Save profile & continue")}</button>
      <div style={{ textAlign: "center", fontSize: 12.5 }}>
        {editing ? <a href="/" style={{ color: "var(--muted)" }}>{t("Cancel")}</a> : <button type="button" onClick={logout} style={{ background: "none", border: 0, color: "var(--muted)", cursor: "pointer", fontFamily: "inherit", fontSize: 12.5 }}>{t("Sign out")}</button>}
      </div>
    </form>
  );
}
