"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  INDUSTRIES, IND_PROFILE, HIERARCHY_SHAPES, OPERATING_MODELS,
  REGIONS, SIZE_BANDS, presetBands, type Requirement,
} from "@/lib/setup-templates";
import { composeImportFields, aiProposals, type DataType } from "@/lib/sanitise/fields";
import { CURRENCIES } from "@/lib/constants";
import { bandLabel } from "@/lib/rules";
import { setupMissing, SETUP_MISSING_PREFIX, HEADCOUNT_MSG, CYCLE_MSG, parseHeadcount } from "./rules";

type Band = { code: string; label: string };
export type Custom = { f: string; req: Requirement; dataType: DataType; options?: string[]; source: "Custom" | "AI-proposed" };

export interface SetupInitial {
  name: string; industry: string; hierarchyShape: string; operatingModel: string;
  sizeBand: string; headcount: number | null; region: string; currency: string;
  sponsor: string; programmeOwner: string; primaryContact: string;
  cycleName: string; cycleStart: string; cycleEnd: string;
  vision: string; goals: string; priorities: string; standards: string[];
  bands: Band[]; customFields: Custom[]; setupComplete: boolean; hasLogo: boolean;
}

const STEP_LABELS = ["Organisation", "Structure", "Fields", "Strategy", "Review"];
const CURRENCY_CODES = Object.keys(CURRENCIES);
const DATA_TYPES: { v: DataType; l: string }[] = [{ v: "text", l: "Text" }, { v: "number", l: "Number" }, { v: "date", l: "Date" }, { v: "picklist", l: "Pick-list" }];

export function SetupWizard({ initial }: { initial: SetupInitial | null }) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(initial?.setupComplete ?? false);
  const [error, setError] = useState<string | null>(null);

  const seed = initial;
  const [industry, setIndustry] = useState(seed?.industry || "");
  const [industryPending, setIndustryPending] = useState<string | null>(null);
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
  const [logo, setLogo] = useState<{ path: string | null; preview: string | null; name: string } | null>(seed?.hasLogo ? { path: null, preview: "/api/setup/logo", name: "Current logo" } : null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const logoRef = useRef<HTMLInputElement>(null);

  const [hierarchy, setHierarchy] = useState(seed?.hierarchyShape || "");
  const [model, setModel] = useState(seed?.operatingModel || "");
  const [sizeBand, setSizeBand] = useState(seed?.sizeBand || SIZE_BANDS[2]);
  const [bands, setBands] = useState<Band[]>(seed?.bands?.length ? seed.bands : seed?.hierarchyShape ? presetBands(seed.hierarchyShape).map((c) => ({ code: c, label: "" })) : []);
  const [levelsConfirmed, setLevelsConfirmed] = useState(!!seed?.bands?.length);

  const [custom, setCustom] = useState<Custom[]>(seed?.customFields || []);
  const [cfName, setCfName] = useState("");
  const [cfReq, setCfReq] = useState<Requirement>("Optional");
  const [cfType, setCfType] = useState<DataType>("text");
  const [cfOptions, setCfOptions] = useState("");
  const [cfErr, setCfErr] = useState<string | null>(null);
  const [dismissedAi, setDismissedAi] = useState<string[]>([]);
  const [aiEdit, setAiEdit] = useState<{ orig: string; f: string; req: Requirement } | null>(null);
  const cfRef = useRef<HTMLInputElement>(null);

  const prof = IND_PROFILE[industry];
  const [vision, setVision] = useState(seed?.vision || prof?.vision || "");
  const [goals, setGoals] = useState(seed?.goals || prof?.goals || "");
  const [priorities, setPriorities] = useState(seed?.priorities || prof?.priorities || "");
  const [standards, setStandards] = useState<string[]>(seed?.standards?.length ? seed.standards : prof?.standards || []);
  const [newStd, setNewStd] = useState("");
  const [stdErr, setStdErr] = useState<string | null>(null);

  // Changing the industry re-seeds template fields + standards and clears custom fields — after a warning.
  function pickIndustry(i: string) {
    if (i === industry) return;
    if (industry) { setIndustryPending(i); return; }
    applyIndustry(i);
  }
  function applyIndustry(i: string) {
    setIndustry(i); setIndustryPending(null);
    const p = IND_PROFILE[i];
    if (p) { setVision(p.vision); setGoals(p.goals); setPriorities(p.priorities); setStandards(p.standards); }
    setCustom([]); setDismissedAi([]); setAiEdit(null);
  }
  function pickHierarchy(h: string) {
    setHierarchy(h);
    setBands(presetBands(h).map((c) => ({ code: c, label: "" })));
    setLevelsConfirmed(false);
  }
  function renumber(list: Band[]): Band[] {
    return list.map((b, i) => ({ ...b, code: "L" + (i + 1) }));
  }
  // Any band edit — add, remove or rename — clears confirmation.
  function addLevel() { setBands((b) => renumber([...b, { code: "", label: "" }])); setLevelsConfirmed(false); }
  function removeLevel(i: number) { setBands((b) => (b.length <= 1 ? b : renumber(b.filter((_, k) => k !== i)))); setLevelsConfirmed(false); }
  function setLevelLabel(i: number, v: string) { setBands((b) => b.map((x, k) => (k === i ? { ...x, label: v } : x))); setLevelsConfirmed(false); }

  const fieldDefs = custom.map((c) => ({ name: c.f, requirement: c.req, source: c.source, dataType: c.dataType, options: c.options }));
  const fields = composeImportFields(industry, model || "Multi-site", fieldDefs).filter((f) => f.inSetup);
  const nameTaken = (n: string, except?: string) => {
    const k = n.trim().toLowerCase();
    return composeImportFields(industry, model || "Multi-site", fieldDefs.filter((d) => d.name !== except)).some((f) => f.label.toLowerCase() === k);
  };
  const proposals = aiProposals(industry).filter((p) => !dismissedAi.includes(p.name) && !nameTaken(p.name));

  function addCustom() {
    const n = cfName.trim();
    if (!n) { setCfErr("Field name is required."); return; }
    if (nameTaken(n)) { setCfErr(`A field named "${n}" already exists — names must be unique.`); return; }
    const options = cfType === "picklist" ? [...new Set(cfOptions.split(",").map((o) => o.trim()).filter(Boolean))] : undefined;
    if (cfType === "picklist" && !options?.length) { setCfErr("Add at least one pick-list option (comma-separated)."); return; }
    setCustom((c) => [...c, { f: n, req: cfReq, dataType: cfType, options, source: "Custom" }]);
    setCfName(""); setCfOptions(""); setCfType("text"); setCfReq("Optional"); setCfErr(null);
  }
  // AI-proposed fields enter the set only when accepted (Accept / Modify / Manual).
  function acceptAi(f: string, req: Requirement) {
    const n = f.trim();
    if (!n || nameTaken(n)) { setCfErr(n ? `A field named "${n}" already exists — names must be unique.` : "Field name is required."); return; }
    setCustom((c) => [...c, { f: n, req, dataType: "text", source: "AI-proposed" }]);
    setAiEdit(null); setCfErr(null);
  }
  function manualAi(f: string) {
    setDismissedAi((d) => [...d, f]);
    setCfName(f); setCfErr(null);
    setTimeout(() => cfRef.current?.focus(), 0);
  }

  function addStandard(v: string) {
    const t = v.trim();
    if (!t) return true;
    if (standards.some((s) => s.toLowerCase() === t.toLowerCase())) { setStdErr(`“${t}” is already in the list — duplicates are rejected.`); return false; }
    setStandards((s) => [...s, t]); setStdErr(null);
    return true;
  }

  async function uploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/\.(png|svg)$/i.test(f.name)) { setLogoErr("The logo must be a PNG or SVG file."); return; }
    setLogoBusy(true); setLogoErr(null);
    try {
      const fd = new FormData(); fd.append("file", f);
      const res = await fetch("/api/setup/logo", { method: "POST", body: fd });
      const d = await res.json().catch(() => ({} as { error?: string; logoPath?: string }));
      if (!res.ok) setLogoErr(d.error || `Upload failed (HTTP ${res.status})`);
      else setLogo({ path: d.logoPath || null, preview: URL.createObjectURL(f), name: f.name });
    } catch { setLogoErr("Network error — please try again."); }
    setLogoBusy(false);
  }

  const levelsCustom = bands.length !== presetBands(hierarchy).length || bands.some((b) => b.label);
  const headcountNum = parseHeadcount(headcount);
  const headcountErr = headcount.trim() !== "" && headcountNum === null ? HEADCOUNT_MSG : null;
  const cycleErr = cycleStart && cycleEnd && cycleEnd <= cycleStart ? CYCLE_MSG : null;
  const fmtMoney = (n: number) => {
    try { return new Intl.NumberFormat(CURRENCIES[currency]?.locale || "en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(n); } catch { return String(n); }
  };
  const bandText = (b: Band) => bandLabel(b.code, b.label.trim() || b.code);

  async function save() {
    // Validate before hitting the API so the button always gives feedback (never a silent no-op).
    const missing = setupMissing({ name, cycleName, industry, hierarchyShape: hierarchy, operatingModel: model });
    if (missing.length) { setError(SETUP_MISSING_PREFIX + missing.join(", ")); return; }
    if (headcountNum === null) { setError(HEADCOUNT_MSG + " — set it in step 1 (Organisation)."); setStep(1); return; }
    if (cycleErr) { setError(CYCLE_MSG + " — fix it in step 1 (Organisation)."); setStep(1); return; }
    if (!bands.length) { setError("At least one job-level band is required — set them in step 2 (Structure)."); setStep(2); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, industry, hierarchyShape: hierarchy, operatingModel: model, sizeBand,
          headcount: headcountNum, region, currency, logoPath: logo?.path ?? undefined,
          sponsor, programmeOwner: owner, primaryContact: contact,
          cycleName, cycleStart, cycleEnd, vision, goals, priorities, standards,
          bands, customFields: custom, complete: true,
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
  const errText = (m: string | null) => (m ? <div style={{ color: "var(--g-hi)", fontSize: 11.5, marginTop: 4 }}>{m}</div> : null);
  const customCount = custom.length;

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
            {industryPending && (
              <div className="login-error" style={{ marginBottom: 12, background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" }}>
                <b>Change industry to {industryPending}?</b> This re-seeds the industry template fields, the governing standards and the strategic context, and clears {customCount ? `your ${customCount} custom field${customCount === 1 ? "" : "s"}` : "any custom fields"}.
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button className="btn" style={{ padding: "6px 12px" }} onClick={() => applyIndustry(industryPending)}>Change industry</button>
                  <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setIndustryPending(null)}>Keep {industry}</button>
                </div>
              </div>
            )}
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
            <Row label="Employees in scope"><div><input style={{ ...inp, borderColor: headcountErr ? "var(--g-hi)" : "var(--line)" }} inputMode="numeric" value={headcount} onChange={(e) => setHeadcount(e.target.value)} placeholder="e.g. 1,200" />{errText(headcountErr)}</div></Row>
            <Row label="Company size"><select style={{ ...inp, cursor: "pointer" }} value={sizeBand} onChange={(e) => setSizeBand(e.target.value)}>{SIZE_BANDS.map((o) => <option key={o}>{o}</option>)}</select></Row>
            <Row label="Region / data residency"><select style={{ ...inp, cursor: "pointer" }} value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((o) => <option key={o}>{o}</option>)}</select></Row>
            <Row label="Reporting currency">
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <select style={{ ...inp, cursor: "pointer" }} value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCY_CODES.map((c) => <option key={c} value={c}>{CURRENCIES[c].label}</option>)}</select>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>Amounts show as {fmtMoney(1250000)}</span>
              </div>
            </Row>
            <Row label="Logo">
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                {logo?.preview && <img src={logo.preview} alt="Organisation logo" style={{ height: 36, maxWidth: 140, objectFit: "contain", border: "1px solid var(--line)", borderRadius: 6, padding: 3, background: "#fff" }} />}
                <input ref={logoRef} type="file" accept=".png,.svg,image/png,image/svg+xml" style={{ display: "none" }} onChange={uploadLogo} />
                <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={logoBusy} onClick={() => logoRef.current?.click()}>{logoBusy ? "Uploading…" : logo ? "Replace logo" : "Upload logo"}</button>
                <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{logo ? logo.name : "PNG or SVG · used on the report cover"}</span>
              </div>
              {errText(logoErr)}
            </Row>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 2 }}>Cycle &amp; ownership</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 8px" }}>The window this TNA runs and the people accountable for it.</p>
            <Row label="Cycle name"><input style={{ ...inp }} value={cycleName} onChange={(e) => setCycleName(e.target.value)} placeholder="e.g. Q4 2026 Skills Review" /></Row>
            <Row label="Cycle window">
              <div>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <input type="date" style={{ ...inp }} value={cycleStart} onChange={(e) => setCycleStart(e.target.value)} />
                  <span style={{ color: "var(--muted)" }}>to</span>
                  <input type="date" style={{ ...inp, borderColor: cycleErr ? "var(--g-hi)" : "var(--line)" }} min={cycleStart || undefined} value={cycleEnd} onChange={(e) => setCycleEnd(e.target.value)} />
                </div>
                {errText(cycleErr)}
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
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>How many management layers? This sets the job-level bands used everywhere in the cycle. Changing the shape resets the bands to its preset.</p>
            <div className="optgrid">
              {HIERARCHY_SHAPES.map((h) => (
                <div key={h.name} className={`optcard ${h.name === hierarchy ? "on" : ""}`} onClick={() => pickHierarchy(h.name)}>
                  <div className="diagram">{Array.from({ length: h.layers }).map((_, k) => <div key={k} className="lvl" style={{ width: `${[70, 52, 60, 44, 36, 28][k] || 24}%` }} />)}</div>
                  <div className="ot">{h.name}</div><div className="od">{h.desc} · {h.layers} bands</div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, padding: "14px 16px", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 10 }}>
              {!hierarchy ? (
                <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Pick a hierarchy shape to seed the job-level bands.</div>
              ) : (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>Job levels</span>
                    <span className={`chip ${levelsCustom ? "brass" : ""}`}>{levelsCustom ? "Custom" : "From " + hierarchy + " preset"}</span>
                    {levelsConfirmed ? <span className="livebadge" style={{ marginLeft: "auto" }}>✓ Confirmed</span> : <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--muted)" }}>{bands.length} bands · not confirmed</span>}
                  </div>
                  <p style={{ color: "var(--muted)", fontSize: 11.5, margin: "0 0 12px" }}>The preset seeds these bands — rename them to your titles, add or remove levels, then confirm. Codes are system-assigned and renumber; names are optional (default to the code). Any edit clears confirmation.</p>
                  <div style={{ display: "grid", gap: 7 }}>
                    {bands.map((lv, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span className="bandpill" style={{ minWidth: 34, textAlign: "center" }}>{lv.code || "L" + (i + 1)}</span>
                        <input value={lv.label} onChange={(e) => setLevelLabel(i, e.target.value)} placeholder="Name this band (e.g. Team Lead) — optional" style={{ flex: 1, fontFamily: "inherit", fontSize: 12.5, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8, outline: 0 }} />
                        <span style={{ fontSize: 11.5, color: "var(--muted-2)", minWidth: 120 }}>{bandText(lv)}</span>
                        <button className="expandbtn" style={{ color: bands.length > 1 ? "var(--g-hi)" : "var(--muted-2)" }} disabled={bands.length <= 1} onClick={() => removeLevel(i)}>Remove</button>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                    <button className="btn ghost" style={{ padding: "7px 13px" }} onClick={addLevel}>+ Add level</button>
                    <button className="btn" style={{ padding: "7px 13px", marginLeft: "auto" }} onClick={() => setLevelsConfirmed(true)}>{levelsConfirmed ? "Levels confirmed ✓" : "Confirm levels"}</button>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 4 }}>Operating model</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 14px" }}>How the organisation is spread. This decides the business-unit, site and reporting fields: Single-site — Business Unit conditional, no Location; Multi-site — Business Unit and Location / Site required; Matrix — also a Secondary (dotted-line) manager.</p>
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
              <div><h3>Composed field set</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 12px" }}>{fields.length} fields from your industry, structure and custom choices{!industry ? " — pick an industry in step 1 to add its template fields" : ""}{!model ? " — pick an operating model in step 2" : ""}. Only custom and accepted AI fields can be removed here.</p></div>
              <span className="chip brass">live</span>
            </div>
            <table>
              <thead><tr><th>Field</th><th>Requirement</th><th>Source</th><th></th></tr></thead>
              <tbody>
                {fields.map((x) => (
                  <tr key={x.key}>
                    <td style={{ fontWeight: 600 }}>{x.label} {x.ai && <span className="lvlbadge" style={{ background: "var(--brass-050)", color: "var(--brass-700)", marginLeft: 6 }}>AI-proposed</span>} {x.removable && !x.ai && <span className="customtag">custom</span>}{x.removable && x.dataType !== "text" && <span style={{ fontSize: 11, color: "var(--muted-2)", marginLeft: 6 }}>{x.dataType === "picklist" ? `pick-list: ${(x.options || []).join(" / ")}` : x.dataType}</span>}</td>
                    <td>{x.req === "Optional" ? <span style={{ fontSize: 12, color: "var(--muted-2)" }}>Optional</span> : <span className="crit" style={x.req === "Conditional" ? { background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" } : {}}>{x.req}</span>}</td>
                    <td style={{ fontSize: 12.5, color: "var(--muted)" }}>{x.src}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{x.removable && <button className="expandbtn" style={{ color: "var(--g-hi)" }} onClick={() => setCustom((c) => c.filter((_, k) => k !== x.ci))}>Remove</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            {proposals.length > 0 && (
              <div className="card">
                <h3 style={{ marginBottom: 6 }}>AI-proposed fields</h3>
                <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 10px" }}>Suggested for {industry}. They join the field set only when you accept them.</p>
                {proposals.map((p) => (
                  <div key={p.name} style={{ borderTop: "1px solid var(--line-2)", padding: "8px 0" }}>
                    {aiEdit?.orig === p.name ? (
                      <div style={{ display: "grid", gap: 6 }}>
                        <input style={{ ...inp, width: "100%" }} value={aiEdit.f} onChange={(e) => setAiEdit({ ...aiEdit, f: e.target.value })} />
                        <div style={{ display: "flex", gap: 6 }}>
                          <select style={{ ...inp, flex: 1, cursor: "pointer" }} value={aiEdit.req} onChange={(e) => setAiEdit({ ...aiEdit, req: e.target.value as Requirement })}><option>Optional</option><option>Required</option><option>Conditional</option></select>
                          <button className="btn" style={{ padding: "6px 10px" }} onClick={() => acceptAi(aiEdit.f, aiEdit.req)}>Save</button>
                          <button className="btn ghost" style={{ padding: "6px 10px" }} onClick={() => setAiEdit(null)}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name} <span className="lvlbadge" style={{ background: "var(--brass-050)", color: "var(--brass-700)", marginLeft: 4 }}>AI-proposed</span> <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{p.requirement}</span></div>
                        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                          <button className="btn" style={{ padding: "4px 10px" }} onClick={() => acceptAi(p.name, p.requirement)}>Accept</button>
                          <button className="btn ghost" style={{ padding: "4px 10px" }} onClick={() => setAiEdit({ orig: p.name, f: p.name, req: p.requirement })}>Modify</button>
                          <button className="btn ghost" style={{ padding: "4px 10px" }} onClick={() => manualAi(p.name)}>Manual</button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="card">
              <h3 style={{ marginBottom: 6 }}>Add a custom field</h3>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 10px" }}>Your own fields; they become mapping targets in the employee importer and are kept out of cross-organisation analytics.</p>
              <input ref={cfRef} value={cfName} onChange={(e) => { setCfName(e.target.value); setCfErr(null); }} placeholder="Field name" style={{ ...inp, width: "100%", marginBottom: 8 }} />
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <select value={cfReq} onChange={(e) => setCfReq(e.target.value as Requirement)} style={{ ...inp, flex: 1, cursor: "pointer" }}><option>Optional</option><option>Required</option><option>Conditional</option></select>
                <select value={cfType} onChange={(e) => setCfType(e.target.value as DataType)} style={{ ...inp, flex: 1, cursor: "pointer" }}>{DATA_TYPES.map((d) => <option key={d.v} value={d.v}>{d.l}</option>)}</select>
              </div>
              {cfType === "picklist" && <input value={cfOptions} onChange={(e) => setCfOptions(e.target.value)} placeholder="Options, comma-separated" style={{ ...inp, width: "100%", marginBottom: 8 }} />}
              <button className="btn" style={{ width: "100%" }} onClick={addCustom}>Add field</button>
              {errText(cfErr)}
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
            <div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {standards.map((s, i) => (
                  <span key={s + i} className="mixtag" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{s}<span onClick={() => setStandards((st) => st.filter((_, k) => k !== i))} style={{ cursor: "pointer", color: "var(--muted-2)", fontWeight: 700 }}>×</span></span>
                ))}
                <input value={newStd} placeholder="+ add standard" onChange={(e) => { setNewStd(e.target.value); setStdErr(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (addStandard(newStd)) setNewStd(""); } }}
                  onBlur={() => { if (newStd.trim() && addStandard(newStd)) setNewStd(""); }}
                  style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 9px", border: "1px dashed var(--line)", borderRadius: 7, width: 140, outline: 0 }} />
              </div>
              {errText(stdErr)}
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
              <ReviewLine label="Industry" value={industry || "—"} />
              <ReviewLine label="Size" value={`${sizeBand}${headcountNum ? ` · ${headcountNum.toLocaleString()} employees in scope` : ""}`} />
              <ReviewLine label="Hierarchy" value={hierarchy ? `${hierarchy} · ${bands.length} bands${levelsConfirmed ? "" : " (not confirmed)"}` : "—"} />
              <ReviewLine label="Operating model" value={model || "—"} />
              <ReviewLine label="Cycle" value={cycleName ? `${cycleName}${cycleStart && cycleEnd ? ` · ${cycleStart} → ${cycleEnd}` : ""}` : "—"} />
              <ReviewLine label="Currency" value={`${currency} · ${fmtMoney(1250000)}`} />
            </div>
            <div className="card">
              <h3 style={{ marginBottom: 8 }}>Composed setup</h3>
              <Row label="Job-level bands" alignTop>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{bands.map((b) => <span key={b.code} className="bandpill">{bandText(b)}</span>)}</div>
              </Row>
              <ReviewLine label="Fields" value={`${fields.length} (${custom.filter((c) => c.source === "Custom").length} custom${custom.some((c) => c.source === "AI-proposed") ? `, ${custom.filter((c) => c.source === "AI-proposed").length} AI-proposed` : ""})`} />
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
