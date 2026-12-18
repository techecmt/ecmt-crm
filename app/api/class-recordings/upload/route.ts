import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { putRecordingUploadChunk, startRecordingUpload } from "@/lib/recordings/gcs";
import { assertUploadDestination } from "@/lib/recordings/library-store";
import {
  isRecordingUploadSession,
  parseContentRange,
  recordingUploadName,
  recordingUploadObject,
  UPLOAD_CHUNK_BYTES,
  UPLOAD_MAX_BYTES,
} from "@/lib/recordings/upload";
import { isAdminRole } from "@/lib/types";

export const maxDuration = 60;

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
    fileName?: unknown;
    size?: unknown;
  } | null;
  const fileName = typeof body?.fileName === "string" ? body.fileName : "";
  const size = typeof body?.size === "number" ? body.size : 0;
  const parentId = typeof body?.parentId === "string" ? body.parentId : null;
  const name = recordingUploadName(fileName);
  if (!name) {
    return NextResponse.json({ error: "Choose an MP4 file" }, { status: 400 });
  }
  if (!Number.isInteger(size) || size <= 0 || size > UPLOAD_MAX_BYTES) {
    return NextResponse.json({ error: "That file is empty or larger than 2 GB" }, { status: 400 });
  }
  try {
    await assertUploadDestination(parentId, name);
    const object = recordingUploadObject(name, randomUUID());
    const sessionUrl = await startRecordingUpload(object, size);
    return NextResponse.json({ sessionUrl, object, name });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not start the upload";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth && auth.error) return auth.error;
  const sessionUrl = request.headers.get("x-upload-session") ?? "";
  const rangeHeader = request.headers.get("content-range") ?? "";
  if (!isRecordingUploadSession(sessionUrl)) {
    return NextResponse.json({ error: "The upload session is not valid" }, { status: 400 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > UPLOAD_CHUNK_BYTES) {
    return NextResponse.json({ error: "Upload the file in smaller pieces" }, { status: 400 });
  }
  const range = parseContentRange(rangeHeader, bytes.byteLength);
  if (!range) return NextResponse.json({ error: "Upload the file in smaller pieces" }, { status: 400 });
  try {
    const status = await putRecordingUploadChunk(sessionUrl, bytes, range);
    return NextResponse.json({ done: status === "done" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The upload was interrupted";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
