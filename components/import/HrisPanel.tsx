"use client";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { PROVIDERS, providerMeta, type HrisProvider } from "@/lib/hris/providers";

export interface HrisSheet {
  headers: string[];
  data: string[][];
  mapping: Record<string, string>;
  defaultConsent: boolean;
  provider: string;
}

interface Conn {
  provider: HrisProvider;
  config: Record<string, string>;
  secretsSet: string[];
  status: string;
  lastSyncAt: string | null;
  lastSyncStats: Record<string, number> | null;
  lastError: string | null;
}

// BRD v2.1 §6.1 connector status labels.
type SyncLabel = "Not connected" | "Syncing" | "Synced";
function StatusChip({ label }: { label: SyncLabel }) {
  const color = label === "Synced" ? "var(--g-ok)" : label === "Syncing" ? "var(--brass)" : "var(--muted-2)";
  return <span className="chip" style={{ color, borderColor: color, marginLeft: 6 }}>{label}</span>;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");

// HRIS sync intake: configure the connector once, then "Sync now" pulls the active workforce and
// hands it to the importer as a sheet for mapping → dry-run → apply.
export function HrisPanel({ inp, sheet, onPulled, onClear }: { inp: React.CSSProperties; sheet: HrisSheet | null; onPulled: (s: HrisSheet) => void; onClear: () => void }) {
  const [conn, setConn] = useState<Conn | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [provider, setProvider] = useState<HrisProvider>("workday");
  const [config, setConfig] = useState<Record<string, string>>({});
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<null | "save" | "test" | "sync" | "disconnect">(null);
  const [err, setErr] = useState<string | null>(null);
  const [testMsg, setTestMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/hris").then((r) => r.json()).then((d) => { setConn(d.connection); setEditing(!d.connection); setLoaded(true); }).catch(() => setLoaded(true));
  }, []);

  function startEdit() {
    if (conn) { setProvider(conn.provider); setConfig(conn.config); setConsent(conn.config.defaultConsent === "true"); }
    setSecrets({}); setTestMsg(null); setErr(null); setEditing(true);
  }

  async function post(action: "save" | "test" | "disconnect") {
    setBusy(action); setErr(null); if (action !== "save") setTestMsg(null);
    try {
      const res = await fetch("/api/hris", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action === "disconnect" ? { action } : { action, provider, config, secrets, defaultConsent: consent }) });
      const d = await res.json();
      if (!res.ok) { setErr(d.error || `Request failed (HTTP ${res.status})`); return; }
      if (action === "test") setTestMsg(`Connected — ${d.count.toLocaleString()} active employee record${d.count === 1 ? "" : "s"} found · fields: ${d.fields.slice(0, 8).join(", ")}${d.fields.length > 8 ? "…" : ""}`);
      else { setConn(d.connection); setEditing(!d.connection); setSecrets({}); if (action === "disconnect") { setConfig({}); onClear(); } }
    } catch { setErr("Network error"); } finally { setBusy(null); }
  }

  async function sync() {
    setBusy("sync"); setErr(null);
    try {
      const res = await fetch("/api/hris/sync", { method: "POST" });
      const d = await res.json();
      if (!res.ok) { setErr(d.error || `Sync failed (HTTP ${res.status})`); fetch("/api/hris").then((r) => r.json()).then((x) => setConn(x.connection)); return; }
      onPulled(d);
    } catch { setErr("Network error"); } finally { setBusy(null); }
  }

  if (!loaded) return <div className="upl"><Icon name="layers" size={16} /><div style={{ flex: 1, fontSize: 12.5, color: "var(--muted)" }}>Loading connector…</div></div>;

  if (editing) {
    const meta = providerMeta(provider)!;
    const sameProvider = conn?.provider === provider;
    return (
      <div className="card" style={{ border: "1px solid var(--line)", marginBottom: 0 }}>
        <div className="cardhead"><h3>Connect your HRIS {!conn && <StatusChip label="Not connected" />}</h3><span className="chip">credentials encrypted at rest</span></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 8, marginBottom: 12 }}>
          {PROVIDERS.map((p) => (
            <div key={p.id} className={`methodcard ${p.id === provider ? "on" : ""}`} onClick={() => { setProvider(p.id); setTestMsg(null); setErr(null); }}><div className="mt">{p.name}</div></div>
          ))}
        </div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 12px" }}>{meta.blurb}</p>
        <div style={{ display: "grid", gap: 10 }}>
          {meta.fields.map((f) => (
            <label key={f.key} style={{ display: "grid", gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{f.label}{f.optional ? <span style={{ color: "var(--muted-2)", fontWeight: 400 }}> · optional</span> : null}</span>
              {f.options ? (
                <select style={{ ...inp, cursor: "pointer" }} value={config[f.key] || f.options[0].value} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })}>
                  {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : f.secret ? (
                <input type="password" autoComplete="new-password" style={inp} value={secrets[f.key] || ""} placeholder={sameProvider && conn?.secretsSet.includes(f.key) ? "•••••••• stored — leave blank to keep" : ""} onChange={(e) => setSecrets({ ...secrets, [f.key]: e.target.value })} />
              ) : (
                <input style={inp} value={config[f.key] || ""} placeholder={f.placeholder} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} />
              )}
              {f.help && <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{f.help}</span>}
            </label>
          ))}
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, cursor: "pointer" }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
            <span>Record consent as <b>given</b> for synced employees when the HRIS has no consent field <span style={{ color: "var(--muted-2)" }}>— only tick if the organisation has a documented lawful basis (DPDP / GDPR) covering this processing. Otherwise synced employees are excluded from individual analysis until consent is captured.</span></span>
          </label>
        </div>
        {testMsg && <div className="upl" style={{ borderColor: "var(--pine-200)", background: "var(--pine-050)", marginTop: 12 }}><span className="ok">✓</span><div style={{ flex: 1, fontSize: 12.5 }}>{testMsg}</div></div>}
        {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          {conn && <button className="btn ghost" onClick={() => { setEditing(false); setErr(null); }}>Cancel</button>}
          <button className="btn ghost" style={{ marginLeft: "auto" }} disabled={!!busy} onClick={() => post("test")}>{busy === "test" ? "Testing…" : "Test connection"}</button>
          <button className="btn" disabled={!!busy} onClick={() => post("save")}>{busy === "save" ? "Saving…" : "Save connector"}</button>
        </div>
      </div>
    );
  }

  const name = providerMeta(conn!.provider)?.name || conn!.provider;
  const st = conn!.lastSyncStats;
  const label: SyncLabel = busy === "sync" ? "Syncing" : sheet || conn!.lastSyncAt ? "Synced" : "Not connected";
  const lastAt = sheet ? "just now" : when(conn!.lastSyncAt);
  const records = sheet ? sheet.data.length : st?.pulled;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="upl" style={sheet ? { borderColor: "var(--pine-200)", background: "var(--pine-050)" } : undefined}><Icon name="layers" size={16} /><div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{name} connector <StatusChip label={label} />{conn!.status === "error" && <span className="chip" style={{ color: "var(--g-hi)", borderColor: "var(--g-hi)", marginLeft: 4 }}>Error</span>}</div>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>
          Last sync: {lastAt}{records != null ? ` · ${records.toLocaleString()} record${records === 1 ? "" : "s"}` : ""}
          {sheet ? ` · ${sheet.headers.length} fields — continue to map and review` : st ? ` · ${st.created} new, ${st.updated} updated${st.deactivated ? `, ${st.deactivated} deactivated` : ""}` : ""}
        </div>
      </div><button className={sheet ? "btn ghost" : "btn"} disabled={!!busy} onClick={sync}>{busy === "sync" ? "Syncing…" : sheet || conn!.lastSyncAt ? "Re-sync" : "Connect & sync"}</button></div>
      {conn!.lastError && !sheet && <div className="login-error">{conn!.lastError}</div>}
      {err && <div className="login-error">{err}</div>}
      <div style={{ display: "flex", gap: 14, fontSize: 12 }}>
        <span style={{ color: "var(--muted-2)" }}>Each sync is a delta: new employees are added, changed records updated, and leavers can be deactivated — reviewed in the dry-run before anything is applied.</span>
        <button className="expandbtn" style={{ marginLeft: "auto", whiteSpace: "nowrap" }} onClick={startEdit}>Edit connector</button>
        <button className="expandbtn" style={{ color: "var(--g-hi)", whiteSpace: "nowrap" }} disabled={!!busy} onClick={() => post("disconnect")}>{busy === "disconnect" ? "Disconnecting…" : "Disconnect"}</button>
      </div>
    </div>
  );
}
