import assert from "node:assert/strict";
import test from "node:test";

import { libraryFromObjects } from "./library.ts";
import {
  isRecordingUploadObject,
  isRecordingUploadSession,
  parseContentRange,
  recordingUploadName,
  recordingUploadObject,
  UPLOAD_CHUNK_BYTES,
} from "./upload.ts";

test("names an uploaded mp4 without the extension", () => {
  assert.equal(recordingUploadName("Lecture 1.mp4"), "Lecture 1");
  assert.equal(recordingUploadName("notes.txt"), null);
  assert.equal(recordingUploadName("a/b.mp4"), null);
});

test("keeps manual uploads out of the Zoom course folders", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const object = recordingUploadObject("Lecture 1", id);
  assert.equal(isRecordingUploadObject(object), true);
  assert.deepEqual(libraryFromObjects([{ name: object, size: 10 }]), []);
});

test("only accepts a Google upload session", () => {
  assert.equal(
    isRecordingUploadSession("https://storage.googleapis.com/upload/storage/v1/b/bucket/o?upload_id=abc"),
    true,
  );
  assert.equal(isRecordingUploadSession("http://storage.googleapis.com/upload"), false);
  assert.equal(isRecordingUploadSession("https://example.com/upload"), false);
});

test("checks a chunk range against the bytes received", () => {
  assert.deepEqual(parseContentRange("bytes 0-99/1000", 100), { start: 0, end: 99, total: 1000 });
  assert.equal(parseContentRange("bytes 0-99/1000", 50), null);
  assert.equal(parseContentRange(`bytes 0-${UPLOAD_CHUNK_BYTES}/${UPLOAD_CHUNK_BYTES}`, UPLOAD_CHUNK_BYTES), null);
});
