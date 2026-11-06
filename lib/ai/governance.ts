// AI governance (BRD §10.4, v2.0): the cycle-level deployment mode, per-step human-in-the-loop
// control, anonymise-at-the-boundary, and the AI audit trail (surfaced in the Activity Log §11.6).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import type { SessionUser } from "@/lib/auth/session";
import {
  AI_MODES, AI_STEPS, AI_STEP_META, defaultStepSettings, effectiveControl,
  type AiControl, type AiMode, type AiStep, type AiStepSetting,
} from "@/lib/ai/steps";

export interface AiGovernance {
  mode: AiMode;
  steps: Record<AiStep, AiStepSetting>;
  /** Mode change requested after survey deploy, awaiting HR Head approval (§10.4). */
  pending: { mode: AiMode; by: string } | null;
}

/** Thrown when a step is Manual (No-AI mode, step switched off, or set to "Manual only"). */
export class AiStepManualError extends Error {
  status = 409;
  constructor(step: AiStep, mode: AiMode) {
    super(
      mode === "No-AI"
        ? `AI is disabled (No-AI mode) — "${step}" runs its manual path.`
        : mode === "Air-gapped" && AI_STEP_META[step].airgap === "rules"
          ? `Air-gapped mode — "${step}" falls back to its rules-based path; the AI is not called.`
          : `"${step}" is set to Manual on the AI & Deployment page — the AI is not called for this step.`
    );
    this.name = "AiStepManualError";
  }
}

export function parseSteps(json: string | null | undefined): Record<AiStep, AiStepSetting> {
  const base = defaultStepSettings();
  if (!json) return base;
  try {
    const raw = JSON.parse(json) as Partial<Record<string, Partial<AiStepSetting>>>;
    for (const s of AI_STEPS) {
      const r = raw[s];
      if (!r) continue;
      if (r.control === "Accept" || r.control === "Modify" || r.control === "Manual") base[s].control = r.control;
      if (typeof r.off === "boolean") base[s].off = r.off;
    }
  } catch { /* fall back to defaults */ }
  return base;
}

export async function getAiGovernance(): Promise<AiGovernance> {
  const org = await getActiveOrg();
  const mode = (AI_MODES as readonly string[]).includes(org?.aiMode ?? "") ? (org!.aiMode as AiMode) : "Standard";
  const pm = org?.aiModePending;
  const pending = pm && (AI_MODES as readonly string[]).includes(pm) ? { mode: pm as AiMode, by: org?.aiModePendingBy ?? "Programme Admin" } : null;
  return { mode, steps: parseSteps(org?.aiStepsJson), pending };
}

/** The effective control for a step right now. */
export async function stepControl(step: AiStep): Promise<{ mode: AiMode; control: AiControl }> {
  const gov = await getAiGovernance();
  return { mode: gov.mode, control: effectiveControl(gov.mode, gov.steps[step], step) };
}

/**
 * Gate an AI step before work is queued: throws AiStepManualError (409) when the step is Manual,
 * and AiNotConfiguredError (503) when the selected mode has no model endpoint configured.
 * Returns the mode + control so callers can record them.
 */
export async function assertAiStep(step: AiStep): Promise<{ mode: AiMode; control: AiControl }> {
  const { mode, control } = await stepControl(step);
  if (control === "Manual") throw new AiStepManualError(step, mode);
  // Lazy import avoids a cycle (provider imports this module).
  const { assertModeConfigured } = await import("@/lib/ai/provider");
  assertModeConfigured(mode);
  return { mode, control };
}

/**
 * AI audit trail (BRD §10.4): every AI step records the action taken (Accept / Modify / Manual),
 * the actor and the timestamp — written to the Activity Log under the "AI" category.
 */
export async function logAiAction(input: { actor?: SessionUser | null; step: AiStep; action: AiControl; detail?: string; entityType?: string; entityId?: string }) {
  const gov = await getAiGovernance();
  await logActivity({
    actor: input.actor,
    category: "AI",
    action: `${input.step} · ${input.action}${input.detail ? ` — ${input.detail}` : ""}`,
    entityType: input.entityType ?? "AiStep",
    entityId: input.entityId,
    after: { step: input.step, action: input.action, mode: gov.mode },
  });
}

/** Persist the deployment mode / per-step settings for the active org (clears any pending request
 *  when `clearPending` is set). */
export async function saveAiGovernance(orgId: string, mode: AiMode, steps: Record<AiStep, AiStepSetting>, clearPending = false) {
  await prisma.organisation.update({
    where: { id: orgId },
    data: { aiMode: mode, aiStepsJson: JSON.stringify(steps), ...(clearPending ? { aiModePending: null, aiModePendingBy: null } : {}) },
  });
}

/** Record (or clear, with mode null) a mode change awaiting HR Head approval. */
export async function setPendingMode(orgId: string, mode: AiMode | null, by: string | null) {
  await prisma.organisation.update({ where: { id: orgId }, data: { aiModePending: mode, aiModePendingBy: mode ? by : null } });
}

/** Once the survey is deployed (live or closed), a mode change needs HR Head approval (§10.4). */
export async function surveyDeployed(orgId: string): Promise<boolean> {
  const n = await prisma.survey.count({ where: { organisationId: orgId, status: { in: ["live", "closed"] } } });
  return n > 0;
}

// ---------------------------------------------------------------------------
// Anonymise at the boundary (Standard mode): personal identifiers are stripped before any
// external model call and restored in the reply, so the model never sees who anyone is.
// ---------------------------------------------------------------------------

let nameCache: { at: number; names: string[] } | null = null;
async function knownNames(): Promise<string[]> {
  if (nameCache && Date.now() - nameCache.at < 5 * 60_000) return nameCache.names;
  const org = await getActiveOrg();
  const emps = org ? await prisma.employee.findMany({ where: { organisationId: org.id }, select: { fullName: true } }) : [];
  const users = await prisma.user.findMany({ select: { name: true } });
  const names = [...new Set([...emps.map((e) => e.fullName), ...users.map((u) => u.name)])]
    .map((n) => n.trim()).filter((n) => n.length >= 4 && /\s/.test(n))
    .sort((a, b) => b.length - a.length);
  nameCache = { at: Date.now(), names };
  return names;
}

export interface Anonymised { text: string; restore: (s: string) => string }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function anonymise(text: string): Promise<Anonymised> {
  const map = new Map<string, string>(); // token -> original
  let out = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (m) => {
    const t = `[email-${map.size + 1}]`; map.set(t, m); return t;
  });
  out = out.replace(/\+?\d[\d\s-]{8,}\d/g, (m) => {
    const t = `[phone-${map.size + 1}]`; map.set(t, m); return t;
  });
  const names = await knownNames();
  if (names.length) {
    // Chunk the alternation so a large workforce doesn't build one enormous regex.
    for (let i = 0; i < names.length; i += 200) {
      const re = new RegExp(`\\b(${names.slice(i, i + 200).map(esc).join("|")})\\b`, "g");
      const seen = new Map<string, string>();
      out = out.replace(re, (m) => {
        let t = seen.get(m);
        if (!t) { t = `[person-${map.size + 1}]`; seen.set(m, t); map.set(t, m); }
        return t;
      });
    }
  }
  const restore = (s: string) => {
    let r = s;
    for (const [t, orig] of map) r = r.split(t).join(orig);
    return r;
  };
  return { text: out, restore };
}
