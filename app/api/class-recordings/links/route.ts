import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { grantsByProfile } from "@/lib/recordings/access";
import {
  createShareLink,
  listShareLinks,
  nodeCourse,
  setShareLinkExpiry,
  setShareLinkStatus,
  setShareLinkStudent,
  shareLinkCourse,
} from "@/lib/recordings/library-store";
import { isAdminRole } from "@/lib/types";

function expiryInstant(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T15:59:59.000Z`;
  return value;
}

function appOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  return configured || request.nextUrl.origin;
}

/**
 * Anyone with Class recordings access can share. Admins see every link;
 * other staff see and change only links inside the course folders granted to them.
 */
async function requireSharer(): Promise<
  | { error: NextResponse }
  | { profileId: string; allows: (courseCode: string | null) => boolean }
> {
  const profile = await getCurrentProfile();
  if (!profile) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!hasModuleAccess(profile, "class_recordings")) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  if (isAdminRole(profile.role)) return { profileId: profile.id, allows: () => true };
  const grants = await grantsByProfile();
  const allowed = new Set(grants.get(profile.id) ?? []);
  return { profileId: profile.id, allows: (code) => !!code && allowed.has(code) };
}

export async function GET(request: NextRequest) {
  const auth = await requireSharer();
  if ("error" in auth) return auth.error;
  try {
    const links = (await listShareLinks(appOrigin(request))).filter((link) => auth.allows(link.courseCode));
    return NextResponse.json({ links }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load links";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSharer();
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    nodeId?: unknown;
    expiresAt?: unknown;
    studentName?: unknown;
  } | null;
  const nodeId = typeof body?.nodeId === "string" ? body.nodeId : "";
  const expiresAt = expiryInstant(typeof body?.expiresAt === "string" ? body.expiresAt : "");
  const studentName = typeof body?.studentName === "string" ? body.studentName : "";
  if (!nodeId || !expiresAt) {
    return NextResponse.json({ error: "Choose an item and an expiry date" }, { status: 400 });
  }
  if (!studentName.trim()) {
    return NextResponse.json({ error: "Enter the student's name" }, { status: 400 });
  }
  try {
    if (!auth.allows(await nodeCourse(nodeId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const link = await createShareLink({
      nodeId,
      expiresAt,
      studentName,
      createdBy: auth.profileId,
      origin: appOrigin(request),
    });
    return NextResponse.json(link);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the link";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireSharer();
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
    status?: unknown;
    expiresAt?: unknown;
    studentName?: unknown;
  } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const status = body?.status === "active" || body?.status === "revoked" ? body.status : null;
  const expiresAt = typeof body?.expiresAt === "string" ? expiryInstant(body.expiresAt) : null;
  const studentName = typeof body?.studentName === "string" ? body.studentName : null;
  if (!id || (!status && !expiresAt && studentName === null)) {
    return NextResponse.json({ error: "Choose a link" }, { status: 400 });
  }
  try {
    const course = await shareLinkCourse(id);
    if (course === undefined) return NextResponse.json({ error: "That link no longer exists" }, { status: 404 });
    if (!auth.allows(course)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (studentName !== null) await setShareLinkStudent(id, studentName);
    if (expiresAt) await setShareLinkExpiry(id, expiresAt);
    if (status) await setShareLinkStatus(id, status);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update the link";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
