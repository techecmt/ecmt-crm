import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { listRecordingObjects } from "@/lib/recordings/gcs";
import {
  cleanNodeName,
  hiddenNodeIds,
  isDescendant,
  isWithinNode,
  syncEntriesFromObjects,
  type LibraryNode,
} from "@/lib/recordings/tree";

export type { LibraryNode };

type NodeRow = {
  id: string;
  parent_id: string | null;
  kind: "folder" | "file";
  name: string;
  sync_key: string | null;
  source_code: string | null;
  gcs_object: string | null;
  size_bytes: number | null;
  deleted_at: string | null;
};

export type RecordingLinkSummary = {
  id: string;
  nodeId: string;
  nodeName: string;
  nodePath: string;
  kind: "folder" | "file";
  /** The course folder's code, used to show staff only their own courses' links. */
  courseCode: string | null;
  studentName: string | null;
  /** Full link; null for links made before addresses were kept. */
  url: string | null;
  tokenHint: string | null;
  expiresAt: string;
  revokedAt: string | null;
  status: "active" | "revoked" | "expired";
  createdAt: string;
  opens: number;
  ips: string[];
};

function toNode(row: NodeRow): LibraryNode {
  return {
    id: row.id,
    parentId: row.parent_id,
    kind: row.kind,
    name: row.name,
    size: row.size_bytes,
    sourceCode: row.source_code,
    deletedAt: row.deleted_at,
  };
}

async function loadRows(): Promise<NodeRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recording_nodes")
    .select("id, parent_id, kind, name, sync_key, source_code, gcs_object, size_bytes, deleted_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as NodeRow[];
}

export async function syncAndListNodes(): Promise<LibraryNode[]> {
  await syncRecordingNodes();
  const rows = await loadRows();
  const nodes = rows.map(toNode);
  const hidden = hiddenNodeIds(nodes);
  return nodes.filter((node) => !hidden.has(node.id));
}

async function syncRecordingNodes(): Promise<void> {
  const objects = await listRecordingObjects();
  const entries = syncEntriesFromObjects(objects);
  const rows = await loadRows();
  const bySync = new Map(rows.filter((row) => row.sync_key).map((row) => [row.sync_key as string, row]));
  const byObject = new Set(rows.map((row) => row.gcs_object).filter((value): value is string => !!value));
  const supabase = createAdminClient();

  for (const entry of entries) {
    if (entry.gcsObject && byObject.has(entry.gcsObject)) continue;
    if (entry.syncKey && bySync.has(entry.syncKey)) continue;
    const parent = entry.parentSyncKey ? bySync.get(entry.parentSyncKey) : null;
    if (entry.parentSyncKey && !parent) continue;
    const { data, error } = await supabase
      .from("recording_nodes")
      .insert({
        parent_id: parent?.id ?? null,
        kind: entry.kind,
        name: entry.name,
        sync_key: entry.syncKey,
        source_code: entry.sourceCode,
        gcs_object: entry.gcsObject,
        size_bytes: entry.size,
      })
      .select("id, parent_id, kind, name, sync_key, source_code, gcs_object, size_bytes, deleted_at")
      .single();
    if (error || !data) continue;
    const created = data as NodeRow;
    if (created.sync_key) bySync.set(created.sync_key, created);
    if (created.gcs_object) byObject.add(created.gcs_object);
  }
}

export async function assertUploadDestination(parentId: string | null, name: string): Promise<string> {
  const clean = cleanNodeName(name);
  if (!clean) throw new Error("Use an MP4 file with a name");
  const rows = await loadRows();
  assertFolderDestination(parentId, rows);
  assertSiblingName(rows, parentId, clean, null);
  return clean;
}

export async function addUploadedRecording(input: {
  parentId: string | null;
  name: string;
  object: string;
  size: number;
  createdBy: string;
}): Promise<void> {
  const name = await assertUploadDestination(input.parentId, input.name);
  const rows = await loadRows();
  if (rows.some((row) => row.gcs_object === input.object)) {
    throw new Error("That file is already in the library");
  }
  const supabase = createAdminClient();
  const { error } = await supabase.from("recording_nodes").insert({
    parent_id: input.parentId,
    kind: "file",
    name,
    gcs_object: input.object,
    size_bytes: input.size,
    created_by: input.createdBy,
  });
  if (error) throw new Error(folderError(error.message));
}

export async function createFolder(input: {
  parentId: string | null;
  name: string;
  createdBy: string;
}): Promise<string> {
  const name = cleanNodeName(input.name);
  if (!name) throw new Error("Enter a folder name without slashes");
  const rows = await loadRows();
  assertFolderDestination(input.parentId, rows);
  assertSiblingName(rows, input.parentId, name, null);
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recording_nodes")
    .insert({
      parent_id: input.parentId,
      kind: "folder",
      name,
      created_by: input.createdBy,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(folderError(error?.message ?? "Could not create the folder"));
  return data.id as string;
}

/** Reuse a folder with this name, or create it, so a zip can keep its own folders. */
export async function ensureFolder(input: {
  parentId: string | null;
  name: string;
  createdBy: string;
}): Promise<string> {
  const name = cleanNodeName(input.name);
  if (!name) throw new Error("Enter a folder name without slashes");
  const rows = await loadRows();
  assertFolderDestination(input.parentId, rows);
  const existing = rows.find(
    (row) =>
      !row.deleted_at &&
      row.parent_id === input.parentId &&
      row.name.toLowerCase() === name.toLowerCase(),
  );
  if (existing) {
    if (existing.kind !== "folder") throw new Error("An item in this folder already has that name");
    return existing.id;
  }
  return createFolder(input);
}

export async function renameNode(id: string, name: string): Promise<void> {
  const clean = cleanNodeName(name);
  if (!clean) throw new Error("Enter a name without slashes");
  const rows = await loadRows();
  const node = rows.find((row) => row.id === id && !row.deleted_at);
  if (!node) throw new Error("That item is no longer available");
  assertSiblingName(rows, node.parent_id, clean, id);
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("recording_nodes")
    .update({ name: clean, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(folderError(error.message));
}

export async function moveNode(id: string, parentId: string | null): Promise<void> {
  const rows = await loadRows();
  const nodes = rows.map(toNode);
  const node = nodes.find((item) => item.id === id && !item.deletedAt);
  if (!node) throw new Error("That item is no longer available");
  if (parentId === id) throw new Error("A folder cannot be moved into itself");
  if (parentId && isDescendant(parentId, id, nodes)) {
    throw new Error("A folder cannot be moved into one of its own folders");
  }
  assertFolderDestination(parentId, rows);
  assertSiblingName(rows, parentId, node.name, id);
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("recording_nodes")
    .update({ parent_id: parentId, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(folderError(error.message));
}

export async function deleteNode(id: string): Promise<void> {
  const rows = await loadRows();
  const node = rows.find((row) => row.id === id && !row.deleted_at);
  if (!node) throw new Error("That item is no longer available");
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("recording_nodes")
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function createShareLink(input: {
  nodeId: string;
  expiresAt: string;
  studentName: string;
  createdBy: string;
  origin: string;
}): Promise<{ url: string; expiresAt: string }> {
  const studentName = cleanStudentName(input.studentName);
  const expiresAt = new Date(input.expiresAt);
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    throw new Error("Choose an expiry date in the future");
  }
  const rows = await loadRows();
  const nodes = rows.map(toNode);
  const hidden = hiddenNodeIds(nodes);
  if (hidden.has(input.nodeId)) throw new Error("That item is no longer available");
  const token = randomBytes(24).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const supabase = createAdminClient();
  const { error } = await supabase.from("recording_share_links").insert({
    node_id: input.nodeId,
    token_hash: tokenHash,
    token_hint: token.slice(-4),
    token,
    student_name: studentName,
    expires_at: expiresAt.toISOString(),
    created_by: input.createdBy,
  });
  if (error) throw new Error(error.message);
  return {
    url: `${input.origin}/share/recordings/${token}`,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function listShareLinks(origin: string): Promise<RecordingLinkSummary[]> {
  const supabase = createAdminClient();
  const [{ data: links, error }, { data: views, error: viewError }, rows] = await Promise.all([
    supabase
      .from("recording_share_links")
      .select("id, node_id, token, token_hint, student_name, expires_at, revoked_at, created_at")
      .order("created_at", { ascending: false }),
    supabase.from("recording_share_views").select("share_link_id, ip"),
    loadRows(),
  ]);
  if (error) throw new Error(error.message);
  if (viewError) throw new Error(viewError.message);
  const names = new Map(rows.map((row) => [row.id, row]));
  const nodes = rows.map(toNode);
  const ipsByLink = new Map<string, { opens: number; ips: Set<string> }>();
  for (const view of views ?? []) {
    const id = view.share_link_id as string;
    const bucket = ipsByLink.get(id) ?? { opens: 0, ips: new Set<string>() };
    bucket.opens += 1;
    if (typeof view.ip === "string" && view.ip.length > 0) bucket.ips.add(view.ip);
    ipsByLink.set(id, bucket);
  }
  return (links ?? []).map((link) => {
    const node = names.get(link.node_id as string);
    const stats = ipsByLink.get(link.id as string);
    const revokedAt = (link.revoked_at as string | null) ?? null;
    const expiresAt = link.expires_at as string;
    const status = revokedAt
      ? "revoked"
      : new Date(expiresAt).getTime() <= Date.now()
        ? "expired"
        : "active";
    return {
      id: link.id as string,
      nodeId: link.node_id as string,
      nodeName: node?.name ?? "Deleted item",
      nodePath: node ? pathOf(link.node_id as string, nodes).slice(0, -1).join(" / ") : "",
      kind: node?.kind ?? "file",
      courseCode: courseCodeOf(link.node_id as string, nodes),
      studentName: (link.student_name as string | null) ?? null,
      url: link.token ? `${origin}/share/recordings/${link.token as string}` : null,
      tokenHint: (link.token_hint as string | null) ?? null,
      expiresAt,
      revokedAt,
      status,
      createdAt: link.created_at as string,
      opens: stats?.opens ?? 0,
      ips: [...(stats?.ips ?? [])].sort(),
    };
  });
}

export async function setShareLinkStatus(id: string, status: "active" | "revoked"): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("recording_share_links")
    .update({ revoked_at: status === "revoked" ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function setShareLinkStudent(id: string, name: string): Promise<void> {
  const studentName = cleanStudentName(name);
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("recording_share_links")
    .update({ student_name: studentName })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

/** The course code of a link's item, or undefined when the link does not exist. */
export async function shareLinkCourse(id: string): Promise<string | null | undefined> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recording_share_links")
    .select("node_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return undefined;
  const rows = await loadRows();
  return courseCodeOf(data.node_id as string, rows.map(toNode));
}

export async function nodeCourse(nodeId: string): Promise<string | null> {
  const rows = await loadRows();
  return courseCodeOf(nodeId, rows.map(toNode));
}

export async function setShareLinkExpiry(id: string, expiresAt: string): Promise<void> {
  const when = new Date(expiresAt);
  if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
    throw new Error("Choose an expiry date in the future");
  }
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("recording_share_links")
    .update({ expires_at: when.toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function openShare(token: string, visit: Visit): Promise<{
  root: { id: string; kind: "folder" | "file"; name: string };
  expiresAt: string;
  nodes: Array<{ id: string; parentId: string | null; kind: "folder" | "file"; name: string; size: number | null }>;
} | null> {
  const link = await findActiveLink(token);
  if (!link) return null;
  const rows = await loadRows();
  const nodes = rows.map(toNode);
  const hidden = hiddenNodeIds(nodes);
  if (hidden.has(link.nodeId)) return null;
  const visible = nodes.filter(
    (node) => !hidden.has(node.id) && isWithinNode(node.id, link.nodeId, nodes),
  );
  const root = visible.find((node) => node.id === link.nodeId);
  if (!root) return null;
  await recordView(link.id, root.id, visit);
  return {
    root: { id: root.id, kind: root.kind, name: root.name },
    expiresAt: link.expiresAt,
    nodes: visible.map((node) => ({
      id: node.id,
      parentId: node.id === root.id ? null : node.parentId,
      kind: node.kind,
      name: node.name,
      size: node.size,
    })),
  };
}

export async function sharedFileObject(
  token: string,
  nodeId: string,
  visit: Visit,
  options: { record?: boolean } = {},
): Promise<{ name: string; object: string } | null> {
  const link = await findActiveLink(token);
  if (!link) return null;
  const rows = await loadRows();
  const nodes = rows.map(toNode);
  const hidden = hiddenNodeIds(nodes);
  if (hidden.has(link.nodeId) || hidden.has(nodeId)) return null;
  if (!isWithinNode(nodeId, link.nodeId, nodes)) return null;
  const file = rows.find((row) => row.id === nodeId && row.kind === "file" && row.gcs_object);
  if (!file?.gcs_object) return null;
  // A URL refresh mid-playback is the same viewing, so it is not counted again.
  if (options.record !== false) await recordView(link.id, nodeId, visit);
  return { name: file.name, object: file.gcs_object };
}

export async function staffFileObject(nodeId: string): Promise<{ name: string; object: string; sourceCode: string | null } | null> {
  const rows = await loadRows();
  const nodes = rows.map(toNode);
  const hidden = hiddenNodeIds(nodes);
  if (hidden.has(nodeId)) return null;
  const file = rows.find((row) => row.id === nodeId && row.kind === "file" && row.gcs_object);
  if (!file?.gcs_object) return null;
  let sourceCode: string | null = null;
  let current: string | null = nodeId;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  while (current) {
    const node = byId.get(current);
    if (!node) break;
    if (node.sourceCode) sourceCode = node.sourceCode;
    current = node.parentId;
  }
  return { name: file.name, object: file.gcs_object, sourceCode };
}

type Visit = { ip: string; userAgent: string | null };

async function findActiveLink(
  token: string,
): Promise<{ id: string; nodeId: string; expiresAt: string } | null> {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recording_share_links")
    .select("id, node_id, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error || !data) return null;
  if (data.revoked_at) return null;
  if (new Date(data.expires_at as string).getTime() <= Date.now()) return null;
  return {
    id: data.id as string,
    nodeId: data.node_id as string,
    expiresAt: data.expires_at as string,
  };
}

async function recordView(linkId: string, nodeId: string, visit: Visit): Promise<void> {
  const supabase = createAdminClient();
  await supabase.from("recording_share_views").insert({
    share_link_id: linkId,
    node_id: nodeId,
    ip: visit.ip.slice(0, 80),
    user_agent: visit.userAgent?.slice(0, 300) ?? null,
  });
}

function cleanStudentName(value: string): string {
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) throw new Error("Enter the student's name");
  if (name.length > 120) throw new Error("Keep the student's name under 120 characters");
  return name;
}

function courseCodeOf(nodeId: string, nodes: LibraryNode[]): string | null {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let code: string | null = null;
  let current = byId.get(nodeId);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.sourceCode) code = current.sourceCode;
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return code;
}

function pathOf(nodeId: string, nodes: LibraryNode[]): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const names: string[] = [];
  let current = byId.get(nodeId);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return names;
}

function assertFolderDestination(parentId: string | null, rows: NodeRow[]): void {
  if (!parentId) return;
  const parent = rows.find((row) => row.id === parentId && !row.deleted_at);
  if (!parent || parent.kind !== "folder") throw new Error("Choose a folder");
}

function assertSiblingName(rows: NodeRow[], parentId: string | null, name: string, exceptId: string | null): void {
  const clash = rows.some(
    (row) =>
      row.id !== exceptId &&
      !row.deleted_at &&
      row.parent_id === parentId &&
      row.name.toLowerCase() === name.toLowerCase(),
  );
  if (clash) throw new Error("An item in this folder already has that name");
}

function folderError(message: string): string {
  if (message.toLowerCase().includes("duplicate") || message.includes("recording_nodes_live_sibling")) {
    return "An item in this folder already has that name";
  }
  return message;
}
