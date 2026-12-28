/** Browser-side helpers and shapes shared by the certificates screens. */

export type IdType = "passport" | "nric" | "fin";
export type EnrollmentResult = "pass" | "fail" | "pending" | "withdrawn";

export interface CertScope {
  active: boolean;
  all_colleges: boolean;
  colleges: string[];
  roles: string[];
  permissions: string[];
}

export interface College {
  id: string;
  name: string;
}

export interface Course {
  id: string;
  college_id: string;
  code: string;
  title: string;
  is_graded: boolean;
  number_pattern: string;
}

export interface Batch {
  id: string;
  course_id: string;
  code: string;
  label: string | null;
  start_date: string | null;
  end_date: string | null;
  student_count: number;
}

export type ApprovalStatus = "draft" | "submitted" | "approved" | "returned";

export interface RosterRow {
  enrollment_id: string;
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

/** A batch with students waiting for approval or sent back. */
export interface ApprovalQueueItem {
  intakeId: string;
  collegeId: string;
  batch: string;
  submitted: number;
  returned: number;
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

export interface IssueResult {
  enrollmentId: string;
  ok: boolean;
  certificateNo?: string;
  error?: string;
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: init?.body instanceof FormData ? init?.headers : { "Content-Type": "application/json", ...init?.headers },
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}

export function can(scope: CertScope | undefined, permission: string): boolean {
  return Boolean(scope?.permissions.includes(permission));
}

const DAY = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric" });

export function formatDay(value: string | null): string {
  if (!value) return "—";
  return DAY.format(new Date(`${value.slice(0, 10)}T00:00:00`));
}

export const ID_TYPE_LABELS: Record<string, string> = {
  passport: "Passport",
  nric: "NRIC",
  fin: "FIN",
  none: "—",
};
