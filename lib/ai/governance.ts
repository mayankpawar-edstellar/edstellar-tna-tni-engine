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
import { translate, tx, type TVars } from "@/lib/i18n/config";

export interface AiGovernance {
  mode: AiMode;
  steps: Record<AiStep, AiStepSetting>;
  /** Mode change requested after survey deploy, awaiting HR Head approval (§10.4). */
  pending: { mode: AiMode; by: string } | null;
}

/** Thrown when a step is Manual (No-AI mode, step switched off, or set to "Manual only"). */
export class AiStepManualError extends Error {
  status = 409;
  /** English key + values so API responses can show the message in the user's language. */
  i18n: { key: string; vars: TVars };
  constructor(step: AiStep, mode: AiMode) {
    const key = mode === "No-AI"
      ? tx("AI is disabled (No-AI mode) — \"{step}\" runs its manual path.")
      : mode === "Air-gapped" && AI_STEP_META[step].airgap === "rules"
        ? tx("Air-gapped mode — \"{step}\" falls back to its rules-based path; the AI is not called.")
        : tx("\"{step}\" is set to Manual on the AI & Deployment page — the AI is not called for this step.");
    super(translate({}, key, { step }));
    this.i18n = { key, vars: { step } };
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
    after: { step: input.step, action: input.action, mode: gov.mode, model: gov.mode === "No-AI" ? null : (await import("@/lib/ai/provider")).activeModel(gov.mode) },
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

let nameCache: { at: number; key: string; names: string[]; codes: string[] } | null = null;
async function knownIdentifiers(): Promise<{ names: string[]; codes: string[] }> {
  const org = await getActiveOrg();
  const key = org?.id ?? "";
  if (nameCache && nameCache.key === key && Date.now() - nameCache.at < 5 * 60_000) return nameCache;
  const emps = org ? await prisma.employee.findMany({ where: { organisationId: org.id }, select: { fullName: true, employeeCode: true } }) : [];
  const users = await prisma.user.findMany({ select: { name: true } });
  // Full names (two or more words) are replaced; single words are not, as they collide with
  // ordinary vocabulary (documented residual risk, governance doc 04 §4).
  const names = [...new Set([...emps.map((e) => e.fullName), ...users.map((u) => u.name)])]
    .map((n) => n.trim()).filter((n) => n.length >= 3 && /\s/.test(n))
    .sort((a, b) => b.length - a.length);
  const codes = [...new Set(emps.map((e) => (e.employeeCode ?? "").trim()).filter((c) => c.length >= 3))].sort((a, b) => b.length - a.length);
  nameCache = { at: Date.now(), key, names, codes };
  return nameCache;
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
  const { names, codes } = await knownIdentifiers();
  // Employee IDs (business codes such as TV-0001).
  for (let i = 0; i < codes.length; i += 200) {
    const re = new RegExp(`(?<![A-Za-z0-9-])(${codes.slice(i, i + 200).map(esc).join("|")})(?![A-Za-z0-9-])`, "g");
    const seen = new Map<string, string>();
    out = out.replace(re, (m) => {
      let t = seen.get(m);
      if (!t) { t = `[employee-id-${map.size + 1}]`; seen.set(m, t); map.set(t, m); }
      return t;
    });
  }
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

// ---------------------------------------------------------------------------
// Model change log (governance doc 07): the first call on a model/endpoint that differs from the
// last one recorded for this organisation writes an "AI model in use" entry with from → to.
// ---------------------------------------------------------------------------

const modelSeen = new Map<string, string>(); // orgId -> "mode|model" already confirmed this process

export async function recordModelInUse(mode: AiMode, model: string) {
  const org = await getActiveOrg();
  if (!org) return;
  const sig = `${mode}|${model}`;
  if (modelSeen.get(org.id) === sig) return;
  const last = await prisma.activityLog.findFirst({ where: { category: "AI", entityType: "AiModel" }, orderBy: { createdAt: "desc" } });
  let prev: { mode?: string; model?: string } | null = null;
  try { prev = last?.afterJson ? JSON.parse(last.afterJson) : null; } catch { prev = null; }
  if (!prev || prev.mode !== mode || prev.model !== model) {
    await logActivity({
      actor: null, category: "AI",
      action: prev ? `AI model changed: ${prev.model ?? "—"} (${prev.mode ?? "—"}) → ${model} (${mode})` : `AI model first used: ${model} (${mode})`,
      entityType: "AiModel", entityId: org.id,
      before: prev ? { mode: prev.mode, model: prev.model } : null, after: { mode, model },
    });
  }
  modelSeen.set(org.id, sig);
}

// ---------------------------------------------------------------------------
// AI incident log (governance doc 07). Stored in the Activity Log (category "AI"): a report is an
// "AiIncident" entry; resolving it writes a linked "AiIncidentResolution" entry.
// ---------------------------------------------------------------------------

export { INCIDENT_SEVERITIES, INCIDENT_TYPES } from "@/lib/ai/steps";

export interface AiIncident {
  id: string; title: string; type: string; severity: string; step: string | null; description: string;
  reportedBy: string; reportedAt: string; status: "Open" | "Resolved"; resolution: string | null; resolvedBy: string | null; resolvedAt: string | null;
}

export async function listIncidents(): Promise<AiIncident[]> {
  const rows = await prisma.activityLog.findMany({ where: { category: "AI", entityType: { in: ["AiIncident", "AiIncidentResolution"] } }, orderBy: { createdAt: "desc" }, take: 200 });
  const res = new Map(rows.filter((r) => r.entityType === "AiIncidentResolution" && r.entityId).map((r) => [r.entityId!, r]));
  const parse = (j: string | null) => { try { return j ? JSON.parse(j) : {}; } catch { return {}; } };
  return rows.filter((r) => r.entityType === "AiIncident").map((r) => {
    const a = parse(r.afterJson);
    const z = res.get(r.id);
    return {
      id: r.id, title: a.title ?? r.action, type: a.type ?? "Other", severity: a.severity ?? "Medium", step: a.step ?? null, description: a.description ?? "",
      reportedBy: r.actorName, reportedAt: r.createdAt.toISOString(),
      status: z ? "Resolved" : "Open", resolution: z ? parse(z.afterJson).resolution ?? null : null, resolvedBy: z?.actorName ?? null, resolvedAt: z?.createdAt.toISOString() ?? null,
    };
  });
}
