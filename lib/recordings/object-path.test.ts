import test from "node:test";
import assert from "node:assert/strict";

import {
  classRecordingObjectPath,
  classRecordingObjectPaths,
  courseCodeFromTopic,
} from "./object-path.ts";

test("reads the course code from a class title", () => {
  assert.equal(
    courseCodeFromTopic("DLSCM-EL-M6-Financial Management for Supply Chains"),
    "DLSCM",
  );
  assert.equal(courseCodeFromTopic("EXAM-DHRM-EL-M5-Employment Law & Contracts"), "DHRM");
  assert.equal(courseCodeFromTopic("Examination DBA M5- Sales and Marketing "), "DBA");
  assert.equal(courseCodeFromTopic("CFS - M1- Academic English for Higher Education"), "CFS");
  assert.equal(courseCodeFromTopic("DLSM "), "DLSM");
  assert.equal(courseCodeFromTopic("DBA Sales and Marketing Class"), "DBA");
  assert.equal(courseCodeFromTopic("ADNCA-EL-M6-Principles of Medical Transcription"), "ADNCA");
});

test("leaves staff meetings outside a course folder", () => {
  assert.equal(courseCodeFromTopic("INTERNAL: LEADS REVIEW MEETING"), "Other");
  assert.equal(courseCodeFromTopic("ECMT- Weekly action plan meeting"), "Other");
  assert.equal(courseCodeFromTopic("My Meeting"), "Other");
  assert.equal(courseCodeFromTopic("Edusphere College's Zoom Meeting"), "Other");
});

test("names a class from the meeting title and the Singapore date", () => {
  const path = classRecordingObjectPath({
    recordingFileId: "file-1",
    recordingStart: "2026-11-21T09:56:58Z",
    meetingId: 81986539073,
    topic: "DBA Sales and Marketing Class",
    recordingType: "shared_screen_with_speaker_view",
  });
  assert.equal(path, "DBA/2026-11-21/DBA Sales and Marketing Class Nov 21, 2026.mp4");
});

test("places a class in the course and Singapore date", () => {
  const path = classRecordingObjectPath({
    recordingFileId: "file-1",
    recordingStart: "2026-11-27T08:00:55Z",
    meetingId: 88923647076,
    topic: "DLSCM-EL-M6-Financial Management for Supply Chains",
    recordingType: "shared_screen_with_speaker_view",
  });
  assert.equal(
    path,
    "DLSCM/2026-11-27/DLSCM-EL-M6-Financial Management for Supply Chains Nov 27, 2026.mp4",
  );
});

test("gives gallery and speaker files different names", () => {
  const paths = classRecordingObjectPaths([
    {
      recordingFileId: "speaker",
      recordingStart: "2026-11-25T09:54:20Z",
      meetingId: 87974618007,
      topic: "DHRM-EL-M1-Principles of Human Resource Management",
      recordingType: "shared_screen_with_speaker_view",
    },
    {
      recordingFileId: "gallery",
      recordingStart: "2026-11-25T09:54:20Z",
      meetingId: 87974618007,
      topic: "DHRM-EL-M1-Principles of Human Resource Management",
      recordingType: "shared_screen_with_gallery_view",
    },
  ]);
  assert.equal(
    paths.get("speaker"),
    "DHRM/2026-11-25/DHRM-EL-M1-Principles of Human Resource Management Nov 25, 2026 speaker.mp4",
  );
  assert.equal(
    paths.get("gallery"),
    "DHRM/2026-11-25/DHRM-EL-M1-Principles of Human Resource Management Nov 25, 2026 gallery.mp4",
  );
});

test("keeps punctuation in a title from creating extra folders", () => {
  const path = classRecordingObjectPath({
    recordingFileId: "f",
    recordingStart: "2026-09-19T09:38:40Z",
    meetingId: "81546187976",
    topic: "DBA-M4-Principles of Finance & Accounting",
    recordingType: "shared_screen_with_speaker_view(CC)",
    now: new Date("2026-09-19T09:38:40Z"),
  });
  assert.equal(path.includes("/"), true);
  assert.equal(path.split("/").length, 3);
  assert.equal(
    path,
    "DBA/2026-09-19/DBA-M4-Principles of Finance & Accounting Sep 19, 2026.mp4",
  );
});
