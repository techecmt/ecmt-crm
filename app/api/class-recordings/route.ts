import { NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { grantsByProfile } from "@/lib/recordings/access";
import { listRecordingObjects } from "@/lib/recordings/gcs";
import { libraryFromObjects } from "@/lib/recordings/library";
import { isAdminRole } from "@/lib/types";

export async function GET() {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "class_recordings")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const objects = await listRecordingObjects();
    let courses = libraryFromObjects(objects);
    if (!isAdminRole(profile.role)) {
      const grants = await grantsByProfile();
      const allowed = new Set(grants.get(profile.id) ?? []);
      courses = courses.filter((course) => allowed.has(course.code));
    }
    return NextResponse.json({ courses });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load recordings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
