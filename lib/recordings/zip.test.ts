import assert from "node:assert/strict";
import test from "node:test";
import PizZip from "pizzip";

import { blobZipSource, listRecordingZip, recordingFromZipPath, recordingZipFile } from "./zip.ts";

function zipBytes(files: Record<string, string>, compression: "STORE" | "DEFLATE" = "DEFLATE"): Uint8Array {
  const zip = new PizZip();
  for (const [name, contents] of Object.entries(files)) zip.file(name, contents);
  return zip.generate({ type: "uint8array", compression });
}

test("recognises a zip file name", () => {
  assert.equal(recordingZipFile("DBA-EL-M6.zip"), true);
  assert.equal(recordingZipFile("Lecture 1.mp4"), false);
});

test("keeps the folder path of an mp4 inside a zip", () => {
  assert.deepEqual(recordingFromZipPath("DBA-EL-M6/Week 1/Lecture 1.mp4"), {
    path: "DBA-EL-M6/Week 1/Lecture 1.mp4",
    folders: ["DBA-EL-M6", "Week 1"],
    fileName: "Lecture 1.mp4",
  });
  assert.equal(recordingFromZipPath("../secret.mp4"), null);
  assert.equal(recordingFromZipPath("__MACOSX/._Lecture 1.mp4"), null);
  assert.equal(recordingFromZipPath("notes.txt"), null);
});

test("lists mp4s from a zip and skips other files", async () => {
  const bytes = zipBytes({
    "DBA-EL-M6/Lecture 1.mp4": "video-one",
    "DBA-EL-M6/Week 1/Lecture 2.mp4": "video-two",
    "DBA-EL-M6/notes.txt": "skip me",
    "__MACOSX/DBA-EL-M6/._Lecture 1.mp4": "junk",
  });
  const listed = await listRecordingZip(blobZipSource(new Blob([Uint8Array.from(bytes)])));
  assert.equal(listed.recordings.length, 2);
  assert.deepEqual(
    listed.recordings.map((item) => item.path).sort(),
    ["DBA-EL-M6/Lecture 1.mp4", "DBA-EL-M6/Week 1/Lecture 2.mp4"],
  );
  const first = listed.recordings.find((item) => item.fileName === "Lecture 1.mp4");
  assert.ok(first);
  assert.equal(await (await first.extract()).text(), "video-one");
});

test("opens a stored zip as well as a compressed one", async () => {
  const bytes = zipBytes({ "Lecture 1.mp4": "stored-video" }, "STORE");
  const listed = await listRecordingZip(blobZipSource(new Blob([Uint8Array.from(bytes)])));
  assert.equal(listed.recordings.length, 1);
  assert.equal(await (await listed.recordings[0].extract()).text(), "stored-video");
});
