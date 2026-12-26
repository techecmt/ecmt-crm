import { cleanNodeName } from "./tree.ts";
import { recordingUploadName, UPLOAD_MAX_BYTES } from "./upload.ts";

const EOCD = 0x06054b50;
const ZIP64_EOCD = 0x06064b50;
const ZIP64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const ZIP64_EXTRA = 0x0001;
const MAX_COMMENT = 65535;
const EOCD_MIN = 22;

export type ZipSource = {
  size: number;
  slice: (start: number, end: number) => Promise<Uint8Array>;
};

export type ZipRecording = {
  path: string;
  folders: string[];
  fileName: string;
  size: number;
  extract: () => Promise<Blob>;
};

type ZipEntry = {
  name: string;
  flags: number;
  compression: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

export function recordingZipFile(fileName: string): boolean {
  return /\.zip$/i.test(fileName);
}

export function blobZipSource(blob: Blob): ZipSource {
  return {
    size: blob.size,
    slice: async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer()),
  };
}

/** MP4s inside a zip, with the folder path they should keep in the library. */
export async function listRecordingZip(source: ZipSource): Promise<{
  recordings: ZipRecording[];
  skipped: number;
}> {
  const entries = await readCentralDirectory(source);
  const recordings: ZipRecording[] = [];
  let skipped = 0;
  for (const entry of entries) {
    const parsed = recordingFromZipPath(entry.name);
    if (!parsed) {
      if (countsAsSkipped(entry.name)) skipped += 1;
      continue;
    }
    if (entry.uncompressedSize <= 0 || entry.uncompressedSize > UPLOAD_MAX_BYTES) {
      skipped += 1;
      continue;
    }
    recordings.push({
      ...parsed,
      size: entry.uncompressedSize,
      extract: () => extractEntry(source, entry),
    });
  }
  return { recordings, skipped };
}

function countsAsSkipped(path: string): boolean {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length === 0 || path.endsWith("/")) return false;
  if (parts.some((part) => part === "__MACOSX" || part.startsWith("."))) return false;
  return true;
}

export function recordingFromZipPath(path: string): {
  path: string;
  folders: string[];
  fileName: string;
} | null {
  const parts = path
    .replace(/\\/g, "/")
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.some((part) => part === ".." || part === "__MACOSX")) return null;
  if (parts.some((part) => part.startsWith("."))) return null;
  const fileName = parts[parts.length - 1];
  if (!recordingUploadName(fileName)) return null;
  const folders: string[] = [];
  for (const part of parts.slice(0, -1)) {
    const name = cleanNodeName(part);
    if (!name) return null;
    folders.push(name);
  }
  return { path: [...folders, fileName].join("/"), folders, fileName };
}

async function extractEntry(source: ZipSource, entry: ZipEntry): Promise<Blob> {
  if (entry.flags & 0x1) throw new Error("That zip is password protected");
  if (entry.compression !== 0 && entry.compression !== 8) {
    throw new Error("That zip uses a compression this page cannot open");
  }
  const header = await source.slice(entry.localOffset, entry.localOffset + 30);
  if (header.byteLength < 30 || readU32(header, 0) !== LOCAL) {
    throw new Error("That zip file is damaged");
  }
  const nameLen = readU16(header, 26);
  const extraLen = readU16(header, 28);
  const dataStart = entry.localOffset + 30 + nameLen + extraLen;
  const compressed = await source.slice(dataStart, dataStart + entry.compressedSize);
  if (compressed.byteLength !== entry.compressedSize) throw new Error("That zip file is damaged");
  const bytes = entry.compression === 0 ? compressed : await inflateRaw(compressed);
  if (bytes.byteLength !== entry.uncompressedSize) throw new Error("That zip file is damaged");
  return new Blob([copyBytes(bytes)], { type: "video/mp4" });
}

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([copyBytes(bytes)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readCentralDirectory(source: ZipSource): Promise<ZipEntry[]> {
  if (source.size < EOCD_MIN) throw new Error("That zip file is damaged");
  const tailSize = Math.min(source.size, EOCD_MIN + MAX_COMMENT);
  const tail = await source.slice(source.size - tailSize, source.size);
  const eocdAt = findSignature(tail, EOCD);
  if (eocdAt < 0) throw new Error("Choose a zip folder of MP4 recordings");
  const commentLen = readU16(tail, eocdAt + 20);
  if (eocdAt + EOCD_MIN + commentLen !== tail.byteLength) {
    throw new Error("That zip file is damaged");
  }
  let entries = readU16(tail, eocdAt + 10);
  let directorySize = readU32(tail, eocdAt + 12);
  let directoryOffset = readU32(tail, eocdAt + 16);
  if (entries === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    const zip64 = await readZip64(source, source.size - tailSize + eocdAt);
    entries = zip64.entries;
    directorySize = zip64.directorySize;
    directoryOffset = zip64.directoryOffset;
  }
  if (directoryOffset + directorySize > source.size) throw new Error("That zip file is damaged");
  const directory = await source.slice(directoryOffset, directoryOffset + directorySize);
  const found: ZipEntry[] = [];
  let offset = 0;
  for (let index = 0; index < entries; index += 1) {
    if (offset + 46 > directory.byteLength || readU32(directory, offset) !== CENTRAL) {
      throw new Error("That zip file is damaged");
    }
    const flags = readU16(directory, offset + 8);
    const compression = readU16(directory, offset + 10);
    let compressedSize = readU32(directory, offset + 20);
    let uncompressedSize = readU32(directory, offset + 24);
    const nameLen = readU16(directory, offset + 28);
    const extraLen = readU16(directory, offset + 30);
    const commentLength = readU16(directory, offset + 32);
    let localOffset = readU32(directory, offset + 42);
    const nameStart = offset + 46;
    const extraStart = nameStart + nameLen;
    const next = extraStart + extraLen + commentLength;
    if (next > directory.byteLength) throw new Error("That zip file is damaged");
    const nameBytes = directory.subarray(nameStart, extraStart);
    const extra = directory.subarray(extraStart, extraStart + extraLen);
    const zip64 = readZip64Extra(extra, {
      uncompressedSize,
      compressedSize,
      localOffset,
    });
    uncompressedSize = zip64.uncompressedSize;
    compressedSize = zip64.compressedSize;
    localOffset = zip64.localOffset;
    found.push({
      name: decodeZipName(nameBytes, flags),
      flags,
      compression,
      compressedSize,
      uncompressedSize,
      localOffset,
    });
    offset = next;
  }
  return found;
}

async function readZip64(
  source: ZipSource,
  eocdOffset: number,
): Promise<{ entries: number; directorySize: number; directoryOffset: number }> {
  if (eocdOffset < 20) throw new Error("That zip file is damaged");
  const locator = await source.slice(eocdOffset - 20, eocdOffset);
  if (readU32(locator, 0) !== ZIP64_LOCATOR) throw new Error("That zip file is damaged");
  const zip64Offset = readU64(locator, 8);
  const record = await source.slice(zip64Offset, zip64Offset + 56);
  if (record.byteLength < 56 || readU32(record, 0) !== ZIP64_EOCD) {
    throw new Error("That zip file is damaged");
  }
  return {
    entries: readU64(record, 32),
    directorySize: readU64(record, 40),
    directoryOffset: readU64(record, 48),
  };
}

function readZip64Extra(
  extra: Uint8Array,
  values: { uncompressedSize: number; compressedSize: number; localOffset: number },
): { uncompressedSize: number; compressedSize: number; localOffset: number } {
  let offset = 0;
  while (offset + 4 <= extra.byteLength) {
    const id = readU16(extra, offset);
    const size = readU16(extra, offset + 2);
    const start = offset + 4;
    const end = start + size;
    if (end > extra.byteLength) break;
    if (id === ZIP64_EXTRA) {
      let cursor = start;
      const next = () => {
        if (cursor + 8 > end) throw new Error("That zip file is damaged");
        const value = readU64(extra, cursor);
        cursor += 8;
        return value;
      };
      if (values.uncompressedSize === 0xffffffff) values.uncompressedSize = next();
      if (values.compressedSize === 0xffffffff) values.compressedSize = next();
      if (values.localOffset === 0xffffffff) values.localOffset = next();
      return values;
    }
    offset = end;
  }
  return values;
}

function decodeZipName(bytes: Uint8Array, flags: number): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (flags & 0x800) return utf8;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}

function findSignature(bytes: Uint8Array, signature: number): number {
  for (let index = bytes.byteLength - EOCD_MIN; index >= 0; index -= 1) {
    if (readU32(bytes, index) === signature) return index;
  }
  return -1;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readU64(bytes: Uint8Array, offset: number): number {
  const value = readU32(bytes, offset) + readU32(bytes, offset + 4) * 2 ** 32;
  if (!Number.isSafeInteger(value)) throw new Error("That zip file is too large");
  return value;
}
