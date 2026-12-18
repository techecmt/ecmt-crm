import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { recordingObjectSize } from "@/lib/recordings/gcs";
import { addUploadedRecording } from "@/lib/recordings/library-store";
import { isRecordingUploadObject } from "@/lib/recordings/upload";
import { isAdminRole } from "@/lib/types";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "class_recordings") || !isAdminRole(profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    parentId?: unknown;
    name?: unknown;
    object?: unknown;
    size?: unknown;
  } | null;
  const name = typeof body?.name === "string" ? body.name : "";
  const object = typeof body?.object === "string" ? body.object : "";
  const size = typeof body?.size === "number" ? body.size : 0;
  const parentId = typeof body?.parentId === "string" ? body.parentId : null;
  if (!name || !isRecordingUploadObject(object) || !Number.isInteger(size) || size <= 0) {
    return NextResponse.json({ error: "That upload could not be saved" }, { status: 400 });
  }
  try {
    const stored = await recordingObjectSize(object);
    if (stored !== size) {
      return NextResponse.json({ error: "The upload did not finish" }, { status: 400 });
    }
    await addUploadedRecording({
      parentId,
      name,
      object,
      size,
      createdBy: profile.id,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save the recording";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
