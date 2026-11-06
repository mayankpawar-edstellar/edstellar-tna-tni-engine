// Server-side Activity Log filtering (BRD v2.1 §10.3): area, person and date range, applied in the
// database so counts, pages and the CSV export all cover every matching row (no truncation).
import "server-only";
import type { Prisma } from "@prisma/client";
import { ACTIVITY_AREAS } from "@/lib/rules";

export interface ActivityFilters { area?: string; person?: string; from?: string; to?: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function readFilters(sp: URLSearchParams): ActivityFilters {
  const g = (k: string) => { const v = sp.get(k)?.trim(); return v && v !== "All" ? v : undefined; };
  return { area: g("area"), person: g("person"), from: g("from"), to: g("to") };
}

export function activityWhere(f: ActivityFilters): Prisma.ActivityLogWhereInput {
  const where: Prisma.ActivityLogWhereInput = {};
  if (f.area && (ACTIVITY_AREAS as readonly string[]).includes(f.area)) where.category = f.area;
  else if (f.area) where.category = "__none__"; // unknown area → no rows rather than everything
  if (f.person) where.actorName = f.person;
  const createdAt: Prisma.DateTimeFilter = {};
  if (f.from && DAY.test(f.from)) createdAt.gte = new Date(`${f.from}T00:00:00`);
  if (f.to && DAY.test(f.to)) { const d = new Date(`${f.to}T00:00:00`); d.setDate(d.getDate() + 1); createdAt.lt = d; } // inclusive end day
  if (createdAt.gte || createdAt.lt) where.createdAt = createdAt;
  return where;
}
