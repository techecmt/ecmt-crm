import test from "node:test";
import assert from "node:assert/strict";

import { classRecordingObjectPath } from "./object-path.ts";

test("places a recording in the Singapore year and month", () => {
  const path = classRecordingObjectPath({
    // 30 Nov 16:30 UTC is 1 Dec 00:30 in Singapore
    recordingStart: "2026-11-30T16:30:00.000Z",
    meetingUuid: "meeting-1",
    recordingFileId: "file-1",
  });
  assert.equal(path, "recordings/2026/12/meeting-1/file-1.mp4");
});

test("keeps slashes in a Zoom uuid from creating extra folders", () => {
  const path = classRecordingObjectPath({
    recordingStart: "2026-03-01T02:00:00.000Z",
    meetingUuid: "abc/def+ghi==",
    recordingFileId: "file/1",
  });
  assert.equal(path, "recordings/2026/03/abc_def_ghi==/file_1.mp4");
});

test("falls back to now when the start time is missing", () => {
  const path = classRecordingObjectPath({
    recordingStart: null,
    meetingUuid: "m",
    recordingFileId: "f",
    now: new Date("2026-06-15T00:00:00.000Z"),
  });
  assert.equal(path, "recordings/2026/06/m/f.mp4");
});
