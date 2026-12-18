import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { templateFile, templateFileUrl } from "@/lib/certificates/templates";
import { DOCX_TYPE } from "@/lib/certificates/template-files";

export const dynamic = "force-dynamic";

/**
 * The original .docx.
 *   default      redirect to a short-lived download link
 *   ?inline=1    the bytes themselves, for the in-browser preview
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "certificates")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  try {
    if (request.nextUrl.searchParams.get("inline") === "1") {
      const file = await templateFile(id);
      return new NextResponse(Buffer.from(file.bytes), {
        headers: {
          "Content-Type": DOCX_TYPE,
          "Content-Disposition": `inline; filename="${file.fileName.replace(/[^A-Za-z0-9._-]+/g, "_")}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return NextResponse.redirect(await templateFileUrl(id));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Not found" }, { status: 404 });
  }
}
