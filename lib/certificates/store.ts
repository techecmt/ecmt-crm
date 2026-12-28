import "server-only";

import { createClient } from "@/lib/supabase/server";

/**
 * Data access for the certificates module.
 *
 * Every query runs as the signed-in user, so the cert_* RLS policies decide
 * what they can see and change (roles in cert_user_roles via cert_can()).
 */

export type IdType = "passport" | "nric" | "fin";
export type EnrollmentResult = "pass" | "fail" | "pending" | "withdrawn";

export interface CertScope {
  active: boolean;
  all_colleges: boolean;
  colleges: string[];
  roles: string[];
  permissions: string[];
}

export interface CertCourse {
  id: string;
  college_id: string;
  code: string;
  title: string;
  is_graded: boolean;
  number_pattern: string;
  is_active: boolean;
}

export interface CertBatch {
  id: string;
  course_id: string;
  code: string;
  label: string | null;
  start_date: string | null;
  end_date: string | null;
  is_active: boolean;
  created_at: string;
}

export type ApprovalStatus = "draft" | "submitted" | "approved" | "returned";
export type ApprovalAction = "submit" | "approve" | "return";

/** Submitted and approved students cannot be edited; the database enforces this too. */
function isLocked(status: ApprovalStatus): boolean {
  return status === "submitted" || status === "approved";
}

export interface RosterRow {
  enrollment_id: string;
  intake_id: string;
  student_id: string;
  enrollment_status: "active" | "completed" | "withdrawn";
  locked_certificate_no: string | null;
  certificate_seq: number | null;
  full_name: string;
  name_on_certificate: string | null;
  print_id_type: string;
  printed_id: string | null;
  subject_count: number;
  graded_count: number;
  result: EnrollmentResult | null;
  issue_id: string | null;
  issued_certificate_no: string | null;
  issue_status: "issued" | "revoked" | null;
  issued_at: string | null;
  approval_status: ApprovalStatus;
  submitted_at: string | null;
  submitted_by_name: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
}

export interface NewStudentInput {
  fullName: string;
  nameOnCertificate?: string | null;
  idType: IdType;
  idNumber: string;
}

function fail(error: { message: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

export function normalizeIdNumber(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidIdNumber(value: string): boolean {
  return /^[A-Z0-9][A-Z0-9-]{3,24}$/.test(value);
}

export async function getCertScope(): Promise<CertScope> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cert_scope");
  if (error) fail(error, "Could not read certificate access");
  const scope = (data ?? {}) as Partial<CertScope>;
  return {
    active: Boolean(scope.active),
    all_colleges: Boolean(scope.all_colleges),
    colleges: scope.colleges ?? [],
    roles: scope.roles ?? [],
    permissions: scope.permissions ?? [],
  };
}

async function audit(action: string, collegeId: string | null, entity: string, entityId: string, detail: object) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  // Audit failures must not undo the change the user just made.
  await supabase.from("cert_audit_log").insert({
    actor_id: user.id,
    college_id: collegeId,
    action,
    entity,
    entity_id: entityId,
    detail: { ...detail, source: "crm" },
  });
}

// ---------------------------------------------------------------- colleges / courses

export async function listCertColleges(): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data: courses, error } = await supabase.from("cert_courses").select("college_id");
  if (error) fail(error, "Could not load courses");
  const ids = [...new Set((courses ?? []).map((row) => row.college_id as string))];
  if (ids.length === 0) return [];
  const { data, error: collegeError } = await supabase
    .from("colleges")
    .select("id, name")
    .in("id", ids)
    .order("name");
  if (collegeError) fail(collegeError, "Could not load colleges");
  return (data ?? []) as { id: string; name: string }[];
}

export async function listCourses(collegeId: string): Promise<CertCourse[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_courses")
    .select("id, college_id, code, title, is_graded, number_pattern, is_active")
    .eq("college_id", collegeId)
    .eq("is_active", true)
    .order("title");
  if (error) fail(error, "Could not load courses");
  return (data ?? []) as CertCourse[];
}

async function getCourse(courseId: string): Promise<CertCourse> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_courses")
    .select("id, college_id, code, title, is_graded, number_pattern, is_active")
    .eq("id", courseId)
    .maybeSingle();
  if (error || !data) fail(error, "Course not found");
  return data as CertCourse;
}

// ---------------------------------------------------------------- batches

export async function listBatches(courseId: string): Promise<(CertBatch & { student_count: number })[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_intakes")
    .select("id, course_id, code, label, start_date, end_date, is_active, created_at, cert_enrollments(count)")
    .eq("course_id", courseId)
    .order("start_date", { ascending: false, nullsFirst: false });
  if (error) fail(error, "Could not load batches");
  return (data ?? []).map((row) => {
    const { cert_enrollments: counts, ...batch } = row as CertBatch & {
      cert_enrollments: { count: number }[] | null;
    };
    return { ...batch, student_count: counts?.[0]?.count ?? 0 };
  });
}

export async function createBatch(input: {
  courseId: string;
  code: string;
  label?: string | null;
  startDate: string;
  endDate: string;
}): Promise<CertBatch> {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code)) {
    throw new Error("Batch number can use letters, numbers and dashes only");
  }
  if (!input.startDate || !input.endDate) throw new Error("Choose the course start and end dates");
  if (input.endDate < input.startDate) throw new Error("End date is before the start date");

  const course = await getCourse(input.courseId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_intakes")
    .insert({
      course_id: input.courseId,
      code,
      label: input.label?.trim() || `${course.code}-${code}`,
      start_date: input.startDate,
      end_date: input.endDate,
    })
    .select("id, course_id, code, label, start_date, end_date, is_active, created_at")
    .single();
  if (error) {
    if (error.code === "23505") throw new Error(`Batch ${code} already exists for ${course.code}`);
    fail(error, "Could not create the batch");
  }
  await audit("batch.created", course.college_id, "cert_intake", data.id, { code, course: course.code });
  return data as CertBatch;
}

// ---------------------------------------------------------------- roster

export async function getRoster(intakeId: string): Promise<RosterRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_batch_roster")
    .select("*")
    .eq("intake_id", intakeId)
    .order("certificate_seq", { ascending: true, nullsFirst: false });
  if (error) fail(error, "Could not load the batch");
  return (data ?? []) as RosterRow[];
}

export interface AddStudentResult {
  fullName: string;
  idNumber: string;
  ok: boolean;
  certificateNo?: string | null;
  note?: string;
  error?: string;
}

/**
 * Adds students to a batch. A student is matched by their ID number within the
 * college, so the same person keeps one record across courses. The database
 * locks the certificate number as each enrollment is created.
 */
export async function addStudentsToBatch(intakeId: string, students: NewStudentInput[]): Promise<AddStudentResult[]> {
  const supabase = await createClient();
  const { data: intake, error: intakeError } = await supabase
    .from("cert_intakes")
    .select("id, code, course_id, cert_courses(college_id, code)")
    .eq("id", intakeId)
    .maybeSingle();
  if (intakeError || !intake) fail(intakeError, "Batch not found");
  const course = (intake as unknown as { cert_courses: { college_id: string; code: string } }).cert_courses;
  const collegeId = course.college_id;

  const results: AddStudentResult[] = [];
  for (const input of students) {
    const fullName = input.fullName.replace(/\s+/g, " ").trim();
    const idNumber = normalizeIdNumber(input.idNumber);
    const row: AddStudentResult = { fullName, idNumber, ok: false };
    results.push(row);

    if (!fullName) {
      row.error = "Name is missing";
      continue;
    }
    if (!isValidIdNumber(idNumber)) {
      row.error = "ID number should be 4–25 letters or digits";
      continue;
    }

    try {
      const idColumn = input.idType === "passport" ? "passport_no" : "nric";
      const { data: existing, error: findError } = await supabase
        .from("cert_students")
        .select("id, full_name")
        .eq("college_id", collegeId)
        .ilike(idColumn, idNumber)
        .maybeSingle();
      if (findError) throw new Error(findError.message);

      let studentId = existing?.id as string | undefined;
      if (existing && existing.full_name.toLowerCase() !== fullName.toLowerCase()) {
        row.note = `ID already belongs to ${existing.full_name}; used that record`;
      }
      if (!studentId) {
        const { data: created, error: createError } = await supabase
          .from("cert_students")
          .insert({
            college_id: collegeId,
            full_name: fullName,
            name_on_certificate: input.nameOnCertificate?.trim() || null,
            print_id_type: input.idType,
            [idColumn]: idNumber,
          })
          .select("id")
          .single();
        if (createError) throw new Error(createError.message);
        studentId = created.id as string;
      }

      const { data: enrollment, error: enrollError } = await supabase
        .from("cert_enrollments")
        .insert({ student_id: studentId, intake_id: intakeId, status: "active" })
        .select("id, certificate_no")
        .single();
      if (enrollError) {
        if (enrollError.code === "23505") throw new Error("Already in this batch");
        throw new Error(enrollError.message);
      }
      row.ok = true;
      row.certificateNo = enrollment.certificate_no as string | null;
      await audit("student.enrolled", collegeId, "cert_enrollment", enrollment.id, {
        certificate_no: enrollment.certificate_no,
        batch: intake.code,
        course: course.code,
      });
    } catch (error) {
      row.error = error instanceof Error ? error.message : "Could not add the student";
    }
  }
  return results;
}

export async function setEnrollmentStatus(
  enrollmentId: string,
  status: "active" | "completed" | "withdrawn",
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("cert_enrollments")
    .update({ status, completed_on: status === "completed" ? new Date().toISOString().slice(0, 10) : null })
    .eq("id", enrollmentId);
  if (error) fail(error, "Could not update the student");
}

/** Corrects a student's name. It is printed on every certificate they get. */
export async function renameStudent(enrollmentId: string, name: string): Promise<void> {
  const fullName = name.replace(/\s+/g, " ").trim();
  if (!fullName) throw new Error("Enter the student's name");
  if (fullName.length > 120) throw new Error("The name is too long");
  const { row, locked } = await loadEnrollmentContext(enrollmentId);
  if (locked) throw new Error("This student is locked. An approver can send them back to fix the name");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_students")
    .update({ full_name: fullName, name_on_certificate: null })
    .eq("id", row.student_id)
    .select("id, college_id")
    .maybeSingle();
  if (error || !data) fail(error, "You cannot change this student");
  await audit("student.renamed", data.college_id as string, "cert_student", data.id as string, {
    old_name: row.cert_students.full_name,
    new_name: fullName,
  });
}

// ---------------------------------------------------------------- approval

/** Submit, approve or send back. The database checks who may, and changes all of them or none. */
export async function setApproval(
  enrollmentIds: string[],
  action: ApprovalAction,
  note: string | null,
): Promise<{ changed: number }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cert_set_approval", {
    p_enrollment_ids: enrollmentIds,
    p_action: action,
    p_note: note,
  });
  if (error) fail(error, "Could not change the approval");
  return { changed: data as number };
}

export interface ApprovalQueueItem {
  intakeId: string;
  collegeId: string;
  batch: string;
  submitted: number;
  returned: number;
}

/** Batches, in every college the user can see, with students waiting for approval or sent back. */
export async function approvalQueue(): Promise<ApprovalQueueItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_enrollments")
    .select("approval_status, intake_id, cert_intakes!inner(code, cert_courses!inner(code, college_id))")
    .in("approval_status", ["submitted", "returned"]);
  if (error) fail(error, "Could not load the approvals");
  const items = new Map<string, ApprovalQueueItem>();
  for (const row of (data ?? []) as unknown as {
    approval_status: "submitted" | "returned";
    intake_id: string;
    cert_intakes: { code: string; cert_courses: { code: string; college_id: string } };
  }[]) {
    const course = row.cert_intakes.cert_courses;
    const item = items.get(row.intake_id) ?? {
      intakeId: row.intake_id,
      collegeId: course.college_id,
      batch: `${course.code}-${row.cert_intakes.code}`,
      submitted: 0,
      returned: 0,
    };
    item[row.approval_status] += 1;
    items.set(row.intake_id, item);
  }
  return [...items.values()].sort((a, b) => a.batch.localeCompare(b.batch));
}

// ---------------------------------------------------------------- grades

export interface GradeSheet {
  enrollmentId: string;
  studentName: string;
  certificateNo: string | null;
  isGraded: boolean;
  grades: string[];
  passGrades: string[];
  subjects: { id: string; code: string; name: string; grade: string | null }[];
  locked: boolean;
}

async function gradeScaleFor(course: { grade_scale_id: string | null; college_id: string }) {
  const supabase = await createClient();
  if (course.grade_scale_id) {
    const { data } = await supabase
      .from("cert_grade_scales")
      .select("grades, pass_grades")
      .eq("id", course.grade_scale_id)
      .maybeSingle();
    if (data) return data as { grades: string[]; pass_grades: string[] };
  }
  const { data } = await supabase
    .from("cert_grade_scales")
    .select("grades, pass_grades, college_id")
    .eq("is_default", true);
  const scales = (data ?? []) as { grades: string[]; pass_grades: string[]; college_id: string | null }[];
  return (
    scales.find((scale) => scale.college_id === course.college_id) ??
    scales.find((scale) => scale.college_id === null) ?? { grades: [], pass_grades: [] }
  );
}

async function loadEnrollmentContext(enrollmentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_enrollments")
    .select(
      "id, certificate_no, student_id, approval_status, cert_students(full_name), cert_intakes(course_id, cert_courses(id, college_id, is_graded, grade_scale_id))",
    )
    .eq("id", enrollmentId)
    .maybeSingle();
  if (error || !data) fail(error, "Student not found in this batch");
  const row = data as unknown as {
    id: string;
    certificate_no: string | null;
    student_id: string;
    approval_status: ApprovalStatus;
    cert_students: { full_name: string };
    cert_intakes: {
      course_id: string;
      cert_courses: { id: string; college_id: string; is_graded: boolean; grade_scale_id: string | null };
    };
  };
  const { data: issue } = await supabase
    .from("cert_issues")
    .select("id")
    .eq("enrollment_id", enrollmentId)
    .maybeSingle();
  return {
    row,
    course: row.cert_intakes.cert_courses,
    issued: Boolean(issue),
    locked: Boolean(issue) || isLocked(row.approval_status),
  };
}

export async function getGradeSheet(enrollmentId: string): Promise<GradeSheet> {
  const { row, course, locked } = await loadEnrollmentContext(enrollmentId);
  const supabase = await createClient();
  const [{ data: subjects, error: subjectError }, { data: grades, error: gradeError }, scale] = await Promise.all([
    supabase
      .from("cert_subjects")
      .select("id, code, name")
      .eq("course_id", course.id)
      .eq("is_active", true)
      .order("sort_order"),
    supabase.from("cert_enrollment_grades").select("subject_id, grade").eq("enrollment_id", enrollmentId),
    gradeScaleFor(course),
  ]);
  if (subjectError) fail(subjectError, "Could not load subjects");
  if (gradeError) fail(gradeError, "Could not load grades");
  const bySubject = new Map((grades ?? []).map((g) => [g.subject_id as string, g.grade as string]));
  return {
    enrollmentId,
    studentName: row.cert_students.full_name,
    certificateNo: row.certificate_no,
    isGraded: course.is_graded,
    grades: scale.grades,
    passGrades: scale.pass_grades,
    subjects: (subjects ?? []).map((s) => ({
      id: s.id as string,
      code: s.code as string,
      name: s.name as string,
      grade: bySubject.get(s.id as string) ?? null,
    })),
    locked,
  };
}

/** Saves grades for one student. A null grade clears that subject. */
export async function saveGrades(enrollmentId: string, grades: Record<string, string | null>): Promise<void> {
  const sheet = await getGradeSheet(enrollmentId);
  if (sheet.locked) throw new Error("Grades are locked once a student is submitted for approval");
  const allowed = new Set(sheet.grades.map((g) => g.toUpperCase()));
  const subjectIds = new Set(sheet.subjects.map((s) => s.id));

  const upserts: { enrollment_id: string; subject_id: string; grade: string }[] = [];
  const clears: string[] = [];
  for (const [subjectId, value] of Object.entries(grades)) {
    if (!subjectIds.has(subjectId)) throw new Error("A subject does not belong to this course");
    const grade = value?.trim().toUpperCase() ?? "";
    if (!grade) clears.push(subjectId);
    else if (!allowed.has(grade)) throw new Error(`${grade} is not on the grade scale`);
    else upserts.push({ enrollment_id: enrollmentId, subject_id: subjectId, grade });
  }

  const supabase = await createClient();
  if (upserts.length > 0) {
    const { error } = await supabase
      .from("cert_enrollment_grades")
      .upsert(upserts, { onConflict: "enrollment_id,subject_id" });
    if (error) fail(error, "Could not save grades");
  }
  if (clears.length > 0) {
    const { error } = await supabase
      .from("cert_enrollment_grades")
      .delete()
      .eq("enrollment_id", enrollmentId)
      .in("subject_id", clears);
    if (error) fail(error, "Could not clear grades");
  }
}

// ---------------------------------------------------------------- college overview

export interface BatchProgress {
  students: number;
  pending: number;
  passed: number;
  failed: number;
  withdrawn: number;
  issued: number;
  /** Passed, not submitted yet. */
  toSubmit: number;
  /** Waiting for an approver. */
  submitted: number;
  /** Sent back by an approver. */
  returned: number;
  /** Approved, not yet issued. */
  ready: number;
}

export interface CollegeBatch extends CertBatch {
  course: Pick<CertCourse, "id" | "code" | "title" | "is_graded" | "number_pattern">;
  progress: BatchProgress;
}

function emptyProgress(): BatchProgress {
  return { students: 0, pending: 0, passed: 0, failed: 0, withdrawn: 0, issued: 0, toSubmit: 0, submitted: 0, returned: 0, ready: 0 };
}

/** Every batch of a college with how far each one has got. */
export async function listCollegeBatches(collegeId: string): Promise<CollegeBatch[]> {
  const supabase = await createClient();
  const [{ data: intakes, error: intakeError }, { data: roster, error: rosterError }] = await Promise.all([
    supabase
      .from("cert_intakes")
      .select(
        "id, course_id, code, label, start_date, end_date, is_active, created_at, cert_courses!inner(id, code, title, is_graded, number_pattern, college_id)",
      )
      .eq("cert_courses.college_id", collegeId)
      .order("start_date", { ascending: false, nullsFirst: false }),
    supabase
      .from("cert_batch_roster")
      .select("intake_id, result, issue_id, approval_status")
      .eq("college_id", collegeId),
  ]);
  if (intakeError) fail(intakeError, "Could not load batches");
  if (rosterError) fail(rosterError, "Could not load batch progress");

  const progress = new Map<string, BatchProgress>();
  for (const row of roster ?? []) {
    const p = progress.get(row.intake_id as string) ?? emptyProgress();
    p.students += 1;
    if (row.issue_id) p.issued += 1;
    else if (row.approval_status === "approved") p.ready += 1;
    else if (row.approval_status === "submitted") p.submitted += 1;
    else if (row.approval_status === "returned") p.returned += 1;
    else if (row.result === "pass") p.toSubmit += 1;
    switch (row.result) {
      case "pass":
        p.passed += 1;
        break;
      case "fail":
        p.failed += 1;
        break;
      case "withdrawn":
        p.withdrawn += 1;
        break;
      default:
        p.pending += 1;
    }
    progress.set(row.intake_id as string, p);
  }

  return (intakes ?? []).map((row) => {
    const { cert_courses: course, ...batch } = row as unknown as CertBatch & {
      cert_courses: CollegeBatch["course"] & { college_id: string };
    };
    return {
      ...batch,
      course: {
        id: course.id,
        code: course.code,
        title: course.title,
        is_graded: course.is_graded,
        number_pattern: course.number_pattern,
      },
      progress: progress.get(batch.id) ?? emptyProgress(),
    };
  });
}

// ---------------------------------------------------------------- whole-batch grade grid

export interface GradeGrid {
  intakeId: string;
  subjects: { id: string; code: string; name: string }[];
  grades: string[];
  passGrades: string[];
  rows: {
    enrollmentId: string;
    fullName: string;
    certificateNo: string | null;
    status: string;
    locked: boolean;
    grades: Record<string, string | null>;
  }[];
}

export async function getBatchGradeGrid(intakeId: string): Promise<GradeGrid> {
  const supabase = await createClient();
  const { data: intake, error: intakeError } = await supabase
    .from("cert_intakes")
    .select("id, cert_courses(id, college_id, grade_scale_id)")
    .eq("id", intakeId)
    .maybeSingle();
  if (intakeError || !intake) fail(intakeError, "Batch not found");
  const course = (intake as unknown as {
    cert_courses: { id: string; college_id: string; grade_scale_id: string | null };
  }).cert_courses;

  const [{ data: subjects, error: subjectError }, roster, scale] = await Promise.all([
    supabase
      .from("cert_subjects")
      .select("id, code, name")
      .eq("course_id", course.id)
      .eq("is_active", true)
      .order("sort_order"),
    getRoster(intakeId),
    gradeScaleFor(course),
  ]);
  if (subjectError) fail(subjectError, "Could not load subjects");

  const ids = roster.map((r) => r.enrollment_id);
  const { data: grades, error: gradeError } = ids.length
    ? await supabase.from("cert_enrollment_grades").select("enrollment_id, subject_id, grade").in("enrollment_id", ids)
    : { data: [], error: null };
  if (gradeError) fail(gradeError, "Could not load grades");

  const byEnrollment = new Map<string, Record<string, string | null>>();
  for (const g of grades ?? []) {
    const map = byEnrollment.get(g.enrollment_id as string) ?? {};
    map[g.subject_id as string] = g.grade as string;
    byEnrollment.set(g.enrollment_id as string, map);
  }

  return {
    intakeId,
    subjects: (subjects ?? []) as GradeGrid["subjects"],
    grades: scale.grades,
    passGrades: scale.pass_grades,
    rows: roster.map((r) => ({
      enrollmentId: r.enrollment_id,
      fullName: r.full_name,
      certificateNo: r.locked_certificate_no,
      status: r.enrollment_status,
      locked: Boolean(r.issue_id) || isLocked(r.approval_status),
      grades: byEnrollment.get(r.enrollment_id) ?? {},
    })),
  };
}

/** Saves changed cells of the grid. Students already issued are refused. */
export async function saveBatchGrades(
  intakeId: string,
  changes: { enrollmentId: string; subjectId: string; grade: string | null }[],
): Promise<{ saved: number; errors: string[] }> {
  const roster = await getRoster(intakeId);
  const inBatch = new Map(roster.map((r) => [r.enrollment_id, r]));
  const grouped = new Map<string, Record<string, string | null>>();
  for (const change of changes) {
    if (!inBatch.has(change.enrollmentId)) throw new Error("A student is not in this batch");
    const map = grouped.get(change.enrollmentId) ?? {};
    map[change.subjectId] = change.grade;
    grouped.set(change.enrollmentId, map);
  }

  let saved = 0;
  const errors: string[] = [];
  for (const [enrollmentId, grades] of grouped) {
    try {
      await saveGrades(enrollmentId, grades);
      saved += 1;
    } catch (error) {
      errors.push(`${inBatch.get(enrollmentId)?.full_name}: ${error instanceof Error ? error.message : "not saved"}`);
    }
  }
  return { saved, errors };
}
