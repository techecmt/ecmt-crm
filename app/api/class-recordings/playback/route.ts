import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { grantsByProfile } from "@/lib/recordings/access";
import { signRecordingReadUrl } from "@/lib/recordings/gcs";
import { courseOfObject } from "@/lib/recordings/library";
import { isAdminRole } from "@/lib/types";

export async function GET(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "class_recordings")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const object = request.nextUrl.searchParams.get("object") ?? "";
  const course = courseOfObject(object);
  if (!course) return NextResponse.json({ error: "Unknown recording" }, { status: 400 });

  if (!isAdminRole(profile.role)) {
    try {
      const grants = await grantsByProfile();
      const allowed = grants.get(profile.id) ?? [];
      if (!allowed.includes(course)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not check access";
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  return NextResponse.json({ url: signRecordingReadUrl(object) });
}
