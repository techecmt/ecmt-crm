import { createHash, createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

import { RECORDINGS_BUCKET } from "./object-path.ts";

type ServiceAccount = {
  client_email: string;
  private_key: string;
};

let cachedToken: { value: string; at: number } | null = null;
let cachedWriteToken: { value: string; at: number } | null = null;

export async function listRecordingObjects(): Promise<Array<{ name: string; size: number }>> {
  const token = await getGcsAccessToken();
  const items: Array<{ name: string; size: number }> = [];
  let page = "";
  do {
    const url = new URL(
      `https://storage.googleapis.com/storage/v1/b/${RECORDINGS_BUCKET}/o`,
    );
    url.searchParams.set("fields", "items(name,size),nextPageToken");
    url.searchParams.set("maxResults", "1000");
    if (page) url.searchParams.set("pageToken", page);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const body = (await res.json()) as {
      items?: Array<{ name?: string; size?: string }>;
      nextPageToken?: string;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(body.error?.message || "Could not list recordings");
    }
    for (const item of body.items ?? []) {
      if (typeof item.name === "string") {
        items.push({ name: item.name, size: Number(item.size) || 0 });
      }
    }
    page = body.nextPageToken || "";
  } while (page);
  return items;
}

/** Browser-playable URL. The bucket stays private. */
export function signRecordingReadUrl(object: string, expiresSeconds = 60 * 60): string {
  const account = loadServiceAccount();
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const day = stamp.slice(0, 8);
  const scope = `${day}/auto/storage/goog4_request`;
  const credential = `${account.client_email}/${scope}`;
  const host = "storage.googleapis.com";
  const path = `/${RECORDINGS_BUCKET}/${object.split("/").map(encodeRfc3986).join("/")}`;
  const canonicalQuery = [
    ["X-Goog-Algorithm", "GOOG4-RSA-SHA256"],
    ["X-Goog-Credential", credential],
    ["X-Goog-Date", stamp],
    ["X-Goog-Expires", String(expiresSeconds)],
    ["X-Goog-SignedHeaders", "host"],
  ]
    .map(([key, value]) => `${encodeRfc3986(key)}=${encodeRfc3986(value)}`)
    .join("&");
  const canonical = [
    "GET",
    path,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const hash = createHash("sha256").update(canonical).digest("hex");
  const stringToSign = ["GOOG4-RSA-SHA256", stamp, scope, hash].join("\n");
  const signer = createSign("RSA-SHA256");
  signer.update(stringToSign);
  const signature = signer.sign(account.private_key).toString("hex");
  return `https://${host}${path}?${canonicalQuery}&X-Goog-Signature=${signature}`;
}

export async function startRecordingUpload(object: string, size: number): Promise<string> {
  const token = await getGcsWriteToken();
  const url = new URL(
    `https://storage.googleapis.com/upload/storage/v1/b/${RECORDINGS_BUCKET}/o`,
  );
  url.searchParams.set("uploadType", "resumable");
  url.searchParams.set("name", object);
  url.searchParams.set("ifGenerationMatch", "0");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(size),
    },
    body: JSON.stringify({ contentType: "video/mp4" }),
  });
  const session = res.headers.get("location");
  if (!res.ok || !session) {
    throw new Error("Could not start the upload");
  }
  return session;
}

export async function putRecordingUploadChunk(
  sessionUrl: string,
  bytes: Uint8Array,
  range: { start: number; end: number; total: number },
): Promise<"continue" | "done"> {
  const res = await fetch(sessionUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(bytes.byteLength),
      "Content-Range": `bytes ${range.start}-${range.end}/${range.total}`,
    },
    body: new Blob([new Uint8Array(bytes)]),
  });
  await res.arrayBuffer().catch(() => undefined);
  if (res.status === 308) return "continue";
  if (res.ok) return "done";
  throw new Error("The upload was interrupted");
}

export async function recordingObjectSize(object: string): Promise<number | null> {
  const token = await getGcsAccessToken();
  const url = `https://storage.googleapis.com/storage/v1/b/${RECORDINGS_BUCKET}/o/${encodeURIComponent(object)}?fields=size`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  const body = (await res.json()) as { size?: string; error?: { message?: string } };
  if (!res.ok) throw new Error(body.error?.message || "Could not check the upload");
  const size = Number(body.size);
  return Number.isFinite(size) ? size : null;
}

async function getGcsAccessToken(): Promise<string> {
  if (cachedToken && Date.now() - cachedToken.at < 50 * 60 * 1000) return cachedToken.value;
  const account = loadServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/devstorage.read_only",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  ).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  signer.end();
  const assertion = `${header}.${claim}.${signer.sign(account.private_key).toString("base64url")}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!res.ok || !body.access_token) throw new Error("Could not sign in to Cloud Storage");
  cachedToken = { value: body.access_token, at: Date.now() };
  return cachedToken.value;
}

async function getGcsWriteToken(): Promise<string> {
  if (cachedWriteToken && Date.now() - cachedWriteToken.at < 50 * 60 * 1000) return cachedWriteToken.value;
  const account = loadServiceAccount();
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/devstorage.read_write",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  ).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  signer.end();
  const assertion = `${header}.${claim}.${signer.sign(account.private_key).toString("base64url")}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!res.ok || !body.access_token) throw new Error("Could not sign in to Cloud Storage");
  cachedWriteToken = { value: body.access_token, at: Date.now() };
  return cachedWriteToken.value;
}

function loadServiceAccount(): ServiceAccount {
  const inline = process.env.GCS_SERVICE_ACCOUNT_JSON?.trim();
  if (inline?.startsWith("{")) return JSON.parse(inline) as ServiceAccount;
  const path =
    process.env.GCS_SERVICE_ACCOUNT_FILE?.trim() ||
    `${homedir()}/.config/ecmt-crm/gcs-service-account.json`;
  return JSON.parse(readFileSync(/*turbopackIgnore: true*/ path, "utf8")) as ServiceAccount;
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}
