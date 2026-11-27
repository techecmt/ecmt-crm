import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_SKEW_MS = 5 * 60 * 1000;

export type ZoomRecordingFile = {
  meetingUuid: string;
  meetingId: number | null;
  recordingFileId: string;
  hostId: string | null;
  hostEmail: string | null;
  topic: string | null;
  recordingType: string | null;
  fileSizeBytes: number | null;
  recordingStart: string | null;
  recordingEnd: string | null;
  durationSeconds: number | null;
};

export function verifyZoomWebhookSignature(input: {
  secret: string;
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  now?: number;
}): boolean {
  const { secret, rawBody, signature, timestamp } = input;
  if (!secret || !signature || !timestamp) return false;
  if (!/^\d+$/.test(timestamp)) return false;

  const sentAt = Number(timestamp) * 1000;
  const now = input.now ?? Date.now();
  if (!Number.isFinite(sentAt) || Math.abs(now - sentAt) > MAX_SKEW_MS) {
    return false;
  }

  const expected = `v0=${hmacHex(secret, `v0:${timestamp}:${rawBody}`)}`;
  const actual = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (actual.length !== wanted.length) return false;
  return timingSafeEqual(actual, wanted);
}

export function zoomUrlValidationResponse(
  plainToken: string,
  secret: string,
): { plainToken: string; encryptedToken: string } {
  return {
    plainToken,
    encryptedToken: hmacHex(secret, plainToken),
  };
}

export function readZoomEvent(body: unknown): {
  event: string;
  eventTs: number | null;
  plainToken: string | null;
  files: ZoomRecordingFile[];
  meetingUuid: string | null;
} | null {
  if (!isRecord(body) || typeof body.event !== "string") return null;
  const eventTs = typeof body.event_ts === "number" ? body.event_ts : null;
  const payload = isRecord(body.payload) ? body.payload : null;
  const plainToken =
    payload && typeof payload.plainToken === "string" ? payload.plainToken : null;

  if (body.event !== "recording.completed" || !payload) {
    return { event: body.event, eventTs, plainToken, files: [], meetingUuid: null };
  }

  const object = isRecord(payload.object) ? payload.object : null;
  if (!object || typeof object.uuid !== "string" || object.uuid.length === 0) {
    return { event: body.event, eventTs, plainToken, files: [], meetingUuid: null };
  }

  const files = Array.isArray(object.recording_files)
    ? object.recording_files.flatMap((file) => toMp4(object, file))
    : [];

  return {
    event: body.event,
    eventTs,
    plainToken,
    files,
    meetingUuid: object.uuid,
  };
}

function toMp4(meeting: Record<string, unknown>, file: unknown): ZoomRecordingFile[] {
  if (!isRecord(file)) return [];
  const fileType = typeof file.file_type === "string" ? file.file_type : "";
  if (fileType.toUpperCase() !== "MP4") return [];
  if (file.status !== "completed") return [];
  if (typeof file.id !== "string" || file.id.length === 0) return [];
  if (typeof meeting.uuid !== "string") return [];

  const recordingStart = stringOrNull(file.recording_start);
  const recordingEnd = stringOrNull(file.recording_end);

  return [
    {
      meetingUuid: meeting.uuid,
      meetingId: safeInteger(meeting.id),
      recordingFileId: file.id,
      hostId: stringOrNull(meeting.host_id),
      hostEmail: stringOrNull(meeting.host_email),
      topic: stringOrNull(meeting.topic),
      recordingType: stringOrNull(file.recording_type),
      fileSizeBytes: safeInteger(file.file_size),
      recordingStart,
      recordingEnd,
      durationSeconds: durationSeconds(recordingStart, recordingEnd),
    },
  ];
}

function durationSeconds(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms / 1000);
}

function hmacHex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

function safeInteger(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null;
  return value;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
