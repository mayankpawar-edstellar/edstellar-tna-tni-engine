"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import {
  INDUSTRIES, IND_PROFILE, IND_TEMPLATES, HIERARCHY_SHAPES, OPERATING_MODELS,
  REGIONS, SIZE_BANDS, presetBands, composeFields, type Requirement,
} from "@/lib/setup-templates";
import { CURRENCIES } from "@/lib/constants";

type Band = { code: string; label: string };
type Custom = { f: string; req: Requirement };

export interface SetupInitial {
  name: string; industry: string; hierarchyShape: string; operatingModel: string;
  sizeBand: string; headcount: number; region: string; currency: string;
  sponsor: string; programmeOwner: string; primaryContact: string;
  cycleName: string; cycleStart: string; cycleEnd: string;
  vision: string; goals: string; priorities: string; standards: string[];
  bands: Band[]; customFields: Custom[]; setupComplete: boolean;
}

const STEP_LABELS = ["Organisation", "Structure", "Fields", "Strategy", "Review"];
const CURRENCY_CODES = Object.keys(CURRENCIES);

export function SetupWizard({ initial }: { initial: SetupInitial | null }) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(initial?.setupComplete ?? false);
  const [error, setError] = useState<string | null>(null);

  const seed = initial;
  const [industry, setIndustry] = useState(seed?.industry || "Specialty Chemicals");
  const [name, setName] = useState(seed?.name || "");
  const [headcount, setHeadcount] = useState(seed?.headcount ? String(seed.headcount) : "");
  const [region, setRegion] = useState(seed?.region || "India");
  const [currency, setCurrency] = useState(seed?.currency || "INR");
  const [cycleName, setCycleName] = useState(seed?.cycleName || "");
  const [cycleStart, setCycleStart] = useState(seed?.cycleStart || "");
  const [cycleEnd, setCycleEnd] = useState(seed?.cycleEnd || "");
  const [sponsor, setSponsor] = useState(seed?.sponsor || "");
  const [owner, setOwner] = useState(seed?.programmeOwner || "");
  const [contact, setContact] = useState(seed?.primaryContact || "");

  const [hierarchy, setHierarchy] = useState(seed?.hierarchyShape || "Hybrid");
  const [model, setModel] = useState(seed?.operatingModel || "Multi-site");
  const [sizeBand, setSizeBand] = useState(seed?.sizeBand || SIZE_BANDS[2]);
  const [bands, setBands] = useState<Band[]>(
    seed?.bands?.length ? seed.bands : presetBands("Hybrid").map((c) => ({ code: c, label: "" }))
  );
  const [levelsConfirmed, setLevelsConfirmed] = useState(!!seed?.bands?.length);

  const [custom, setCustom] = useState<Custom[]>(seed?.customFields || []);
  const [cfName, setCfName] = useState("");
  const [cfReq, setCfReq] = useState<Requirement>("Optional");

  const prof = IND_PROFILE[industry] || IND_PROFILE["Specialty Chemicals"];
  const [vision, setVision] = useState(seed?.vision || prof.vision);
  const [goals, setGoals] = useState(seed?.goals || prof.goals);
  const [priorities, setPriorities] = useState(seed?.priorities || prof.priorities);
  const [standards, setStandards] = useState<string[]>(seed?.standards?.length ? seed.standards : prof.standards);
  const [newStd, setNewStd] = useState("");

  function pickIndustry(i: string) {
    setIndustry(i);
    const p = IND_PROFILE[i];
    if (p) {
      setModel((m) => m); // keep chosen model
      setVision(p.vision); setGoals(p.goals); setPriorities(p.priorities); setStandards(p.standards);
    }
  }
  function pickHierarchy(h: string) {
    setHierarchy(h);
    setBands(presetBands(h).map((c) => ({ code: c, label: "" })));
    setLevelsConfirmed(false);
  }
  function renumber(list: Band[]): Band[] {
    return list.map((b, i) => ({ ...b, code: "L" + (i + 1) }));
  }
  function addLevel() { setBands((b) => renumber([...b, { code: "", label: "" }])); setLevelsConfirmed(false); }
  function removeLevel(i: number) { setBands((b) => renumber(b.filter((_, k) => k !== i))); setLevelsConfirmed(false); }
  function setLevelLabel(i: number, v: string) { setBands((b) => b.map((x, k) => (k === i ? { ...x, label: v } : x))); }
  function addCustom() {
    if (!cfName.trim()) return;
    setCustom((c) => [...c, { f: cfName.trim(), req: cfReq }]);
    setCfName("");
  }
  function addStandard(v: string) { const t = v.trim(); if (t) setStandards((s) => [...s, t]); }

  const levelsCustom = bands.length !== presetBands(hierarchy).length || bands.some((b) => b.label);
  const fields = composeFields(industry, model, custom);

  async function save() {
    // Validate before hitting the API so the button always gives feedback (never a silent no-op).
    if (!name.trim()) { setError("Organisation name is required — add it in step 1 (Organisation)."); setStep(1); return; }
    if (!bands.filter((b) => b.code).length) { setError("At least one job-level band is required — set them in step 2 (Structure)."); setStep(2); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, industry, hierarchyShape: hierarchy, operatingModel: model, sizeBand,
          headcount: Number(String(headcount).replace(/[^\d]/g, "")) || 0,
          region, currency, sponsor, programmeOwner: owner, primaryContact: contact,
          cycleName, cycleStart, cycleEnd, vision, goals, priorities, standards,
          bands: bands.filter((b) => b.code), customFields: custom, complete: true,
        }),
      });
      const data = await res.json().catch(() => ({} as { error?: string }));
      if (!res.ok) {
        setError(data.error || `Couldn't save setup (HTTP ${res.status}). If you're not signed in as the Programme Admin, only that role can complete setup.`);
        setSaving(false);
        return;
      }
      setSaved(true);
      // Setup complete → move the user straight to the next step (Data Import).
      router.push("/import");
      router.refresh();
    } catch {
      setError("Network error — please check your connection and try again.");
      setSaving(false);
    }
  }

  const inp = { fontFamily: "inherit", fontSize: 13, padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", color: "var(--ink)", outline: 0 } as React.CSSProperties;

  return (
    <>
      <div className="ph"><div>
        <h1 className="serif">Onboard the organisation</h1>
        <p>A guided setup. Each choice shapes the next step, so the field set, standards and strategy fit this organisation.</p>
      </div></div>

      <div className="stepper">
        {STEP_LABELS.map((l, i) => {
          const n = i + 1;
          const cls = n === step ? "on" : n < step ? "done" : "";
          return (
            <div key={l} style={{ display: "contents" }}>
              <div className={`st ${cls}`}>
                <div className="sn" style={{ cursor: "pointer" }} onClick={() => setStep(n)}>{n < step ? "✓" : n}</div>
                <div className="sl">{l}</div>
              </div>
              {i < STEP_LABELS.length - 1 && <div className={`rule ${n < step ? "done" : ""}`} />}
            </div>
          );
        })}
      </div>

      {/* STEP 1 — Organisation */}
      {step === 1 && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginBottom: 4 }}>What kind of organisation is this?</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>Pick the closest industry. It seeds the fields, governing standards and strategy.</p>
            <div className="optgrid ind">
              {INDUSTRIES.map((i) => (
                <div key={i} className={`optcard ${i === industry ? "on" : ""}`} onClick={() => pickIndustry(i)}>
                  <div className="ot">{i}</div>
                  <div className="od">{(IND_PROFILE[i].standards || []).slice(0, 3).join(" · ")}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 2 }}>Organisation details</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 8px" }}>Who this cycle is for, when it runs, and who owns it.</p>
            <Row label="Organisation name"><input style={{ ...inp }} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Brightwell Industries" /></Row>
            <Row label="Employees in scope"><input style={{ ...inp }} value={headcount} onChange={(e) => setHeadcount(e.target.value)} placeholder="e.g. 1,200" /></Row>
            <Row label="Company size"><select style={{ ...inp, cursor: "pointer" }} value={sizeBand} onChange={(e) => setSizeBand(e.target.value)}>{SIZE_BANDS.map((o) => <option key={o}>{o}</option>)}</select></Row>
            <Row label="Region / data residency"><select style={{ ...inp, cursor: "pointer" }} value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((o) => <option key={o}>{o}</option>)}</select></Row>
            <Row label="Reporting currency"><select style={{ ...inp, cursor: "pointer" }} value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCY_CODES.map((c) => <option key={c} value={c}>{CURRENCIES[c].label}</option>)}</select></Row>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 2 }}>Cycle &amp; ownership</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 8px" }}>The window this TNA runs and the people accountable for it.</p>
            <Row label="Cycle name"><input style={{ ...inp }} value={cycleName} onChange={(e) => setCycleName(e.target.value)} placeholder="e.g. Q4 2026 Skills Review" /></Row>
            <Row label="Cycle window">
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <input type="date" style={{ ...inp }} value={cycleStart} onChange={(e) => setCycleStart(e.target.value)} />
                <span style={{ color: "var(--muted)" }}>to</span>
                <input type="date" style={{ ...inp }} value={cycleEnd} onChange={(e) => setCycleEnd(e.target.value)} />
              </div>
            </Row>
            <Row label="Programme sponsor"><input style={{ ...inp }} value={sponsor} onChange={(e) => setSponsor(e.target.value)} placeholder="e.g. CHRO" /></Row>
            <Row label="Programme owner"><input style={{ ...inp }} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="e.g. L&D lead" /></Row>
            <Row label="Primary contact"><input style={{ ...inp }} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Client-side point person" /></Row>
          </div>
        </>
      )}

      {/* STEP 2 — Structure */}
      {step === 2 && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginBottom: 4 }}>Hierarchy shape</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>How many management layers? This sets the job-level bands used everywhere in the cycle.</p>
            <div className="optgrid">
              {HIERARCHY_SHAPES.map((h) => (
                <div key={h.name} className={`optcard ${h.name === hierarchy ? "on" : ""}`} onClick={() => pickHierarchy(h.name)}>
                  <div className="diagram">{Array.from({ length: h.layers }).map((_, k) => <div key={k} className="lvl" style={{ width: `${[70, 52, 60, 44, 36, 28][k] || 24}%` }} />)}</div>
                  <div className="ot">{h.name}</div><div className="od">{h.desc}</div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, padding: "14px 16px", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>Job levels</span>
                <span className={`chip ${levelsCustom ? "brass" : ""}`}>{levelsCustom ? "Custom" : "From " + hierarchy + " preset"}</span>
                {levelsConfirmed ? <span className="livebadge" style={{ marginLeft: "auto" }}>✓ Confirmed</span> : <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--muted)" }}>{bands.length} bands</span>}
              </div>
              <p style={{ color: "var(--muted)", fontSize: 11.5, margin: "0 0 12px" }}>The preset seeds these bands — rename them to your titles, add or remove levels, then confirm. Names are optional (default to L1, L2…).</p>
              <div style={{ display: "grid", gap: 7 }}>
                {bands.map((lv, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span className="bandpill" style={{ minWidth: 34, textAlign: "center" }}>{lv.code || "L" + (i + 1)}</span>
                    <input value={lv.label} onChange={(e) => setLevelLabel(i, e.target.value)} placeholder="Name this band (e.g. Team Lead) — optional" style={{ flex: 1, fontFamily: "inherit", fontSize: 12.5, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8, outline: 0 }} />
                    <button className="expandbtn" style={{ color: bands.length > 1 ? "var(--g-hi)" : "var(--muted-2)" }} disabled={bands.length <= 1} onClick={() => removeLevel(i)}>Remove</button>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button className="btn ghost" style={{ padding: "7px 13px" }} onClick={addLevel}>+ Add level</button>
                <button className="btn" style={{ padding: "7px 13px", marginLeft: "auto" }} onClick={() => setLevelsConfirmed(true)}>{levelsConfirmed ? "Levels confirmed ✓" : "Confirm levels"}</button>
              </div>
            </div>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 4 }}>Operating model</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>How the organisation is spread. This decides the business-unit, site and reporting fields.</p>
            <div className="optgrid">
              {OPERATING_MODELS.map((m) => (
                <div key={m.name} className={`optcard ${m.name === model ? "on" : ""}`} onClick={() => setModel(m.name)}>
                  <div className="ot">{m.name}</div><div className="od">{m.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* STEP 3 — Fields */}
      {step === 3 && (
        <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 300px", alignItems: "start" }}>
          <div className="card pad0">
            <div style={{ padding: "16px 20px 0", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div><h3>Composed field set</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>{fields.length} fields from your industry, structure and custom choices.</p></div>
              <span className="chip brass">live</span>
            </div>
            <table>
              <thead><tr><th>Field</th><th>Requirement</th><th>Added by</th><th></th></tr></thead>
              <tbody>
                {fields.map((x, idx) => (
                  <tr key={idx}>
                    <td style={{ fontWeight: 600 }}>{x.f} {x.ai && <span className="lvlbadge" style={{ background: "var(--brass-050)", color: "#795618", marginLeft: 6 }}>AI-proposed</span>} {x.custom && <span className="customtag">custom</span>}</td>
                    <td>{x.req === "Optional" ? "" : <span className="crit" style={x.req === "Conditional" ? { background: "var(--brass-050)", borderColor: "#e8d6ad", color: "#795618" } : {}}>{x.req}</span>}</td>
                    <td style={{ fontSize: 12.5, color: "var(--muted)" }}>{x.src}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{x.custom && <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => setCustom((c) => c.filter((_, k) => k !== x.ci))}>Remove</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 6 }}>Add a custom field</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 10px" }}>Your own fields; kept out of cross-organisation analytics.</p>
            <input value={cfName} onChange={(e) => setCfName(e.target.value)} placeholder="Field name" style={{ ...inp, width: "100%", marginBottom: 8 }} />
            <div style={{ display: "flex", gap: 8 }}>
              <select value={cfReq} onChange={(e) => setCfReq(e.target.value as Requirement)} style={{ ...inp, flex: 1, cursor: "pointer" }}><option>Optional</option><option>Required</option><option>Conditional</option></select>
              <button className="btn" onClick={addCustom}>Add</button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4 — Strategy */}
      {step === 4 && (
        <div className="card">
          <div className="cardhead"><h3>Strategic context</h3><span className="chip">cycle context</span></div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 8px" }}>Pre-filled from the selected industry and fully editable. Captured as cycle context: it informs framework scoping and the narrative framing of findings in the report.</p>
          <div className="anchornote" style={{ marginBottom: 10 }}><div><b>Context, not a second priority lane.</b> Prioritisation stays gap-importance only (gap × criticality × headcount) — the strategic context frames <i>why</i> the findings matter but never re-orders the ranking.</div></div>
          <Row label="Vision" alignTop><textarea value={vision} onChange={(e) => setVision(e.target.value)} /></Row>
          <Row label="Strategic goals" alignTop><textarea value={goals} onChange={(e) => setGoals(e.target.value)} /></Row>
          <Row label="Transformation priorities" alignTop><textarea value={priorities} onChange={(e) => setPriorities(e.target.value)} /></Row>
          <Row label="Regulatory & standards" alignTop>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              {standards.map((s, i) => (
                <span key={i} className="mixtag" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{s}<span onClick={() => setStandards((st) => st.filter((_, k) => k !== i))} style={{ cursor: "pointer", color: "var(--muted-2)", fontWeight: 700 }}>×</span></span>
              ))}
              <input value={newStd} placeholder="+ add standard" onChange={(e) => setNewStd(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addStandard(newStd); setNewStd(""); } }}
                onBlur={() => { if (newStd.trim()) { addStandard(newStd); setNewStd(""); } }}
                style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 9px", border: "1px dashed var(--line)", borderRadius: 7, width: 140, outline: 0 }} />
            </div>
          </Row>
        </div>
      )}

      {/* STEP 5 — Review */}
      {step === 5 && (
        <>
          <div className="complete" style={{ marginBottom: 16 }}>
            <span style={{ fontWeight: 700 }}>{saved ? "Setup complete" : "Ready to complete"}</span>
            <div className="compbar"><i style={{ width: "100%" }} /></div>
            <span>{saved ? "Data Import unlocked" : "review the summary, then complete"}</span>
          </div>
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "start" }}>
            <div className="card">
              <h3 style={{ marginBottom: 8 }}>Organisation</h3>
              <ReviewLine label="Name" value={name || "—"} />
              <ReviewLine label="Industry" value={industry} />
              <ReviewLine label="Size" value={sizeBand} />
              <ReviewLine label="Hierarchy" value={`${hierarchy} · ${bands.length} bands`} />
              <ReviewLine label="Operating model" value={model} />
            </div>
            <div className="card">
              <h3 style={{ marginBottom: 8 }}>Composed setup</h3>
              <ReviewLine label="Job-level bands" value={bands.map((b) => b.code).join(" ")} />
              <ReviewLine label="Fields" value={`${fields.length} (${custom.length} custom)`} />
              <Row label="Standards" alignTop>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{standards.map((s, i) => <span key={i} className="mixtag">{s}</span>)}</div>
              </Row>
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="cardhead"><h3>Strategic context</h3><span className="chip">frames the report · ranking unchanged</span></div>
            <ReviewLine label="Vision" value={vision || "—"} />
            <ReviewLine label="Strategic goals" value={goals || "—"} />
            <ReviewLine label="Transformation priorities" value={priorities || "—"} />
          </div>
        </>
      )}

      {/* Always-visible feedback (validation can send the user back to an earlier step). */}
      {error && <div className="login-error" style={{ marginTop: 14 }}>{error}</div>}

      <div className="wizfoot">
        {step > 1 && <button className="btn ghost" onClick={() => setStep(step - 1)}>‹ Back</button>}
        {step < 5 ? (
          <button className="btn" style={{ marginLeft: "auto" }} onClick={() => setStep(step + 1)}>Continue ›</button>
        ) : (
          <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            {saved && <button className="btn ghost" disabled={saving} onClick={save}>Re-save</button>}
            <button className="btn" disabled={saving} onClick={saved ? () => router.push("/import") : save}>
              {saving ? "Saving…" : saved ? "Continue to Data Import ›" : "Complete setup"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function Row({ label, children, alignTop }: { label: string; children: React.ReactNode; alignTop?: boolean }) {
  return (
    <div className="setuprow" style={alignTop ? { gridTemplateColumns: "180px 1fr", alignItems: "start" } : undefined}>
      <label style={alignTop ? { paddingTop: 8 } : undefined}>{label}</label>
      {children}
    </div>
  );
}

function ReviewLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="setuprow"><label>{label}</label><div style={{ fontWeight: 600, fontSize: 13 }}>{value}</div></div>
  );
}
