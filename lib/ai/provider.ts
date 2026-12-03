// AI provider — real Claude API via the official Anthropic SDK (BRD §10.1).
// Powers JD parsing, skill canonicalisation, focus-group theme synthesis, deduplication,
// learning-path generation and report narrative. Every AI output is surfaced behind a
// human-confirmation gate in the UI (BRD §14.3 risk mitigation).
//
// Graceful degradation: if ANTHROPIC_API_KEY is not set, isConfigured() is false and calls
// throw AiNotConfiguredError, which API routes translate to a clear 503 so the rest of the
// app keeps working (the user's chosen behaviour).
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { AiMode, AiStep } from "@/lib/ai/steps";
import { tx } from "@/lib/i18n/config";

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5";

export class AiNotConfiguredError extends Error {
  status = 503;
  constructor(message: string = tx("AI is not configured. Set ANTHROPIC_API_KEY in .env.local to enable AI features.")) {
    super(message);
    this.name = "AiNotConfiguredError";
  }
}

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface CompleteOptions {
  system?: string;
  maxTokens?: number;
  /** Reasoning depth (BRD tasks vary; extraction = low/medium, synthesis/report = high). */
  effort?: Effort;
  model?: string;
  /** The governed AI step (BRD §10.4). Enforces the deployment mode + per-step control. */
  step?: AiStep;
}

// ---------------------------------------------------------------------------
// Deployment modes (BRD §10.4). Where the model runs is a client choice:
//   Standard   — Claude API (ANTHROPIC_API_KEY); PII stripped at the boundary.
//   Private AI — Claude inside the client cloud, reached through an Anthropic-compatible
//                endpoint in the tenancy (PRIVATE_AI_BASE_URL [+ PRIVATE_AI_API_KEY, PRIVATE_AI_MODEL]),
//                e.g. a Bedrock / Vertex gateway. Data never leaves the tenancy.
//   Air-gapped — a self-hosted open model on client infrastructure exposing an Anthropic-compatible
//                Messages endpoint (AIRGAP_BASE_URL [+ AIRGAP_API_KEY, AIRGAP_MODEL]). No external calls.
//   No-AI      — no model is called; every step runs its manual path.
// ---------------------------------------------------------------------------

const clients = new Map<string, Anthropic>();

function endpointFor(mode: AiMode): { key: string; model: string; make: () => Anthropic } | null {
  if (mode === "Standard") {
    if (!process.env.ANTHROPIC_API_KEY) return null;
    return { key: "standard", model: MODEL, make: () => new Anthropic() };
  }
  if (mode === "Private AI") {
    const baseURL = process.env.PRIVATE_AI_BASE_URL;
    if (!baseURL) return null;
    return { key: "private", model: process.env.PRIVATE_AI_MODEL || MODEL, make: () => new Anthropic({ baseURL, apiKey: process.env.PRIVATE_AI_API_KEY || "private-ai" }) };
  }
  if (mode === "Air-gapped") {
    const baseURL = process.env.AIRGAP_BASE_URL;
    if (!baseURL) return null;
    return { key: "airgap", model: process.env.AIRGAP_MODEL || "local-model", make: () => new Anthropic({ baseURL, apiKey: process.env.AIRGAP_API_KEY || "airgap" }) };
  }
  return null;
}

const NOT_CONFIGURED: Record<AiMode, string> = {
  "Standard": tx("AI is not configured. Set ANTHROPIC_API_KEY in .env.local to enable AI features."),
  "Private AI": tx("Private AI is selected but no in-tenancy endpoint is configured. Set PRIVATE_AI_BASE_URL (your Bedrock / Vertex gateway), or switch mode on the AI & Deployment page."),
  "Air-gapped": tx("Air-gapped mode is selected but no self-hosted model endpoint is configured. Set AIRGAP_BASE_URL, or switch mode on the AI & Deployment page."),
  "No-AI": tx("AI is disabled (No-AI mode) — every step runs its manual path."),
};

/** Throws AiNotConfiguredError when the given mode has no usable model endpoint. */
export function assertModeConfigured(mode: AiMode) {
  if (mode === "No-AI" || !endpointFor(mode)) throw new AiNotConfiguredError(NOT_CONFIGURED[mode]);
}

/** Whether the Standard Claude API is usable (key present). Mode-aware checks use assertAiStep(). */
export function isConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.length > 0;
}

/** Whether a given deployment mode has an endpoint configured (for the AI & Deployment page). */
export function modeConfigured(mode: AiMode): boolean {
  return mode !== "No-AI" && !!endpointFor(mode);
}

export function activeModel(mode: AiMode = "Standard"): string {
  return endpointFor(mode)?.model ?? MODEL;
}

/** Plain text completion. Note: temperature is intentionally omitted (removed on current models). */
export async function complete(prompt: string, opts: CompleteOptions = {}): Promise<string> {
  // Governance first: mode + per-step control (throws when the step is Manual / No-AI).
  const { getAiGovernance, assertAiStep, anonymise } = await import("@/lib/ai/governance");
  let mode: AiMode;
  if (opts.step) mode = (await assertAiStep(opts.step)).mode;
  else {
    mode = (await getAiGovernance()).mode;
    assertModeConfigured(mode);
  }
  const ep = endpointFor(mode)!;
  // Model change log: records the model the first time it is used, and every change after.
  await (await import("@/lib/ai/governance")).recordModelInUse(mode, opts.model || ep.model).catch((e) => console.error("[ai] model log failed", e));
  let c = clients.get(ep.key);
  if (!c) { c = ep.make(); clients.set(ep.key, c); }

  // Anonymise at the boundary: only Standard mode leaves the tenancy, so only it is scrubbed.
  const scrub = mode === "Standard";
  const a = scrub ? await anonymise(prompt) : null;
  const sys = scrub && opts.system ? await anonymise(opts.system) : null;

  // `output_config.effort` is a current API field; cast because the installed SDK's types may
  // predate it (the API still accepts and honours it). Self-hosted endpoints may ignore it.
  const params = {
    model: opts.model || ep.model,
    max_tokens: opts.maxTokens ?? 16000,
    ...(mode !== "Air-gapped" ? { output_config: { effort: opts.effort ?? "medium" } } : {}),
    ...(opts.system ? { system: sys ? sys.text : opts.system } : {}),
    messages: [{ role: "user", content: a ? a.text : prompt }],
  } as unknown as Anthropic.MessageCreateParamsNonStreaming;
  const res = await c.messages.create(params);
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  return a ? a.restore(sys ? sys.restore(text) : text) : text;
}

/**
 * JSON completion — instructs Claude to reply with only JSON, then parses it.
 * Thinking blocks are separate content blocks, so the text we parse stays clean.
 * Throws if the model returns unparseable output (caller decides how to surface).
 */
export async function completeJson<T = unknown>(prompt: string, opts: CompleteOptions = {}): Promise<T> {
  const system =
    (opts.system ? opts.system + "\n\n" : "") +
    "You are a precise data-extraction engine. Respond with ONLY valid JSON — no prose, no " +
    "markdown fences, no explanation. If a value is unknown, use null.";
  const text = await complete(prompt, { ...opts, system });
  return parseJson<T>(text);
}

/** Robustly extract a JSON value from a model reply (strips fences / surrounding prose). */
export function parseJson<T = unknown>(text: string): T {
  let s = text.trim();
  // Strip ```json ... ``` fences if present.
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try {
    return JSON.parse(s) as T;
  } catch {
    // Fall back to the first balanced {...} or [...] span.
    const start = s.search(/[[{]/);
    const lastObj = s.lastIndexOf("}");
    const lastArr = s.lastIndexOf("]");
    const end = Math.max(lastObj, lastArr);
    if (start >= 0 && end > start) {
      return JSON.parse(s.slice(start, end + 1)) as T;
    }
    throw new Error("AI returned unparseable JSON");
  }
}
