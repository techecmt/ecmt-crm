import { NextRequest } from "next/server";

import { certRoute, readJson, requiredString } from "@/lib/certificates/api";
import { addStudentsToBatch, renameStudent, setEnrollmentStatus, type IdType, type NewStudentInput } from "@/lib/certificates/store";

export const dynamic = "force-dynamic";

const ID_TYPES: IdType[] = ["passport", "nric", "fin"];
const MAX_PER_REQUEST = 200;

export async function POST(request: NextRequest) {
  const body = await readJson<{ intakeId: string; students: unknown[] }>(request);
  return certRoute(async () => {
    const intakeId = requiredString(body.intakeId, "Choose a batch");
    const raw = Array.isArray(body.students) ? body.students : [];
    if (raw.length === 0) throw new Error("Add at least one student");
    if (raw.length > MAX_PER_REQUEST) throw new Error(`Add at most ${MAX_PER_REQUEST} students at a time`);
    const students: NewStudentInput[] = raw.map((item) => {
      const s = (item ?? {}) as Record<string, unknown>;
      const idType = ID_TYPES.includes(s.idType as IdType) ? (s.idType as IdType) : "passport";
      return {
        fullName: typeof s.fullName === "string" ? s.fullName : "",
        nameOnCertificate: typeof s.nameOnCertificate === "string" ? s.nameOnCertificate : null,
        idType,
        idNumber: typeof s.idNumber === "string" ? s.idNumber : "",
      };
    });
    return { results: await addStudentsToBatch(intakeId, students) };
  })();
}

export async function PATCH(request: NextRequest) {
  const body = await readJson<{ enrollmentId: string; status: string; name: string }>(request);
  return certRoute(async () => {
    if (typeof body.name === "string") {
      await renameStudent(requiredString(body.enrollmentId, "Choose a student"), body.name);
      return { ok: true };
    }
    const status = body.status;
    if (status !== "active" && status !== "completed" && status !== "withdrawn") throw new Error("Unknown status");
    await setEnrollmentStatus(requiredString(body.enrollmentId, "Choose a student"), status);
    return { ok: true };
  })();
}
