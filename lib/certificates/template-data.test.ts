import test from "node:test";
import assert from "node:assert/strict";

import {
  buildTemplateData,
  fitLimits,
  formatCertificateDate,
  issuedAtFor,
  knownPlaceholder,
  placeholderName,
  singaporeDate,
  splitCourseTitle,
  validateField,
  type IssueSnapshot,
} from "./template-data.ts";

const snapshot: IssueSnapshot = {
  full_name: "Tan Mei Ling",
  name_on_certificate: "TAN MEI LING",
  course_title: "Diploma in Caregiving",
  start_date_label: "5 January 2026",
  end_date_label: "30 June 2026",
  issue: { certificateNo: "DCG-40-S1234567A-01", verificationCode: "ABC123", issuedAt: "2026-07-01T17:30:00.000Z" },
  student: {
    id: "s1",
    fullName: "Tan Mei Ling",
    nameOnCertificate: "TAN MEI LING",
    identity: "S1234567A",
    identityType: "nric",
    nric: "S1234567A",
    passportNo: "",
  },
  course: { id: "c1", code: "DCG", title: "Diploma in Caregiving", titleOnCertificate: "" },
  intake: { id: "i1", code: "40", label: "DCG-40", startDate: "2026-01-05", endDate: "2026-06-30" },
  institution: { id: "col", name: "Edusphere College" },
  modules: [
    { code: "M1", name: "Care Basics", grade: "A" },
    { code: "M2", name: "First Aid", grade: "B" },
  ],
};

test("strips braces from placeholder names", () => {
  assert.equal(placeholderName("{{ studentName }}"), "studentName");
  assert.equal(placeholderName("grade1"), "grade1");
});

test("formats dates, with optional upper case", () => {
  assert.equal(formatCertificateDate("2026-01-05", null), "5 January 2026");
  assert.equal(formatCertificateDate("2026-01-05", "d MMMM yyyy upper"), "5 JANUARY 2026");
  assert.equal(formatCertificateDate("2026-06-30", "dd/MM/yyyy"), "30/06/2026");
  assert.equal(formatCertificateDate(null, null), "");
});

test("issue date is the Singapore calendar date", () => {
  // 17:30 UTC on 1 July is 01:30 on 2 July in Singapore.
  assert.equal(singaporeDate("2026-07-01T17:30:00.000Z"), "2026-07-02");
});

test("maps standard placeholders, including numbered grades and subjects", () => {
  assert.equal(knownPlaceholder("certificateNo")?.source_key, "issue.certificate_no");
  assert.deepEqual(
    { source: knownPlaceholder("grade2")?.source_key, index: knownPlaceholder("grade2")?.subject_index },
    { source: "grade.letter", index: 2 },
  );
  assert.equal(knownPlaceholder("subjectCode1")?.source_key, "subject.code");
  assert.equal(knownPlaceholder("favouriteColour"), null);
});

test("builds template data and reports fields it cannot fill", () => {
  const { data, missing } = buildTemplateData({
    placeholders: ["studentName", "passportNo", "certificateNo", "issueDate", "courseTitle", "grade1", "subject2", "grade3", "mystery"],
    fields: [],
    snapshot,
  });
  assert.deepEqual(data, {
    studentName: "TAN MEI LING",
    passportNo: "S1234567A",
    certificateNo: "DCG-40-S1234567A-01",
    issueDate: "2 July 2026",
    courseTitle: "Diploma in Caregiving",
    grade1: "A",
    subject2: "First Aid",
  });
  assert.deepEqual(missing, ["grade3", "mystery"]);
});

test("a stored field mapping wins over the standard name", () => {
  const { data } = buildTemplateData({
    placeholders: ["startDate"],
    fields: [
      {
        placeholder: "{{startDate}}",
        field_type: "date",
        source_key: "intake.start_date",
        format: "d MMMM yyyy upper",
        static_value: null,
        subject_index: null,
      },
    ],
    snapshot,
  });
  assert.equal(data.startDate, "5 JANUARY 2026");
});

test("validates field mappings before they are saved", async () => {
  const { validateField } = await import("./template-data.ts");
  const base = { placeholder: "{{x}}", format: null, static_value: null, subject_index: null };
  assert.equal(validateField({ ...base, field_type: "text", source_key: null }), "x: choose what it fills with");
  assert.equal(validateField({ ...base, field_type: "grade", source_key: "grade.letter" }), "x: choose the subject number");
  assert.equal(validateField({ ...base, field_type: "grade", source_key: "grade.letter", subject_index: 3 }), null);
  assert.equal(validateField({ ...base, field_type: "static", source_key: null }), "x: type the fixed text");
  assert.equal(validateField({ ...base, field_type: "static", source_key: null, static_value: "Singapore" }), null);
  assert.match(
    validateField({ ...base, field_type: "date", source_key: "issue.issued_on", format: "jjj" }) ?? "",
    /not a valid date format/,
  );
  assert.equal(validateField({ ...base, field_type: "date", source_key: "issue.issued_on", format: "dd/MM/yyyy" }), null);
  assert.match(validateField({ ...base, field_type: "text", source_key: "course.title", format: "bold" }) ?? "", /upper or lower/);
});

test("sample student fills every standard field of a course template", async () => {
  const { sampleSnapshot, buildTemplateData } = await import("./template-data.ts");
  const sample = sampleSnapshot({
    course: { id: "c", code: "DCG", title: "Diploma in Caregiving" },
    subjects: [
      { code: "M1", name: "Care Basics" },
      { code: "M2", name: "First Aid" },
      { code: "M3", name: "Nutrition" },
    ],
    grades: ["A*", "A"],
    institution: { id: "col", name: "Edusphere College" },
    numberPattern: "{COURSE}-{BATCH}-{ID}-{SEQ:2}",
  });
  assert.equal(sample.issue.certificateNo, "DCG-40-S1234567A-01");
  const { data, missing } = buildTemplateData({
    placeholders: ["studentName", "certificateNo", "issueDate", "grade1", "grade3", "subject2", "batchNo"],
    fields: [],
    snapshot: sample,
  });
  assert.deepEqual(missing, []);
  assert.equal(data.subject2, "First Aid");
  assert.equal(data.batchNo, "40");
  assert.ok(["A*", "A"].includes(data.grade3));
});

test("accepts Word-style date formats (D MMMM YYYY)", () => {
  assert.equal(formatCertificateDate("2026-06-30", "D MMMM YYYY"), "30 June 2026");
  assert.equal(formatCertificateDate("2026-06-05", "DD/MM/YYYY upper"), "05/06/2026");
  assert.equal(formatCertificateDate("2026-06-05", "Do MMMM YYYY"), "5th June 2026");
});

test("reads source names from the earlier certificate tool", () => {
  const { data, missing } = buildTemplateData({
    placeholders: ["issueDate", "passportNo"],
    fields: [
      { placeholder: "issueDate", field_type: "date", source_key: "issue.issued_at", format: "D MMMM YYYY", static_value: null, subject_index: null },
      { placeholder: "passportNo", field_type: "text", source_key: "student.identity", format: null, static_value: null, subject_index: null },
    ],
    snapshot,
  });
  assert.deepEqual(missing, []);
  assert.deepEqual(data, { issueDate: "2 July 2026", passportNo: "S1234567A" });
});

test("splits the course title into award and subject", () => {
  assert.deepEqual(splitCourseTitle("Advanced Diploma in Nursing Care Assistant (E-Learning)"), {
    award: "Advanced Diploma",
    subject: "Nursing Care Assistant (E-Learning)",
  });
  // Only the first "in" splits, and "in" inside a word does not.
  assert.deepEqual(splitCourseTitle("Diploma in Business in Asia"), { award: "Diploma", subject: "Business in Asia" });
  assert.equal(splitCourseTitle("Training Certificate"), null);
  const { data } = buildTemplateData({ placeholders: ["awardLevel", "courseSubject"], fields: [], snapshot });
  assert.deepEqual(data, { awardLevel: "Diploma", courseSubject: "Caregiving" });
});

test("reads fit limits from text formats", () => {
  const field = { field_type: "text" as const, source_key: "course.subject", static_value: null, subject_index: null };
  const fields = [
    { ...field, placeholder: "{{courseSubject}}", format: "upper fit:41" },
    { ...field, placeholder: "{{awardLevel}}", source_key: "course.award", format: null },
  ];
  assert.deepEqual(fitLimits(fields), { courseSubject: 41 });
  assert.equal(validateField(fields[0]), null);
  assert.match(validateField({ ...fields[0], format: "fit:0" }) ?? "", /fit:N/);
  assert.equal(buildTemplateData({ placeholders: ["courseSubject"], fields, snapshot }).data.courseSubject, "CAREGIVING");
});

test("turns a chosen issue date into the stored moment", () => {
  const now = new Date("2026-08-10T17:30:00.000Z"); // 11 August in Singapore
  assert.equal(issuedAtFor(undefined, now), now.toISOString());
  assert.equal(issuedAtFor("2026-08-11", now), now.toISOString());
  assert.equal(singaporeDate(issuedAtFor("2026-08-01", now)), "2026-08-01");
  assert.throws(() => issuedAtFor("2026-02-31", now), /valid issue date/);
  assert.throws(() => issuedAtFor("10/08/2026", now), /valid issue date/);
});
