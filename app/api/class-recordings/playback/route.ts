import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { grantsByProfile } from "@/lib/recordings/access";
import { signRecordingReadUrl } from "@/lib/recordings/gcs";
import { staffFileObject } from "@/lib/recordings/library-store";
import { courseOfObject } from "@/lib/recordings/library";
import { isAdminRole } from "@/lib/types";

export async function GET(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "class_recordings")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const nodeId = request.nextUrl.searchParams.get("nodeId") ?? "";
  if (!nodeId) return NextResponse.json({ error: "Choose a recording" }, { status: 400 });

  if (nodeId.startsWith("gcs:")) {
    const object = nodeId.slice(4);
    const course = courseOfObject(object);
    if (!course) return NextResponse.json({ error: "Unknown recording" }, { status: 400 });
    if (!isAdminRole(profile.role)) {
      const grants = await grantsByProfile();
      const allowed = grants.get(profile.id) ?? [];
      if (!allowed.includes(course)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const name = object.split("/").pop()?.replace(/\.mp4$/i, "") ?? "Recording";
    return NextResponse.json({ url: signRecordingReadUrl(object), name });
  }

  try {
    const file = await staffFileObject(nodeId);
    if (!file) return NextResponse.json({ error: "That recording is no longer available" }, { status: 404 });
    if (!isAdminRole(profile.role)) {
      const grants = await grantsByProfile();
      const allowed = grants.get(profile.id) ?? [];
      if (!file.sourceCode || !allowed.includes(file.sourceCode)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
    return NextResponse.json({ url: signRecordingReadUrl(file.object), name: file.name });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not open the recording";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
