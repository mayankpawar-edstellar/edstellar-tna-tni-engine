"use client";
import { useState } from "react";
import { AnchorNote, GapValue } from "@/components/common/GapUi";
import { gapBand, type GapAnchor, type OrgSettings } from "@/lib/rules";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

export type PeriodMode = "quarterly" | "halfyearly" | "yearly";
interface Pair { now: number; prior: number }
export interface PeriodData {
  labels: string[];
  priorLabel: string;
  trend: { label: string; live: boolean; avgGap: number; c1Gaps: number; perception: number }[];
  kpis: {
    avgGap: Pair; c1Gaps: Pair; perception: Pair;
    peopleTrained: number; programmesDelivered: number; gapsClosed: number; gapsTracked: number; skillsAddressed: number; compsAddressed: number;
  };
  domains: { domain: string; before: number; now: number; drop: number }[];
  movers: { name: string; itemType: string; before: number; now: number; drop: number; cls: "Improved" | "Sticky" | "Regressed" }[];
  impact: { name: string; item: string; itemType: string; before: number; after: number; drop: number; cls: "Gap closed" | "Improved" | "No change" }[];
}
export interface AnalyticsData {
  anchor: GapAnchor;
  thresholds: OrgSettings["analytics"];
  illustrativeImpact: boolean;
  modes: Record<PeriodMode, PeriodData>;
}

const MODES: { id: PeriodMode; label: string }[] = [{ id: "quarterly", label: tx("Quarterly") }, { id: "halfyearly", label: tx("Half-yearly") }, { id: "yearly", label: tx("Yearly") }];
/** Outcome classes and item types from the data, translated only where shown. */
export const ANALYTICS_DISPLAY_LABELS = [tx("Gap closed"), tx("Improved"), tx("No change"), tx("Sticky"), tx("Regressed"), tx("skill"), tx("competency")] as const;
const IMPACT_COLOR: Record<string, string> = { "Gap closed": "var(--g-ok)", Improved: "var(--pine)", "No change": "var(--muted)" };
const MOVER_COLOR: Record<string, string> = { Improved: "var(--g-ok)", Sticky: "var(--brass)", Regressed: "var(--g-hi)" };

/** Headline KPI with prior value and direction — lower is better; equal → "no change". */
function TrendKpi({ label, p, unit = "", dp = 0, priorLabel, gap }: { label: string; p: Pair; unit?: string; dp?: number; priorLabel: string; gap?: boolean }) {
  const diff = Math.round((p.now - p.prior) * 100) / 100;
  const dir = diff === 0 ? "same" : diff < 0 ? "better" : "worse";
  const t = useT();
  const fmt = (v: number) => v.toFixed(dp) + unit;
  return (
    <div className="kpi">
      <div className="lab">{label}</div>
      <div className="val">{gap ? <GapValue gap={p.now} /> : fmt(p.now)}</div>
      <div style={{ fontSize: 12, fontWeight: 600, marginTop: 5, color: dir === "better" ? "var(--g-ok)" : dir === "worse" ? "var(--g-hi)" : "var(--muted)" }}>
        {dir === "same" ? t("— no change") : dir === "better" ? t("▼ better than {value}", { value: fmt(p.prior) }) : t("▲ worse than {value}", { value: fmt(p.prior) })}
      </div>
      <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 2 }}>{t("prior: {value} ({period}, seeded)", { value: fmt(p.prior), period: priorLabel })}</div>
    </div>
  );
}
function PlainKpi({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return <div className="kpi"><div className="lab">{label}</div><div className="val">{value}</div>{sub && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>{sub}</div>}</div>;
}
/** Multi-period bar trend: seeded priors, live current bar highlighted. */
function TrendBars({ title, rows, pick, unit = "", dp = 0, gap }: { title: string; rows: PeriodData["trend"]; pick: (r: PeriodData["trend"][number]) => number; unit?: string; dp?: number; gap?: boolean }) {
  const t = useT();
  const max = Math.max(gap ? 3 : 1, ...rows.map(pick));
  return (
    <div className="card">
      <div className="cardhead"><h3>{title}</h3></div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 150, paddingTop: 8 }}>
        {rows.map((r) => {
          const v = pick(r);
          const color = gap ? gapBand(v).color : r.live ? "var(--pine)" : "#b9c8bf";
          return (
            <div key={r.label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
              <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 3 }}>{v.toFixed(dp)}{unit}</div>
              <div style={{ width: "70%", height: `${Math.max(2, (v / max) * 100)}%`, background: color, opacity: r.live ? 1 : 0.55, borderRadius: "4px 4px 0 0", border: r.live ? "2px solid var(--ink)" : "none" }} />
              <div style={{ fontSize: 10.5, color: r.live ? "var(--ink)" : "var(--muted)", fontWeight: r.live ? 700 : 500, marginTop: 4, textAlign: "center" }}>{r.label}{r.live ? " · " + t("live") : ""}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AnalyticsClient({ data }: { data: AnalyticsData }) {
  const t = useT();
  const tag = useIntlTag();
  const [mode, setMode] = useState<PeriodMode>("quarterly");
  const d = data.modes[mode];
  const k = d.kpis;
  const th = data.thresholds;
  const improving = [...d.domains].sort((a, b) => b.drop - a.drop);
  const fastest = improving[0];
  const stickiest = improving[improving.length - 1];
  const improved = d.movers.filter((m) => m.cls === "Improved").sort((a, b) => b.drop - a.drop);
  const sticky = d.movers.filter((m) => m.cls !== "Improved").sort((a, b) => a.drop - b.drop);

  return (
    <>
      <div className="anchornote" style={{ background: "var(--brass-050)", borderColor: "var(--brass-200)" }}><div><b>{t("Illustrative.")}</b> {t("The current period ({period}) is the live cycle figure and equals Gap Analysis; prior periods are a seeded baseline. The comparison becomes meaningful once a second real cycle completes.", { period: d.labels[d.labels.length - 1] })}</div></div>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <div className="sel"><label>{t("Period")}</label><select value={mode} onChange={(e) => setMode(e.target.value as PeriodMode)}>{MODES.map((m) => <option key={m.id} value={m.id}>{t(m.label)}</option>)}</select></div>
        <span style={{ fontSize: 12, color: "var(--muted)", marginTop: 16 }}>{t("Comparing {current} (live) with {prior} (seeded). Lower is better.", { current: d.labels[d.labels.length - 1], prior: d.priorLabel })}</span>
        <span style={{ marginLeft: "auto", marginTop: 16 }}><AnchorNote anchor={data.anchor} /></span>
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 12 }}>
        <TrendKpi label={t("Average gap")} p={k.avgGap} dp={2} priorLabel={d.priorLabel} gap />
        <TrendKpi label={t("C1 gaps")} p={k.c1Gaps} priorLabel={d.priorLabel} />
        <TrendKpi label={t("Perception-gap %")} p={k.perception} unit="%" priorLabel={d.priorLabel} />
      </div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 18 }}>
        <PlainKpi label={t("People trained")} value={k.peopleTrained.toLocaleString(tag)} sub={t("live — completed calendar sessions")} />
        <PlainKpi label={t("Programmes delivered")} value={k.programmesDelivered} sub={t("live — sessions ended")} />
        <PlainKpi label={t("Gaps closed")} value={<>{k.gapsClosed}<small style={{ fontSize: 15, color: "var(--muted-2)" }}> {t("of {n}", { n: k.gapsTracked })}</small></>} sub={t("drop ≥ {n} levels", { n: th.gapClosed })} />
        <PlainKpi label={t("Skills and competencies addressed")} value={<>{k.skillsAddressed}<small style={{ fontSize: 15, color: "var(--muted-2)" }}> / {k.compsAddressed}</small></>} sub={t("skills / competencies")} />
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 18 }}>
        <TrendBars title={t("Average gap")} rows={d.trend} pick={(r) => r.avgGap} dp={2} gap />
        <TrendBars title={t("Critical (C1) gaps")} rows={d.trend} pick={(r) => r.c1Gaps} />
        <TrendBars title={t("Perception gap")} rows={d.trend} pick={(r) => r.perception} unit="%" />
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="cardhead"><h3>{t("Domain-gap movement — now vs {period}", { period: d.priorLabel })}</h3>{fastest && <span style={{ fontSize: 12, color: "var(--muted)" }}>{t("Fastest improving:")} <b style={{ color: "var(--g-ok)" }}>{fastest.domain}</b>{stickiest && stickiest !== fastest && <> · {t("Stickiest:")} <b style={{ color: "var(--brass)" }}>{stickiest.domain}</b></>}</span>}</div>
        {d.domains.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("No domain gaps yet — complete the survey.")}</p> : (
          <table><thead><tr><th>{t("Domain")}</th><th>{t("{period} (seeded)", { period: d.priorLabel })}</th><th>{t("Now (live)")}</th><th>{t("Movement")}</th></tr></thead>
            <tbody>{improving.map((x) => <tr key={x.domain}><td style={{ fontWeight: 600 }}>{x.domain}</td><td><GapValue gap={x.before} /></td><td><GapValue gap={x.now} /></td><td style={{ fontWeight: 600, color: x.drop >= th.mover ? "var(--g-ok)" : x.drop < 0 ? "var(--g-hi)" : "var(--brass)" }}>{x.drop > 0 ? "▼" : x.drop < 0 ? "▲" : "—"} {Math.abs(x.drop).toFixed(2)}</td></tr>)}</tbody></table>
        )}
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="cardhead"><h3>{t("Programme impact")}</h3><span style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("Gap closed ≥ {closed} · Improved {improved}–{upper} · No change < {improved}", { closed: th.gapClosed, improved: th.improved, upper: (th.gapClosed - 0.01).toFixed(2) })}</span></div>
        <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 10px" }}>{t("Observed change following delivery — a signal, not proof of causation.")}{data.illustrativeImpact ? " " + t("No programme has been delivered in the live cycle yet, so the top TNI programmes are shown against the seeded baseline.") : ""}</p>
        {d.impact.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("No programmes to track yet.")}</p> : (
          <table><thead><tr><th>{t("Programme")}</th><th>{t("Addresses")}</th><th>{t("Before → after")}</th><th>{t("Change")}</th><th>{t("Outcome")}</th></tr></thead>
            <tbody>{d.impact.map((x) => <tr key={x.name}><td style={{ fontWeight: 600 }}>{x.name}</td><td style={{ color: "var(--muted)" }}>{x.item} · {t(x.itemType)}</td><td><GapValue gap={x.before} /> → <GapValue gap={x.after} /></td><td>{x.drop.toFixed(2)}</td><td><span className="chip" style={{ color: IMPACT_COLOR[x.cls], borderColor: IMPACT_COLOR[x.cls] }}>{t(x.cls)}</span></td></tr>)}</tbody></table>
        )}
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "start" }}>
        <div className="card">
          <div className="cardhead"><h3>{t("Most improved")}</h3><span style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("gap dropped ≥ {n}", { n: th.mover })}</span></div>
          {improved.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("No item improved by {n} or more.", { n: th.mover })}</p> : improved.slice(0, 10).map((m) => (
            <div key={m.itemType + m.name} style={{ display: "flex", gap: 10, fontSize: 12.5, padding: "6px 0", borderBottom: "1px solid var(--line-2)" }}><span style={{ flex: 1, fontWeight: 600 }}>{m.name} <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {t(m.itemType)}</span></span><GapValue gap={m.before} /> → <GapValue gap={m.now} /><span style={{ color: MOVER_COLOR.Improved, fontWeight: 700, width: 54, textAlign: "right" }}>▼ {m.drop.toFixed(2)}</span></div>
          ))}
        </div>
        <div className="card">
          <div className="cardhead"><h3>{t("Sticky and regressed")}</h3><span style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("candidates for a non-training lever next cycle")}</span></div>
          {sticky.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("No sticky or regressed items.")}</p> : sticky.slice(0, 10).map((m) => (
            <div key={m.itemType + m.name} style={{ display: "flex", gap: 10, fontSize: 12.5, padding: "6px 0", borderBottom: "1px solid var(--line-2)" }}><span style={{ flex: 1, fontWeight: 600 }}>{m.name} <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {t(m.itemType)}</span></span><GapValue gap={m.before} /> → <GapValue gap={m.now} /><span className="chip" style={{ color: MOVER_COLOR[m.cls], borderColor: MOVER_COLOR[m.cls] }}>{t(m.cls)}</span></div>
          ))}
        </div>
      </div>
    </>
  );
}
