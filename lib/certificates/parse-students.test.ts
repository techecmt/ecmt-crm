import test from "node:test";
import assert from "node:assert/strict";

import { parseStudentLines } from "./parse-students.ts";

test("parses comma and tab separated lines with optional ID type", () => {
  const { students, errors } = parseStudentLines(
    "Name, ID\nTan Mei Ling, s123 4567a, nric\nMaria  Santos, P1234567\nRaj Kumar\tG7654321N\tFIN\n\n",
    "passport",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(
    students.map((s) => [s.fullName, s.idNumber, s.idType]),
    [
      ["Tan Mei Ling", "S1234567A", "nric"],
      ["Maria Santos", "P1234567", "passport"],
      ["Raj Kumar", "G7654321N", "fin"],
    ],
  );
});

test("reports missing IDs, unknown types and duplicates", () => {
  const { students, errors } = parseStudentLines("Ann\nBen, X1, visa\nCat, P1\nDan, p1", "passport");
  assert.equal(students.length, 1);
  assert.deepEqual(
    errors.map((e) => [e.line, e.error]),
    [
      [1, "ID number is missing"],
      [2, 'Unknown ID type "visa"'],
      [4, "Same ID appears twice in the list"],
    ],
  );
});
