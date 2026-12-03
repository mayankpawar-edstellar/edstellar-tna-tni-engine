"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { INDUSTRIES } from "@/lib/setup-templates";
import { LEVEL_NAME } from "@/lib/constants";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";
import { LIBRARY_CATEGORIES, LIBRARY_ROLE_TYPES, type LibraryItemView, type LibraryKind, type SubmissionPayload } from "@/lib/library/types";

// Edstellar portal → Library. Staff curate the competency & skills library that every
// organisation can draw on: review AI-drafted seed items, edit, publish / retire in bulk, import
// packs (.json seed format or the framework workbook layout), and review items organisations offer.
interface Submission {
  id: string; tenantId: string; orgName: string; orgIndustry: string | null; kind: string; name: string; payload: SubmissionPayload | null; note: string | null;
  submittedByName: string; submittedByEmail: string | null; status: string; libraryItemId: string | null; decidedByName: string | null; decidedAt: string | null; decisionNote: string | null; createdAt: string;
}

const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 12.5, padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff" };
const full: React.CSSProperties = { ...inp, width: "100%" };
const lab: React.CSSProperties = { fontSize: 11, color: "var(--muted)", fontWeight: 600, margin: "10px 0 3px" };
const STATUS_LABEL: Record<string, string> = { draft: tx("Draft"), published: tx("Published"), retired: tx("Retired") };
const day = (iso: string | null, tag: string) => (iso ? new Date(iso).toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" }) : "—");

async function api(body: unknown) {
  const r = await fetch("/api/platform/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Failed (HTTP ${r.status})`);
  return d;
}

export function LibraryAdmin({ staff }: { staff: { name: string; email: string } }) {
  const router = useRouter();
  const t = useT();
  const [items, setItems] = useState<LibraryItemView[] | null>(null);
  const [subs, setSubs] = useState<Submission[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<"items" | "subs">("items");
  const [kind, setKind] = useState<"" | LibraryKind>("");
  const [status, setStatus] = useState("draft");
  const [scope, setScope] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<LibraryItemView | "new" | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const r = await fetch("/api/platform/library");
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setItems(d.items); setSubs(d.submissions);
    } catch (e) { setErr(e instanceof Error ? e.message : t("Could not load the library")); }
  }
  useEffect(() => { load(); }, []);

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (items || []).filter((i) =>
      (!kind || i.kind === kind) && (!status || i.status === status) &&
      (!scope || (scope === "general" ? i.scope === "general" : i.industries.includes(scope))) &&
      (!k || [i.name, i.definition, i.domain, i.category, i.source].some((v) => v?.toLowerCase().includes(k))));
  }, [items, kind, status, scope, q]);
  const counts = useMemo(() => {
    const c = { draft: 0, published: 0, retired: 0 } as Record<string, number>;
    (items || []).forEach((i) => { c[i.status] = (c[i.status] || 0) + 1; });
    return c;
  }, [items]);
  const pending = subs.filter((s) => s.status === "pending").length;

  async function bulk(to: "draft" | "published" | "retired") {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const d = await api({ action: "setStatus", ids: [...sel], status: to });
      const one = d.updated === 1;
      const head = to === "published"
        ? (one ? t("1 item published — organisations can use them now.") : t("{n} items published — organisations can use them now.", { n: d.updated }))
        : to === "retired"
          ? (one ? t("1 item retired.") : t("{n} items retired.", { n: d.updated }))
          : (one ? t("1 item moved to draft.") : t("{n} items moved to draft.", { n: d.updated }));
      const names = d.incomplete?.length ? d.incomplete.join(", ") : "";
      const tail = names
        ? " " + (to === "published"
          ? t("Not published (incomplete — needs a definition, three statements or a domain): {names}.", { names })
          : t("Not published (incomplete — needs a definition): {names}.", { names }))
        : "";
      setMsg(head + tail);
      setSel(new Set()); await load();
    } catch (e) { setErr(e instanceof Error ? e.message : t("Failed")); }
    setBusy(false);
  }

  async function importFile(file: File, industry: string) {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const fd = new FormData(); fd.append("file", file); if (industry) fd.append("industry", industry);
      const r = await fetch("/api/platform/library", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setMsg(d.added === 1
        ? (d.skipped ? t("Imported 1 new draft item · {skipped} already in the library (skipped). Review and publish them.", { skipped: d.skipped }) : t("Imported 1 new draft item. Review and publish them."))
        : (d.skipped ? t("Imported {n} new draft items · {skipped} already in the library (skipped). Review and publish them.", { n: d.added, skipped: d.skipped }) : t("Imported {n} new draft items. Review and publish them.", { n: d.added })));
      setStatus("draft"); await load();
    } catch (e) { setErr(e instanceof Error ? e.message : t("Import failed")); }
    setBusy(false);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login"); router.refresh();
  }

  return (
    <div className="edst-wrap">
      <div className="edst-top">
        <div className="mark serif">E</div>
        <div><div className="serif" style={{ fontSize: 17, fontWeight: 600 }}>{t("Edstellar portal")}</div><div style={{ fontSize: 11.5, opacity: 0.75 }}>{t("TNA / TNI Engine · library")}</div></div>
        <nav style={{ display: "flex", gap: 14, marginLeft: 24, fontSize: 13 }}>
          <Link href="/edstellar" style={{ color: "inherit", opacity: 0.8 }}>{t("Organisations")}</Link>
          <span style={{ fontWeight: 700, borderBottom: "2px solid currentColor" }}>{t("Library")}</span>
        </nav>
        <div className="sp" />
        <span style={{ fontSize: 12.5, opacity: 0.85 }}>{staff.name} · {staff.email}</span>
        <button className="btn ghost" style={{ padding: "6px 12px", background: "transparent", borderColor: "rgba(255,255,255,.4)" }} onClick={logout}>{t("Sign out")}</button>
      </div>
      <div className="edst-main">
        <div className="ph" style={{ marginBottom: 14 }}><div>
          <h1 className="serif">{t("Competency & skills library")}</h1>
          <p>{t("{published} published · {draft} draft · {retired} retired.", { published: counts.published || 0, draft: counts.draft || 0, retired: counts.retired || 0 })} {t("Only published items are visible to organisations. Edits to a published item's content raise its version, and organisations that copied it see an update.")}</p>
        </div></div>

        <div className="tabs">
          <button className={tab === "items" ? "on" : ""} onClick={() => setTab("items")}>{t("Items ({n})", { n: items?.length ?? 0 })}</button>
          <button className={tab === "subs" ? "on" : ""} onClick={() => setTab("subs")}>{t("Offered by organisations")}{pending ? ` · ${t("{n} to review", { n: pending })}` : ""}</button>
        </div>
        {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
        {msg && <div className="complete" style={{ marginBottom: 12 }}><span style={{ color: "var(--g-ok)", fontWeight: 600 }}>✓ {msg}</span></div>}

        {tab === "items" && (
          <div className="card" style={{ padding: 0 }}>
            <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select style={inp} value={status} onChange={(e) => { setStatus(e.target.value); setSel(new Set()); }}>
                <option value="">{t("Any status")}</option><option value="draft">{t("Draft ({n})", { n: counts.draft || 0 })}</option><option value="published">{t("Published ({n})", { n: counts.published || 0 })}</option><option value="retired">{t("Retired ({n})", { n: counts.retired || 0 })}</option>
              </select>
              <select style={inp} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="">{t("Competencies & skills")}</option><option value="competency">{t("Competencies")}</option><option value="skill">{t("Skills")}</option></select>
              <select style={inp} value={scope} onChange={(e) => setScope(e.target.value)}><option value="">{t("General & all industries")}</option><option value="general">{t("General only")}</option>{INDUSTRIES.map((x) => <option key={x}>{x}</option>)}</select>
              <input style={{ ...inp, flex: 1, minWidth: 180 }} placeholder={t("Search name, definition, domain, source…")} value={q} onChange={(e) => setQ(e.target.value)} />
              <button className="btn" style={{ padding: "6px 12px" }} onClick={() => setEdit("new")}>{t("+ New item")}</button>
              <ImportBox busy={busy} onImport={importFile} />
            </div>
            {sel.size > 0 && (
              <div style={{ padding: "8px 14px", borderBottom: "1px solid var(--line)", display: "flex", gap: 8, alignItems: "center", background: "var(--paper)", fontSize: 12.5 }}>
                <b>{t("{n} selected", { n: sel.size })}</b>
                <button className="btn" style={{ padding: "5px 12px" }} disabled={busy} onClick={() => bulk("published")}>{t("Publish")}</button>
                <button className="btn ghost" style={{ padding: "5px 12px" }} disabled={busy} onClick={() => bulk("draft")}>{t("Move to draft")}</button>
                <button className="btn ghost" style={{ padding: "5px 12px", color: "var(--g-hi)" }} disabled={busy} onClick={() => bulk("retired")}>{t("Retire")}</button>
                <button className="expandbtn" onClick={() => setSel(new Set())}>{t("Clear")}</button>
              </div>
            )}
            <div className="edst-scroll">
              <table className="edst-table">
                <thead><tr>
                  <th style={{ width: 28 }}><input type="checkbox" checked={list.length > 0 && list.every((i) => sel.has(i.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((i) => i.id)) : new Set())} /></th>
                  <th>{t("Item")}</th><th>{t("Applies to")}</th><th>{t("Suggested")}</th><th>{t("Status")}</th><th>{t("Source")}</th>
                </tr></thead>
                <tbody>
                  {!items && <tr><td colSpan={6} style={{ padding: 24, color: "var(--muted)" }}>{t("Loading…")}</td></tr>}
                  {items && list.length === 0 && <tr><td colSpan={6} style={{ padding: 24, color: "var(--muted)", textAlign: "center" }}>{t("Nothing matches these filters.")}</td></tr>}
                  {list.map((i) => (
                    <tr key={i.id}>
                      <td><input type="checkbox" checked={sel.has(i.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })} /></td>
                      <td style={{ cursor: "pointer" }} onClick={() => setEdit(i)}>
                        <div style={{ fontWeight: 600 }}>{i.name}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{i.kind === "competency" ? `${t("Competency")} · ${i.category || "—"}` : `${t("Skill")} · ${i.domain || "—"}`}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)", maxWidth: 460, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{i.definition || <span style={{ color: "var(--g-hi)" }}>{t("No definition")}</span>}</div>
                      </td>
                      <td style={{ fontSize: 12 }}>{i.scope === "general" ? t("General") : i.industries.join(", ")}</td>
                      <td style={{ fontSize: 12, whiteSpace: "nowrap" }}>L{i.suggestedLevel} · {i.suggestedCrit}</td>
                      <td><span className={`chip ${i.status === "published" ? "" : "brass"}`}>{t(STATUS_LABEL[i.status])}</span><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>v{i.version}</div></td>
                      <td style={{ fontSize: 11.5, color: "var(--muted)" }}>{i.source || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "subs" && <Submissions subs={subs} onDone={load} />}
      </div>
      {edit && <ItemEditor item={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={(m) => { setMsg(m); setEdit(null); load(); }} />}
    </div>
  );
}

function ImportBox({ busy, onImport }: { busy: boolean; onImport: (f: File, industry: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [industry, setIndustry] = useState("");
  const [file, setFile] = useState<File | null>(null);
  if (!open) return <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setOpen(true)}>{t("Import…")}</button>;
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", width: "100%", padding: "8px 10px", border: "1px dashed var(--line)", borderRadius: 8, fontSize: 12 }}>
      <input type="file" accept=".json,.xlsx,.xls,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <select style={inp} value={industry} onChange={(e) => setIndustry(e.target.value)}><option value="">{t("General (unless the file says)")}</option>{INDUSTRIES.map((x) => <option key={x}>{x}</option>)}</select>
      <button className="btn" style={{ padding: "5px 12px" }} disabled={!file || busy} onClick={() => file && onImport(file, industry)}>{busy ? t("Importing…") : t("Import as drafts")}</button>
      <button className="expandbtn" onClick={() => setOpen(false)}>{t("Cancel")}</button>
      <span style={{ color: "var(--muted)", flexBasis: "100%" }}>{t("JSON in the seed format (competencies[] / skills[]), or a workbook with a Skills Taxonomy sheet (Domain, Skill) and/or a Competency Dictionary sheet (Competency, Definition, statement columns). Names already in the library are skipped.")}</span>
    </div>
  );
}

function ItemEditor({ item, onClose, onSaved }: { item: LibraryItemView | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const t = useT();
  const tag = useIntlTag();
  const [kind, setKind] = useState<LibraryKind>(item?.kind ?? "competency");
  const [name, setName] = useState(item?.name ?? "");
  const [definition, setDefinition] = useState(item?.definition ?? "");
  const [category, setCategory] = useState(item?.category ?? "Core");
  const [domain, setDomain] = useState(item?.domain ?? "");
  const [industries, setIndustries] = useState<string[]>(item?.industries ?? []);
  const [roleTypes, setRoleTypes] = useState<string[]>(item?.roleTypes ?? []);
  const [level, setLevel] = useState(item?.suggestedLevel ?? 3);
  const [crit, setCrit] = useState(item?.suggestedCrit ?? "C2");
  const [statements, setStatements] = useState<string[]>([0, 1, 2].map((i) => item?.statements[i] ?? ""));
  const [source, setSource] = useState(item?.source ?? "Edstellar original");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  async function save(publish?: boolean) {
    setBusy(true); setErr(null);
    try {
      const d = await api({ action: "save", id: item?.id, kind, name, definition, category: kind === "competency" ? category : null, domain: kind === "skill" ? domain : null, industries, roleTypes, suggestedLevel: level, suggestedCrit: crit, statements: kind === "competency" ? statements : [], source });
      let note = item
        ? t("Saved \"{name}\".", { name }) + (d.versionBumped ? " " + t("Content changed on a published item — now v{version}; organisations that copied it will see an update.", { version: item.version + 1 }) : "")
        : t("Created \"{name}\" as a draft.", { name });
      if (publish) {
        const p = await api({ action: "setStatus", ids: [d.id], status: "published" });
        note = p.updated ? `${note} ${t("Published.")}` : `${note} ${kind === "competency" ? t("Not published — it needs a definition and three statements.") : t("Not published — it needs a definition and a domain.")}`;
      }
      onSaved(note);
    } catch (e) { setErr(e instanceof Error ? e.message : t("Failed")); }
    setBusy(false);
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill" style={{ width: 620 }}>
        <div className="dh">
          <div>
            <div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{t("LIBRARY")} · {item ? t("{status} · v{version} · UPDATED {date}", { status: t(STATUS_LABEL[item.status]).toUpperCase(), version: item.version, date: day(item.updatedAt, tag).toUpperCase() }) : t("NEW ITEM")}</div>
            <h3>{item ? item.name : t("New library item")}</h3>
          </div>
          <button className="xbtn" onClick={onClose}>×</button>
        </div>
        <div className="db">
          {!item && (
            <div style={{ display: "flex", gap: 8 }}>
              {(["competency", "skill"] as const).map((k) => <button key={k} className={kind === k ? "btn" : "btn ghost"} style={{ padding: "5px 12px" }} onClick={() => setKind(k)}>{k === "competency" ? t("Competency") : t("Skill")}</button>)}
            </div>
          )}
          <div style={lab}>{t("Name")}</div>
          <input style={full} value={name} onChange={(e) => setName(e.target.value)} />
          <div style={lab}>{t("Definition")}</div>
          <textarea style={{ ...full, minHeight: 70, resize: "vertical" }} value={definition} onChange={(e) => setDefinition(e.target.value)} />
          {kind === "competency" ? (
            <>
              <div style={lab}>{t("Category")}</div>
              <select style={full} value={category} onChange={(e) => setCategory(e.target.value)}>{LIBRARY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
              <div style={lab}>{t("Behavioural statements (exactly three; each rated Rarely … Always in the survey)")}</div>
              <div style={{ display: "grid", gap: 6 }}>
                {[0, 1, 2].map((i) => <input key={i} style={full} placeholder={t("Statement {n} — one observable behaviour", { n: i + 1 })} value={statements[i]} onChange={(e) => { const v = [...statements]; v[i] = e.target.value; setStatements(v); }} />)}
              </div>
            </>
          ) : (
            <>
              <div style={lab}>{t("Domain (the organisation's skill is filed under this domain)")}</div>
              <input style={full} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder={t("e.g. Health, Safety & Environment")} />
            </>
          )}
          <div style={{ display: "flex", gap: 12 }}>
            <div style={{ flex: 1 }}><div style={lab}>{t("Suggested required level")}</div><select style={full} value={level} onChange={(e) => setLevel(Number(e.target.value))}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>L{l} · {t(LEVEL_NAME[l])}</option>)}</select></div>
            <div style={{ flex: 1 }}><div style={lab}>{t("Suggested criticality")}</div><select style={full} value={crit} onChange={(e) => setCrit(e.target.value)}>{["C1", "C2", "C3", "C4"].map((c) => <option key={c}>{c}</option>)}</select></div>
          </div>
          <div style={lab}>{t("Typical role types")}</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 12.5 }}>
            {LIBRARY_ROLE_TYPES.map((r) => <label key={r} style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={roleTypes.includes(r)} onChange={() => setRoleTypes(toggle(roleTypes, r))} />{r}</label>)}
          </div>
          <div style={lab}>{t("Industries (none = general, applies to every organisation)")}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "3px 12px", fontSize: 12.5 }}>
            {INDUSTRIES.map((r) => <label key={r} style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={industries.includes(r)} onChange={() => setIndustries(toggle(industries, r))} />{r}</label>)}
          </div>
          <div style={lab}>{t("Source")}</div>
          <input style={full} value={source} onChange={(e) => setSource(e.target.value)} placeholder={t("Edstellar original · O*NET (CC BY 4.0) · …")} />
          {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
        </div>
        <div style={{ borderTop: "1px solid var(--line)", padding: "10px 24px", display: "flex", gap: 8 }}>
          <button className="btn ghost" disabled={busy || !name.trim()} onClick={() => save()}>{item ? t("Save") : t("Save as draft")}</button>
          {item?.status !== "published" && <button className="btn" disabled={busy || !name.trim()} onClick={() => save(true)}>{t("Save & publish")}</button>}
        </div>
      </div>
    </>
  );
}

function Submissions({ subs, onDone }: { subs: Submission[]; onDone: () => void }) {
  const t = useT();
  const tag = useIntlTag();
  const [note, setNote] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  async function decide(id: string, decision: "accept" | "reject") {
    setErr(null);
    try { await api({ action: "decide", id, decision, note: note[id] || undefined }); onDone(); } catch (e) { setErr(e instanceof Error ? e.message : t("Failed")); }
  }
  return (
    <div className="card" style={{ padding: 0 }}>
      <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)", fontSize: 12.5, color: "var(--muted)" }}>
        {(() => {
          // Whole sentence translated; {draft} marks where the bold word goes.
          const [pre, post] = t("Organisations can offer their own competencies and skills. Accepting creates a {draft} library item (credited “Contributed by an Edstellar client”, never by name) for you to edit and publish; a name already in the library is linked instead.").split("{draft}");
          return <>{pre}<b>{t("draft")}</b>{post}</>;
        })()}
      </div>
      {err && <div className="login-error" style={{ margin: 12 }}>{err}</div>}
      <div className="edst-scroll">
        <table className="edst-table">
          <thead><tr><th>{t("Item")}</th><th>{t("From")}</th><th>{t("Offered")}</th><th>{t("Status")}</th><th></th></tr></thead>
          <tbody>
            {subs.length === 0 && <tr><td colSpan={5} style={{ padding: 24, color: "var(--muted)", textAlign: "center" }}>{t("No organisation has offered an item yet.")}</td></tr>}
            {subs.map((s) => (
              <tr key={s.id}>
                <td>
                  <button onClick={() => setOpen(open === s.id ? null : s.id)} style={{ all: "unset", cursor: "pointer", fontWeight: 600 }}>{s.name}</button>
                  <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{s.kind === "competency" ? t("competency") : s.kind === "skill" ? t("skill") : s.kind}{s.payload?.domain ? ` · ${s.payload.domain}` : ""}{s.payload?.category ? ` · ${s.payload.category}` : ""} · L{s.payload?.suggestedLevel} · {s.payload?.suggestedCrit}</div>
                  {open === s.id && s.payload && (
                    <div style={{ fontSize: 12, marginTop: 6, maxWidth: 520 }}>
                      {s.payload.definition && <div>{s.payload.definition}</div>}
                      {s.payload.statements.length > 0 && <ol style={{ margin: "4px 0 0", paddingLeft: 18 }}>{s.payload.statements.map((x, i) => <li key={i}>{x}</li>)}</ol>}
                      {s.note && <div style={{ marginTop: 4, color: "var(--muted)" }}>{t("Note:")} {s.note}</div>}
                    </div>
                  )}
                </td>
                <td style={{ fontSize: 12 }}>{s.orgName}<div style={{ color: "var(--muted)", fontSize: 11.5 }}>{s.orgIndustry || ""}{s.submittedByName ? ` · ${s.submittedByName}` : ""}</div></td>
                <td style={{ fontSize: 12, whiteSpace: "nowrap" }}>{day(s.createdAt, tag)}</td>
                <td><span className={`chip ${s.status === "accepted" ? "" : "brass"}`}>{s.status === "pending" ? t("To review") : s.status === "accepted" ? t("Accepted") : t("Rejected")}</span>{s.decisionNote && <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>{s.decisionNote}</div>}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {s.status === "pending" && (
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input style={{ ...inp, width: 160 }} placeholder={t("Note (optional)")} value={note[s.id] || ""} onChange={(e) => setNote({ ...note, [s.id]: e.target.value })} />
                      <button className="btn" style={{ padding: "5px 10px" }} onClick={() => decide(s.id, "accept")}>{t("Accept")}</button>
                      <button className="btn ghost" style={{ padding: "5px 10px" }} onClick={() => decide(s.id, "reject")}>{t("Reject")}</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
