import { libraryFromObjects } from "./library.ts";

export type LibraryNode = {
  id: string;
  parentId: string | null;
  kind: "folder" | "file";
  name: string;
  size: number | null;
  sourceCode: string | null;
  deletedAt: string | null;
};

export type SyncEntry = {
  kind: "folder" | "file";
  name: string;
  syncKey: string | null;
  parentSyncKey: string | null;
  sourceCode: string | null;
  gcsObject: string | null;
  size: number | null;
};

const NAME_LIMIT = 140;

export function cleanNodeName(value: string): string | null {
  const name = value.replace(/\s+/g, " ").trim();
  if (!name || name.length > NAME_LIMIT || /[\\/]/.test(name)) return null;
  return name;
}

export function folderNameForDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Folders and files implied by the objects already stored in the bucket. */
export function syncEntriesFromObjects(
  items: Array<{ name: string; size: number }>,
): SyncEntry[] {
  const library = libraryFromObjects(items);
  const entries: SyncEntry[] = [];
  for (const course of library) {
    entries.push({
      kind: "folder",
      name: course.code,
      syncKey: `course:${course.code}`,
      parentSyncKey: null,
      sourceCode: course.code,
      gcsObject: null,
      size: null,
    });
    for (const dateFolder of course.dates) {
      entries.push({
        kind: "folder",
        name: folderNameForDate(dateFolder.date),
        syncKey: `date:${course.code}/${dateFolder.date}`,
        parentSyncKey: `course:${course.code}`,
        sourceCode: null,
        gcsObject: null,
        size: null,
      });
      for (const file of dateFolder.files) {
        entries.push({
          kind: "file",
          name: file.name,
          syncKey: null,
          parentSyncKey: `date:${course.code}/${dateFolder.date}`,
          sourceCode: null,
          gcsObject: file.object,
          size: file.size,
        });
      }
    }
  }
  return entries;
}

/** In-memory folders used until the library tables exist in the database. */
export function previewNodesFromObjects(
  items: Array<{ name: string; size: number }>,
): LibraryNode[] {
  const idBySync = new Map<string, string>();
  const nodes: LibraryNode[] = [];
  for (const entry of syncEntriesFromObjects(items)) {
    const id = entry.syncKey ?? `gcs:${entry.gcsObject ?? ""}`;
    if (entry.syncKey) idBySync.set(entry.syncKey, id);
    nodes.push({
      id,
      parentId: entry.parentSyncKey ? (idBySync.get(entry.parentSyncKey) ?? null) : null,
      kind: entry.kind,
      name: entry.name,
      size: entry.size,
      sourceCode: entry.sourceCode,
      deletedAt: null,
    });
  }
  return nodes;
}

export function hiddenNodeIds(nodes: LibraryNode[]): Set<string> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const hidden = new Set<string>();
  function isHidden(id: string, seen: Set<string>): boolean {
    if (hidden.has(id)) return true;
    if (seen.has(id)) return true;
    const node = byId.get(id);
    if (!node || node.deletedAt) return true;
    if (!node.parentId) return false;
    seen.add(id);
    return isHidden(node.parentId, seen);
  }
  for (const node of nodes) {
    if (isHidden(node.id, new Set())) hidden.add(node.id);
  }
  return hidden;
}

export function isWithinNode(
  nodeId: string,
  rootId: string,
  nodes: Array<Pick<LibraryNode, "id" | "parentId">>,
): boolean {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let current: string | null = nodeId;
  const seen = new Set<string>();
  while (current) {
    if (current === rootId) return true;
    if (seen.has(current)) return false;
    seen.add(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return false;
}

export function isDescendant(
  nodeId: string,
  ancestorId: string,
  nodes: Array<Pick<LibraryNode, "id" | "parentId">>,
): boolean {
  return nodeId !== ancestorId && isWithinNode(nodeId, ancestorId, nodes);
}
