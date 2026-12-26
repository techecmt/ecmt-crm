import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { createFolder, deleteNode, ensureFolder, moveNode, renameNode } from "@/lib/recordings/library-store";
import { isAdminRole } from "@/lib/types";

async function requireAdmin() {
  const profile = await getCurrentProfile();
  if (!profile) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!hasModuleAccess(profile, "class_recordings") || !isAdminRole(profile.role)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { profile };
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth && auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    parentId?: unknown;
    name?: unknown;
    ensure?: unknown;
  } | null;
  const parentId = typeof body?.parentId === "string" ? body.parentId : null;
  const name = typeof body?.name === "string" ? body.name : "";
  try {
    const id =
      body?.ensure === true
        ? await ensureFolder({ parentId, name, createdBy: auth.profile.id })
        : await createFolder({ parentId, name, createdBy: auth.profile.id });
    return NextResponse.json({ ok: true, id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the folder";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth && auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
    name?: unknown;
    parentId?: unknown;
  } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Choose an item" }, { status: 400 });
  try {
    if (typeof body?.name === "string") await renameNode(id, body.name);
    if ("parentId" in (body ?? {})) {
      const parentId = typeof body?.parentId === "string" ? body.parentId : null;
      await moveNode(id, parentId);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update the item";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth && auth.error) return auth.error;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "Choose an item" }, { status: 400 });
  try {
    await deleteNode(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not delete the item";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
