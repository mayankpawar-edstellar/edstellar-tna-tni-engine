import { requireUser } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { can } from "@/lib/auth/rbac";
import { calibrationOversight } from "@/lib/analysis/calibration";
import { PageHeader } from "@/components/PageHeader";
import { getT } from "@/lib/i18n/server";

// HR / Programme Admin oversight of calibration ("watch the watcher", BRD §6.4b). Read-only:
// override volume and direction are visible so calibration stays fair, not a back door.
export async function OversightView() {
  const user = await requireUser();
  const t = await getT();
  if (!can(user.role, "calibration.oversight", "V")) {
    return <><PageHeader title={t("Rating calibration — oversight")} subtitle={t("HR oversight.")} /><div className="emptybox">{t("Not available for your role.")}</div></>;
  }
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title={t("Rating calibration — oversight")} subtitle={t("HR oversight.")} /><div className="emptybox">{t("No cycle.")}</div></>;
  const o = await calibrationOversight(org.id);

  const kpi = (l: string, v: string | number, s: string) => (
    <div className="kpi"><div className="lab">{l}</div><div className="val">{v}<small> {s}</small></div></div>
  );

  return (
    <>
      <div className="ph">
        <div>
          <h1>{t("Rating calibration — oversight")}</h1>
          <p>{t("HR-level view of every calibration department heads have made this cycle. New authority needs its own oversight: this makes override volume and direction visible so calibration stays fair, not a back door.")}</p>
        </div>
      </div>

      <div className="anchornote">
        <div><b>{t("Every adjustment is attributed and reversible.")}</b> {t("Managers' original ratings are always preserved; the perception gap is computed on the original; nothing here is hidden from HR. A department head who systematically deflates ratings will show up in the direction and per-head figures below.")}</div>
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {kpi(t("Calibrations"), o.counts.calibrations, t("this cycle"))}
        {kpi(t("Net direction"), `${o.direction.net > 0 ? "+" : ""}${o.direction.net}`, t("Σ(calibrated − original) · {up} raised / {down} lowered", { up: o.direction.up, down: o.direction.down }))}
        {kpi(t("Sent back"), o.counts.sentBack, t("to managers"))}
        {kpi(t("Dept heads active"), o.counts.headsActive, t("making changes"))}
      </div>

      {o.byHead.length > 0 && (
        <div className="card pad0" style={{ marginBottom: 16 }}>
          <div style={{ padding: "14px 20px 4px" }}><h3>{t("By department head")}</h3></div>
          <table><thead><tr><th>{t("Department head")}</th><th>{t("Calibrations")}</th><th>{t("Sent back")}</th><th>{t("Total actions")}</th></tr></thead>
            <tbody>{o.byHead.map((h) => <tr key={h.name}><td style={{ fontWeight: 600 }}>{h.name}</td><td>{h.calibrations}</td><td>{h.sentBack}</td><td>{h.count}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      <div className="card pad0">
        <div style={{ padding: "16px 20px 4px" }}><h3>{t("Calibration activity")}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 10px" }}>{t("Every recorded action, newest first.")}</p></div>
        {o.activity.length > 0 ? (
          <table>
            <thead><tr><th>{t("Action")}</th><th>{t("Employee")}</th><th>{t("Item")}</th><th>{t("Change")}</th><th>{t("By")}</th><th>{t("When")}</th><th>{t("Reason / note")}</th></tr></thead>
            <tbody>
              {o.activity.map((a, i) => (
                <tr key={`${a.at}-${i}`}>
                  <td>{a.type === "Calibrated"
                    ? <span className="crit" style={{ background: "var(--brass-050)", color: "var(--brass-700)", borderColor: "var(--brass-200)" }}>{t("Calibrated")}</span>
                    : <span className="crit" style={{ background: "#eef1ee", color: "var(--muted)", borderColor: "#dde3de" }}>{t(a.type)}</span>}</td>
                  <td style={{ fontWeight: 600 }}>{a.employeeName}</td>
                  <td>{a.itemName}</td>
                  <td>{a.change ?? "—"}</td>
                  <td>{a.byName}</td>
                  <td style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>{a.when}</td>
                  <td style={{ color: "var(--muted)", fontSize: 12 }}>{a.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div style={{ textAlign: "center", color: "var(--muted)", padding: 26 }}>{t("No calibrations yet this cycle. When a department head calibrates or sends back a rating, it appears here.")}</div>
        )}
      </div>
    </>
  );
}
