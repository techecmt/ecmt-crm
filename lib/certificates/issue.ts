import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { convertDocxToPdf } from "./pdf";
import { formatCertificateDate, issuedAtFor, singaporeDate, type IssueSnapshot, type TemplateKind } from "./template-data";
import {
  CERTIFICATES_BUCKET,
  DOCX_TYPE,
  downloadTemplateFile,
  fillTemplate,
  loadTemplateFields,
} from "./template-files";

export interface IssueResult {
  enrollmentId: string;
  ok: boolean;
  certificateNo?: string;
  error?: string;
}

interface TemplateRow {
  id: string;
  kind: TemplateKind;
  course_id: string | null;
  storage_path: string;
  revision: number;
}

/** Course-specific template first, then the college-wide one. */
async function pickTemplate(collegeId: string, courseId: string, kind: TemplateKind): Promise<TemplateRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_templates")
    .select("id, kind, course_id, storage_path, revision, updated_at")
    .eq("college_id", collegeId)
    .eq("kind", kind)
    .eq("status", "ready")
    .eq("is_active", true)
    .or(`course_id.eq.${courseId},course_id.is.null`)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as TemplateRow[];
  return rows.find((row) => row.course_id === courseId) ?? rows.find((row) => row.course_id === null) ?? null;
}

async function renderTemplate(template: TemplateRow, snapshot: IssueSnapshot) {
  const source = await downloadTemplateFile(template.storage_path);
  const fields = await loadTemplateFields(template.id);
  const docx = fillTemplate(source, fields, snapshot, template.kind === "marksheet" ? "mark sheet" : "certificate");
  const pdf = await convertDocxToPdf(docx, `${template.kind}.docx`);
  return { docx, pdf };
}

/** printedName replaces the student's saved name on the certificate. */
async function buildSnapshot(enrollmentId: string, issuedAt: string, verificationCode: string, printedName?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_enrollments")
    .select(
      `id, certificate_no, student_id,
       cert_students(id, college_id, full_name, name_on_certificate, nric, passport_no, print_id_type),
       cert_intakes(id, code, label, start_date, end_date,
         cert_courses(id, college_id, code, title, title_on_certificate, is_graded))`,
    )
    .eq("id", enrollmentId)
    .maybeSingle();
  if (error || !data) throw new Error(error?.message || "Student not found");

  type Row = {
    id: string;
    certificate_no: string | null;
    cert_students: {
      id: string;
      college_id: string;
      full_name: string;
      name_on_certificate: string | null;
      nric: string | null;
      passport_no: string | null;
      print_id_type: string;
    };
    cert_intakes: {
      id: string;
      code: string;
      label: string | null;
      start_date: string | null;
      end_date: string | null;
      cert_courses: {
        id: string;
        college_id: string;
        code: string;
        title: string;
        title_on_certificate: string | null;
        is_graded: boolean;
      };
    };
  };
  const row = data as unknown as Row;
  const student = row.cert_students;
  const intake = row.cert_intakes;
  const course = intake.cert_courses;
  if (!row.certificate_no) throw new Error("This student has no locked certificate number");

  const [{ data: subjects }, { data: grades }, { data: college }] = await Promise.all([
    supabase
      .from("cert_subjects")
      .select("id, code, name")
      .eq("course_id", course.id)
      .eq("is_active", true)
      .order("sort_order"),
    supabase.from("cert_enrollment_grades").select("subject_id, grade").eq("enrollment_id", enrollmentId),
    supabase.from("colleges").select("id, name").eq("id", course.college_id).maybeSingle(),
  ]);
  const gradeBySubject = new Map((grades ?? []).map((g) => [g.subject_id as string, g.grade as string]));

  const nameOnCertificate = printedName || student.name_on_certificate || student.full_name;
  const identity =
    student.print_id_type === "passport"
      ? student.passport_no ?? ""
      : student.print_id_type === "nric" || student.print_id_type === "fin"
        ? student.nric ?? ""
        : student.passport_no ?? student.nric ?? "";

  const snapshot: IssueSnapshot = {
    full_name: student.full_name,
    name_on_certificate: nameOnCertificate,
    course_title: course.title_on_certificate || course.title,
    start_date_label: formatCertificateDate(intake.start_date, null),
    end_date_label: formatCertificateDate(intake.end_date, null),
    issue: { certificateNo: row.certificate_no, verificationCode, issuedAt },
    student: {
      id: student.id,
      fullName: student.full_name,
      nameOnCertificate,
      identity: identity.replace(/\s+/g, "").toUpperCase(),
      identityType: student.print_id_type,
      nric: student.nric ?? "",
      passportNo: student.passport_no ?? "",
    },
    course: {
      id: course.id,
      code: course.code,
      title: course.title,
      titleOnCertificate: course.title_on_certificate || course.title,
    },
    intake: {
      id: intake.id,
      code: intake.code,
      label: intake.label ?? "",
      startDate: intake.start_date,
      endDate: intake.end_date,
    },
    institution: { id: course.college_id, name: (college?.name as string) ?? "" },
    modules: (subjects ?? []).map((s) => ({
      code: s.code as string,
      name: s.name as string,
      grade: gradeBySubject.get(s.id as string) ?? null,
    })),
  };
  return { snapshot, studentId: student.id, intakeId: intake.id, course };
}

function safeFileName(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "_");
}

type SnapshotCourse = Awaited<ReturnType<typeof buildSnapshot>>["course"];

function documentKinds(course: SnapshotCourse): TemplateKind[] {
  return course.is_graded ? ["certificate", "marksheet"] : ["certificate"];
}

async function renderDocument(snapshot: IssueSnapshot, course: SnapshotCourse, kind: TemplateKind) {
  const template = await pickTemplate(course.college_id, course.id, kind);
  if (!template) throw new Error(`No ${kind === "marksheet" ? "mark sheet" : "certificate"} template for ${course.code}`);
  return { templateId: template.id, ...(await renderTemplate(template, snapshot)) };
}

/**
 * Renders and stores every document of one version. Stored paths are added to
 * `uploaded` as they are written, so the caller can remove them on failure.
 */
async function createDocuments(snapshot: IssueSnapshot, course: SnapshotCourse, folder: string, uploaded: string[]) {
  const admin = createAdminClient();
  const templateIds: Record<string, string> = {};
  const files: object[] = [];
  for (const kind of documentKinds(course)) {
    const { templateId, docx, pdf } = await renderDocument(snapshot, course, kind);
    templateIds[kind] = templateId;
    const baseName = safeFileName(`${snapshot.issue.certificateNo}-${kind}`);
    for (const [format, bytes, contentType] of [
      ["pdf", pdf, "application/pdf"],
      ["docx", docx, DOCX_TYPE],
    ] as const) {
      const path = `${course.college_id}/${folder}/${kind}.${format}`;
      const { error: uploadError } = await admin.storage
        .from(CERTIFICATES_BUCKET)
        .upload(path, bytes, { contentType, upsert: false });
      if (uploadError) throw new Error(`Could not store the ${kind} file: ${uploadError.message}`);
      uploaded.push(path);
      files.push({
        kind,
        format,
        storage_path: path,
        file_name: `${baseName}.${format}`,
        byte_size: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }
  }
  return { templateIds, files };
}

/**
 * Issues one certificate (and mark sheet for graded courses). Already issued
 * ones are refused; see reissueCertificate.
 * issuedAt is the date printed on both documents.
 */
export async function issueCertificate(enrollmentId: string, issuedAt = new Date().toISOString()): Promise<IssueResult> {
  const supabase = await createClient();
  const { data: roster, error: rosterError } = await supabase
    .from("cert_batch_roster")
    .select("result, issue_id, approval_status")
    .eq("enrollment_id", enrollmentId)
    .maybeSingle();
  if (rosterError || !roster) {
    return { enrollmentId, ok: false, error: rosterError?.message || "Student not found" };
  }
  if (roster.issue_id) return { enrollmentId, ok: false, error: "Already issued" };
  if (roster.result !== "pass") {
    return { enrollmentId, ok: false, error: "Only students who passed get a certificate" };
  }
  if (roster.approval_status !== "approved") {
    return { enrollmentId, ok: false, error: "An approver must approve this student first" };
  }

  const issueId = randomUUID();
  const verificationCode = randomBytes(6).toString("hex").toUpperCase();
  const uploaded: string[] = [];
  const admin = createAdminClient();

  try {
    const { snapshot, studentId, intakeId, course } = await buildSnapshot(enrollmentId, issuedAt, verificationCode);

    const { templateIds, files } = await createDocuments(snapshot, course, `${issueId}/v1`, uploaded);

    const { error: recordError } = await supabase.rpc("cert_record_issue", {
      p_issue: {
        id: issueId,
        college_id: course.college_id,
        student_id: studentId,
        course_id: course.id,
        intake_id: intakeId,
        enrollment_id: enrollmentId,
        certificate_no: snapshot.issue.certificateNo,
        verification_code: verificationCode,
        issued_at: issuedAt,
      },
      p_snapshot: snapshot,
      p_template_ids: templateIds,
      p_files: files,
    });
    if (recordError) throw new Error(recordError.message);

    return { enrollmentId, ok: true, certificateNo: snapshot.issue.certificateNo };
  } catch (error) {
    if (uploaded.length > 0) await admin.storage.from(CERTIFICATES_BUCKET).remove(uploaded);
    return {
      enrollmentId,
      ok: false,
      error: error instanceof Error ? error.message : "Could not issue the certificate",
    };
  }
}

/** A name as printed: single spaces, no line breaks. Undefined keeps the saved name. */
function cleanName(value: string | null | undefined): string | undefined {
  const name = value?.replace(/\s+/g, " ").trim();
  if (name && name.length > 120) throw new Error("The name is too long");
  return name || undefined;
}

async function requireIssue(collegeId: string): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cert_can", { p_perm: "issue.create", p_college: collegeId });
  if (error) throw new Error(error.message);
  if (data !== true) throw new Error("You cannot generate certificates for this college");
}

/** The PDF a student would get, with nothing stored or issued. */
export async function previewDocument(input: {
  enrollmentId: string;
  kind: TemplateKind;
  issuedAt: string;
  name?: string | null;
}): Promise<Uint8Array> {
  const { snapshot, course } = await buildSnapshot(input.enrollmentId, input.issuedAt, "PREVIEW", cleanName(input.name));
  await requireIssue(course.college_id);
  if (!documentKinds(course).includes(input.kind)) throw new Error("This course has no mark sheet");
  return (await renderDocument(snapshot, course, input.kind)).pdf;
}

/**
 * Makes a new version of an issued certificate from today's template and
 * student details. The number and verification code stay the same, and earlier
 * versions are kept.
 */
export async function reissueCertificate(input: {
  issueId: string;
  issueDate?: string | null;
  name?: string | null;
  note?: string | null;
}): Promise<{ version: number }> {
  const supabase = await createClient();
  const { data: issue, error } = await supabase
    .from("cert_issues")
    .select("id, college_id, enrollment_id, certificate_no, verification_code, status, current_version, issued_at")
    .eq("id", input.issueId)
    .maybeSingle();
  if (error || !issue) throw new Error(error?.message || "Certificate not found");
  await requireIssue(issue.college_id as string);
  if (issue.status !== "issued") throw new Error("A revoked certificate cannot be regenerated");
  if (!issue.enrollment_id) throw new Error("This certificate is not linked to a batch, so it cannot be regenerated");

  const currentIssuedAt = issue.issued_at as string;
  const issuedAt =
    !input.issueDate || input.issueDate === singaporeDate(currentIssuedAt) ? currentIssuedAt : issuedAtFor(input.issueDate);
  const { snapshot, course } = await buildSnapshot(
    issue.enrollment_id as string,
    issuedAt,
    issue.verification_code as string,
    cleanName(input.name),
  );
  if (snapshot.issue.certificateNo !== issue.certificate_no) throw new Error("The certificate number cannot change");

  const nextVersion = (issue.current_version as number) + 1;
  const uploaded: string[] = [];
  try {
    // The random part keeps two people regenerating at once from sharing files.
    const folder = `${issue.id}/v${nextVersion}-${randomBytes(4).toString("hex")}`;
    const { templateIds, files } = await createDocuments(snapshot, course, folder, uploaded);
    const { data: version, error: recordError } = await supabase.rpc("cert_record_reissue", {
      p_issue_id: issue.id,
      p_expected_version: issue.current_version,
      p_issued_at: issuedAt,
      p_snapshot: snapshot,
      p_template_ids: templateIds,
      p_files: files,
      p_note: input.note?.trim().slice(0, 500) || null,
    });
    if (recordError) throw new Error(recordError.message);
    return { version: version as number };
  } catch (cause) {
    if (uploaded.length > 0) await createAdminClient().storage.from(CERTIFICATES_BUCKET).remove(uploaded);
    throw cause;
  }
}

export interface IssuedFile {
  id: string;
  kind: string;
  format: string;
  file_name: string;
  url: string;
}

export interface IssuedVersion {
  version: number;
  createdAt: string;
  note: string | null;
  name: string;
  issueDate: string;
  files: IssuedFile[];
}

/** Every version of a certificate, newest first, with short-lived links (RLS checks access). */
export async function issuedVersions(issueId: string): Promise<{ current: number; versions: IssuedVersion[] }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_issues")
    .select(
      `id, current_version, issued_at, cert_issue_versions(version, created_at, note,
         name:snapshot->>name_on_certificate, issuedAt:snapshot->issue->>issuedAt,
         cert_issue_files(id, kind, format, file_name, storage_path))`,
    )
    .eq("id", issueId)
    .maybeSingle();
  if (error || !data) throw new Error(error?.message || "Certificate not found");

  const issue = data as unknown as {
    current_version: number;
    issued_at: string;
    cert_issue_versions: {
      version: number;
      created_at: string;
      note: string | null;
      name: string | null;
      issuedAt: string | null;
      cert_issue_files: { id: string; kind: string; format: string; file_name: string; storage_path: string }[];
    }[];
  };
  const storage = createAdminClient().storage.from(CERTIFICATES_BUCKET);
  const versions = await Promise.all(
    issue.cert_issue_versions.map(async (v) => {
      const files = await Promise.all(
        v.cert_issue_files.map(async ({ storage_path, ...file }) => {
          const signed = await storage.createSignedUrl(storage_path, 300, { download: file.file_name });
          return signed.data?.signedUrl ? { ...file, url: signed.data.signedUrl } : null;
        }),
      );
      return {
        version: v.version,
        createdAt: v.created_at,
        note: v.note,
        name: v.name ?? "",
        issueDate: singaporeDate(v.issuedAt ?? issue.issued_at),
        files: files
          .filter((f) => f !== null)
          .sort((a, b) => a.kind.localeCompare(b.kind) || b.format.localeCompare(a.format)),
      };
    }),
  );
  return { current: issue.current_version, versions: versions.sort((a, b) => b.version - a.version) };
}
