import { NextRequest } from "next/server";

import { certRoute, readJson, requiredString } from "@/lib/certificates/api";
import { getBatchGradeGrid, getGradeSheet, saveBatchGrades, saveGrades } from "@/lib/certificates/store";

export const dynamic = "force-dynamic";

/** ?enrollmentId= one student's sheet; ?intakeId= the whole batch as a grid. */
export async function GET(request: NextRequest) {
  const intakeId = request.nextUrl.searchParams.get("intakeId");
  const enrollmentId = request.nextUrl.searchParams.get("enrollmentId") ?? "";
  return certRoute(async () =>
    intakeId
      ? { grid: await getBatchGradeGrid(intakeId) }
      : { sheet: await getGradeSheet(requiredString(enrollmentId, "Choose a student")) },
  )();
}

/** Body: { intakeId, changes: [{ enrollmentId, subjectId, grade | null }] } */
export async function POST(request: NextRequest) {
  const body = await readJson<{ intakeId: string; changes: unknown[] }>(request);
  return certRoute(async () => {
    const intakeId = requiredString(body.intakeId, "Choose a batch");
    const changes = (Array.isArray(body.changes) ? body.changes : []).map((item) => {
      const c = (item ?? {}) as Record<string, unknown>;
      return {
        enrollmentId: typeof c.enrollmentId === "string" ? c.enrollmentId : "",
        subjectId: typeof c.subjectId === "string" ? c.subjectId : "",
        grade: typeof c.grade === "string" && c.grade ? c.grade : null,
      };
    });
    if (changes.length === 0) throw new Error("No grade changes to save");
    if (changes.length > 2000) throw new Error("Too many changes at once");
    const result = await saveBatchGrades(intakeId, changes);
    return { ...result, grid: await getBatchGradeGrid(intakeId) };
  })();
}

export async function PUT(request: NextRequest) {
  const body = await readJson<{ enrollmentId: string; grades: Record<string, unknown> }>(request);
  return certRoute(async () => {
    const grades: Record<string, string | null> = {};
    for (const [subjectId, value] of Object.entries(body.grades ?? {})) {
      grades[subjectId] = typeof value === "string" ? value : null;
    }
    const enrollmentId = requiredString(body.enrollmentId, "Choose a student");
    await saveGrades(enrollmentId, grades);
    return { sheet: await getGradeSheet(enrollmentId) };
  })();
}
