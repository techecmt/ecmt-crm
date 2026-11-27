import { createHmac } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";

import {
  readZoomEvent,
  verifyZoomWebhookSignature,
  zoomUrlValidationResponse,
} from "./zoom-webhook.ts";

const SECRET = "zoom-secret";
const NOW = Date.parse("2026-11-27T04:00:00.000Z");

function sign(rawBody: string, timestamp: string, secret = SECRET) {
  return `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex")}`;
}

test("accepts a fresh Zoom signature", () => {
  const rawBody = "{\"event\":\"recording.completed\"}";
  const timestamp = String(Math.floor(NOW / 1000));
  assert.equal(
    verifyZoomWebhookSignature({
      secret: SECRET,
      rawBody,
      signature: sign(rawBody, timestamp),
      timestamp,
      now: NOW,
    }),
    true,
  );
});

test("rejects a signature older than five minutes", () => {
  const rawBody = "{}";
  const timestamp = String(Math.floor((NOW - 6 * 60 * 1000) / 1000));
  assert.equal(
    verifyZoomWebhookSignature({
      secret: SECRET,
      rawBody,
      signature: sign(rawBody, timestamp),
      timestamp,
      now: NOW,
    }),
    false,
  );
});

test("rejects a signature made with another secret", () => {
  const rawBody = "{}";
  const timestamp = String(Math.floor(NOW / 1000));
  assert.equal(
    verifyZoomWebhookSignature({
      secret: SECRET,
      rawBody,
      signature: sign(rawBody, timestamp, "other"),
      timestamp,
      now: NOW,
    }),
    false,
  );
});

test("hashes the URL validation token", () => {
  const response = zoomUrlValidationResponse("plain-token", SECRET);
  assert.equal(response.plainToken, "plain-token");
  assert.equal(
    response.encryptedToken,
    createHmac("sha256", SECRET).update("plain-token").digest("hex"),
  );
});

test("keeps completed MP4 files and drops chat and audio", () => {
  const event = readZoomEvent({
    event: "recording.completed",
    event_ts: 1_700_000_000_000,
    payload: {
      object: {
        uuid: "meet/1",
        id: 81234567890,
        host_id: "host",
        host_email: "teacher@edusphere.edu.sg",
        topic: "ADME class",
        recording_files: [
          {
            id: "video-1",
            file_type: "MP4",
            status: "completed",
            recording_type: "shared_screen_with_speaker_view",
            file_size: 1200,
            recording_start: "2026-11-27T01:00:00Z",
            recording_end: "2026-11-27T02:00:00Z",
          },
          { id: "chat-1", file_type: "CHAT", status: "completed" },
          { id: "audio-1", file_type: "M4A", status: "completed" },
          { id: "pending-video", file_type: "MP4", status: "processing" },
        ],
      },
    },
  });

  assert.ok(event);
  assert.equal(event.meetingUuid, "meet/1");
  assert.equal(event.files.length, 1);
  assert.equal(event.files[0]?.recordingFileId, "video-1");
  assert.equal(event.files[0]?.meetingId, 81234567890);
  assert.equal(event.files[0]?.durationSeconds, 3600);
  assert.equal(event.files[0]?.recordingType, "shared_screen_with_speaker_view");
});
