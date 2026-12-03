// Shared helpers for API route handlers: auth, error → HTTP translation.
import "server-only";
import { NextResponse } from "next/server";
import { getCurrentUser, getCurrentStaff, type SessionUser, type StaffSession } from "@/lib/auth/session";
import { NoTenantError } from "@/lib/db/prisma";
import { ForbiddenError } from "@/lib/auth/scope";
import { AiNotConfiguredError } from "@/lib/ai/provider";
import { AiStepManualError } from "@/lib/ai/governance";
import { HrisError } from "@/lib/hris/connectors";
import { PlanLockedError } from "@/lib/plan";
import { getT } from "@/lib/i18n/server";
import { tx, type TFn, type TVars } from "@/lib/i18n/config";

export class UnauthorizedError extends Error {
  status = 401;
  constructor() {
    super(tx("Not signed in"));
    this.name = "UnauthorizedError";
  }
}

/**
 * Current user in an API route, or throw 401. getCurrentUser re-checks the user's status in the
 * DB on every request, so a Deactivated account is rejected immediately (BRD §11, v2.1), and it
 * warms the permission-override cache that `can()` / `assertCan()` consult.
 */
export async function requireApiUser(opts: { allowIncompleteProfile?: boolean } = {}): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  // Nothing else opens until the first-sign-in profile is complete.
  if (!user.profileComplete && !opts.allowIncompleteProfile) throw new ProfileIncompleteError();
  return user;
}

/** Edstellar staff in an API route, or throw 401. */
export async function requireApiStaff(): Promise<StaffSession> {
  const s = await getCurrentStaff();
  if (!s) throw new UnauthorizedError();
  return s;
}

export class ProfileIncompleteError extends Error {
  status = 403;
  constructor() {
    super(tx("Complete your profile first."));
    this.name = "ProfileIncompleteError";
  }
}

/**
 * An error's message in the user's language: errors that carry `i18n` (English key + values, e.g.
 * HrisError, AiStepManualError) are translated from the key; others look up their English message.
 */
export function errorText(t: TFn, err: unknown): string {
  if (!(err instanceof Error)) return t("Server error");
  const i18n = (err as Error & { i18n?: { key: string; vars?: TVars } }).i18n;
  return i18n ? t(i18n.key, i18n.vars) : t(err.message);
}

/** Wrap a handler so typed errors become clean JSON responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    const t = await getT();
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: errorText(t, err) }, { status: 401 });
    if (err instanceof NoTenantError) return NextResponse.json({ error: t("Not signed in") }, { status: 401 });
    if (err instanceof ProfileIncompleteError) return NextResponse.json({ error: errorText(t, err), profileRequired: true }, { status: 403 });
    if (err instanceof PlanLockedError) return NextResponse.json({ error: errorText(t, err), upgrade: true }, { status: 402 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: errorText(t, err) }, { status: 403 });
    if (err instanceof AiNotConfiguredError) return NextResponse.json({ error: errorText(t, err) }, { status: 503 });
    if (err instanceof HrisError) return NextResponse.json({ error: errorText(t, err) }, { status: err.status });
    if (err instanceof AiStepManualError) return NextResponse.json({ error: errorText(t, err), manual: true }, { status: 409 });
    console.error("[api] unhandled error", err);
    return NextResponse.json({ error: errorText(t, err) }, { status: 500 });
  }
}
