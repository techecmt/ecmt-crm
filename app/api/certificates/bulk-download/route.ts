import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { readJson, requiredString } from "@/lib/certificates/api";
import { BULK_DOWNLOAD_MAX_ISSUES, mergedIssuedPdfs, type BulkDownloadMode } from "@/lib/certificates/bulk-download";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function parseMode(value: unknown): BulkDownloadMode {
  if (value === "marksheet" || value === "both") return value;
  return "certificate";
}

function parseIssueIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string" && id.length > 0);
}

/** Merges stored certificate PDFs for a batch (or a subset) into one file. No Cloud Run. */
export async function POST(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "certificates")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await readJson<{
    intakeId: unknown;
    issueIds: unknown;
    mode: unknown;
    batchLabel: unknown;
  }>(request);

  try {
    const intakeId = requiredString(body.intakeId, "Choose a batch");
    const issueIds = parseIssueIds(body.issueIds);
    if (issueIds.length > BULK_DOWNLOAD_MAX_ISSUES) {
      throw new Error(`Download at most ${BULK_DOWNLOAD_MAX_ISSUES} certificates at once`);
    }
    const batchLabel =
      typeof body.batchLabel === "string" && body.batchLabel.trim()
        ? body.batchLabel.trim().slice(0, 80)
        : "batch";

    const { bytes, fileName } = await mergedIssuedPdfs({
      intakeId,
      issueIds,
      mode: parseMode(body.mode),
      batchLabel,
    });

    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not build the download" },
      { status: 400 },
    );
  }
}