import "server-only";

import { NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import type { Profile } from "@/lib/types";

/**
 * Wraps a certificates API handler: the caller must be signed in and have the
 * Certificates module. Finer permissions come from the cert_* RLS policies.
 * Thrown errors come back as { error } with status 400.
 */
export function certRoute<T>(handler: (profile: Profile) => Promise<T>) {
  return async () => {
    const profile = await getCurrentProfile();
    if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasModuleAccess(profile, "certificates")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      return NextResponse.json(await handler(profile));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  };
}

export async function readJson<T>(request: Request): Promise<Partial<T>> {
  return ((await request.json().catch(() => null)) ?? {}) as Partial<T>;
}

export function requiredString(value: unknown, message: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(message);
  return value.trim();
}
