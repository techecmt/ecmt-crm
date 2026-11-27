import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { grantsByProfile, replaceFolderGrants } from "@/lib/recordings/access";
import { isAdminRole } from "@/lib/types";

const CODE = /^(?:[A-Z][A-Z0-9]{1,7}|Other)$/;

export async function GET() {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "class_recordings") || !isAdminRole(profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const grants = await grantsByProfile();
    return NextResponse.json({
      grants: Object.fromEntries(grants),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load folder access";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "class_recordings") || !isAdminRole(profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as {
    profileId?: unknown;
    courseCodes?: unknown;
  } | null;
  const profileId = typeof body?.profileId === "string" ? body.profileId : "";
  const courseCodes = Array.isArray(body?.courseCodes)
    ? [...new Set(body.courseCodes.filter((code): code is string => typeof code === "string"))]
    : null;
  if (!profileId || !courseCodes || courseCodes.some((code) => !CODE.test(code))) {
    return NextResponse.json({ error: "Choose a person and course folders" }, { status: 400 });
  }

  try {
    await replaceFolderGrants({
      profileId,
      courseCodes,
      grantedBy: profile.id,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save folder access";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
