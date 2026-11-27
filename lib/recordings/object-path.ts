/**
 * Object names in gs://edusphere-class-recordings (asia-southeast1).
 *
 * The upload account can create objects, not delete or replace them, so a
 * path is chosen once. Layout, using the recording start in Asia/Singapore:
 *
 *   {COURSE}/{yyyy-mm-dd}/{meeting name} {Mon D, YYYY}.mp4
 *
 * The course is the code at the start of the Zoom meeting title
 * (DLSCM, DHRM, DBA, ADNCA, CFS, …). Titles that are not a class go in Other.
 */

export const RECORDINGS_BUCKET =
  process.env.GCS_RECORDINGS_BUCKET?.trim() || "edusphere-class-recordings";

export const RECORDINGS_REGION = "asia-southeast1";

const SINGAPORE = "Asia/Singapore";

/** Staff meetings and placeholders that are not a course code. */
const NON_COURSES = new Set([
  "ECMT",
  "EMCT",
  "INTERNAL",
  "UNKNOWN",
  "JAYA",
  "SALES",
  "TMS",
  "EDIT",
  "DELETE",
]);

export type RecordingPathInput = {
  recordingFileId: string;
  recordingStart: string | null;
  meetingId: number | string | null;
  topic: string | null;
  recordingType: string | null;
};

export function courseCodeFromTopic(topic: string | null): string {
  if (!topic) return "Other";
  let text = topic.replace(/\u00a0/g, " ").trim().replace(/\s+/g, " ");
  text = text.replace(/^(?:Examination|EXAM)\b\s*[-:]?\s*/i, "");
  const match = text.match(/^([A-Z]{2,6})(?=$|[^A-Za-z])/);
  if (!match) return "Other";
  const code = match[1];
  if (NON_COURSES.has(code)) return "Other";
  return code;
}

export function recordingViewLabel(recordingType: string | null): string | null {
  if (!recordingType) return null;
  const value = recordingType.toLowerCase();
  if (value.includes("gallery")) return "gallery";
  if (value.includes("speaker")) return "speaker";
  if (value.includes("shared_screen")) return "screen";
  const cleaned = value.replace(/[^a-z0-9]+/g, " ").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 24) : null;
}

/** One permanent object path per file. Sibling files share view suffixes. */
export function classRecordingObjectPaths(
  files: RecordingPathInput[],
  now: Date = new Date(),
): Map<string, string> {
  const groups = new Map<string, RecordingPathInput[]>();
  for (const file of files) {
    const when = singaporeParts(file.recordingStart, now);
    const course = courseCodeFromTopic(file.topic);
    const key = [course, when.date, fileNameStem(file.topic)].join("\u0000");
    const group = groups.get(key) ?? [];
    group.push(file);
    groups.set(key, group);
  }

  const paths = new Map<string, string>();
  for (const [key, group] of groups) {
    const [course, date, stem] = key.split("\u0000");
    const labels = group.map((file) => recordingViewLabel(file.recordingType));
    const distinctLabels = new Set(labels.filter((label): label is string => !!label));
    const needsView = group.length > 1 && distinctLabels.size > 1;
    const used = new Map<string, number>();

    for (const file of group) {
      const when = singaporeParts(file.recordingStart, now);
      const view = needsView ? recordingViewLabel(file.recordingType) : null;
      let name = `${stem} ${when.label}`;
      if (view) name = `${name} ${view}`;
      const seen = used.get(name) ?? 0;
      used.set(name, seen + 1);
      if (seen > 0) name = `${name} ${when.time}`;
      paths.set(file.recordingFileId, `${course}/${date}/${name}.mp4`);
    }
  }
  return paths;
}

export function classRecordingObjectPath(
  input: RecordingPathInput & { now?: Date },
): string {
  const paths = classRecordingObjectPaths([input], input.now);
  return paths.get(input.recordingFileId) ?? "Other/unknown/recording.mp4";
}

function fileNameStem(topic: string | null): string {
  const cleaned = (topic ?? "Class")
    .replace(/\u00a0/g, " ")
    .replace(/[\\/]/g, " ")
    .replace(/[^A-Za-z0-9&.'+\- ]/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  const stem = cleaned.length > 0 ? cleaned : "Class";
  return stem.slice(0, 110);
}

function singaporeParts(iso: string | null, fallback: Date): {
  date: string;
  label: string;
  time: string;
} {
  const parsed = iso ? new Date(iso) : fallback;
  const date = Number.isNaN(parsed.getTime()) ? fallback : parsed;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SINGAPORE,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const monthNumber = new Intl.DateTimeFormat("en-US", {
    timeZone: SINGAPORE,
    month: "2-digit",
  }).format(date);
  const day = pick("day").padStart(2, "0");
  return {
    date: `${pick("year")}-${monthNumber}-${day}`,
    label: `${pick("month")} ${pick("day")}, ${pick("year")}`,
    time: `${pick("hour")}.${pick("minute")}`,
  };
}
