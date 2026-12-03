"use client";
import { useMemo, useState } from "react";
import { ProfileDrill } from "@/components/gaps/GapClient";
import type { EmployeeProfile } from "@/lib/analysis/gaps";
import { AnchorNote, GapValue } from "@/components/common/GapUi";
import { levelWithName, type GapAnchor } from "@/lib/rules";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

/** One reconciled need for one person (gap > 0), ranked by individual priority. */
export interface PersonNeed {
  kind: string; name: string; domain: string | null; criticality: string;
  current: number; required: number; gap: number; score: number;
  self: boolean; manager: boolean; lowConfidence: boolean; calibrated: boolean;
  /** A confirmed theme on this item concerns the person's department, role or level (cohort-level). */
  focusGroup: boolean; themes: string[];
  verdict: string | null; rootCause: string | null;
}

export interface ConsolidationData {
  anchor: GapAnchor;
  employees: { id: string; name: string; dept: string; role: string; level: string; manager: string | null; needs: PersonNeed[] }[];
  /** Distinct organisation-level needs, ranked by gap importance. */
  needs: {
    key: string; name: string; kind: string; criticality: string; people: number; avgGap: number;
    selfN: number; mgrN: number; fgd: boolean; requests: number;
    triangulation: string | null; rootCause: string | null;
    emps: { id: string; name: string; dept: string; gap: number }[];
  }[];
  /** Net-new needs surfaced only in focus groups (Extends). */
  netNew: { name: string; kind: string; rootCause: string; affected: string | null }[];
  funnel: { selfSig: number; mgrSig: number; fgdMatched: number; requests: number; perPerson: number };
}

const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };
const greyCrit = { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" };

/** Where a reconciled need goes next, from its focus-group verdict. */
function needRouting(dir: string | null): { label: string; cls: string; why: string } {
  if (dir === "Contradicts") return { label: tx("Held · no training"), cls: "contra", why: tx("Focus groups trace this to a non-skill root cause — held, no training intervention.") };
  if (dir === "Extends") return { label: tx("Framework review"), cls: "extend", why: tx("Surfaced beyond the survey — routed to the framework, not the plan.") };
  return { label: tx("Training · TNI"), cls: "corrob", why: tx("A measured skills gap — feeds a training need indicator.") };
}

export function ConsolidationClient({ data }: { data: ConsolidationData }) {
  const t = useT();
  const [mode, setMode] = useState<"person" | "need">("person");
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);

  async function openProfile(employeeId: string) {
    const res = await fetch(`/api/gaps/employee?employeeId=${employeeId}`);
    const d = await res.json();
    if (res.ok) setProfile(d.profile);
  }

  return (
    <>
      <div className="ph"><div><h1 className="serif">{t("Consolidation")}</h1><p>{t("The pivot of the cycle: every capability signal — self-assessment, manager rating and focus groups — reconciled into one")} <b>{t("deduplicated, source-traced")}</b> {t("set of needs per person.")} {t("This reconciled set is the single input to Gap Analysis, the TNA report and TNI.")}</p></div><AnchorNote anchor={data.anchor} /></div>
      <div className="seg" style={{ marginBottom: 16 }}>
        <button className={mode === "person" ? "on" : ""} onClick={() => setMode("person")}>{t("By person")}</button>
        <button className={mode === "need" ? "on" : ""} onClick={() => setMode("need")}>{t("By need · organisation")}</button>
      </div>
      {mode === "person" ? <ByPerson data={data} /> : <ByNeed data={data} onEmployee={openProfile} />}
      {profile && <ProfileDrill profile={profile} scale={[]} onClose={() => setProfile(null)} />}
    </>
  );
}

function ByNeed({ data, onEmployee }: { data: ConsolidationData; onEmployee: (id: string) => void }) {
  const t = useT();
  const tag = useIntlTag();
  const [open, setOpen] = useState<string | null>(null);
  const f = data.funnel;
  const raw = f.selfSig + f.mgrSig + f.fgdMatched + f.requests;
  const distinct = data.needs.length + data.netNew.length;
  const held = data.needs.filter((n) => n.triangulation === "Contradicts").length;
  const corr = data.needs.filter((n) => n.triangulation === "Corroborates").length;
  const extendItems = data.needs.filter((n) => n.triangulation === "Extends").length;
  const routeTraining = data.needs.length - held - extendItems;
  const routeFramework = data.netNew.length + extendItems;

  const step = (num: number, val: number, lab: string, sub: string) => (
    <div style={{ flex: 1, minWidth: 0 }}><div className="card" style={{ margin: 0, textAlign: "center", padding: "16px 12px" }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".04em" }}>{t("STEP {n}", { n: num })}</div>
      <div style={{ fontFamily: "'Fraunces',serif", fontSize: 26, fontWeight: 600, margin: "4px 0 2px" }}>{val.toLocaleString(tag)}</div>
      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{lab}</div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>{sub}</div>
    </div></div>
  );
  const arrow = <div style={{ flex: "0 0 auto", display: "flex", alignItems: "center", color: "var(--muted-2)", fontSize: 20, padding: "0 2px" }}>→</div>;
  const srcChip = (txt: string, n: number | null, on: boolean) => (
    <span key={txt} style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 20, border: `1px solid ${on ? "var(--pine)" : "var(--line)"}`, background: on ? "var(--pine-050)" : "#fff", color: on ? "var(--pine)" : "var(--muted-2)", marginRight: 4, whiteSpace: "nowrap" }}>{txt}{n != null && on ? ` ${n}` : ""}</span>
  );

  return (
    <>
      <div className="anchornote"><div><b>{t("Many signals in, one clean list out.")}</b> {t("The same need raised by a person's self-rating, their manager and a focus group is collapsed into a single need; the same need across many people becomes one demand item with a headcount. Nothing is lost — every row keeps its source trace.")}</div></div>

      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: "4px 0 8px" }}>{t("The reconciliation funnel")}</div>
      <div style={{ display: "flex", alignItems: "stretch", gap: 6, marginBottom: 8 }}>
        {step(1, raw, t("Raw signals"), t("self · manager · focus groups · requests"))}{arrow}
        {step(2, f.perPerson, t("Per-person needs"), t("same-person duplicates merged"))}{arrow}
        {step(3, distinct, t("Distinct org needs"), t("deduplicated across people"))}{arrow}
        {step(4, distinct, t("Routed to action"), t("{training} training · {held} held · {framework} framework", { training: routeTraining, held, framework: routeFramework }))}
      </div>
      <div style={{ fontSize: 11, color: "var(--muted-2)", marginBottom: 16 }}>{t("Computed live from this cycle: {self} self and {mgr} manager signals, {fgd} focus-group-matched needs and {req} employee requests (a demand signal folded in at consolidation).", { self: f.selfSig.toLocaleString(tag), mgr: f.mgrSig.toLocaleString(tag), fgd: f.fgdMatched, req: f.requests })}</div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">{t("Distinct needs")}</div><div className="val">{distinct}</div></div>
        <div className="kpi"><div className="lab">{t("Corroborated by FGD")}</div><div className="val">{corr}</div></div>
        <div className="kpi"><div className="lab">{t("Contradicted (held)")}</div><div className="val">{held}</div></div>
        <div className="kpi"><div className="lab">{t("Net-new (extend)")}</div><div className="val">{data.netNew.length}</div></div>
      </div>

      <div className="card pad0" style={{ marginBottom: 16 }}>
        <div style={{ padding: "16px 20px 4px" }}><h3>{t("Distinct need set — organisation")}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 10px" }}>{t("One row per reconciled need.")} <b>{t("People")}</b> {t("is how many the need affects;")} <b>{t("Sources")}</b> {t("shows which channels raised it;")} <b>{t("Routing")}</b> {t("is where it goes next.")} {t("Click a row to see the people behind it.")}</p></div>
        <table>
          <thead><tr><th>{t("Need")}</th><th>{t("Kind")}</th><th>{t("People")}</th><th>{t("Avg gap")}</th><th>{t("Criticality")}</th><th>{t("Sources")}</th><th>{t("Triangulation")}</th><th>{t("Routing")}</th></tr></thead>
          <tbody>
            {data.needs.length === 0 && data.netNew.length === 0 && <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--muted)", padding: 22 }}>{t("No open needs — complete the survey and focus groups first.")}</td></tr>}
            {data.needs.map((n) => {
              const rt = needRouting(n.triangulation);
              const isOpen = open === n.key;
              return [
                <tr key={n.key} className="clickrow" onClick={() => setOpen(isOpen ? null : n.key)}>
                  <td style={{ fontWeight: 600 }}>{n.name} {isOpen ? "▾" : "▸"}</td>
                  <td><span className="pill">{t(n.kind)}</span></td>
                  <td>{n.people}</td>
                  <td className="gapnum"><GapValue gap={n.avgGap} /></td>
                  <td><span className="crit" style={n.criticality !== "C1" ? greyCrit : {}}>{n.criticality}</span></td>
                  <td>{srcChip(t("Self"), n.selfN, n.selfN > 0)}{srcChip(t("Mgr"), n.mgrN, n.mgrN > 0)}{srcChip("FGD", null, n.fgd)}{srcChip(t("Req"), n.requests, n.requests > 0)}</td>
                  <td>{n.triangulation ? <span className={`tag ${DIRCLS[n.triangulation]}`}>{t(n.triangulation)}</span> : <span style={{ color: "var(--muted-2)", fontSize: 11 }}>—</span>}</td>
                  <td><span className={`tag ${rt.cls}`}>{t(rt.label)}</span></td>
                </tr>,
                isOpen && (
                  <tr key={n.key + ":x"}><td colSpan={8} style={{ background: "var(--pine-050)", padding: "12px 16px" }}>
                    <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 8 }}><b>{n.emps.length === 1 ? t("1 person") : t("{n} people", { n: n.emps.length })}</b> {t("behind this need")} · {t(rt.why)}{n.rootCause && n.triangulation ? ` ${t("Root cause: {cause}.", { cause: t(n.rootCause) })}` : ""} {t("Click a name for their full profile.")}</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {n.emps.map((e) => <span key={e.id} className="memchip" style={{ cursor: "pointer" }} onClick={() => onEmployee(e.id)}>{e.name} <span className="dep">{e.dept} · {e.gap.toFixed(1)}</span></span>)}
                    </div>
                  </td></tr>
                ),
              ];
            })}
            {data.netNew.map((n, i) => (
              <tr key={"nn" + i}>
                <td style={{ fontWeight: 600 }}>{n.name} <span className="kindtag" style={{ background: "var(--brass-050)", color: "var(--brass-700)", borderColor: "var(--brass-200)" }}>{t("net-new")}</span></td>
                <td><span className="pill">{t(n.kind)}</span></td>
                <td style={{ color: "var(--muted-2)" }}>—</td>
                <td style={{ color: "var(--muted-2)" }}>—</td>
                <td><span style={{ color: "var(--muted-2)", fontSize: 11 }}>—</span></td>
                <td>{srcChip(t("Self"), null, false)}{srcChip(t("Mgr"), null, false)}{srcChip("FGD", null, true)}{srcChip(t("Req"), null, false)}</td>
                <td><span className="tag extend">{t("Extends")}</span></td>
                <td><span className="tag extend">{t("Framework review")}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ padding: "12px 20px", fontSize: 11.5, color: "var(--muted-2)", borderTop: "1px solid var(--line)" }}>{t("This deduplicated, source-traced set is the single input to Gap Analysis, the TNA report and TNI.")} <b style={{ color: "var(--g-hi)" }}>{t("Held")}</b> {t("needs carry their focus-group root cause into non-training routing;")} <b style={{ color: "var(--brass-700)" }}>{t("net-new")}</b> {t("needs go to framework review, not the plan.")}</div>
      </div>
    </>
  );
}

function SrcBadge({ label, title, tone }: { label: string; title: string; tone?: "fg" }) {
  return <span title={title} style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 20, marginRight: 4, whiteSpace: "nowrap", border: `1px solid ${tone ? "var(--brass-200)" : "var(--pine)"}`, background: tone ? "var(--brass-050)" : "var(--pine-050)", color: tone ? "var(--brass-700)" : "var(--pine)" }}>{label}</span>;
}

function ByPerson({ data }: { data: ConsolidationData }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(() => (data.employees.find((e) => e.needs.length) ?? data.employees[0])?.id ?? "");
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? data.employees.filter((e) => `${e.name} ${e.dept} ${e.role}`.toLowerCase().includes(needle)) : data.employees;
  }, [q, data.employees]);
  const emp = data.employees.find((e) => e.id === sel) ?? options[0];
  const needs = emp?.needs ?? [];
  const held = needs.filter((n) => n.verdict === "Contradicts");

  return (
    <>
      <div className="anchornote"><div><b>{t("One person's reconciled needs.")}</b> {t("The same gap signalled by the self-rating and the manager rating is collapsed into one need, ranked by individual priority (gap × criticality weight).")} {t("A")} <b>{t("Focus group")}</b> {t("source means a confirmed focus-group theme on that item concerns people in this person's department, role or level — it is cohort-level and says nothing about who took part.")}</div></div>

      <div className="filters">
        <div className="sel"><label>{t("Find")}</label><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Name, department or role")} style={{ fontFamily: "inherit", fontSize: 13, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8, outline: 0 }} /></div>
        <div className="sel" style={{ flex: 1 }}><label>{t("Employee")}</label><select value={emp?.id ?? ""} onChange={(e) => setSel(e.target.value)}>{options.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.dept} ({e.needs.length === 1 ? t("1 need") : t("{n} needs", { n: e.needs.length })})</option>)}</select></div>
      </div>

      {emp && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3 style={{ margin: 0 }}>{emp.name}</h3>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 12.5, color: "var(--muted)", marginTop: 6 }}>
              <span>{t("Role:")} <b style={{ color: "var(--ink)" }}>{emp.role}</b></span>
              <span>{t("Department:")} <b style={{ color: "var(--ink)" }}>{emp.dept}</b></span>
              <span>{t("Level:")} <b style={{ color: "var(--ink)" }}>{emp.level}</b></span>
              <span>{t("Manager:")} <b style={{ color: "var(--ink)" }}>{emp.manager ?? "—"}</b></span>
            </div>
          </div>
          <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
            <div className="kpi"><div className="lab">{t("Consolidated needs")}</div><div className="val">{needs.length}</div></div>
            <div className="kpi"><div className="lab">{t("C1 needs")}</div><div className="val">{needs.filter((n) => n.criticality === "C1").length}</div></div>
            <div className="kpi"><div className="lab">{t("Contradicted (held)")}</div><div className="val">{held.length}</div></div>
            <div className="kpi"><div className="lab">{t("Corroborated by focus groups")}</div><div className="val">{needs.filter((n) => n.verdict === "Corroborates").length}</div></div>
          </div>
          <div className="card pad0">
            <table>
              <thead><tr><th>#</th><th>{t("Need")}</th><th>{t("Kind")}</th><th>{t("Current → required")}</th><th>{t("Gap")}</th><th>{t("Criticality")}</th><th>{t("Sources")}</th><th>{t("Verdict")}</th><th>{t("Routing")}</th></tr></thead>
              <tbody>
                {needs.length === 0 && <tr><td colSpan={9} style={{ textAlign: "center", color: "var(--muted)", padding: 26 }}>{t("No open needs for this person.")}</td></tr>}
                {needs.map((n, i) => {
                  const rt = needRouting(n.verdict);
                  const isHeld = n.verdict === "Contradicts";
                  return (
                    <tr key={i} style={isHeld ? { background: "#fbf1ee" } : undefined}>
                      <td style={{ color: "var(--muted-2)", fontSize: 12 }}>{i + 1}</td>
                      <td style={{ fontWeight: 600 }}>{n.name}{isHeld && <span className="tag contra" style={{ marginLeft: 6 }}>{t("held")}</span>}{n.domain && <div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 400 }}>{n.domain}</div>}</td>
                      <td><span className="pill">{t(n.kind)}</span></td>
                      <td style={{ whiteSpace: "nowrap", fontSize: 12.5 }}>{levelWithName(n.current)} → {levelWithName(n.required)}{n.lowConfidence && <span className="lowconf" style={{ marginLeft: 4 }}>{t("self-only")}</span>}{n.calibrated && <span className="customtag">{t("calibrated")}</span>}</td>
                      <td className="gapnum"><GapValue gap={n.gap} /></td>
                      <td><span className="crit" style={n.criticality !== "C1" ? greyCrit : {}}>{n.criticality}</span></td>
                      <td>
                        {n.self && <SrcBadge label={t("Self")} title={t("A self rating exists")} />}
                        {n.manager && <SrcBadge label={t("Manager")} title={t("A manager rating exists")} />}
                        {n.focusGroup && <SrcBadge label={t("Focus group")} tone="fg" title={n.themes.length > 1 ? t("Confirmed themes on this item concerning this person's department, role or level: {themes}", { themes: n.themes.join("; ") }) : t("Confirmed theme on this item concerning this person's department, role or level: {themes}", { themes: n.themes.join("; ") })} />}
                      </td>
                      <td>{n.verdict ? <span className={`tag ${DIRCLS[n.verdict]}`}>{t(n.verdict)}</span> : <span style={{ color: "var(--muted-2)", fontSize: 12 }}>—</span>}</td>
                      <td><span className={`tag ${rt.cls}`} title={t(rt.why)}>{t(rt.label)}</span>{isHeld && n.rootCause && <div style={{ fontSize: 11, color: "var(--g-hi)", marginTop: 3 }}>{t("Root cause: {cause}", { cause: t(n.rootCause) })}</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 10 }}>{t("Only needs with a gap above zero are listed.")} {t("Contradicted needs stay visible as")} <b style={{ color: "var(--g-hi)" }}>{t("held")}</b> {t("with their root cause, are counted separately and receive no training intervention.")}</p>
    </>
  );
}
