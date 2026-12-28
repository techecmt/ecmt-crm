import test from "node:test";
import assert from "node:assert/strict";

import { onBatchList, renderBatchListHtml, type BatchListData } from "./batch-list.ts";

const data: BatchListData = {
  kind: "graduates",
  logo: null,
  courseTitle: "Advanced Diploma in Testing",
  intake: "08",
  date: "2026-06-20",
  startDate: "2025-07-06",
  endDate: "2026-05-06",
  subjects: [{ code: "T01", name: "Food & Drink" }],
  rows: [
    { certificateNo: "T-1", name: "<b>Ann</b>", fin: "G1", passport: null, certificateDate: "2026-06-20", grades: { T01: "ABS" } },
    { certificateNo: "T-2", name: "Ben", fin: null, passport: "P2", certificateDate: null, grades: { T01: "A*" } },
  ],
  preparedBy: { name: "Pat", title: "Manager" },
  approvedBy: { name: "Lee", title: "Board" },
};

test("graduates list has grades, marks ABS and escapes text", () => {
  const html = renderBatchListHtml(data);
  assert.match(html, /<th>T01<\/th>/);
  assert.match(html, /<td class="mark">ABS<\/td>/);
  assert.match(html, /&lt;b&gt;Ann/);
  assert.match(html, /<dd>Food &amp; Drink<\/dd>/);
  assert.match(html, /ADVANCED DIPLOMA IN TESTING/);
  assert.match(html, /6 July 2025/);
});

test("collection list leaves the grades out but keeps the subject key", () => {
  const html = renderBatchListHtml({ ...data, kind: "collection" });
  assert.match(html, /<h1>Collection List<\/h1>/);
  assert.doesNotMatch(html, /<th>T01<\/th>|ABS/);
  assert.match(html, /<dt>T01<\/dt>/);
});

test("only approved students without a revoked certificate are listed", () => {
  assert.equal(onBatchList({ approval_status: "approved", issue_status: null }), true);
  assert.equal(onBatchList({ approval_status: "approved", issue_status: "issued" }), true);
  assert.equal(onBatchList({ approval_status: "approved", issue_status: "revoked" }), false);
  for (const approval_status of ["draft", "submitted", "returned"]) {
    assert.equal(onBatchList({ approval_status, issue_status: null }), false);
  }
});
