import { NextRequest, NextResponse } from "next/server";

import { getCurrentProfile, hasModuleAccess } from "@/lib/auth";
import { readJson, requiredString } from "@/lib/certificates/api";
import { batchListPdf } from "@/lib/certificates/batch-list-pdf";
import type { Signatory } from "@/lib/certificates/batch-list";
import { issuedAtFor, singaporeDate } from "@/lib/certificates/template-data";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function signatory(value: unknown): Signatory {
  const { name, title } = (value ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 80) : "");
  return { name: text(name), title: text(title) };
}

/** The graduates or collection list of a batch, as a PDF. */
export async function POST(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasModuleAccess(profile, "certificates")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await readJson<Record<"intakeId" | "kind" | "students" | "date" | "preparedBy" | "approvedBy", unknown>>(
    request,
  );
  try {
    const pdf = await batchListPdf({
      intakeId: requiredString(body.intakeId, "Choose a batch"),
      kind: body.kind === "collection" ? "collection" : "graduates",
      students: body.students === "all" ? "all" : "passed",
      date: singaporeDate(issuedAtFor(typeof body.date === "string" ? body.date : null)),
      preparedBy: signatory(body.preparedBy),
      approvedBy: signatory(body.approvedBy),
    });
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="list.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not make the list" },
      { status: 400 },
    );
  }
}
