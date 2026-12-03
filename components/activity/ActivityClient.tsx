"use client";
import { useEffect, useState } from "react";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

export interface ActivityRow {
  id: string; when: string; actor: string; role: string; area: string; action: string; record: string; change: string; reason: string;
}

const CAT_COLOR: Record<string, string> = {
  Framework: "var(--pine)", Survey: "var(--brass)", Report: "var(--g-hi)", Roadmap: "var(--pine)",
  "Focus Groups": "var(--brass)", Assessment: "var(--g-ok)", Budget: "var(--brass)", Calibration: "var(--g-hi)",
  "Data Import": "var(--muted-2)", Setup: "var(--muted-2)", Calendar: "var(--pine)", Access: "var(--g-hi)", AI: "var(--brass)",
};

/** Area names (lib/rules ACTIVITY_AREAS), marked for translation; shown with t(area). */
export const ACTIVITY_AREA_LABELS = [tx("Setup"), tx("Data Import"), tx("Framework"), tx("Survey"), tx("Assessment"), tx("Calibration"), tx("Focus Groups"), tx("Consolidation"), tx("Development Plans"), tx("Learning Paths"), tx("Roadmap"), tx("Budget"), tx("Calendar"), tx("Report"), tx("Services"), tx("Access")] as const;

interface Filters { area: string; person: string; from: string; to: string }
const NONE: Filters = { area: "All", person: "All", from: "", to: "" };

function qs(f: Filters, page?: number) {
  const p = new URLSearchParams();
  if (f.area !== "All") p.set("area", f.area);
  if (f.person !== "All") p.set("person", f.person);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (page) p.set("page", String(page));
  return p.toString();
}

// Activity Log screen: filters by area (fixed 18-area list), person and date range — applied on the
// server, so the count, the pages and the CSV export cover every matching event.
export function ActivityClient({ areas, people, canExport }: { areas: string[]; people: string[]; canExport: boolean }) {
  const t = useT();
  const tag = useIntlTag();
  const [f, setF] = useState<Filters>(NONE);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: ActivityRow[]; total: number; pages: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    fetch(`/api/activity?${qs(f, page)}`, { cache: "no-store" })
      .then(async (res) => {
        const d = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) { setErr(d.error || t("Couldn't load the log (HTTP {status}).", { status: res.status })); return; }
        setErr(null);
        setData({ rows: d.rows, total: d.total, pages: d.pages });
      })
      .catch(() => live && setErr(t("Couldn't load the log.")))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [f, page]);

  const set = (patch: Partial<Filters>) => { setF((x) => ({ ...x, ...patch })); setPage(1); };
  const filtered = f.area !== "All" || f.person !== "All" || !!f.from || !!f.to;
  const total = data?.total ?? 0;

  return (
    <>
      <div className="filters">
        <div className="sel"><label>{t("Area")}</label><select value={f.area} onChange={(e) => set({ area: e.target.value })}><option value="All">{t("All")}</option>{areas.map((c) => <option key={c} value={c}>{t(c)}</option>)}</select></div>
        <div className="sel"><label>{t("Person")}</label><select value={f.person} onChange={(e) => set({ person: e.target.value })}><option value="All">{t("All")}</option>{people.map((a) => <option key={a}>{a}</option>)}</select></div>
        <div className="sel"><label>{t("From")}</label><input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} style={{ fontFamily: "inherit", fontSize: 13, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8 }} /></div>
        <div className="sel"><label>{t("To")}</label><input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} style={{ fontFamily: "inherit", fontSize: 13, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8 }} /></div>
        {filtered && <button className="btn ghost" style={{ alignSelf: "flex-end" }} onClick={() => { setF(NONE); setPage(1); }}>{t("Clear filters")}</button>}
        <div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center", alignSelf: "flex-end" }}>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{loading && !data ? "…" : total === 1 ? t("1 event") : t("{n} events", { n: total.toLocaleString(tag) })}</span>
          {canExport && <a className="btn ghost" href={`/api/activity/export?${qs(f)}`} download>{t("Export CSV")}</a>}
        </div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {data && data.rows.length === 0 ? <div className="emptybox">{t("No events match these filters")}</div> : data && (
        <div className="card pad0" style={{ opacity: loading ? 0.6 : 1 }}>
          <table>
            <thead><tr><th>{t("When")}</th><th>{t("Person")}</th><th>{t("Area")}</th><th>{t("Action")}</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: "nowrap", color: "var(--muted)", fontSize: 12, verticalAlign: "top" }}>{new Date(r.when).toLocaleString(tag, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                  <td style={{ verticalAlign: "top" }}><div style={{ fontWeight: 600 }}>{r.actor}</div>{r.role && <div style={{ fontSize: 11, color: "var(--muted)" }}>{r.role}</div>}</td>
                  <td style={{ verticalAlign: "top" }}><span className="pill" style={{ color: CAT_COLOR[r.area] || "var(--muted)", borderColor: "var(--line)" }}>{t(r.area)}</span></td>
                  <td>
                    <div>{r.action}</div>
                    {(r.record || r.change) && (
                      <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>
                        {r.record && <span className="src">{r.record}</span>}
                        {r.change && <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11 }}>{r.change}</span>}
                      </div>
                    )}
                    {r.reason && <div style={{ fontSize: 11.5, marginTop: 3 }}><b style={{ color: "var(--muted)" }}>{t("Reason:")}</b> {r.reason}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.pages > 1 && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "flex-end", marginTop: 12 }}>
          <button className="btn ghost" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>{t("‹ Newer")}</button>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Page {page} of {pages}", { page, pages: data.pages })}</span>
          <button className="btn ghost" disabled={page >= data.pages || loading} onClick={() => setPage((p) => p + 1)}>{t("Older ›")}</button>
        </div>
      )}
      <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>{t("Immutable audit trail — person, role, timestamp, action and from → to for every key mutation (BRD §10.3).")}</p>
    </>
  );
}
