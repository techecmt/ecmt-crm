import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { readJson, requiredString } from "@/lib/certificates/api";
import { previewDocument } from "@/lib/certificates/issue";
import { issuedAtFor } from "@/lib/certificates/template-data";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The PDF a student would get for these details. Nothing is stored or issued. */
export async function POST(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "certificates")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await readJson<{ enrollmentId: unknown; kind: unknown; issueDate: unknown; name: unknown }>(request);
  try {
    const pdf = await previewDocument({
      enrollmentId: requiredString(body.enrollmentId, "Choose a student"),
      kind: body.kind === "marksheet" ? "marksheet" : "certificate",
      issuedAt: issuedAtFor(typeof body.issueDate === "string" ? body.issueDate : null),
      name: typeof body.name === "string" ? body.name : null,
    });
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="preview.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not build the preview" },
      { status: 400 },
    );
  }
}
