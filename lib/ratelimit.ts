// Minimal in-memory rate limiter for public endpoints (login, forgot password, onboarding).
// Per process; good enough to blunt scripted abuse on a single instance.
import "server-only";
import { headers } from "next/headers";

const g = globalThis as unknown as { __tnaRate?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__tnaRate ??= new Map<string, number[]>());

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "local").trim();
}

/** True when `key` has made fewer than `max` calls in the last `windowMs`; records this call. */
export function allow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return false; }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return true;
}
