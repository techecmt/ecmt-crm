import test from "node:test";
import assert from "node:assert/strict";

import {
  folderNameForDate,
  isDescendant,
  isWithinNode,
  syncEntriesFromObjects,
} from "./tree.ts";

test("builds a course, date, and file from a stored object", () => {
  const entries = syncEntriesFromObjects([
    {
      name: "DBA/2026-11-21/DBA Sales and Marketing Class Nov 21, 2026.mp4",
      size: 1200,
    },
  ]);
  assert.deepEqual(
    entries.map((entry) => entry.name),
    ["DBA", "Nov 21, 2026", "DBA Sales and Marketing Class Nov 21, 2026"],
  );
  assert.equal(entries[0]?.syncKey, "course:DBA");
  assert.equal(entries[1]?.parentSyncKey, "course:DBA");
  assert.equal(entries[2]?.gcsObject?.startsWith("DBA/"), true);
});

test("formats a folder date without shifting the calendar day", () => {
  assert.equal(folderNameForDate("2026-11-21"), "Nov 21, 2026");
});

test("keeps a shared folder around its own files and not outside ones", () => {
  const nodes = [
    { id: "course", parentId: null },
    { id: "date", parentId: "course" },
    { id: "file", parentId: "date" },
    { id: "other", parentId: null },
  ];
  assert.equal(isWithinNode("file", "course", nodes), true);
  assert.equal(isWithinNode("other", "course", nodes), false);
  assert.equal(isDescendant("course", "course", nodes), false);
  assert.equal(isDescendant("date", "course", nodes), true);
});
