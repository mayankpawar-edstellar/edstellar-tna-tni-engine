"use client";
import { useEffect, useMemo, useState } from "react";
import { LEVEL_NAME } from "@/lib/constants";
import type { LibraryItemView, LibraryKind } from "@/lib/library/types";
import { useT, useIntlTag } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

// Edstellar library drawer (Framework). Two modes:
//  - "add":  pick published competencies / skills and copy them into the Draft framework
//            (or, when the framework is locked, propose them as amendments for the HR Head).
//  - "pack": pick items to apply as the competency-framework source for the build.
type Match = { state: "in" | "similar" | "retired"; name: string } | null;
type Item = LibraryItemView & { match: Match; forIndustry: boolean; suggested: boolean };
interface Submission { id: string; kind: string; name: string; status: string; submittedByName: string; createdAt: string; decidedAt: string | null; decisionNote: string | null }
interface LibData { industry: string | null; items: Item[]; submissions: Submission[]; updates: { competencyId: string; name: string; from: number; to: number }[] }

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff" };
const day = (iso: string | null, tag?: string) => (iso ? new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" }) : "—");

export function LibraryPanel({ mode, initialKind = "competency", locked, onClose, onChange }: {
  mode: "add" | "pack"; initialKind?: LibraryKind; locked: boolean; onClose: () => void; onChange: () => void;
}) {
  const [data, setData] = useState<LibData | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tab, setTab] = useState<LibraryKind | "offered" | "suggest">(initialKind);
  const [scope, setScope] = useState<"suggested" | "general" | "industry" | "all">("suggested");
  const [industry, setIndustry] = useState("");
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string } | null>(null);
  const t = useT();
  const tag = useIntlTag();

  async function load() {
    try {
      const r = await fetch("/api/library");
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setData(d);
      if (!d.industry) setScope("general");
    } catch (e) { setLoadErr(e instanceof Error ? e.message : t("Could not load the library")); }
  }
  useEffect(() => { load(); }, []);

  const industries = useMemo(() => [...new Set((data?.items || []).flatMap((i) => i.industries))].sort(), [data]);
  const kindItems = useMemo(() => (data?.items || []).filter((i) => i.kind === tab), [data, tab]);
  const groups = useMemo(() => [...new Set(kindItems.map((i) => (tab === "skill" ? i.domain : i.category) || "Other"))].sort(), [kindItems, tab]);
  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return kindItems.filter((i) => {
      if (scope === "suggested" && !(i.scope === "general" || i.forIndustry)) return false;
      if (scope === "general" && i.scope !== "general") return false;
      if (scope === "industry" && !(i.scope === "industry" && (!industry || i.industries.includes(industry)))) return false;
      if (group && ((tab === "skill" ? i.domain : i.category) || "Other") !== group) return false;
      return !k || [i.name, i.definition, i.domain, i.category, ...i.industries].some((v) => v?.toLowerCase().includes(k));
    }).sort((a, b) => Number(b.forIndustry) - Number(a.forIndustry) || a.name.localeCompare(b.name));
  }, [kindItems, scope, industry, group, q, tab]);

  const selectable = (i: Item) => mode === "pack" || i.match?.state !== "in";
  const selItems = (data?.items || []).filter((i) => sel.has(i.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectAllShown = () => setSel((s) => { const n = new Set(s); list.filter(selectable).forEach((i) => n.add(i.id)); return n; });

  async function submit() {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: mode === "pack" ? "usePack" : "add", ids: [...sel] }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      if (mode === "pack") setMsg({ ok: t("Applied as the competency framework source: {summary}.", { summary: d.summary }) });
      else {
        const parts = [d.added ? t("{n} added to the Draft framework", { n: d.added }) : "", d.proposed ? t("{n} proposed as amendments for the HR Head", { n: d.proposed }) : "", d.skipped?.length ? t("{n} skipped ({details})", { n: d.skipped.length, details: d.skipped.map((s: { name: string; reason: string }) => `${s.name}: ${s.reason.toLowerCase()}`).join("; ") }) : ""].filter(Boolean);
        setMsg({ ok: `${parts.join(" · ")}.${d.added ? ` ${t("Map each new item to the roles that need it.")}` : ""}` });
      }
      setSel(new Set());
      onChange();
      await load();
    } catch (e) { setMsg({ err: e instanceof Error ? e.message : t("Failed") }); }
    setBusy(false);
  }

  const counts = { competency: selItems.filter((i) => i.kind === "competency").length, skill: selItems.filter((i) => i.kind === "skill").length };
  const action = mode === "pack" ? tx("Use as framework source") : locked ? tx("Propose as amendments") : tx("Add to framework");

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill" style={{ width: "min(860px, 100vw)" }}>
        <div className="dh">
          <div>
            <div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{t("EDSTELLAR LIBRARY")}{data?.industry ? ` · ${data.industry.toUpperCase()}` : ""}</div>
            <h3>{mode === "pack" ? t("Build the framework source from the library") : t("Add from the library")}</h3>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
              {mode === "pack"
                ? t("Chosen skills become the skills taxonomy (job-description skills are filed under their library domains) and chosen competencies become the competency dictionary. On top of an uploaded workbook, they are added and the workbook's own rows win.")
                : locked
                  ? t("The framework is locked — each item you choose becomes a Pending amendment for the HR Head to accept (a minor version).")
                  : t("Each item is copied into your Draft framework with its definition, statements, suggested level and criticality. Your copy is yours to edit.")}
            </div>
          </div>
          <button className="xbtn" onClick={onClose} aria-label={t("Close")}>×</button>
        </div>
        <div className="db">
          <div className="tabs" style={{ marginTop: 0 }}>
            <button className={tab === "competency" ? "on" : ""} onClick={() => { setTab("competency"); setGroup(""); }}>{t("Competencies ({n})", { n: (data?.items || []).filter((i) => i.kind === "competency").length })}</button>
            <button className={tab === "skill" ? "on" : ""} onClick={() => { setTab("skill"); setGroup(""); }}>{t("Skills ({n})", { n: (data?.items || []).filter((i) => i.kind === "skill").length })}</button>
            {mode === "add" && !locked && <button className={tab === "suggest" ? "on" : ""} onClick={() => setTab("suggest")}>{t("Suggested for your roles")}</button>}
            {mode === "add" && <button className={tab === "offered" ? "on" : ""} onClick={() => setTab("offered")}>{t("Offered to Edstellar ({n})", { n: data?.submissions.length ?? 0 })}</button>}
          </div>
          {loadErr && <div className="login-error">{loadErr}</div>}
          {!data && !loadErr && <div style={{ color: "var(--muted)", padding: 20 }}>{t("Loading the library…")}</div>}

          {data && tab === "offered" && (
            <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
              <table><thead><tr><th>{t("Item")}</th><th>{t("Offered")}</th><th>{t("Status")}</th></tr></thead>
                <tbody>
                  {data.submissions.length === 0 && <tr><td colSpan={3} style={{ color: "var(--muted)", padding: 16 }}>{t("Nothing offered yet. Open one of your competencies or skills and choose “Offer to Edstellar library”.")}</td></tr>}
                  {data.submissions.map((s) => (
                    <tr key={s.id}>
                      <td><b>{s.name}</b> <span style={{ color: "var(--muted)", fontSize: 11.5 }}>{s.kind === "skill" ? t("skill") : s.kind === "competency" ? t("competency") : s.kind}</span></td>
                      <td style={{ fontSize: 12 }}>{day(s.createdAt, tag)} · {s.submittedByName}</td>
                      <td><span className={`chip ${s.status === "rejected" ? "brass" : ""}`}>{s.status === "pending" ? t("Awaiting review") : s.status === "accepted" ? t("Accepted") : t("Not accepted")}</span>{s.decisionNote && <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>{s.decisionNote}</div>}</td>
                    </tr>
                  ))}
                </tbody></table>
            </div>
          )}

          {data && tab === "suggest" && <Suggestions onChange={() => { onChange(); load(); }} />}

          {data && (tab === "competency" || tab === "skill") && (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
                <select style={inp} value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
                  {data.industry && <option value="suggested">{t("General + {industry}", { industry: data.industry })}</option>}
                  <option value="general">{t("General only")}</option>
                  <option value="industry">{t("Industry packs")}</option>
                  <option value="all">{t("Everything")}</option>
                </select>
                {scope === "industry" && <select style={inp} value={industry} onChange={(e) => setIndustry(e.target.value)}><option value="">{t("All industries")}</option>{industries.map((x) => <option key={x}>{x}</option>)}</select>}
                <select style={inp} value={group} onChange={(e) => setGroup(e.target.value)}><option value="">{tab === "skill" ? t("All domains") : t("All categories")}</option>{groups.map((g) => <option key={g} value={g}>{g === "Other" ? t("Other") : g}</option>)}</select>
                <input style={{ ...inp, flex: 1, minWidth: 160 }} placeholder={t("Search name, definition…")} value={q} onChange={(e) => setQ(e.target.value)} />
                <button className="expandbtn" onClick={selectAllShown}>{t("Select all shown")}</button>
              </div>
              {data.items.length === 0 && <div className="emptybox">{t("Edstellar hasn't published any library items yet.")}</div>}
              <div style={{ display: "grid", gap: 6 }}>
                {list.map((i) => {
                  const can = selectable(i);
                  return (
                    <div key={i.id} style={{ border: "1px solid var(--line)", borderRadius: 9, padding: "8px 10px", background: sel.has(i.id) ? "var(--pine-050)" : "#fff", opacity: can ? 1 : 0.65 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <input type="checkbox" disabled={!can} checked={sel.has(i.id)} onChange={() => toggle(i.id)} />
                        <button onClick={() => setOpen(open === i.id ? null : i.id)} style={{ all: "unset", cursor: "pointer", fontWeight: 600, fontSize: 13 }}>{i.name}</button>
                        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{(i.kind === "skill" ? i.domain : i.category) || ""}</span>
                        {i.scope === "general" ? <span className="customtag">{t("general")}</span> : <span className="chip" title={i.industries.join(", ")} style={{ fontSize: 10.5 }}>{i.forIndustry && data.industry ? data.industry : i.industries.length === 1 ? i.industries[0] : t("{n} industries", { n: i.industries.length })}</span>}
                        {i.suggested && <span className="chip brass" style={{ fontSize: 10.5 }}>{t("suggested")}</span>}
                        {i.match && <span className="chip" style={{ fontSize: 10.5, background: "var(--paper)" }}>{i.match.state === "in" ? t("In framework") : i.match.state === "retired" ? t("Retired — adding reinstates it") : t("Similar to “{name}”", { name: i.match.name })}</span>}
                        <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--muted)", whiteSpace: "nowrap" }}>L{i.suggestedLevel} {t(LEVEL_NAME[i.suggestedLevel])} · {i.suggestedCrit}</span>
                      </div>
                      {open === i.id && (
                        <div style={{ margin: "8px 0 2px 26px", fontSize: 12.5 }}>
                          <div style={{ color: "#33403a" }}>{i.definition || "—"}</div>
                          {i.statements.length > 0 && <ol style={{ margin: "6px 0 0", paddingLeft: 18, color: "#33403a" }}>{i.statements.map((s, n) => <li key={n}>{s}</li>)}</ol>}
                          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 6 }}>
                            {i.roleTypes.length ? `${t("Typical roles: {roles}", { roles: i.roleTypes.join(", ") })} · ` : ""}{i.industries.length ? `${t("Industries: {list}", { list: i.industries.join(", ") })} · ` : ""}{i.source || "Edstellar"} · v{i.version}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {data.items.length > 0 && list.length === 0 && <div style={{ color: "var(--muted)", padding: 12 }}>{t("Nothing matches these filters.")}</div>}
              </div>
            </>
          )}
          {msg && <div className={msg.err ? "login-error" : "complete"} style={{ marginTop: 12 }}>{msg.err || <span style={{ color: "var(--g-ok)", fontWeight: 600 }}>✓ {msg.ok}</span>}</div>}
        </div>
        {(tab === "competency" || tab === "skill") && (
          <div style={{ position: "sticky", bottom: 0, background: "#fff", borderTop: "1px solid var(--line)", padding: "10px 18px", display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{sel.size ? `${counts.competency === 1 ? t("1 competency") : t("{n} competencies", { n: counts.competency })} · ${counts.skill === 1 ? t("1 skill selected") : t("{n} skills selected", { n: counts.skill })}` : t("Choose items to continue")}</span>
            {sel.size > 0 && <button className="expandbtn" onClick={() => setSel(new Set())}>{t("Clear")}</button>}
            <button className="btn" style={{ marginLeft: "auto" }} disabled={busy || !sel.size} onClick={submit}>{busy ? t("Working…") : `${t(action)}${sel.size ? ` (${sel.size})` : ""}`}</button>
          </div>
        )}
      </div>
    </>
  );
}

/** "Offer to Edstellar library" — a tenant's own competency / skill sent for Edstellar review. */
export function OfferToLibrary({ itemType, itemId, alreadyFromLibrary }: { itemType: LibraryKind; itemId: string; alreadyFromLibrary?: boolean }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [state, setState] = useState<{ ok?: string; err?: string } | null>(null);
  const t = useT();
  if (alreadyFromLibrary) return null;
  async function send() {
    setState(null);
    const r = await fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "submit", itemType, itemId, note }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setState({ err: d.error || t("Failed (HTTP {status})", { status: r.status }) });
    else { setState({ ok: t("Sent to Edstellar for review. Track it under Add from library → Offered to Edstellar.") }); setOpen(false); }
  }
  return (
    <div style={{ marginTop: 18, paddingTop: 12, borderTop: "1px solid var(--line-2)" }}>
      {!open && !state?.ok && <button className="expandbtn" onClick={() => setOpen(true)}>{t("Offer to Edstellar library")}</button>}
      {open && (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Edstellar reviews offered items and may publish them, anonymised, for other organisations to use. Your framework is not changed.")}</div>
          <input style={inp} placeholder={t("Note for Edstellar (optional) — e.g. where this is used")} value={note} onChange={(e) => setNote(e.target.value)} />
          <div style={{ display: "flex", gap: 8 }}><button className="btn ghost" onClick={send}>{t("Send for review")}</button><button className="expandbtn" onClick={() => setOpen(false)}>{t("Cancel")}</button></div>
        </div>
      )}
      {state && <div className={state.err ? "login-error" : ""} style={{ fontSize: 12.5, marginTop: 6, color: state.ok ? "var(--g-ok)" : undefined }}>{state.err || state.ok}</div>}
    </div>
  );
}

interface Suggestion { itemId: string; name: string; kind: LibraryKind; scope: string; definition: string | null; suggestedLevel: number; suggestedCrit: string; roles: { roleId: string; title: string; level: number }[]; reason: string }

/** AI (or rules-based) suggestions: library items your roles are missing, with role mappings. */
function Suggestions({ onChange }: { onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [res, setRes] = useState<{ method: string; suggestions: Suggestion[]; candidates: number; fellBack?: string; aiMode?: string; aiControl?: string } | null>(null);
  const [pick, setPick] = useState<Record<string, Set<string>>>({}); // itemId → chosen roleIds
  const [msg, setMsg] = useState<{ ok?: string; err?: string } | null>(null);
  const t = useT();

  async function run() {
    setBusy(true); setMsg(null); setRes(null); setProgress(5);
    try {
      const r = await fetch("/api/library/suggest", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      for (let i = 0; i < 150; i++) {
        await new Promise((x) => setTimeout(x, 1500));
        const j = await fetch(`/api/jobs/${d.jobId}`).then((x) => x.json());
        setProgress(j.progress || 0);
        if (j.status === "done") { setRes(j.result); setPick({}); break; }
        if (j.status === "error") throw new Error(j.error || t("Suggestion failed"));
      }
    } catch (e) { setMsg({ err: e instanceof Error ? e.message : t("Failed") }); }
    setBusy(false);
  }

  const chosen = Object.entries(pick);
  const toggleItem = (s: Suggestion) => setPick((p) => { const n = { ...p }; if (n[s.itemId]) delete n[s.itemId]; else n[s.itemId] = new Set(s.roles.map((r) => r.roleId)); return n; });
  const toggleRole = (s: Suggestion, roleId: string) => setPick((p) => { const cur = new Set(p[s.itemId] || []); if (cur.has(roleId)) cur.delete(roleId); else cur.add(roleId); return { ...p, [s.itemId]: cur }; });

  async function add() {
    if (!res) return;
    setBusy(true); setMsg(null);
    try {
      const items = chosen.map(([id, roles]) => {
        const s = res.suggestions.find((x) => x.itemId === id)!;
        return { id, roles: s.roles.filter((r) => roles.has(r.roleId)).map((r) => ({ roleId: r.roleId, level: r.level })) };
      });
      const r = await fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "addSuggested", items }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      const addedLine = d.added === 1
        ? (d.mapped === 1 ? t("1 item added with 1 role mapping") : t("1 item added with {mapped} role mappings", { mapped: d.mapped }))
        : (d.mapped === 1 ? t("{added} items added with 1 role mapping", { added: d.added }) : t("{added} items added with {mapped} role mappings", { added: d.added, mapped: d.mapped }));
      setMsg({ ok: `${addedLine}${d.skipped?.length ? ` · ${t("{n} skipped", { n: d.skipped.length })}` : ""}.` });
      setRes({ ...res, suggestions: res.suggestions.filter((x) => !pick[x.itemId]) }); setPick({});
      onChange();
    } catch (e) { setMsg({ err: e instanceof Error ? e.message : t("Failed") }); }
    setBusy(false);
  }

  // One sentence with the bold setting name spliced in, so word order can change per language.
  const aiNote = t("With AI on (AI & Deployment → {setting}) the model reads your role titles and current items — no personal data; otherwise industry-pack items are matched to roles by role type.").split("{setting}");
  return (
    <div>
      <div className="anchornote" style={{ marginBottom: 12 }}><div>
        {t("Finds library items your roles are missing and proposes which roles need them, at what level.")} {aiNote[0]}<b>{t("Library suggestions")}</b>{aiNote[1]} {t("Nothing is added until you choose.")}
      </div></div>
      <button className="btn ghost" disabled={busy} onClick={run}>{busy && !res ? t("Finding suggestions…") : res ? t("Run again") : t("Suggest library items")}</button>
      {busy && !res && <div className="complete" style={{ margin: "10px 0" }}><div className="compbar"><i style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div>}
      {res && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>
            {res.method === "ai" ? t("AI suggestions ({mode} · {control}) — review each before adding.", { mode: res.aiMode ? t(res.aiMode) : res.aiMode, control: res.aiControl ? t(res.aiControl) : res.aiControl }) : t("Rules-based suggestions (AI not used for this step).")} {t("{shown} of {total} library items not yet in your framework.", { shown: res.suggestions.length, total: res.candidates })}
            {res.fellBack && <span style={{ color: "var(--g-hi)" }}> {t("The AI call failed ({reason}); showing rules-based suggestions.", { reason: res.fellBack })}</span>}
          </div>
          {res.suggestions.length === 0 && <div className="emptybox">{t("No gaps found — your framework already covers the library items that apply to you.")}</div>}
          <div style={{ display: "grid", gap: 6 }}>
            {res.suggestions.map((s) => {
              const on = !!pick[s.itemId];
              return (
                <div key={s.itemId} style={{ border: "1px solid var(--line)", borderRadius: 9, padding: "8px 10px", background: on ? "var(--pine-050)" : "#fff" }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <input type="checkbox" checked={on} onChange={() => toggleItem(s)} />
                    <b style={{ fontSize: 13 }}>{s.name}</b><span style={{ fontSize: 11.5, color: "var(--muted)" }}>{s.kind === "skill" ? t("skill") : t("competency")}</span>
                    <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--muted)" }}>{s.suggestedCrit}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "#33403a", margin: "4px 0 0 26px" }}>{s.reason}</div>
                  {s.roles.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "6px 0 0 26px" }}>
                      {s.roles.map((r) => (
                        <label key={r.roleId} className="chip" style={{ fontSize: 11, cursor: on ? "pointer" : "default", opacity: on && !pick[s.itemId]?.has(r.roleId) ? 0.5 : 1 }}>
                          {on && <input type="checkbox" style={{ margin: "0 4px 0 0", verticalAlign: -2 }} checked={!!pick[s.itemId]?.has(r.roleId)} onChange={() => toggleRole(s, r.roleId)} />}
                          {r.title} · L{r.level}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {chosen.length > 0 && <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={add}>{busy ? t("Adding…") : t("Add {n} with role mappings", { n: chosen.length })}</button>}
        </div>
      )}
      {msg && <div className={msg.err ? "login-error" : "complete"} style={{ marginTop: 12 }}>{msg.err || <span style={{ color: "var(--g-ok)", fontWeight: 600 }}>✓ {msg.ok}</span>}</div>}
    </div>
  );
}
