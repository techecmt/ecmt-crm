/**
 * Permanent object names in gs://edusphere-class-recordings (asia-southeast1).
 *
 * The upload account can create and read objects, not delete them, so a path
 * is chosen once and never moved. Course and intake are mapped later in the
 * database, not in the object name.
 *
 * recordings/{yyyy}/{mm}/{meeting_uuid}/{recording_file_id}.mp4
 * Year and month are the recording start in Asia/Singapore.
 */

export const RECORDINGS_BUCKET =
  process.env.GCS_RECORDINGS_BUCKET?.trim() || "edusphere-class-recordings";

export const RECORDINGS_REGION = "asia-southeast1";

const SINGAPORE = "Asia/Singapore";

export function classRecordingObjectPath(input: {
  recordingStart: string | null;
  meetingUuid: string;
  recordingFileId: string;
  now?: Date;
}): string {
  const { year, month } = singaporeYearMonth(
    input.recordingStart,
    input.now ?? new Date(),
  );
  const meeting = pathSegment(input.meetingUuid);
  const fileId = pathSegment(input.recordingFileId);
  return `recordings/${year}/${month}/${meeting}/${fileId}.mp4`;
}

function singaporeYearMonth(iso: string | null, fallback: Date): {
  year: string;
  month: string;
} {
  const parsed = iso ? new Date(iso) : fallback;
  const date = Number.isNaN(parsed.getTime()) ? fallback : parsed;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SINGAPORE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "00";
  return { year, month };
}

/** Keep Zoom's base64 ids from creating extra folders (`/` and `+` become `_`). */
function pathSegment(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[^A-Za-z0-9._=-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 180);
  return cleaned.length > 0 ? cleaned : "unknown";
}
