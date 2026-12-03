"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PROF7, snapHalf, levelLabel } from "@/lib/constants";
import { ScaleLegend, scaleHover, scaleLabel } from "@/components/survey/Scale";
import { skillQuestion } from "@/lib/survey/questions";
import { useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

const AGREE = [tx("Rarely"), tx("Sometimes"), tx("Often"), tx("Consistently")];

export interface FormInstrument {
  qPerSkill?: number; // proficiency ratings asked per skill (Survey.qPerSkill), averaged into the level
  skills: { skillId: string; name: string }[];
  competencies: { competencyId: string; name: string; statements: string[] }[];
}
export interface RatingInitial {
  skillLevels: Record<string, number>; // skillId → level
  skillAnswers?: Record<string, number[]>; // skillId → individual answers (when asked more than once)
  compLevels: Record<string, number>; // competencyId → level (snapped mean of the statements)
  compAnswers?: Record<string, number[]>; // competencyId → statement scores (1..4)
  devRequest?: { what: string; why: string; format: string } | null;
  submitted: boolean;
}
export interface RatingWindow { open: boolean; reason: string | null }

export const DEV_FORMATS = [tx("Classroom"), tx("On-the-job"), tx("Self-paced"), tx("Coaching")] as const;

/** Statement seeds for a legacy rating without stored answers: whole/half split whose mean snaps back to the level. */
function seedStatements(level: number, n: number): number[] {
  const lo = Math.floor(level), k = Math.round((level - lo) * n);
  return Array.from({ length: n }, (_, j) => Math.min(4, j < k ? lo + 1 : lo));
}

// Shared self/manager rating form (BRD §6.4, v2.1). One instrument, two raters. Skills are rated on
// the seven-point scale; a competency's level is the mean of its statement scores (Rarely 1 …
// Consistently 4) rounded to the nearest half-step, ties up. Required level is never shown to the rater.
export function RatingForm({
  instrument, employeeId, raterType, subjectName, subjectMeta, initial, showDevRequests, window: win,
}: {
  instrument: FormInstrument;
  employeeId: string;
  raterType: "self" | "manager";
  subjectName: string;
  subjectMeta: string;
  initial: RatingInitial;
  showDevRequests?: boolean;
  window?: RatingWindow;
}) {
  const router = useRouter();
  const t = useT();
  const qPerSkill = Math.max(1, instrument.qPerSkill ?? 1);
  // Skill answers: `${skillId}_${k}` → level (1..4, half-steps), k < qPerSkill.
  // On resume, seed from the stored individual answers, else from the stored level.
  const [skillAns, setSkillAns] = useState<Record<string, number>>(() => {
    const seed: Record<string, number> = {};
    instrument.skills.forEach((s) => {
      const ans = initial.skillAnswers?.[s.skillId];
      const lvl = initial.skillLevels[s.skillId];
      for (let k = 0; k < qPerSkill; k++) {
        const v = ans?.[k] ?? (lvl && Number.isInteger(lvl * 2) ? lvl : undefined);
        if (v) seed[`${s.skillId}_${k}`] = v;
      }
    });
    return seed;
  });
  // Competency statement answers: `${compId}_${idx}` → score (1..4).
  // On resume, seed from the stored statement scores (or, for older ratings, from the level).
  const [stmtAns, setStmtAns] = useState<Record<string, number>>(() => {
    const seed: Record<string, number> = {};
    instrument.competencies.forEach((c) => {
      const ans = initial.compAnswers?.[c.competencyId];
      const lvl = initial.compLevels[c.competencyId];
      const vals = ans && ans.length === c.statements.length ? ans : lvl ? seedStatements(lvl, c.statements.length) : null;
      if (vals) vals.forEach((v, j) => { seed[`${c.competencyId}_${j}`] = v; });
    });
    return seed;
  });
  const [dev, setDev] = useState({ what: initial.devRequest?.what ?? "", why: initial.devRequest?.why ?? "", format: initial.devRequest?.format ?? "" });
  const [saved, setSaved] = useState<string | null>(null);
  const closed = win ? !win.open : false;
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(initial.submitted);
  const [err, setErr] = useState<string | null>(null);

  const totalStmts = instrument.competencies.reduce((a, c) => a + c.statements.length, 0);
  const needed = instrument.skills.length * qPerSkill + totalStmts;
  let got = 0;
  instrument.skills.forEach((s) => { for (let k = 0; k < qPerSkill; k++) if (skillAns[`${s.skillId}_${k}`]) got++; });
  instrument.competencies.forEach((c) => c.statements.forEach((_, j) => { if (stmtAns[`${c.competencyId}_${j}`]) got++; }));
  const pct = needed ? Math.round((got / needed) * 100) : 0;

  // Competency level (BRD §6.4, v2.1) = mean of the statement scores, rounded to the nearest
  // half-step, ties up (Often, Often, Consistently → 3.33 → 3.5). The server recomputes it.
  function compLevel(compId: string, statements: string[]): number | null {
    const vals = statements.map((_, j) => stmtAns[`${compId}_${j}`]).filter(Boolean) as number[];
    if (vals.length < statements.length || vals.length === 0) return null;
    return Math.max(1, Math.min(4, snapHalf(vals.reduce((x, y) => x + y, 0) / vals.length)));
  }

  async function submit(finalize: boolean) {
    setBusy(true); setErr(null); setSaved(null);
    const ratings: { itemType: "skill" | "competency"; itemKey: string; level: number; answers?: number[] }[] = [];
    instrument.skills.forEach((s) => {
      const ans = Array.from({ length: qPerSkill }, (_, k) => skillAns[`${s.skillId}_${k}`]);
      if (ans.some((v) => !v)) return; // only fully-answered skills are saved
      const level = snapHalf(ans.reduce((a, b) => a + b, 0) / ans.length);
      ratings.push({ itemType: "skill", itemKey: s.skillId, level, ...(qPerSkill > 1 ? { answers: ans } : {}) });
    });
    instrument.competencies.forEach((c) => {
      const lvl = compLevel(c.competencyId, c.statements);
      if (lvl) ratings.push({ itemType: "competency", itemKey: c.competencyId, level: lvl, answers: c.statements.map((_, j) => stmtAns[`${c.competencyId}_${j}`]) });
    });
    const body: Record<string, unknown> = { employeeId, raterType, ratings, submit: finalize };
    if (showDevRequests) body.devRequest = { what: dev.what, why: dev.why, format: dev.format };
    try {
      const res = await fetch("/api/survey/respond", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || t("Save failed")); return; }
      if (finalize) { setSaved(submitted ? t("Your update has been saved.") : t("Submitted — thank you.")); setSubmitted(true); router.refresh(); }
      else setSaved(t("Draft saved."));
    } catch { setErr(t("Network error — please try again.")); }
    finally { setBusy(false); }
  }

  // levelLabel() returns English (e.g. "Working+"); translate the level name and keep the "+".
  const lvlText = (l: number) => { const s = levelLabel(l); return s.endsWith("+") ? t(s.slice(0, -1)) + "+" : t(s); };
  const initials = subjectName.split(/\s+/).map((w) => w[0]).join("").replace(".", "").slice(0, 2).toUpperCase();
  const who = raterType === "self" ? "your" : subjectName.split(" ")[0] + "’s";

  return (
    <>
      <div className="card" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 14 }}>
        <div className="ava" style={{ width: 44, height: 44, fontSize: 15 }}>{initials}</div>
        <div><div style={{ fontWeight: 600 }}>{subjectName}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{subjectMeta}</div></div>
        <div style={{ marginLeft: "auto", minWidth: 220 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "var(--muted)", fontWeight: 600, marginBottom: 5 }}><span>{submitted ? t("Submitted") : t("In progress")}</span><span>{t("{got} of {needed} answered", { got, needed })}</span></div>
          <div className="compbar"><i style={{ width: `${pct}%` }} /></div>
        </div>
      </div>
      {closed && <div className="anchornote" style={{ borderColor: "var(--brass)", background: "var(--brass-050)" }}><div><b>{t("Read-only.")}</b> {win?.reason ? t(win.reason) : win?.reason}</div></div>}
      <div className="card" style={{ marginBottom: 16, padding: "12px 16px" }}><ScaleLegend /></div>

      <div className="card pad0" style={{ marginBottom: 16 }}>
        <div style={{ padding: "16px 20px 4px" }}><h3>{t("Skills ({n})", { n: instrument.skills.length })}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{raterType === "self" ? t("How proficient are you in each? The required level isn't shown.") : t("How proficient is {name} in each? The required level isn't shown.", { name: subjectName.split(" ")[0] })}</p></div>
        {instrument.skills.map((s) => (
          <div className="pv-item" key={s.skillId} style={{ margin: "8px 16px" }}>
            <div className="sk">{s.name}</div>
            {Array.from({ length: qPerSkill }, (_, k) => {
              const key = `${s.skillId}_${k}`;
              const q = skillQuestion(s.name, k, { self: raterType === "self", firstName: subjectName.split(" ")[0] }, t);
              return (
                <div className="pv-rate" key={k}><div className="pv-stmt">{qPerSkill > 1 ? `${k + 1}. ` : ""}{q}</div>
                  <div className="pv-scale">{PROF7.map((o) => (
                    <div key={o.value} className={`pv-opt ${skillAns[key] === o.value ? "req" : ""}`} style={{ cursor: closed ? "default" : "pointer" }} title={scaleHover(o.value, t)} onClick={() => { if (!closed) setSkillAns((a) => ({ ...a, [key]: o.value })); }}>{scaleLabel(o.value, t)}</div>
                  ))}</div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {instrument.competencies.length > 0 && (
        <div className="card pad0" style={{ marginBottom: 16 }}>
          <div style={{ padding: "16px 20px 4px" }}><h3>{t("Competencies ({n})", { n: instrument.competencies.length })}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{who === "your" ? t("How often does each statement describe you?") : t("How often does each statement describe {name}?", { name: subjectName.split(" ")[0] })}</p></div>
          {instrument.competencies.map((c) => (
            <div className="pv-item" key={c.competencyId} style={{ margin: "8px 16px" }}>
              <div className="sk" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>{c.name}{(() => { const l = compLevel(c.competencyId, c.statements); return l ? <span className="chip" title={scaleHover(l, t)}>{t("Level {n} · {label}", { n: l, label: lvlText(l) })}</span> : null; })()}</div>
              {c.statements.map((st, j) => {
                const key = `${c.competencyId}_${j}`;
                return (
                  <div key={j}>
                    <div className="pv-stmt">{j + 1}. {st}</div>
                    <div className="pv-scale">{AGREE.map((o, i) => (
                      <div key={o} className={`pv-opt ${stmtAns[key] === i + 1 ? "req" : ""}`} style={{ cursor: closed ? "default" : "pointer" }} onClick={() => { if (!closed) setStmtAns((a) => ({ ...a, [key]: i + 1 })); }}>{t(o)}</div>
                    ))}</div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {showDevRequests && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="cardhead"><h3>{t("Development requests")}</h3><span className="chip brass">{t("optional")}</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>{t("Training you'd like that isn't covered above. Your manager can see this; it is consolidated with everyone else's requests. One request per survey — saving again updates it.")}</p>
          <div style={{ display: "grid", gap: 8 }}>
            <input value={dev.what} disabled={closed} onChange={(e) => setDev({ ...dev, what: e.target.value })} placeholder={t("What: training or skill you'd like to develop")} style={inp} />
            <input value={dev.why} disabled={closed} onChange={(e) => setDev({ ...dev, why: e.target.value })} placeholder={t("Why (optional): career move, new tool, aspiration")} style={inp} />
            <div style={{ fontSize: 11.5, color: "var(--muted)", fontWeight: 600 }}>{t("Preferred format")}</div>
            <div style={{ display: "flex", gap: 6 }}>{DEV_FORMATS.map((o) => <span key={o} className={`pv-opt ${dev.format === o ? "req" : ""}`} style={{ cursor: closed ? "default" : "pointer" }} onClick={() => { if (!closed) setDev({ ...dev, format: dev.format === o ? "" : o }); }}>{t(o)}</span>)}</div>
          </div>
        </div>
      )}

      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {saved && !err && <div className="anchornote" style={{ marginBottom: 12 }}><div>{saved}</div></div>}
      <div className="card" style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div><div style={{ fontWeight: 600 }}>{submitted ? t("Submitted") : pct === 100 ? t("All answered") : t("Answer every item to submit")}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{closed ? t("{got} of {needed} answered · the survey window has closed", { got, needed }) : submitted ? t("{got} of {needed} answered · you can still update until the window closes", { got, needed }) : t("{got} of {needed} answered", { got, needed })}</div></div>
        {!closed && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            {!submitted && <button className="btn ghost" disabled={busy} onClick={() => submit(false)}>{t("Save draft")}</button>}
            <button className="btn" disabled={busy || pct < 100} title={pct < 100 ? t("Answer every item to submit") : undefined} onClick={() => submit(true)}>{busy ? t("Saving…") : submitted ? t("Update") : t("Submit")}</button>
          </div>
        )}
      </div>
    </>
  );
}

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "9px 11px", border: "1px solid var(--line)", borderRadius: 8, outline: 0 };
