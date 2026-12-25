import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { convertDocxToPdf } from "./pdf";
import { formatCertificateDate, type IssueSnapshot, type TemplateKind } from "./template-data";
import {
  CERTIFICATES_BUCKET,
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

async function buildSnapshot(enrollmentId: string, issuedAt: string, verificationCode: string) {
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

  const identity =
    student.print_id_type === "passport"
      ? student.passport_no ?? ""
      : student.print_id_type === "nric" || student.print_id_type === "fin"
        ? student.nric ?? ""
        : student.passport_no ?? student.nric ?? "";

  const snapshot: IssueSnapshot = {
    full_name: student.full_name,
    name_on_certificate: student.name_on_certificate || student.full_name,
    course_title: course.title_on_certificate || course.title,
    start_date_label: formatCertificateDate(intake.start_date, null),
    end_date_label: formatCertificateDate(intake.end_date, null),
    issue: { certificateNo: row.certificate_no, verificationCode, issuedAt },
    student: {
      id: student.id,
      fullName: student.full_name,
      nameOnCertificate: student.name_on_certificate || student.full_name,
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

/**
 * Issues one certificate (and mark sheet for graded courses). Never re-issues.
 * issuedAt is the date printed on both documents.
 */
export async function issueCertificate(enrollmentId: string, issuedAt = new Date().toISOString()): Promise<IssueResult> {
  const supabase = await createClient();
  const { data: roster, error: rosterError } = await supabase
    .from("cert_batch_roster")
    .select("result, issue_id, locked_certificate_no")
    .eq("enrollment_id", enrollmentId)
    .maybeSingle();
  if (rosterError || !roster) {
    return { enrollmentId, ok: false, error: rosterError?.message || "Student not found" };
  }
  if (roster.issue_id) return { enrollmentId, ok: false, error: "Already issued" };
  if (roster.result !== "pass") {
    return { enrollmentId, ok: false, error: "Only students who passed get a certificate" };
  }

  const issueId = randomUUID();
  const verificationCode = randomBytes(6).toString("hex").toUpperCase();
  const uploaded: string[] = [];
  const admin = createAdminClient();

  try {
    const { snapshot, studentId, intakeId, course } = await buildSnapshot(enrollmentId, issuedAt, verificationCode);

    const kinds: TemplateKind[] = course.is_graded ? ["certificate", "marksheet"] : ["certificate"];
    const templateIds: Record<string, string> = {};
    const files: object[] = [];

    for (const kind of kinds) {
      const template = await pickTemplate(course.college_id, course.id, kind);
      if (!template) throw new Error(`No ${kind === "marksheet" ? "mark sheet" : "certificate"} template for ${course.code}`);
      templateIds[kind] = template.id;

      const { docx, pdf } = await renderTemplate(template, snapshot);
      const baseName = safeFileName(`${snapshot.issue.certificateNo}-${kind}`);
      for (const [format, bytes, contentType] of [
        ["pdf", pdf, "application/pdf"],
        ["docx", docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ] as const) {
        const path = `${course.college_id}/${issueId}/v1/${kind}.${format}`;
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

export interface IssuedFile {
  id: string;
  kind: string;
  format: string;
  file_name: string;
  url: string;
}

/** Short-lived download links for an issue's current files (RLS checks access). */
export async function issuedFileLinks(issueId: string): Promise<IssuedFile[]> {
  const supabase = await createClient();
  const { data: issue, error } = await supabase
    .from("cert_issues")
    .select("id, current_version, cert_issue_versions(id, version, cert_issue_files(id, kind, format, file_name, storage_path))")
    .eq("id", issueId)
    .maybeSingle();
  if (error || !issue) throw new Error(error?.message || "Certificate not found");

  type Version = {
    id: string;
    version: number;
    cert_issue_files: { id: string; kind: string; format: string; file_name: string; storage_path: string }[];
  };
  const row = issue as unknown as { current_version: number; cert_issue_versions: Version[] };
  const version = row.cert_issue_versions.find((v) => v.version === row.current_version);
  if (!version) return [];

  const admin = createAdminClient();
  const links: IssuedFile[] = [];
  for (const file of version.cert_issue_files) {
    const { data } = await admin.storage
      .from(CERTIFICATES_BUCKET)
      .createSignedUrl(file.storage_path, 300, { download: file.file_name });
    if (data?.signedUrl) {
      links.push({ id: file.id, kind: file.kind, format: file.format, file_name: file.file_name, url: data.signedUrl });
    }
  }
  return links.sort((a, b) => a.kind.localeCompare(b.kind) || a.format.localeCompare(b.format));
}
