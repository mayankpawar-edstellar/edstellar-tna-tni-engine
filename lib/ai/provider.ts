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

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5";

export class AiNotConfiguredError extends Error {
  status = 503;
  constructor() {
    super("AI is not configured. Set ANTHROPIC_API_KEY in .env.local to enable AI features.");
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
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!isConfigured()) throw new AiNotConfiguredError();
  // `new Anthropic()` reads ANTHROPIC_API_KEY from the environment.
  if (!client) client = new Anthropic();
  return client;
}

/** Whether the Claude API is usable (key present). */
export function isConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.length > 0;
}

export function activeModel(): string {
  return MODEL;
}

/** Plain text completion. Note: temperature is intentionally omitted (removed on current models). */
export async function complete(prompt: string, opts: CompleteOptions = {}): Promise<string> {
  const c = getClient();
  // `output_config.effort` is a current API field; cast because the installed SDK's types may
  // predate it (the API still accepts and honours it).
  const params = {
    model: opts.model || MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    output_config: { effort: opts.effort ?? "medium" },
    ...(opts.system ? { system: opts.system } : {}),
    messages: [{ role: "user", content: prompt }],
  } as unknown as Anthropic.MessageCreateParamsNonStreaming;
  const res = await c.messages.create(params);
  return res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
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
