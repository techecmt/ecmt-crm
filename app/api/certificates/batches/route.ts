import { NextRequest } from "next/server";

import { certRoute, readJson, requiredString } from "@/lib/certificates/api";
import { createBatch, listBatches, listCollegeBatches } from "@/lib/certificates/store";

export const dynamic = "force-dynamic";

/** ?collegeId= every batch of the college with progress; ?courseId= one course's batches. */
export async function GET(request: NextRequest) {
  const collegeId = request.nextUrl.searchParams.get("collegeId");
  const courseId = request.nextUrl.searchParams.get("courseId") ?? "";
  return certRoute(async () =>
    collegeId
      ? { batches: await listCollegeBatches(collegeId) }
      : { batches: await listBatches(requiredString(courseId, "Choose a course")) },
  )();
}

export async function POST(request: NextRequest) {
  const body = await readJson<{ courseId: string; code: string; label: string; startDate: string; endDate: string }>(
    request,
  );
  return certRoute(async () => ({
    batch: await createBatch({
      courseId: requiredString(body.courseId, "Choose a course"),
      code: requiredString(body.code, "Enter the batch number"),
      label: typeof body.label === "string" ? body.label : null,
      startDate: requiredString(body.startDate, "Choose the start date"),
      endDate: requiredString(body.endDate, "Choose the end date"),
    }),
  }))();
}
