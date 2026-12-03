"use client";
import { useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { LocalDate } from "@/components/common/LocalDate";
import { useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

export interface UpgradeProps {
  /** Super Admin / Admin: can send the request. Others are told to ask them. */
  canRequest: boolean;
  requestedAt: string | null;
}

// What the full report adds — shown on every locked screen.
const UNLOCKS = [
  tx("Gap Analysis — role × skill heat matrix, triangulated gaps and individual gap profiles"),
  tx("TNA Report — ranked training needs, AI executive narrative and HR Head sign-off"),
  tx("TNI & Programmes — training programmes, audience segments and non-training routes"),
  tx("Development Plans and Learning Paths for every employee"),
  tx("Roadmap and Training Calendar — quarter-by-quarter plan, budget and LMS export"),
  tx("Manager, Department Head and employee views of gaps, plans and paths"),
];

function RequestButton({ canRequest, requestedAt: initial }: UpgradeProps) {
  const t = useT();
  const [requestedAt, setRequestedAt] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (requestedAt) {
    return (
      <div className="ob-ok" style={{ margin: 0 }}>
        <b>{t("Upgrade requested")}</b> · <LocalDate iso={requestedAt} />
        <div style={{ marginTop: 4, fontSize: 12.5 }}>{t("Edstellar will send the invoice and payment details. The full report unlocks as soon as payment is confirmed — everything you have done so far is kept.")}</div>
      </div>
    );
  }
  if (!canRequest) return <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>{t("Ask your organisation's Super Admin or Admin to upgrade to Enterprise.")}</p>;

  async function request() {
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/plan", { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setError(d.error || t("Failed (HTTP {status})", { status: res.status }));
      else setRequestedAt(d.requestedAt);
    } catch { setError(t("Network error")); }
    setBusy(false);
  }
  return (
    <div>
      <button className="btn" style={{ padding: "10px 18px" }} disabled={busy} onClick={request}>{busy ? t("Sending…") : t("Upgrade to Enterprise")}</button>
      {error && <div className="login-error" style={{ marginTop: 10 }}>{error}</div>}
    </div>
  );
}

/** Full-page lock for a screen that is part of the full report. */
export function UpgradeView({ title, desc, ...p }: UpgradeProps & { title: string; desc: string }) {
  const t = useT();
  return (
    <>
      <PageHeader title={title} subtitle={desc} />
      <div className="card" style={{ maxWidth: 680 }}>
        <div className="cardhead"><h3>{t("Upgrade to Enterprise for the full report")}</h3><span className="chip brass">🔒 {t("Free trial")}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 13, margin: "-6px 0 14px" }}>
          {t("Your Free trial covers the cycle up to and including Consolidation: setup, data import, framework, surveys, focus groups and consolidated needs. This screen and everything after it is part of the Enterprise plan.")}
        </p>
        <ul style={{ margin: "0 0 18px", paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
          {UNLOCKS.map((u) => <li key={u}>{t(u)}</li>)}
        </ul>
        <RequestButton {...p} />
      </div>
    </>
  );
}

/** Inline card replacing a locked section of an otherwise open screen (e.g. the dashboard). */
export function UpgradeCard(p: UpgradeProps) {
  const t = useT();
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("Upgrade to Enterprise for the full report")}</h3><span className="chip brass">🔒 {t("Free trial")}</span></div>
      <p style={{ color: "var(--muted)", fontSize: 13, margin: "-6px 0 14px" }}>{t("Gap analysis, the TNA report, programmes, plans, paths, roadmap and calendar unlock on Enterprise.")}</p>
      <RequestButton {...p} />
    </div>
  );
}

/** Thin bar under the top bar on every screen while the organisation is on the Free trial. */
export function TrialBar({ canRequest, requestedAt }: UpgradeProps) {
  const t = useT();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 18px", fontSize: 12.5, background: "var(--brass-050,#fbf4e6)", borderBottom: "1px solid var(--brass-200,#ecd9b0)", color: "var(--brass-700,#7a5a17)" }}>
      <b>{t("Free trial")}</b>
      <span>{requestedAt ? t("Enterprise upgrade requested — the full report unlocks once payment is confirmed.") : t("Full access up to Consolidation. Upgrade to Enterprise for the full report.")}</span>
      {!requestedAt && canRequest && <a href="/tna" style={{ marginLeft: "auto", fontWeight: 700, color: "inherit" }}>{t("Upgrade ›")}</a>}
    </div>
  );
}
