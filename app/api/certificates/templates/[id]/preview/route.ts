import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { renderTemplatePreview } from "@/lib/certificates/templates";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * The template filled with a sample student: PDF when the renderer is set up,
 * otherwise .docx. ?blank=1 leaves the {{fields}} unfilled. ?format=docx always returns .docx; ?inline=1 marks it for
 * display rather than download.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "certificates")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  try {
    const wantsDocx = request.nextUrl.searchParams.get("format") === "docx";
    const preview = await renderTemplatePreview(id, {
      format: wantsDocx ? "docx" : undefined,
      blank: request.nextUrl.searchParams.get("blank") === "1",
    });
    const inline = preview.contentType === "application/pdf" || request.nextUrl.searchParams.get("inline") === "1";
    return new NextResponse(Buffer.from(preview.bytes), {
      headers: {
        "Content-Type": preview.contentType,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${preview.fileName}"`,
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
