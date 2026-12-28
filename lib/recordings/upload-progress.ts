import { recordingUploadName, UPLOAD_MAX_BYTES } from "./upload.ts";
import { recordingZipFile } from "./zip.ts";

export type UploadStage =
  | "queued"
  | "checking"
  | "reading"
  | "preparing"
  | "uploading"
  | "saving"
  | "done"
  | "error"
  | "cancelled";

export function formatUploadBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatUploadSpeed(bytesPerSecond: number | null): string | null {
  if (bytesPerSecond == null || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return null;
  return `${formatUploadBytes(bytesPerSecond)}/s`;
}

export function formatUploadEta(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 5) return "almost done";
  if (seconds < 60) return `about ${Math.ceil(seconds)} sec left`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `about ${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `about ${hours} hr ${rest} min left` : `about ${hours} hr left`;
}

export function remainingEtaSeconds(
  bytesSent: number,
  bytesTotal: number,
  bytesPerSecond: number | null,
): number | null {
  if (bytesPerSecond == null || bytesPerSecond <= 0) return null;
  const left = Math.max(0, bytesTotal - bytesSent);
  if (left === 0) return 0;
  return left / bytesPerSecond;
}

export function validateRecordingUpload(file: { name: string; size: number }): string | null {
  if (recordingZipFile(file.name)) {
    if (file.size <= 0) return "That zip is empty. Choose a zip folder of MP4 recordings.";
    return null;
  }
  if (!recordingUploadName(file.name)) {
    return "Choose an MP4 recording, or a zip folder of MP4s.";
  }
  if (file.size <= 0) return "That file is empty. Choose the recording again.";
  if (file.size > UPLOAD_MAX_BYTES) {
    return `That file is ${formatUploadBytes(file.size)}. Recordings can be up to 2 GB.`;
  }
  return null;
}

export function friendlyUploadError(message: string): string {
  const text = message.trim();
  if (!text) return "Could not upload the file. Try again.";
  if (/already has that name/i.test(text)) {
    return "A recording with this name is already in this folder. Rename the file and try again.";
  }
  if (/already in the library/i.test(text)) {
    return "That recording is already in the library.";
  }
  if (/larger than 2 GB|up to 2 GB/i.test(text)) {
    return "That file is larger than 2 GB. Choose a smaller recording.";
  }
  if (/Choose an MP4/i.test(text)) return "Choose an MP4 recording, or a zip folder of MP4s.";
  if (/password protected/i.test(text)) return "That zip is password protected. Remove the password and try again.";
  if (/no MP4/i.test(text)) return "That zip has no MP4 recordings.";
  if (/interrupted|network|failed to fetch|load failed/i.test(text)) {
    return "The upload was interrupted. Check the connection and try again.";
  }
  if (/did not finish/i.test(text)) return "The upload did not finish. Try again.";
  return text;
}

export function uploadStageLabel(stage: UploadStage): string {
  switch (stage) {
    case "queued":
      return "Waiting";
    case "checking":
      return "Checking the file";
    case "reading":
      return "Reading the zip";
    case "preparing":
      return "Preparing the upload";
    case "uploading":
      return "Uploading";
    case "saving":
      return "Saving to the library";
    case "done":
      return "Saved";
    case "error":
      return "Could not upload";
    case "cancelled":
      return "Cancelled";
  }
}

export function isUploadActive(stage: UploadStage): boolean {
  return stage !== "done" && stage !== "error" && stage !== "cancelled";
}
