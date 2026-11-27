import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { createShareLink, listShareLinks, setShareLinkStatus } from "@/lib/recordings/library-store";
import { isAdminRole } from "@/lib/types";

function expiryInstant(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T15:59:59.000Z`;
  return value;
}

async function requireAdmin() {
  const profile = await getCurrentProfile();
  if (!profile) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!hasModuleAccess(profile, "class_recordings") || !isAdminRole(profile.role)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { profile };
}

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth && auth.error) return auth.error;
  try {
    const links = await listShareLinks();
    return NextResponse.json({ links });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load links";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth && auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    nodeId?: unknown;
    expiresAt?: unknown;
  } | null;
  const nodeId = typeof body?.nodeId === "string" ? body.nodeId : "";
  const expiresAt = expiryInstant(typeof body?.expiresAt === "string" ? body.expiresAt : "");
  if (!nodeId || !expiresAt) {
    return NextResponse.json({ error: "Choose an item and an expiry date" }, { status: 400 });
  }
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  const origin = configured || request.nextUrl.origin;
  try {
    const link = await createShareLink({
      nodeId,
      expiresAt,
      createdBy: auth.profile.id,
      origin,
    });
    return NextResponse.json(link);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the link";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth && auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
    status?: unknown;
  } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const status = body?.status === "active" || body?.status === "revoked" ? body.status : null;
  if (!id || !status) return NextResponse.json({ error: "Choose a link" }, { status: 400 });
  try {
    await setShareLinkStatus(id, status);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update the link";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
