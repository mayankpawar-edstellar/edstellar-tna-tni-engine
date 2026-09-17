// Active organisation/cycle context. Single-tenant build: the most recent Organisation is
// "the" cycle. Returns null before Setup has created one (empty-DB first run).
import "server-only";
import { prisma } from "@/lib/db/prisma";

export async function getActiveOrg() {
  return prisma.organisation.findFirst({ orderBy: { createdAt: "desc" } });
}
