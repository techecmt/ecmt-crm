/**
 * The two signed lists printed for a batch, laid out like the college's Excel
 * sheets: the graduates list (with grades, for academic board approval) and the
 * collection list (students sign when they collect their certificate).
 *
 * Pure: takes data, returns HTML. Shared with the browser for titles and types.
 */

import { formatCertificateDate } from "./template-data.ts";

export type BatchListKind = "graduates" | "collection";
export type BatchListStudents = "passed" | "all";

export const LIST_TITLES: Record<BatchListKind, string> = {
  graduates: "Graduates List",
  collection: "Collection List",
};

export interface Signatory {
  name: string;
  title: string;
}

export interface BatchListRow {
  certificateNo: string | null;
  name: string;
  fin: string | null;
  passport: string | null;
  /** yyyy-mm-dd, null until the certificate is issued. */
  certificateDate: string | null;
  /** By subject code. */
  grades: Record<string, string | null>;
}

export interface BatchListData {
  kind: BatchListKind;
  logo: string | null;
  courseTitle: string;
  intake: string;
  /** yyyy-mm-dd */
  date: string;
  startDate: string | null;
  endDate: string | null;
  subjects: { code: string; name: string }[];
  rows: BatchListRow[];
  preparedBy: Signatory;
  approvedBy: Signatory;
}

/** Who goes on a list. Withdrawn students and revoked certificates never do. */
export function onBatchList(
  row: { enrollment_status: string; result: string | null; issue_status: string | null },
  students: BatchListStudents,
): boolean {
  if (row.enrollment_status === "withdrawn" || row.issue_status === "revoked") return false;
  return students === "all" || row.result === "pass";
}

/** Empty rows after the last student, as on the original sheets. */
const SPARE_ROWS = 2;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (value: string | null | undefined) => (value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
const day = (value: string | null) => esc(formatCertificateDate(value, null));

export function renderBatchListHtml(data: BatchListData): string {
  const gradeColumns = data.kind === "graduates" ? data.subjects : [];
  const columns = 8 + gradeColumns.length;

  const cells = (row: BatchListRow | null) => `
    <td class="id">${esc(row?.certificateNo)}</td>
    <td class="name">${esc(row?.name)}</td>
    <td class="id">${esc(row?.fin)}</td>
    <td class="id">${esc(row?.passport)}</td>
    <td>${row ? day(data.startDate) : ""}</td>
    <td>${row ? day(data.endDate) : ""}</td>
    <td>${row ? day(row.certificateDate) : ""}</td>
    ${gradeColumns
      .map(({ code }) => {
        const grade = row?.grades[code] ?? "";
        return `<td${grade.toUpperCase() === "ABS" ? ' class="mark"' : ""}>${esc(grade)}</td>`;
      })
      .join("")}
    <td></td>`;

  const signature = (label: string, by: Signatory) => `
    <div class="by">
      <span class="mark">${label}</span>
      <div class="line"></div>
      <div>${esc(by.name)}&nbsp;</div>
      <div>${esc(by.title)}&nbsp;</div>
      <div>${day(data.date)}</div>
    </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${LIST_TITLES[data.kind]}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 0 0.3mm; font: ${gradeColumns.length ? "7.5pt" : "8.5pt"}/1.25 Calibri, Carlito, sans-serif; color: #000;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  table { width: 100%; border-collapse: collapse; }
  tr { break-inside: avoid; }
  th, td { border: 0.75pt solid #000; padding: 0.6mm 1mm; text-align: center; }
  th { font-weight: 700; }
  tbody td { height: 8mm; white-space: nowrap; }
  td.name { text-align: left; white-space: normal; min-width: 34mm; }
  th.sign { min-width: 30mm; }
  .none { border: 0; }
  th.none { width: 6mm; }
  /* Inside the table, so the heading repeats if the signatures start a new page. */
  td.foot { padding: 0; text-align: left; white-space: normal; }
  .head { padding: 1.5mm 2mm; border-width: 1.25pt; font-weight: 400; text-align: left; }
  .head > div { position: relative; min-height: 19mm; }
  .head h1 { margin: 0 0 1.5mm; font-size: 12pt; line-height: 1.2; text-align: center; }
  .head dl { display: grid; grid-template-columns: 16mm 1fr; gap: 0.8mm 2mm; margin: 0; padding-right: 66mm; font-size: 8.5pt; }
  .head dt { font-weight: 700; }
  .head dd { margin: 0; }
  .head img { position: absolute; top: 0; right: 0; max-width: 62mm; max-height: 18mm; }
  .mark { background: #ff0; }
  footer { break-inside: avoid; padding-top: 5mm; font-size: 8.5pt; }
  .signatures { display: flex; gap: 60mm; }
  .by { width: 70mm; }
  .by .mark { display: inline-block; min-width: 30mm; padding: 0.4mm 1mm; }
  .line { height: 13mm; margin-bottom: 1mm; border-bottom: 0.75pt solid #000; }
  .subjects { display: grid; grid-template-columns: max-content 1fr; gap: 0.3mm 5mm; margin: 6mm 0 0; }
  .subjects dd { margin: 0; }
</style>
</head>
<body>
<table>
  <thead>
    <tr>
      <th class="none"></th>
      <th class="head" colspan="${columns}"><div>
        <h1>${LIST_TITLES[data.kind]}</h1>
        <dl>
          <dt>Course:</dt><dd>${esc(data.courseTitle.toUpperCase())}</dd>
          <dt>Intake:</dt><dd>${esc(data.intake)}</dd>
          <dt>Date:</dt><dd>${day(data.date)}</dd>
        </dl>
        ${data.logo ? `<img src="${esc(data.logo)}" alt="">` : ""}
      </div></th>
    </tr>
    <tr>
      <th class="none"></th>
      <th>Cert NO</th><th>NAME</th><th>FIN NO</th><th>PASSPORT NUMBER</th>
      <th>START DATE</th><th>END DATE</th><th>CERTIFICATE DATE</th>
      ${gradeColumns.map((s) => `<th>${esc(s.code)}</th>`).join("")}
      <th class="sign">Signature</th>
    </tr>
  </thead>
  <tbody>
    ${data.rows.map((row, i) => `<tr><td>${i + 1}</td>${cells(row)}</tr>`).join("\n")}
    ${`<tr><td></td>${cells(null)}</tr>`.repeat(SPARE_ROWS)}
    <tr><td class="none"></td><td class="none foot" colspan="${columns}">
<footer>
  <div class="signatures">
    ${signature("Prepared by", data.preparedBy)}
    ${signature("Approved By", data.approvedBy)}
  </div>
  ${
    data.subjects.length
      ? `<dl class="subjects">${data.subjects.map((s) => `<dt>${esc(s.code)}</dt><dd>${esc(s.name)}</dd>`).join("")}</dl>`
      : ""
  }
</footer>
    </td></tr>
  </tbody>
</table>
</body>
</html>`;
}
