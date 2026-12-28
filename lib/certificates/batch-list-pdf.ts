import "server-only";

import {
  onBatchList,
  renderBatchListHtml,
  type BatchListKind,
  type BatchListStudents,
  type Signatory,
} from "@/lib/certificates/batch-list";
import { collegeLogo } from "@/lib/certificates/logos";
import { convertHtmlToPdf } from "@/lib/certificates/pdf";
import { getBatchGradeGrid, getRoster } from "@/lib/certificates/store";
import { singaporeDate } from "@/lib/certificates/template-data";
import { createClient } from "@/lib/supabase/server";

export interface BatchListInput {
  intakeId: string;
  kind: BatchListKind;
  students: BatchListStudents;
  /** yyyy-mm-dd */
  date: string;
  preparedBy: Signatory;
  approvedBy: Signatory;
}

/** Builds a batch's graduates or collection list from the current records. Nothing is stored. */
export async function batchListPdf(input: BatchListInput): Promise<Uint8Array> {
  const supabase = await createClient();
  const { data: intake, error } = await supabase
    .from("cert_intakes")
    .select("code, start_date, end_date, cert_courses(title, college_id, is_graded)")
    .eq("id", input.intakeId)
    .maybeSingle();
  if (error || !intake) throw new Error(error?.message || "Batch not found");
  const course = (intake as unknown as { cert_courses: { title: string; college_id: string; is_graded: boolean } })
    .cert_courses;

  const [{ data: college }, roster, grid] = await Promise.all([
    supabase.from("colleges").select("name").eq("id", course.college_id).maybeSingle(),
    getRoster(input.intakeId),
    course.is_graded ? getBatchGradeGrid(input.intakeId) : null,
  ]);
  const rows = roster.filter((r) => onBatchList(r, input.students));
  if (rows.length === 0) throw new Error("No students to put on this list");

  const { data: ids, error: idError } = await supabase
    .from("cert_students")
    .select("id, nric, passport_no")
    .in(
      "id",
      rows.map((r) => r.student_id),
    );
  if (idError) throw new Error(idError.message);
  const idsByStudent = new Map((ids ?? []).map((s) => [s.id as string, s]));
  const gradesByEnrollment = new Map((grid?.rows ?? []).map((r) => [r.enrollmentId, r.grades]));
  const subjects = grid?.subjects ?? [];

  return convertHtmlToPdf(
    renderBatchListHtml({
      kind: input.kind,
      logo: collegeLogo((college?.name as string | undefined) ?? ""),
      courseTitle: course.title,
      intake: intake.code as string,
      date: input.date,
      startDate: intake.start_date as string | null,
      endDate: intake.end_date as string | null,
      subjects,
      preparedBy: input.preparedBy,
      approvedBy: input.approvedBy,
      rows: rows.map((r) => {
        const student = idsByStudent.get(r.student_id);
        const grades = gradesByEnrollment.get(r.enrollment_id) ?? {};
        return {
          certificateNo: r.issued_certificate_no ?? r.locked_certificate_no,
          name: r.name_on_certificate?.trim() || r.full_name,
          fin: (student?.nric as string | null | undefined) ?? null,
          passport: (student?.passport_no as string | null | undefined) ?? null,
          certificateDate: r.issued_at ? singaporeDate(r.issued_at) : null,
          grades: Object.fromEntries(subjects.map((s) => [s.code, grades[s.id] ?? null])),
        };
      }),
    }),
  );
}
