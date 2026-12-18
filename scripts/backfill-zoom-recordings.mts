/**
 * Copy existing Zoom cloud MP4s into gs://edusphere-class-recordings.
 *
 * Idempotent: an object that is already in the bucket is left alone.
 * Nothing is deleted from Zoom. Chat and audio files are skipped.
 *
 *   node --experimental-strip-types scripts/backfill-zoom-recordings.mts
 *   node --experimental-strip-types scripts/backfill-zoom-recordings.mts --limit=1
 */

import { createSign } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { Readable } from "node:stream";
import https from "node:https";
import {
  RECORDINGS_BUCKET,
  classRecordingObjectPaths,
} from "../lib/recordings/object-path.ts";

const KEY_PATH = `${homedir()}/.config/ecmt-crm/gcs-service-account.json`;
const LOG_PATH = `${homedir()}/.config/ecmt-crm/recording-backfill.jsonl`;
const FROM = "2025-11-01";
const TO = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Singapore",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

type ZoomFile = {
  meetingUuid: string;
  meetingId: number | null;
  recordingFileId: string;
  hostId: string | null;
  hostEmail: string | null;
  topic: string | null;
  recordingType: string | null;
  fileSizeBytes: number;
  recordingStart: string | null;
  recordingEnd: string | null;
  downloadUrl: string;
};

const limit = readLimit(process.argv.slice(2));

const env = loadEnv(".env.local");
const serviceAccount = JSON.parse(readFileSync(KEY_PATH, "utf8")) as {
  client_email: string;
  private_key: string;
};

let zoomToken = "";
let zoomTokenAt = 0;
let gcsToken = "";
let gcsTokenAt = 0;

const files = await listMp4s();
const objectPaths = classRecordingObjectPaths(files);
const selected = files.slice(0, limit);
console.log(
  `found ${files.length} mp4s, copying ${selected.length} into gs://${RECORDINGS_BUCKET}`,
);

let copied = 0;
let skipped = 0;
let failed = 0;

for (const file of selected) {
  const object = objectPaths.get(file.recordingFileId);
  if (!object) {
    failed += 1;
    console.log(`fail  ${file.recordingFileId}  missing object path`);
    continue;
  }
  try {
    if (await objectExists(object)) {
      skipped += 1;
      console.log(`skip  ${object}`);
      continue;
    }
    const size = await upload(file, object);
    copied += 1;
    appendFileSync(
      LOG_PATH,
      `${JSON.stringify({
        at: new Date().toISOString(),
        object,
        bytes: size,
        zoomRecordingFileId: file.recordingFileId,
        zoomMeetingUuid: file.meetingUuid,
        recordingStart: file.recordingStart,
      })}\n`,
    );
    console.log(`ok    ${object}  ${formatGb(size)}`);
  } catch (error) {
    failed += 1;
    const message = error instanceof Error ? error.message : "upload failed";
    console.log(`fail  ${object}  ${message}`);
  }
}

console.log(`done  copied=${copied} skipped=${skipped} failed=${failed}`);
if (failed > 0) process.exitCode = 1;

async function listMp4s(): Promise<ZoomFile[]> {
  const headers = { Authorization: `Bearer ${await getZoomToken()}` };
  const found: ZoomFile[] = [];
  for (const [from, to] of monthRanges(FROM, TO)) {
    let page = "";
    do {
      const url = new URL("https://api.zoom.us/v2/accounts/me/recordings");
      url.searchParams.set("from", from);
      url.searchParams.set("to", to);
      url.searchParams.set("page_size", "300");
      if (page) url.searchParams.set("next_page_token", page);
      const body = await zoomJson(url, headers);
      for (const meeting of asRecords(body.meetings)) {
        if (typeof meeting.uuid !== "string") continue;
        for (const file of asRecords(meeting.recording_files)) {
          const fileType = typeof file.file_type === "string" ? file.file_type : "";
          if (fileType.toUpperCase() !== "MP4" || file.status !== "completed") continue;
          if (typeof file.id !== "string" || typeof file.download_url !== "string") continue;
          const size = typeof file.file_size === "number" ? file.file_size : 0;
          if (size <= 0) continue;
          found.push({
            meetingUuid: meeting.uuid,
            meetingId: typeof meeting.id === "number" ? meeting.id : null,
            recordingFileId: file.id,
            hostId: stringOrNull(meeting.host_id),
            hostEmail: stringOrNull(meeting.host_email),
            topic: stringOrNull(meeting.topic),
            recordingType: stringOrNull(file.recording_type),
            fileSizeBytes: size,
            recordingStart: stringOrNull(file.recording_start),
            recordingEnd: stringOrNull(file.recording_end),
            downloadUrl: file.download_url,
          });
        }
      }
      page = typeof body.next_page_token === "string" ? body.next_page_token : "";
    } while (page);
  }
  found.sort((a, b) => (a.recordingStart ?? "").localeCompare(b.recordingStart ?? ""));
  return found;
}

async function upload(file: ZoomFile, object: string): Promise<number> {
  const downloadToken = await downloadAccessToken(file.meetingUuid);
  const download = await fetch(file.downloadUrl, {
    headers: { Authorization: `Bearer ${downloadToken}` },
    redirect: "follow",
  });
  if (!download.ok || !download.body) {
    throw new Error(`zoom download ${download.status}`);
  }

  const token = await getGcsToken();
  const startUrl = new URL(
    `https://storage.googleapis.com/upload/storage/v1/b/${RECORDINGS_BUCKET}/o`,
  );
  startUrl.searchParams.set("uploadType", "resumable");
  startUrl.searchParams.set("name", object);
  startUrl.searchParams.set("ifGenerationMatch", "0");
  const started = await fetch(startUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(file.fileSizeBytes),
    },
    body: JSON.stringify({ contentType: "video/mp4" }),
  });
  if (started.status === 412) {
    await download.body.cancel();
    return file.fileSizeBytes;
  }
  const session = started.headers.get("location");
  if (!started.ok || !session) {
    await download.body.cancel();
    throw new Error(`gcs session ${started.status}`);
  }

  const result = await putStream(session, download.body, file.fileSizeBytes);
  const uploaded = typeof result.size === "string" ? Number(result.size) : NaN;
  if (!Number.isFinite(uploaded) || uploaded !== file.fileSizeBytes) {
    throw new Error(`size mismatch zoom=${file.fileSizeBytes} gcs=${result.size ?? "missing"}`);
  }
  return uploaded;
}

async function downloadAccessToken(meetingUuid: string): Promise<string> {
  const headers = { Authorization: `Bearer ${await getZoomToken()}` };
  const uuid = encodeURIComponent(encodeURIComponent(meetingUuid));
  const url = new URL(`https://api.zoom.us/v2/meetings/${uuid}/recordings`);
  url.searchParams.set("include_fields", "download_access_token");
  const body = await zoomJson(url, headers);
  const token = body.download_access_token;
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("zoom did not return a download token");
  }
  return token;
}

async function objectExists(object: string): Promise<boolean> {
  const token = await getGcsToken();
  const url = `https://storage.googleapis.com/storage/v1/b/${RECORDINGS_BUCKET}/o/${encodeURIComponent(object)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  await res.body?.cancel();
  if (res.status === 200) return true;
  if (res.status === 404) return false;
  throw new Error(`gcs stat ${res.status}`);
}

function putStream(
  sessionUrl: string,
  body: ReadableStream<Uint8Array>,
  size: number,
): Promise<{ size?: string }> {
  const stream = Readable.fromWeb(body);
  return new Promise((resolve, reject) => {
    const request = https.request(
      sessionUrl,
      {
        method: "PUT",
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": String(size),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          if ((response.statusCode ?? 500) >= 300) {
            reject(new Error(`gcs put ${response.statusCode} ${raw.slice(0, 180)}`));
            return;
          }
          try {
            resolve(JSON.parse(raw) as { size?: string });
          } catch {
            reject(new Error("gcs put returned a non-json body"));
          }
        });
      },
    );
    request.setTimeout(30 * 60 * 1000, () => {
      request.destroy(new Error("gcs put timed out"));
    });
    request.on("error", reject);
    stream.on("error", reject);
    stream.pipe(request);
  });
}

async function zoomJson(url: URL, headers: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(url, { headers });
  const body = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    const message = typeof body.message === "string" ? body.message : `zoom ${res.status}`;
    throw new Error(message);
  }
  return body;
}

async function getZoomToken(): Promise<string> {
  if (zoomToken && Date.now() - zoomTokenAt < 50 * 60 * 1000) return zoomToken;
  const basic = Buffer.from(`${env.ZOOM_CLIENT_ID}:${env.ZOOM_CLIENT_SECRET}`).toString("base64");
  const res = await fetch(
    `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(env.ZOOM_ACCOUNT_ID)}`,
    { method: "POST", headers: { Authorization: `Basic ${basic}` } },
  );
  const body = (await res.json()) as { access_token?: string };
  if (!res.ok || !body.access_token) throw new Error("zoom token failed");
  zoomToken = body.access_token;
  zoomTokenAt = Date.now();
  return zoomToken;
}

async function getGcsToken(): Promise<string> {
  if (gcsToken && Date.now() - gcsTokenAt < 50 * 60 * 1000) return gcsToken;
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: "https://www.googleapis.com/auth/devstorage.read_write",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  signer.end();
  const signature = signer.sign(serviceAccount.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claim}.${signature}`,
    }),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!res.ok || !body.access_token) throw new Error("gcs token failed");
  gcsToken = body.access_token;
  gcsTokenAt = Date.now();
  return gcsToken;
}

function monthRanges(fromIso: string, toIso: string): Array<[string, string]> {
  const ranges: Array<[string, string]> = [];
  const end = new Date(`${toIso}T00:00:00Z`);
  let cursor = new Date(`${fromIso.slice(0, 7)}-01T00:00:00Z`);
  while (cursor <= end) {
    const from = cursor.toISOString().slice(0, 10);
    const next = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    const monthEnd = new Date(next.getTime() - 86_400_000);
    const to = monthEnd > end ? end : monthEnd;
    ranges.push([from, to.toISOString().slice(0, 10)]);
    cursor = next;
  }
  return ranges;
}

function loadEnv(path: string): Record<string, string> {
  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index), line.slice(index + 1)];
      }),
  );
}

function readLimit(argv: string[]): number {
  const flag = argv.find((arg) => arg.startsWith("--limit="));
  if (!flag) return Number.POSITIVE_INFINITY;
  const value = Number(flag.slice("--limit=".length));
  if (!Number.isInteger(value) || value < 1) throw new Error("--limit must be a positive integer");
  return value;
}

function asRecords(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => {
    return typeof item === "object" && item !== null && !Array.isArray(item);
  });
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function base64url(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function formatGb(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
