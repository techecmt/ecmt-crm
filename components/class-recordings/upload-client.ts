import { UPLOAD_CHUNK_BYTES } from "@/lib/recordings/upload";
import { blobZipSource, listRecordingZip, recordingZipFile } from "@/lib/recordings/zip";
import {
  friendlyUploadError,
  type UploadStage,
} from "@/lib/recordings/upload-progress";

export type UploadTick = {
  stage: UploadStage;
  bytesSent: number;
  bytesTotal: number;
  detail: string | null;
};

export async function sendRecording(
  file: File,
  parentId: string | null,
  onTick: (tick: UploadTick) => void,
  signal: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  onTick({ stage: "preparing", bytesSent: 0, bytesTotal: file.size, detail: null });
  const started = await fetch("/api/class-recordings/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ parentId, fileName: file.name, size: file.size }),
    signal,
  });
  const startBody = (await started.json().catch(() => ({}))) as {
    sessionUrl?: string;
    object?: string;
    name?: string;
    error?: string;
  };
  if (!started.ok || !startBody.sessionUrl || !startBody.object || !startBody.name) {
    throw new Error(friendlyUploadError(startBody.error || "Could not start the upload"));
  }

  let offset = 0;
  while (offset < file.size) {
    throwIfAborted(signal);
    const end = Math.min(offset + UPLOAD_CHUNK_BYTES, file.size);
    await putChunk({
      sessionUrl: startBody.sessionUrl,
      chunk: file.slice(offset, end),
      start: offset,
      end,
      total: file.size,
      signal,
      onChunkProgress: (loaded) => {
        onTick({
          stage: "uploading",
          bytesSent: Math.min(file.size, offset + loaded),
          bytesTotal: file.size,
          detail: null,
        });
      },
    });
    offset = end;
    onTick({
      stage: offset < file.size ? "uploading" : "saving",
      bytesSent: offset,
      bytesTotal: file.size,
      detail: null,
    });
  }

  throwIfAborted(signal);
  onTick({ stage: "saving", bytesSent: file.size, bytesTotal: file.size, detail: null });
  const finished = await fetch("/api/class-recordings/upload/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      parentId,
      name: startBody.name,
      object: startBody.object,
      size: file.size,
    }),
    signal,
  });
  const finishBody = (await finished.json().catch(() => ({}))) as { error?: string };
  if (!finished.ok) throw new Error(friendlyUploadError(finishBody.error || "Could not save the recording"));
}

export async function sendRecordingZip(
  file: File,
  parentId: string | null,
  onTick: (tick: UploadTick) => void,
  signal: AbortSignal,
): Promise<{ saved: number; skipped: number }> {
  throwIfAborted(signal);
  onTick({ stage: "reading", bytesSent: 0, bytesTotal: file.size, detail: "Looking for MP4 recordings" });
  const listed = await listRecordingZip(blobZipSource(file));
  if (listed.recordings.length === 0) {
    throw new Error("That zip has no MP4 recordings");
  }

  const bytesTotal = listed.recordings.reduce((sum, recording) => sum + recording.size, 0);
  const folders = new Map<string, string | null>([["", parentId]]);
  let saved = 0;
  let bytesBefore = 0;

  for (const [index, recording] of listed.recordings.entries()) {
    throwIfAborted(signal);
    const detail = `File ${index + 1} of ${listed.recordings.length}: ${recording.path}`;
    onTick({ stage: "preparing", bytesSent: bytesBefore, bytesTotal, detail });
    const destination = await ensureZipFolders(parentId, recording.folders, folders, signal);
    const extracted = await recording.extract();
    const upload = new File([extracted], recording.fileName, { type: "video/mp4" });
    await sendRecording(
      upload,
      destination,
      (tick) => {
        onTick({
          stage: tick.stage,
          bytesSent: bytesBefore + tick.bytesSent,
          bytesTotal,
          detail,
        });
      },
      signal,
    );
    bytesBefore += recording.size;
    saved += 1;
  }

  return { saved, skipped: listed.skipped };
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

async function ensureZipFolders(
  rootId: string | null,
  parts: string[],
  cache: Map<string, string | null>,
  signal: AbortSignal,
): Promise<string | null> {
  let parentId = rootId;
  let key = "";
  for (const part of parts) {
    throwIfAborted(signal);
    key = key ? `${key}/${part}` : part;
    const cached = cache.get(key);
    if (cached !== undefined) {
      parentId = cached;
      continue;
    }
    const res = await fetch("/api/class-recordings/nodes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parentId, name: part, ensure: true }),
      signal,
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!res.ok || !body.id) throw new Error(friendlyUploadError(body.error || "Could not create the folder"));
    cache.set(key, body.id);
    parentId = body.id;
  }
  return parentId;
}

function putChunk(input: {
  sessionUrl: string;
  chunk: Blob;
  start: number;
  end: number;
  total: number;
  signal: AbortSignal;
  onChunkProgress: (loaded: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", "/api/class-recordings/upload");
    xhr.responseType = "json";
    xhr.setRequestHeader("content-range", `bytes ${input.start}-${input.end - 1}/${input.total}`);
    xhr.setRequestHeader("x-upload-session", input.sessionUrl);

    const abort = () => xhr.abort();
    if (input.signal.aborted) {
      reject(abortError());
      return;
    }
    input.signal.addEventListener("abort", abort, { once: true });

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) input.onChunkProgress(event.loaded);
    };
    xhr.onload = () => {
      input.signal.removeEventListener("abort", abort);
      const body = (xhr.response ?? {}) as { error?: string };
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      reject(new Error(friendlyUploadError(body.error || "The upload was interrupted")));
    };
    xhr.onerror = () => {
      input.signal.removeEventListener("abort", abort);
      reject(new Error(friendlyUploadError("The upload was interrupted")));
    };
    xhr.onabort = () => {
      input.signal.removeEventListener("abort", abort);
      reject(abortError());
    };
    xhr.send(input.chunk);
  });
}

function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw abortError();
}

function abortError() {
  return new DOMException("Upload cancelled", "AbortError");
}

export { recordingZipFile };
