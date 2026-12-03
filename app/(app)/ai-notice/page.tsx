import { requireUser } from "@/lib/auth/session";
import { getAiGovernance } from "@/lib/ai/governance";
import { AI_MODE_SUMMARY } from "@/lib/ai/steps";
import { AI_NOTICE_SECTIONS, AI_NOTICE_VERSION } from "@/lib/ai/notice";
import { getT } from "@/lib/i18n/server";

// AI transparency notice (governance doc 3) — readable by every signed-in role. The text lives in
// lib/ai/notice.ts so the in-app notice and documents/03 stay the same.
export default async function AiNoticePage() {
  await requireUser();
  const gov = await getAiGovernance();
  const t = await getT();
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="ph"><div><h1>{t("How AI is used in this tool")}</h1><p>{t("A plain-language notice for employees, managers and department heads. Version {version}.", { version: AI_NOTICE_VERSION })}</p></div></div>
      <div className="anchornote" style={{ marginBottom: 16 }}>
        <div><b>{t("Current setting for your organisation:")}</b> {t(gov.mode)} — {t(AI_MODE_SUMMARY[gov.mode])}.</div>
      </div>
      {AI_NOTICE_SECTIONS.map((s) => (
        <div className="card" key={s.title} style={{ marginBottom: 14 }}>
          <div className="cardhead"><h3>{t(s.title)}</h3></div>
          {s.body.map((p, i) => <p key={i} style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 8px" }}>{t(p)}</p>)}
          {s.list && <ul style={{ fontSize: 13.5, lineHeight: 1.6, margin: "4px 0 0", paddingLeft: 20 }}>{s.list.map((x) => <li key={x}>{t(x)}</li>)}</ul>}
        </div>
      ))}
    </div>
  );
}
