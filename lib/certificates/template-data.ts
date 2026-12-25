/**
 * Turns an issue snapshot into the values that go into a Word template.
 *
 * A template's placeholders ({{studentName}}, {{grade1}} …) are mapped to a
 * source key in cert_template_fields. Templates without stored fields fall back
 * to KNOWN_PLACEHOLDERS, so a template that uses the standard names works
 * straight after upload.
 *
 * Pure: no I/O, so it can be unit-tested and reused for previews.
 */
import { format as formatDate, parseISO } from "date-fns";

export type TemplateKind = "certificate" | "marksheet";

export interface SnapshotModule {
  code: string;
  name: string;
  grade: string | null;
}

/** Frozen copy of everything printed, stored in cert_issue_versions.snapshot. */
export interface IssueSnapshot {
  // Flat keys read by the public cert_verify() function.
  full_name: string;
  name_on_certificate: string;
  course_title: string;
  start_date_label: string;
  end_date_label: string;

  issue: { certificateNo: string; verificationCode: string; issuedAt: string };
  student: {
    id: string;
    fullName: string;
    nameOnCertificate: string;
    identity: string;
    identityType: string;
    nric: string;
    passportNo: string;
  };
  course: { id: string; code: string; title: string; titleOnCertificate: string };
  intake: { id: string; code: string; label: string; startDate: string | null; endDate: string | null };
  institution: { id: string; name: string };
  modules: SnapshotModule[];
}

export interface TemplateField {
  placeholder: string;
  field_type: "text" | "date" | "grade" | "subject" | "qr" | "image" | "static";
  source_key: string | null;
  format: string | null;
  static_value: string | null;
  subject_index: number | null;
}

export const DEFAULT_DATE_FORMAT = "d MMMM yyyy";
const SINGAPORE = "Asia/Singapore";

/** Strips {{ }} and whitespace: "{{ studentName }}" -> "studentName". */
export function placeholderName(placeholder: string): string {
  return placeholder.replace(/^\s*\{\{\s*|\s*\}\}\s*$/g, "").trim();
}

/** Calendar date (yyyy-mm-dd) of an instant in Singapore. */
export function singaporeDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SINGAPORE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
  return parts;
}

/**
 * The moment to store for a chosen issue date (yyyy-mm-dd): now when it is
 * today in Singapore or not given, otherwise noon in Singapore on that day.
 */
export function issuedAtFor(issueDate: string | null | undefined, now = new Date()): string {
  if (!issueDate || issueDate === singaporeDate(now.toISOString())) return now.toISOString();
  const noon = /^\d{4}-\d{2}-\d{2}$/.test(issueDate) ? new Date(`${issueDate}T12:00:00+08:00`) : null;
  if (!noon || Number.isNaN(noon.getTime()) || singaporeDate(noon.toISOString()) !== issueDate) {
    throw new Error("Choose a valid issue date");
  }
  return noon.toISOString();
}

/**
 * Formats a yyyy-mm-dd date. The format is a date-fns pattern, optionally
 * followed by " upper" (e.g. "d MMMM yyyy upper" -> "5 JANUARY 2026").
 */
export function formatCertificateDate(value: string | null, format: string | null): string {
  if (!value) return "";
  const { pattern, upper } = splitCase(format || DEFAULT_DATE_FORMAT);
  const text = formatDate(parseISO(value.slice(0, 10)), normalizeDatePattern(pattern || DEFAULT_DATE_FORMAT));
  return upper ? text.toUpperCase() : text;
}

/**
 * Word, Excel and Moment write "D MMMM YYYY". In date-fns capital D is the day
 * of the year and capital Y the week-numbering year, which no certificate
 * means, so they are read as day of month and calendar year.
 */
export function normalizeDatePattern(pattern: string): string {
  let quoted = false;
  let out = "";
  for (const char of pattern) {
    if (char === "'") quoted = !quoted;
    out += quoted ? char : char === "D" ? "d" : char === "Y" ? "y" : char;
  }
  return out;
}

function splitCase(format: string): { pattern: string; upper: boolean } {
  const trimmed = format.trim();
  if (/\s*upper$/i.test(trimmed)) {
    return { pattern: trimmed.replace(/\s*upper$/i, "").trim(), upper: true };
  }
  return { pattern: trimmed, upper: false };
}

/**
 * Text formats: "upper" or "lower", and "fit:N", alone or together
 * ("upper fit:40"). fit:N means N characters fit at the template's font size;
 * longer values are printed smaller so they stay on the line.
 */
const TEXT_FORMAT = /^(?:(upper|lower)(?:\s+fit:([1-9]\d*))?|fit:([1-9]\d*))$/i;

function parseTextFormat(format: string | null): { letterCase: string | null; fit: number | null } | null {
  if (!format?.trim()) return { letterCase: null, fit: null };
  const match = TEXT_FORMAT.exec(format.trim());
  if (!match) return null;
  const fit = match[2] ?? match[3];
  return { letterCase: match[1]?.toLowerCase() ?? null, fit: fit ? Number(fit) : null };
}

function applyTextFormat(value: string, format: string | null): string {
  const letterCase = parseTextFormat(format)?.letterCase;
  if (letterCase === "upper") return value.toUpperCase();
  if (letterCase === "lower") return value.toLowerCase();
  return value;
}

/** Placeholder name -> characters that fit at full size, for fields with a "fit:N" format. */
export function fitLimits(fields: TemplateField[]): Record<string, number> {
  const limits: Record<string, number> = {};
  for (const field of fields) {
    const fit = sourceOption(field)?.text ? parseTextFormat(field.format)?.fit : null;
    if (fit) limits[placeholderName(field.placeholder)] = fit;
  }
  return limits;
}

/**
 * Splits a course title at its first " in ":
 * "Advanced Diploma in Civil Engineering" -> "Advanced Diploma" + "Civil Engineering".
 * Null when the title has no such split.
 */
export function splitCourseTitle(title: string): { award: string; subject: string } | null {
  const match = /^(.+?)\s+in\s+(.+)$/i.exec(title.trim());
  return match ? { award: match[1], subject: match[2] } : null;
}

function moduleAt(snapshot: IssueSnapshot, index: number | null): SnapshotModule | undefined {
  if (!index || index < 1) return undefined;
  return snapshot.modules[index - 1];
}

/**
 * Returns the printed value, or null when the source has no value (an unknown
 * source key, or a subject index past the course's subjects).
 */
/** Source names written by the earlier certificate tool, read as today's names. */
const SOURCE_ALIASES: Record<string, string> = {
  "issue.issued_at": "issue.issued_on",
  "student.identity": "student.printed_id",
};

export function canonicalSourceKey(key: string | null): string | null {
  return key ? SOURCE_ALIASES[key] ?? key : key;
}

export function resolveFieldValue(field: TemplateField, snapshot: IssueSnapshot): string | null {
  if (field.field_type === "static") return field.static_value ?? "";

  const key = canonicalSourceKey(field.source_key) ?? "";
  const mod = moduleAt(snapshot, field.subject_index);

  switch (key) {
    case "student.name_on_certificate":
      return applyTextFormat(
        snapshot.student.nameOnCertificate || snapshot.student.fullName,
        field.format,
      );
    case "student.full_name":
      return applyTextFormat(snapshot.student.fullName, field.format);
    case "student.printed_id":
      return applyTextFormat(snapshot.student.identity, field.format);
    case "issue.certificate_no":
      return snapshot.issue.certificateNo;
    case "issue.verification_code":
      return snapshot.issue.verificationCode;
    case "issue.issued_on":
      return formatCertificateDate(singaporeDate(snapshot.issue.issuedAt), field.format);
    case "intake.start_date":
      return formatCertificateDate(snapshot.intake.startDate, field.format);
    case "intake.end_date":
      return formatCertificateDate(snapshot.intake.endDate, field.format);
    case "intake.code":
      return snapshot.intake.code;
    case "intake.label":
      return snapshot.intake.label || snapshot.intake.code;
    case "course.title":
      return applyTextFormat(
        snapshot.course.titleOnCertificate || snapshot.course.title,
        field.format,
      );
    case "course.award":
    case "course.subject": {
      const parts = splitCourseTitle(snapshot.course.titleOnCertificate || snapshot.course.title);
      if (!parts) return null;
      return applyTextFormat(key === "course.award" ? parts.award : parts.subject, field.format);
    }
    case "course.code":
      return snapshot.course.code;
    case "institution.name":
      return snapshot.institution.name;
    case "grade.letter":
      return mod?.grade ?? null;
    case "subject.name":
      return mod ? applyTextFormat(mod.name, field.format) : null;
    case "subject.code":
      return mod ? applyTextFormat(mod.code, field.format) : null;
    default:
      return null;
  }
}

type KnownField = Omit<TemplateField, "placeholder" | "static_value">;

const FIXED_PLACEHOLDERS: Record<string, KnownField> = {
  studentName: { field_type: "text", source_key: "student.name_on_certificate", format: null, subject_index: null },
  fullName: { field_type: "text", source_key: "student.full_name", format: null, subject_index: null },
  passportNo: { field_type: "text", source_key: "student.printed_id", format: null, subject_index: null },
  idNumber: { field_type: "text", source_key: "student.printed_id", format: null, subject_index: null },
  certificateNo: { field_type: "text", source_key: "issue.certificate_no", format: null, subject_index: null },
  verificationCode: { field_type: "text", source_key: "issue.verification_code", format: null, subject_index: null },
  issueDate: { field_type: "date", source_key: "issue.issued_on", format: DEFAULT_DATE_FORMAT, subject_index: null },
  startDate: { field_type: "date", source_key: "intake.start_date", format: DEFAULT_DATE_FORMAT, subject_index: null },
  endDate: { field_type: "date", source_key: "intake.end_date", format: DEFAULT_DATE_FORMAT, subject_index: null },
  courseTitle: { field_type: "text", source_key: "course.title", format: null, subject_index: null },
  awardLevel: { field_type: "text", source_key: "course.award", format: null, subject_index: null },
  courseSubject: { field_type: "text", source_key: "course.subject", format: null, subject_index: null },
  courseCode: { field_type: "text", source_key: "course.code", format: null, subject_index: null },
  batchNo: { field_type: "text", source_key: "intake.code", format: null, subject_index: null },
  institution: { field_type: "text", source_key: "institution.name", format: null, subject_index: null },
};

/** Default mapping for a placeholder name, or null when it is not a standard name. */
export function knownPlaceholder(placeholder: string): TemplateField | null {
  const name = placeholderName(placeholder);
  const fixed = FIXED_PLACEHOLDERS[name];
  if (fixed) return { placeholder: `{{${name}}}`, static_value: null, ...fixed };

  const indexed = /^(grade|subject|subjectCode)(\d+)$/.exec(name);
  if (indexed) {
    const index = Number(indexed[2]);
    const source =
      indexed[1] === "grade" ? "grade.letter" : indexed[1] === "subject" ? "subject.name" : "subject.code";
    return {
      placeholder: `{{${name}}}`,
      field_type: indexed[1] === "grade" ? "grade" : "subject",
      source_key: source,
      format: null,
      static_value: null,
      subject_index: index,
    };
  }
  return null;
}

export const STANDARD_PLACEHOLDERS = [
  ...Object.keys(FIXED_PLACEHOLDERS),
  "grade1…gradeN",
  "subject1…subjectN",
  "subjectCode1…subjectCodeN",
];

/**
 * Values for every placeholder found in the template. Uses the stored field
 * mapping first, then the standard names. Placeholders that resolve to
 * nothing are listed in `missing`; the caller must refuse to print them.
 */
export function buildTemplateData(input: {
  placeholders: string[];
  fields: TemplateField[];
  snapshot: IssueSnapshot;
}): { data: Record<string, string>; missing: string[] } {
  const byName = new Map(input.fields.map((field) => [placeholderName(field.placeholder), field]));
  const data: Record<string, string> = {};
  const missing: string[] = [];

  for (const raw of input.placeholders) {
    const name = placeholderName(raw);
    if (!name || name in data) continue;
    const field = byName.get(name) ?? knownPlaceholder(name);
    const value = field ? resolveFieldValue(field, input.snapshot) : null;
    if (value === null) missing.push(name);
    else data[name] = value;
  }
  return { data, missing };
}

// ---------------------------------------------------------------- editing helpers

export interface SourceOption {
  key: string;
  label: string;
  field_type: TemplateField["field_type"];
  /** Needs a subject number (1 = first subject of the course). */
  indexed?: boolean;
  /** Format is a date pattern. */
  date?: boolean;
  /** Format can be "upper" / "lower" and "fit:N". */
  text?: boolean;
}

/** What a placeholder can be filled with. "static" is fixed text typed in the field. */
export const SOURCE_OPTIONS: SourceOption[] = [
  { key: "student.name_on_certificate", label: "Student name (as printed)", field_type: "text", text: true },
  { key: "student.full_name", label: "Student full name", field_type: "text", text: true },
  { key: "student.printed_id", label: "Passport / NRIC / FIN number", field_type: "text", text: true },
  { key: "issue.certificate_no", label: "Certificate number", field_type: "text" },
  { key: "issue.verification_code", label: "Verification code", field_type: "text" },
  { key: "issue.issued_on", label: "Issue date", field_type: "date", date: true },
  { key: "intake.start_date", label: "Course start date", field_type: "date", date: true },
  { key: "intake.end_date", label: "Course end date", field_type: "date", date: true },
  { key: "intake.code", label: "Batch number", field_type: "text" },
  { key: "intake.label", label: "Batch name", field_type: "text" },
  { key: "course.title", label: "Course title", field_type: "text", text: true },
  { key: "course.award", label: "Award (course title before “in”)", field_type: "text", text: true },
  { key: "course.subject", label: "Course title after “in”", field_type: "text", text: true },
  { key: "course.code", label: "Course code", field_type: "text" },
  { key: "institution.name", label: "College name", field_type: "text" },
  { key: "grade.letter", label: "Grade of subject…", field_type: "grade", indexed: true },
  { key: "subject.name", label: "Name of subject…", field_type: "subject", indexed: true, text: true },
  { key: "subject.code", label: "Code of subject…", field_type: "subject", indexed: true, text: true },
  { key: "static", label: "Fixed text", field_type: "static" },
];

export const DATE_FORMAT_PRESETS = [
  "d MMMM yyyy",
  "d MMMM yyyy upper",
  "dd MMMM yyyy",
  "dd/MM/yyyy",
  "MMMM yyyy",
  "do MMMM yyyy",
];

export function sourceOption(field: Pick<TemplateField, "field_type" | "source_key">): SourceOption | undefined {
  if (field.field_type === "static") return SOURCE_OPTIONS.find((o) => o.key === "static");
  return SOURCE_OPTIONS.find((o) => o.key === canonicalSourceKey(field.source_key));
}

/** Returns a reason the mapping cannot be saved, or null when it is fine. */
export function validateField(field: TemplateField): string | null {
  const option = sourceOption(field);
  const name = placeholderName(field.placeholder);
  if (!option) return `${name}: choose what it fills with`;
  if (option.key === "static") return field.static_value?.trim() ? null : `${name}: type the fixed text`;
  if (option.indexed && (!field.subject_index || field.subject_index < 1)) {
    return `${name}: choose the subject number`;
  }
  if (option.date) {
    try {
      formatCertificateDate("2026-01-05", field.format);
    } catch {
      return `${name}: "${field.format}" is not a valid date format`;
    }
  }
  if (option.text && !parseTextFormat(field.format)) {
    return `${name}: text format can only be upper or lower, with an optional fit:N`;
  }
  return null;
}

/** A believable student used for template previews. */
export function sampleSnapshot(input: {
  course: { id: string; code: string; title: string; titleOnCertificate?: string | null } | null;
  subjects: { code: string; name: string }[];
  grades: string[];
  institution: { id: string; name: string };
  numberPattern?: string | null;
}): IssueSnapshot {
  const course = input.course ?? { id: "", code: "COURSE", title: "Diploma in Sample Studies" };
  const pattern = input.numberPattern || "{COURSE}-{BATCH}-{ID}-{SEQ:2}";
  const certificateNo = pattern
    .replace("{COURSE}", course.code)
    .replace(/\{BATCH\}|\{INTAKE\}/, "40")
    .replace("{ID}", "S1234567A")
    .replace("{YEAR}", "2026")
    .replace(/\{SEQ:(\d+)\}/, (_, width: string) => "1".padStart(Number(width), "0"))
    .replace("{SEQ}", "1");
  const subjects = input.subjects.length
    ? input.subjects
    : Array.from({ length: 6 }, (_, i) => ({ code: `M${i + 1}`, name: `Sample Subject ${i + 1}` }));
  const passing = input.grades.length ? input.grades : ["A", "B"];
  return {
    full_name: "Tan Mei Ling",
    name_on_certificate: "Tan Mei Ling",
    course_title: course.titleOnCertificate || course.title,
    start_date_label: "5 January 2026",
    end_date_label: "30 June 2026",
    issue: { certificateNo, verificationCode: "A1B2C3D4E5F6", issuedAt: "2026-07-15T02:00:00.000Z" },
    student: {
      id: "sample",
      fullName: "Tan Mei Ling",
      nameOnCertificate: "Tan Mei Ling",
      identity: "S1234567A",
      identityType: "nric",
      nric: "S1234567A",
      passportNo: "",
    },
    course: {
      id: course.id,
      code: course.code,
      title: course.title,
      titleOnCertificate: course.titleOnCertificate || course.title,
    },
    intake: { id: "sample", code: "40", label: `${course.code}-40`, startDate: "2026-01-05", endDate: "2026-06-30" },
    institution: input.institution,
    modules: subjects.map((s, i) => ({ code: s.code, name: s.name, grade: passing[i % Math.min(passing.length, 2)] })),
  };
}
