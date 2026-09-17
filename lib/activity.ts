// Activity Log helper — writes the immutable audit feed (BRD §11.6, §8.2 Activity Log).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import type { SessionUser } from "@/lib/auth/session";

export interface LogInput {
  actor?: SessionUser | null;
  category: string; // one of ACTIVITY_CATEGORIES
  action: string; // human-readable
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
}

export async function logActivity(input: LogInput) {
  try {
    await prisma.activityLog.create({
      data: {
        actorId: input.actor?.id ?? null,
        actorName: input.actor?.name ?? "System",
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
