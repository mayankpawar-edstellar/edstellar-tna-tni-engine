import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { stepControl, logAiAction } from "@/lib/ai/governance";
import { modeConfigured } from "@/lib/ai/provider";
import { startJob } from "@/lib/jobs/runner";
import { suggestLibraryItems } from "@/lib/library/suggest";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Library suggestions for the organisation's roles (governed AI step "Library suggestions").
// Runs as a background job; the result is a draft list the Programme Admin accepts item by item
// (POST /api/library { action: "addSuggested" }). Manual / No-AI → the rules-based path.
export async function POST() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.authoring", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const { mode, control } = await stepControl("Library suggestions");
    const useAi = control !== "Manual" && modeConfigured(mode);
    const jobId = await startJob("library.suggest", { useAi }, async (ctx) => {
      await ctx.setProgress(10);
      let res;
      let fellBack: string | undefined;
      try {
        res = await suggestLibraryItems(org.id, org.name, org.industry, useAi);
      } catch (e) {
        // The model failed — fall back to the rules-based path rather than show nothing.
        fellBack = e instanceof Error ? e.message.split("\n")[0] : String(e);
        res = await suggestLibraryItems(org.id, org.name, org.industry, false);
      }
      await ctx.setProgress(100);
      if (res.method === "ai") await logAiAction({ actor: user, step: "Library suggestions", action: control as "Accept" | "Modify", detail: `${res.suggestions.length} library items suggested from ${res.candidates} candidates` });
      return { ...res, fellBack, aiMode: mode, aiControl: control };
    });
    return NextResponse.json({ ok: true, jobId, method: useAi ? "ai" : "rules" });
  });
}
