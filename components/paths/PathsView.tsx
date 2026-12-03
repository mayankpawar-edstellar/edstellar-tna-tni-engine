import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { computeEmployeeGaps } from "@/lib/analysis/gaps";
import { getOrgSettings } from "@/lib/settings";
import { PageHeader } from "@/components/PageHeader";
import { PathsClient, type PathsData } from "@/components/paths/PathsClient";
import { loadPath, redactForEmployee } from "@/components/paths/pathData";
import { getT } from "@/lib/i18n/server";

/**
 * Learning paths (BRD §6.10, v2.1).
 * - fixedEmployeeId: employee portal (own path). Employees may only propose step changes.
 * - scopeIds: manager / department-head portals. Review (Accept / Modify / Manual / Regenerate) needs
 *   paths.edit "E" — the manager for their team; Department Heads are view-only (decision 8).
 * - restricted: hide the anchored current level and exact gap (§11.4). Defaults to "this is the
 *   viewer's own path and the org has not made the manager rating visible".
 */
export async function PathsView({ fixedEmployeeId, scopeIds, initialEmployeeId, restricted }: { fixedEmployeeId?: string; scopeIds?: string[]; initialEmployeeId?: string; restricted?: boolean }) {
  const user = await requireUser();
  const t = await getT();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title={t("Learning Paths")} subtitle={t("AI-personalised, sequenced paths.")} /><div className="emptybox">{t("No cycle.")}</div></>;

  const settings = await getOrgSettings(org.id);
  const allGaps = await computeEmployeeGaps(org.id);
  let gaps = allGaps.filter((g) => g.gap > 0);
  if (fixedEmployeeId) gaps = gaps.filter((g) => g.employeeId === fixedEmployeeId);
  else if (scopeIds) gaps = gaps.filter((g) => scopeIds.includes(g.employeeId));
  const withGaps = [...new Map(gaps.map((g) => [g.employeeId, { id: g.employeeId, name: g.employeeName, role: g.role, dept: g.department }])).values()].sort((a, b) => a.name.localeCompare(b.name));

  if (withGaps.length === 0) {
    return <><PageHeader title={t("Learning Paths")} subtitle={t("AI-personalised, sequenced learning paths per employee, paced against available training capacity.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No paths yet")}</div><div>{t("Learning paths are sequenced from each person's gaps once the survey has ratings.")}</div></div></>;
  }

  // ?emp= deep link (e.g. from a development plan) preselects that person when they are in scope.
  const selectedId = fixedEmployeeId ?? (withGaps.some((e) => e.id === initialEmployeeId) ? initialEmployeeId! : withGaps[0].id);
  const ownView = !!user.employeeId && fixedEmployeeId === user.employeeId;
  const hide = restricted ?? (ownView && !settings.managerRatingVisible);
  const payload = await loadPath(org.id, selectedId, { gaps: allGaps, settings });

  const gov = await stepControl("Learning-path generation"); // BRD §10.4 per-step control
  const canReview = can(user.role, "paths.edit", "E") && !ownView;
  const data: PathsData = {
    fixed: !!fixedEmployeeId,
    employees: withGaps,
    selectedId,
    aiConfigured: modeConfigured(gov.mode),
    aiMode: gov.mode,
    aiControl: gov.control,
    canEdit: canReview,
    canGenerate: canReview,
    canPropose: ownView && !canReview,
    restricted: hide,
    topGaps: settings.pathTopGaps,
    path: hide ? redactForEmployee(payload) : payload,
  };
  return <PathsClient data={data} />;
}
