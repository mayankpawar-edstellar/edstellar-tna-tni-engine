import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { loadBudgetConfig, loadRoadmapPlan, RATE_LABELS, type BudgetRates } from "@/lib/analysis/roadmap";
import { getT } from "@/lib/i18n/server";

// Budget & allocation (BRD v2.1 §6.11) — visible to the Programme Admin and HR Head only; edits need
// budget.edit. Rates are per head in thousands of the reporting currency; the pot, its bounds and
// programme overrides are in full currency units. Read-only while the roadmap is approved & locked.
const rate = z.coerce.number().min(0).max(100_000);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rates"), rates: z.object({ formal: rate, coaching: rate, ojt: rate, assessment: rate, vendor: rate }) }),
  z.object({ action: z.literal("pot"), pot: z.coerce.number().min(0), potMin: z.coerce.number().min(0).optional(), potMax: z.coerce.number().min(0).optional() }),
  z.object({ action: z.literal("fund"), programmeId: z.string().min(1), funded: z.boolean() }),
  z.object({ action: z.literal("override"), programmeId: z.string().min(1), costOverride: z.coerce.number().min(0).nullable() }),
]);

const err = (message: string, status = 409) => NextResponse.json({ error: message }, { status });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "budget.edit", "E");
    const org = await getActiveOrg();
    if (!org) return err(t("No cycle."), 400);
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return err(t(parsed.error.issues[0]?.message || "Invalid request."), 400);
    const body = parsed.data;

    const { status, settings } = await loadRoadmapPlan(org.id);
    if (status === "locked") return err(t("The roadmap is approved & locked — the HR Head must unlock it before the budget can change."));
    const cfg = await loadBudgetConfig(org.id, settings);
    const save = (data: { ratesJson?: string; totalPot?: number; potMin?: number; potMax?: number }) =>
      prisma.budget.upsert({
        where: { organisationId: org.id },
        update: { ...data, enabled: true },
        create: { organisationId: org.id, enabled: true, totalPot: cfg.pot, potMin: cfg.potMin, potMax: cfg.potMax, ratesJson: JSON.stringify(cfg.rates), ...data },
      });

    switch (body.action) {
      case "rates": {
        await save({ ratesJson: JSON.stringify(body.rates) });
        const changed = (Object.keys(RATE_LABELS) as (keyof BudgetRates)[]).filter((k) => cfg.rates[k] !== body.rates[k]).map((k) => `${RATE_LABELS[k]} ${cfg.rates[k]} → ${body.rates[k]}`);
        await logActivity({ actor: user, category: "Budget", action: `Changed per-head rates${changed.length ? ` (${changed.join(", ")})` : ""}`, entityType: "Budget", entityId: org.id, before: cfg.rates, after: body.rates });
        return NextResponse.json({ ok: true });
      }
      case "pot": {
        const potMin = body.potMin ?? cfg.potMin, potMax = body.potMax ?? cfg.potMax;
        if (potMax <= potMin) return err(t("The pot's upper bound must be above its lower bound."), 400);
        if (body.pot < potMin || body.pot > potMax) return err(t("The total pot must sit within its configured bounds."), 400);
        await save({ totalPot: body.pot, potMin, potMax });
        await logActivity({ actor: user, category: "Budget", action: "Changed the total budget pot", entityType: "Budget", entityId: org.id, before: { pot: cfg.pot, potMin: cfg.potMin, potMax: cfg.potMax }, after: { pot: body.pot, potMin, potMax } });
        return NextResponse.json({ ok: true });
      }
      case "fund":
      case "override": {
        const prog = await prisma.tniProgramme.findFirst({ where: { id: body.programmeId, organisationId: org.id } });
        if (!prog) return err(t("Programme not found."), 404);
        if (body.action === "fund") {
          await prisma.tniProgramme.update({ where: { id: prog.id }, data: { funded: body.funded } });
          await logActivity({ actor: user, category: "Budget", action: `Fund ${body.funded ? "on" : "off"}: "${prog.name}"`, entityType: "TniProgramme", entityId: prog.id, before: { funded: prog.funded }, after: { funded: body.funded } });
        } else {
          await prisma.tniProgramme.update({ where: { id: prog.id }, data: { costOverride: body.costOverride } });
          await logActivity({ actor: user, category: "Budget", action: body.costOverride == null ? `Cleared the cost override on "${prog.name}"` : `Set a manual cost override on "${prog.name}"`, entityType: "TniProgramme", entityId: prog.id, before: { costOverride: prog.costOverride }, after: { costOverride: body.costOverride } });
        }
        return NextResponse.json({ ok: true });
      }
    }
  });
}
