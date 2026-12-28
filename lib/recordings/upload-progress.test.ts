import assert from "node:assert/strict";
import test from "node:test";

import {
  formatUploadBytes,
  formatUploadEta,
  formatUploadSpeed,
  friendlyUploadError,
  remainingEtaSeconds,
  uploadStageLabel,
  validateRecordingUpload,
} from "./upload-progress.ts";

test("describes upload sizes, speed, and remaining time", () => {
  assert.equal(formatUploadBytes(0), "0 KB");
  assert.equal(formatUploadBytes(1536), "2 KB");
  assert.equal(formatUploadBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(formatUploadSpeed(2 * 1024 * 1024), "2.0 MB/s");
  assert.equal(formatUploadEta(3), "almost done");
  assert.equal(formatUploadEta(42), "about 42 sec left");
  assert.equal(remainingEtaSeconds(50, 150, 50), 2);
});

test("rejects files the recordings page cannot store", () => {
  assert.equal(validateRecordingUpload({ name: "notes.pdf", size: 1200 }), "Choose an MP4 recording, or a zip folder of MP4s.");
  assert.equal(validateRecordingUpload({ name: "Lecture 1.mp4", size: 0 }), "That file is empty. Choose the recording again.");
  assert.match(validateRecordingUpload({ name: "Lecture 1.mp4", size: 3 * 1024 ** 3 }) ?? "", /up to 2 GB/);
  assert.equal(validateRecordingUpload({ name: "Lecture 1.mp4", size: 1200 }), null);
  assert.equal(validateRecordingUpload({ name: "Week 3.zip", size: 1200 }), null);
});

test("turns upload failures into a recovery hint", () => {
  assert.match(friendlyUploadError("An item in this folder already has that name"), /Rename the file/);
  assert.match(friendlyUploadError("Failed to fetch"), /interrupted/);
  assert.equal(uploadStageLabel("saving"), "Saving to the library");
});
