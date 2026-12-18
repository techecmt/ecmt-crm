import { cleanNodeName } from "./tree.ts";

/** Kept under the platform request limit so each piece can pass through the app. */
export const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;

export const UPLOAD_MAX_BYTES = 2 * 1024 * 1024 * 1024;

export function recordingUploadName(fileName: string): string | null {
  if (!/\.mp4$/i.test(fileName)) return null;
  return cleanNodeName(fileName.replace(/\.mp4$/i, ""));
}

/** Stored outside the course/date layout so the Zoom sync does not file it again. */
export function recordingUploadObject(name: string, id: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid upload id");
  const file =
    name
      .replace(/[^A-Za-z0-9&.'+\- ]/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 80) || "recording";
  return `uploads/${id}/${file}.mp4`;
}

export function isRecordingUploadObject(object: string): boolean {
  const parts = object.split("/");
  return parts.length === 3 && parts[0] === "uploads" && /^[0-9a-f-]{36}$/i.test(parts[1]) && parts[2].toLowerCase().endsWith(".mp4");
}

export function isRecordingUploadSession(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "storage.googleapis.com" || url.hostname.endsWith(".googleapis.com"))
    );
  } catch {
    return false;
  }
}

export function parseContentRange(
  header: string,
  chunkLength: number,
): { start: number; end: number; total: number } | null {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = Number(match[3]);
  if (!Number.isInteger(start) || !Number.isInteger(end) || !Number.isInteger(total)) return null;
  if (end < start || end - start + 1 !== chunkLength) return null;
  if (total <= 0 || total > UPLOAD_MAX_BYTES || end >= total) return null;
  return { start, end, total };
}
