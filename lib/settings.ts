// Org-level configurable rules (BRD v2.1) — server side. Stored as Organisation.settingsJson and read
// over DEFAULT_SETTINGS (lib/rules.ts). Changes are audited; the gap-anchor change is a must-log event.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { logActivity } from "@/lib/activity";
import type { SessionUser } from "@/lib/auth/session";
import { parseSettings, cycleFlow, ANCHOR_LABEL, type OrgSettings } from "@/lib/rules";
import { tx } from "@/lib/i18n/config";

export async function getOrgSettings(organisationId: string): Promise<OrgSettings> {
  const org = await prisma.organisation.findUnique({ where: { id: organisationId }, select: { settingsJson: true } });
  return parseSettings(org?.settingsJson);
}

/** Merge a partial update into the stored settings and audit each changed key (from → to). */
export async function updateOrgSettings(organisationId: string, patch: Partial<OrgSettings>, actor: SessionUser | null): Promise<OrgSettings> {
  const before = await getOrgSettings(organisationId);
  const next = parseSettings(JSON.stringify({ ...before, ...patch }));
  await prisma.organisation.update({ where: { id: organisationId }, data: { settingsJson: JSON.stringify(next) } });
  for (const key of Object.keys(patch) as (keyof OrgSettings)[]) {
    const a = JSON.stringify(before[key]), b = JSON.stringify(next[key]);
    if (a === b) continue;
    const isAnchor = key === "gapAnchor";
    await logActivity({
      actor,
      category: isAnchor ? "Consolidation" : "Setup",
      action: isAnchor
        ? `Changed the gap anchor: ${ANCHOR_LABEL[before.gapAnchor]} → ${ANCHOR_LABEL[next.gapAnchor]} (applies to every gap figure)`
        : `Changed setting "${key}"`,
      entityType: "Organisation", entityId: organisationId,
      before: before[key], after: next[key],
    });
  }
  return next;
}

/** Focus groups left out of this cycle (Organisation Setup → Cycle design): their write APIs refuse. */
export async function focusGroupsOff(organisationId: string): Promise<boolean> {
  return !cycleFlow(await getOrgSettings(organisationId)).focusGroups;
}
export const FOCUS_GROUPS_OFF_MSG = tx("Focus groups are not part of this cycle. An organisation owner can include them in Organisation Setup → Cycle design.");
