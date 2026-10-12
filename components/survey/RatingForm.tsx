"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PROF7 } from "@/lib/constants";

const AGREE = ["Rarely", "Sometimes", "Often", "Consistently"];

export interface FormInstrument {
  qPerSkill?: number; // proficiency ratings asked per skill (Survey.qPerSkill), averaged into the level
  skills: { skillId: string; name: string }[];
  competencies: { competencyId: string; name: string; statements: string[] }[];
}
export interface RatingInitial {
  skillLevels: Record<string, number>; // skillId → level
  skillAnswers?: Record<string, number[]>; // skillId → individual answers (when asked more than once)
  compLevels: Record<string, number>; // competencyId → level (avg)
  submitted: boolean;
}

// Shared self/manager rating form (BRD §6.4). One instrument, two raters. Skills = qPerSkill
// proficiency ratings (averaged); competencies = behavioural statements averaged into a level. Required level is never shown to the rater.
export function RatingForm({
  instrument, employeeId, raterType, subjectName, subjectMeta, initial, showDevRequests,
}: {
  instrument: FormInstrument;
  employeeId: string;
  raterType: "self" | "manager";
  subjectName: string;
  subjectMeta: string;
  initial: RatingInitial;
  showDevRequests?: boolean;
}) {
  const router = useRouter();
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
  // Competency statement answers: `${compId}_${idx}` → level (1..4).
  // On resume, seed each competency's statements from its stored averaged level.
  const [stmtAns, setStmtAns] = useState<Record<string, number>>(() => {
    const seed: Record<string, number> = {};
    instrument.competencies.forEach((c) => {
      const lvl = initial.compLevels[c.competencyId];
      if (lvl) c.statements.forEach((_, j) => { seed[`${c.competencyId}_${j}`] = lvl; });
    });
    return seed;
  });
  const [dev, setDev] = useState({ what: "", why: "", format: "" });
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(initial.submitted);
  const [err, setErr] = useState<string | null>(null);

  const totalStmts = instrument.competencies.reduce((a, c) => a + c.statements.length, 0);
  const needed = instrument.skills.length * qPerSkill + totalStmts;
  let got = 0;
  instrument.skills.forEach((s) => { for (let k = 0; k < qPerSkill; k++) if (skillAns[`${s.skillId}_${k}`]) got++; });
  instrument.competencies.forEach((c) => c.statements.forEach((_, j) => { if (stmtAns[`${c.competencyId}_${j}`]) got++; }));
  const pct = needed ? Math.round((got / needed) * 100) : 0;

  // Rolled-up competency level = average of the behavioural-statement responses (BRD §6.4a).
  // A statement average is a legitimate fraction (kept to one decimal), on the 1–4 scale.
  function compLevel(compId: string, statements: string[]): number | null {
    const vals = statements.map((_, j) => stmtAns[`${compId}_${j}`]).filter(Boolean) as number[];
    if (vals.length < statements.length) return null;
    const a = vals.reduce((x, y) => x + y, 0) / vals.length;
    return Math.max(1, Math.min(4, Math.round(a * 10) / 10));
  }

  async function submit(finalize: boolean) {
    setBusy(true); setErr(null);
    const ratings: { itemType: "skill" | "competency"; itemKey: string; level: number; answers?: number[] }[] = [];
    instrument.skills.forEach((s) => {
      const ans = Array.from({ length: qPerSkill }, (_, k) => skillAns[`${s.skillId}_${k}`]);
      if (ans.some((v) => !v)) return; // only fully-answered skills are saved
      const level = Math.round((ans.reduce((a, b) => a + b, 0) / ans.length) * 100) / 100;
      ratings.push({ itemType: "skill", itemKey: s.skillId, level, ...(qPerSkill > 1 ? { answers: ans } : {}) });
    });
    instrument.competencies.forEach((c) => { const lvl = compLevel(c.competencyId, c.statements); if (lvl) ratings.push({ itemType: "competency", itemKey: c.competencyId, level: lvl }); });
    const body: Record<string, unknown> = { employeeId, raterType, ratings, submit: finalize };
    if (showDevRequests && dev.what.trim()) body.devRequest = dev;
    const res = await fetch("/api/survey/respond", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Save failed"); return; }
    if (finalize) { setSubmitted(true); router.refresh(); }
  }

  const initials = subjectName.split(/\s+/).map((w) => w[0]).join("").replace(".", "").slice(0, 2).toUpperCase();
  const who = raterType === "self" ? "your" : subjectName.split(" ")[0] + "’s";

  return (
    <>
      <div className="card" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 14 }}>
        <div className="ava" style={{ width: 44, height: 44, fontSize: 15 }}>{initials}</div>
        <div><div style={{ fontWeight: 600 }}>{subjectName}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{subjectMeta}</div></div>
        <div style={{ marginLeft: "auto", minWidth: 220 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "var(--muted)", fontWeight: 600, marginBottom: 5 }}><span>{submitted ? "Submitted" : "In progress"}</span><span>{pct}%</span></div>
          <div className="compbar"><i style={{ width: `${submitted ? 100 : pct}%` }} /></div>
        </div>
      </div>

      <div className="card pad0" style={{ marginBottom: 16 }}>
        <div style={{ padding: "16px 20px 4px" }}><h3>Skills ({instrument.skills.length})</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>How proficient {raterType === "self" ? "are you" : `is ${subjectName.split(" ")[0]}`} in each? The required level isn&apos;t shown.</p></div>
        {instrument.skills.map((s) => (
          <div className="pv-item" key={s.skillId} style={{ margin: "8px 16px" }}>
            <div className="sk">{s.name}</div>
            {Array.from({ length: qPerSkill }, (_, k) => {
              const key = `${s.skillId}_${k}`;
              const label = raterType === "self" ? "Your current proficiency" : "Observed proficiency";
              return (
                <div className="pv-rate" key={k}><div className="rl">{qPerSkill > 1 ? `${label} — rating ${k + 1}` : label}</div>
                  <div className="pv-scale">{PROF7.map((o) => (
                    <div key={o.value} className={`pv-opt ${skillAns[key] === o.value ? "req" : ""}`} style={{ cursor: "pointer" }} title={o.hint || undefined} onClick={() => setSkillAns((a) => ({ ...a, [key]: o.value }))}>{Number.isInteger(o.value) ? o.name : o.value}</div>
                  ))}</div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {instrument.competencies.length > 0 && (
        <div className="card pad0" style={{ marginBottom: 16 }}>
          <div style={{ padding: "16px 20px 4px" }}><h3>Competencies ({instrument.competencies.length})</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>How often does each statement describe {who === "your" ? "you" : subjectName.split(" ")[0]}?</p></div>
          {instrument.competencies.map((c) => (
            <div className="pv-item" key={c.competencyId} style={{ margin: "8px 16px" }}>
              <div className="sk">{c.name}</div>
              {c.statements.map((st, j) => {
                const key = `${c.competencyId}_${j}`;
                return (
                  <div key={j}>
                    <div className="pv-stmt">{j + 1}. {st}</div>
                    <div className="pv-scale">{AGREE.map((o, i) => (
                      <div key={o} className={`pv-opt ${stmtAns[key] === i + 1 ? "req" : ""}`} style={{ cursor: "pointer" }} onClick={() => setStmtAns((a) => ({ ...a, [key]: i + 1 }))}>{o}</div>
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
          <div className="cardhead"><h3>Development requests</h3><span className="chip brass">optional</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 10px" }}>Training you&apos;d like that isn&apos;t covered above. Consolidated with everyone else&apos;s requests.</p>
          <div style={{ display: "grid", gap: 8 }}>
            <input value={dev.what} onChange={(e) => setDev({ ...dev, what: e.target.value })} placeholder="Training or skill you'd like to develop" style={inp} />
            <input value={dev.why} onChange={(e) => setDev({ ...dev, why: e.target.value })} placeholder="Why (optional): career move, new tool, aspiration" style={inp} />
            <div style={{ display: "flex", gap: 6 }}>{["Classroom", "On-the-job", "Self-paced", "Coaching"].map((o) => <span key={o} className={`pv-opt ${dev.format === o ? "req" : ""}`} style={{ cursor: "pointer" }} onClick={() => setDev({ ...dev, format: o })}>{o}</span>)}</div>
          </div>
        </div>
      )}

      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="card" style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div><div style={{ fontWeight: 600 }}>{submitted ? "Submitted" : pct === 100 ? "All answered" : "Answer every item to submit"}</div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{got} of {needed} answered{submitted ? " · you can still update until the window closes" : ""}</div></div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button className="btn ghost" disabled={busy} onClick={() => submit(false)}>Save draft</button>
          <button className="btn" disabled={busy || (pct < 100 && !submitted)} onClick={() => submit(true)}>{submitted ? "Update" : "Submit"}</button>
        </div>
      </div>
    </>
  );
}

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "9px 11px", border: "1px solid var(--line)", borderRadius: 8, outline: 0 };
