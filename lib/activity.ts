// Activity Log helper — writes the immutable audit feed (BRD §11.6, §8.2 Activity Log).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import type { SessionUser } from "@/lib/auth/session";
import { ACTIVITY_AREAS, type ActivityArea } from "@/lib/rules";

export interface LogInput {
  actor?: SessionUser | null;
  category: ActivityArea; // fixed area list (BRD §10.3)
  action: string; // human-readable
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string; // required on unlocks (decision 7), calibrations, dispositions
}

export async function logActivity(input: LogInput) {
  if (!(ACTIVITY_AREAS as readonly string[]).includes(input.category)) console.warn(`[activity] unknown area "${input.category}"`);
  try {
    await prisma.activityLog.create({
      data: {
        actorId: input.actor?.id ?? null,
        actorName: input.actor?.name ?? "System",
        actorRole: input.actor?.role ?? null,
        reason: input.reason ?? null,
        category: input.category,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        beforeJson: input.before !== undefined ? JSON.stringify(input.before) : null,
        afterJson: input.after !== undefined ? JSON.stringify(input.after) : null,
      },
    });
  } catch (err) {
    // Audit logging must never break the primary action.
    console.error("[activity] failed to write log", err);
  }
}
