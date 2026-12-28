"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Folder,
  FolderInput,
  FolderPlus,
  Link2,
  Link2Off,
  MoreHorizontal,
  Pencil,
  PlayCircle,
  Search,
  Share2,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { formatDay, formatSize, sortByName } from "@/components/class-recordings/format";
import {
  isAbortError,
  recordingZipFile,
  sendRecording,
  sendRecordingZip,
} from "@/components/class-recordings/upload-client";
import {
  UploadDropOverlay,
  UploadPanel,
  type UploadItem,
} from "@/components/class-recordings/upload-panel";
import {
  friendlyUploadError,
  isUploadActive,
  validateRecordingUpload,
} from "@/lib/recordings/upload-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProfiles } from "@/lib/hooks/use-profiles";
import { cn } from "@/lib/utils";

type Node = {
  id: string;
  parentId: string | null;
  kind: "folder" | "file";
  name: string;
  size: number | null;
  sourceCode: string | null;
};

type LinkRow = {
  id: string;
  nodeId: string;
  nodeName: string;
  nodePath: string;
  kind: "folder" | "file";
  studentName: string | null;
  url: string | null;
  expiresAt: string;
  createdAt: string;
  status: "active" | "revoked" | "expired";
  opens: number;
  ips: string[];
};

type Sort = { key: "name" | "size"; dir: "asc" | "desc" };

const ROOT = "root";
const RECORDINGS_PATH = "/dashboard/class-recordings";

export function ClassRecordingsPageClient({
  canManageAccess,
}: {
  canManageAccess: boolean;
}) {
  const [nodes, setNodes] = React.useState<Node[] | null>(null);
  const [links, setLinks] = React.useState<LinkRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const requestedFolder = folderFromPathname(pathname);
  /** Set while a click, rename, or move has not caught up with the address yet. */
  const [pendingFolderId, setPendingFolderId] = React.useState<string | null | undefined>(undefined);
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<Sort>({ key: "name", dir: "asc" });
  const [playing, setPlaying] = React.useState<Node | null>(null);
  const [accessOpen, setAccessOpen] = React.useState(false);
  const [linksOpen, setLinksOpen] = React.useState(false);
  const [linksFor, setLinksFor] = React.useState<Node | null>(null);
  const [nameDialog, setNameDialog] = React.useState<{
    mode: "create" | "rename";
    id?: string;
    value: string;
  } | null>(null);
  const [moveIds, setMoveIds] = React.useState<string[] | null>(null);
  const [shareNode, setShareNode] = React.useState<Node | null>(null);
  const [deleteNodes, setDeleteNodes] = React.useState<Node[] | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const lastSelectedIdRef = React.useRef<string | null>(null);
  const lastDeleteNodesRef = React.useRef<Node[]>([]);
  if (deleteNodes) lastDeleteNodesRef.current = deleteNodes;
  const deletePreview = deleteNodes ?? lastDeleteNodesRef.current;
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = React.useState<UploadItem[]>([]);
  const [dragging, setDragging] = React.useState(false);
  const dragCountRef = React.useRef(0);
  const uploadFilesRef = React.useRef(new Map<string, File>());
  const uploadQueueRef = React.useRef<Array<{ id: string; file: File; parentId: string | null }>>([]);
  const uploadAbortRef = React.useRef<AbortController | null>(null);
  const uploadPumpingRef = React.useRef(false);
  const uploadCancelRef = React.useRef(false);
  const uploadSpeedRef = React.useRef(new Map<string, { at: number; bytes: number; speed: number | null }>());
  const folderIdRef = React.useRef<string | null>(null);
  const destinationRef = React.useRef("All courses");

  const load = React.useCallback(async () => {
    const res = await fetch("/api/class-recordings");
    const body = (await res.json()) as { nodes?: Node[]; error?: string; notice?: string };
    if (!res.ok) {
      setError(body.error || "Could not load recordings");
      setNodes([]);
      return;
    }
    setError(null);
    setNotice(body.notice ?? null);
    setNodes(body.nodes ?? []);
  }, []);

  const loadLinks = React.useCallback(async () => {
    const res = await fetch("/api/class-recordings/links");
    const body = (await res.json().catch(() => ({}))) as { links?: LinkRow[] };
    setLinks(res.ok ? (body.links ?? []) : []);
  }, []);

  React.useEffect(() => {
    void load();
    void loadLinks();
  }, [load, loadLinks]);

  const all = React.useMemo(() => nodes ?? [], [nodes]);
  const folderId = React.useMemo(() => {
    if (!nodes) return null;
    if (
      pendingFolderId !== undefined &&
      (pendingFolderId === null || nodes.some((node) => node.id === pendingFolderId && node.kind === "folder"))
    ) {
      return pendingFolderId;
    }
    return requestedFolder ? resolveFolderId(nodes, requestedFolder) : null;
  }, [nodes, pendingFolderId, requestedFolder]);

  const syncFolderUrl = React.useCallback(
    (id: string | null, mode: "push" | "replace", source: Node[] = all) => {
      const path = folderUrlPath(source, id);
      if (path === requestedFolder) return;
      const url = path
        ? `${RECORDINGS_PATH}/${path.split("/").map(encodeURIComponent).join("/")}`
        : RECORDINGS_PATH;
      if (mode === "replace") router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    },
    [all, requestedFolder, router],
  );

  React.useEffect(() => {
    if (!nodes) return;
    if (pendingFolderId !== undefined) {
      if (folderUrlPath(nodes, pendingFolderId) === requestedFolder) setPendingFolderId(undefined);
      return;
    }
    if (!requestedFolder || resolveFolderId(nodes, requestedFolder)) return;
    router.replace(RECORDINGS_PATH, { scroll: false });
  }, [nodes, pendingFolderId, requestedFolder, router]);

  function openFolder(id: string | null) {
    setPendingFolderId(id);
    setQuery("");
    syncFolderUrl(id, "push");
  }

  const destinationLabel = folderId ? folderPath(all, folderId) || "All courses" : "All courses";
  folderIdRef.current = folderId;
  destinationRef.current = destinationLabel;

  function patchUpload(id: string, patch: Partial<UploadItem>) {
    setUploads((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function noteUploadSpeed(id: string, bytesSent: number): number | null {
    const now = Date.now();
    const previous = uploadSpeedRef.current.get(id);
    if (!previous) {
      uploadSpeedRef.current.set(id, { at: now, bytes: bytesSent, speed: null });
      return null;
    }
    const elapsed = (now - previous.at) / 1000;
    if (elapsed < 0.3) return previous.speed;
    const instant = Math.max(0, bytesSent - previous.bytes) / elapsed;
    const speed = previous.speed == null ? instant : previous.speed * 0.65 + instant * 0.35;
    uploadSpeedRef.current.set(id, { at: now, bytes: bytesSent, speed });
    return speed;
  }

  function enqueueUploads(list: File[] | FileList | null) {
    if (!list || list.length === 0 || !canManageAccess) return;
    const files = [...list];
    const parentId = folderIdRef.current;
    const destination = destinationRef.current;
    const next: UploadItem[] = [];
    for (const file of files) {
      const id = crypto.randomUUID();
      const problem = validateRecordingUpload(file);
      uploadFilesRef.current.set(id, file);
      next.push({
        id,
        name: file.name,
        size: file.size,
        kind: recordingZipFile(file.name) ? "zip" : "mp4",
        parentId,
        destination,
        stage: problem ? "error" : "queued",
        bytesSent: 0,
        bytesTotal: file.size,
        detail: problem ? null : `Saving to ${destination}`,
        error: problem,
        retryable: false,
        speedBps: null,
      });
      if (!problem) uploadQueueRef.current.push({ id, file, parentId });
    }
    setUploads((current) => [...current, ...next]);
    void pumpUploads();
  }

  async function pumpUploads() {
    if (uploadPumpingRef.current) return;
    uploadPumpingRef.current = true;
    uploadCancelRef.current = false;
    let saved = 0;
    try {
      while (uploadQueueRef.current.length > 0) {
        if (uploadCancelRef.current) break;
        const job = uploadQueueRef.current.shift();
        if (!job) break;
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        patchUpload(job.id, {
          stage: "checking",
          detail: "Checking the file",
          error: null,
          retryable: false,
          speedBps: null,
        });
        try {
          if (recordingZipFile(job.file.name)) {
            const result = await sendRecordingZip(
              job.file,
              job.parentId,
              (tick) => {
                patchUpload(job.id, {
                  stage: tick.stage,
                  bytesSent: tick.bytesSent,
                  bytesTotal: tick.bytesTotal,
                  detail: tick.detail,
                  speedBps: noteUploadSpeed(job.id, tick.bytesSent),
                });
              },
              controller.signal,
            );
            saved += result.saved;
            if (result.skipped > 0) {
              toast.message(
                result.skipped === 1
                  ? "Skipped 1 file in the zip that is not an MP4"
                  : `Skipped ${result.skipped} files in the zip that are not MP4s`,
              );
            }
            setUploads((current) =>
              current.map((item) =>
                item.id === job.id
                  ? {
                      ...item,
                      stage: "done",
                      bytesSent: item.bytesTotal,
                      detail:
                        result.saved === 1
                          ? "1 recording saved"
                          : `${result.saved} recordings saved`,
                      speedBps: null,
                    }
                  : item,
              ),
            );
          } else {
            await sendRecording(
              job.file,
              job.parentId,
              (tick) => {
                patchUpload(job.id, {
                  stage: tick.stage,
                  bytesSent: tick.bytesSent,
                  bytesTotal: tick.bytesTotal,
                  detail: tick.detail,
                  speedBps: noteUploadSpeed(job.id, tick.bytesSent),
                });
              },
              controller.signal,
            );
            saved += 1;
            patchUpload(job.id, {
              stage: "done",
              bytesSent: job.file.size,
              bytesTotal: job.file.size,
              detail: "Saved to the library",
              speedBps: null,
            });
          }
        } catch (error) {
          if (isAbortError(error) || uploadCancelRef.current) {
            patchUpload(job.id, {
              stage: "cancelled",
              detail: "Upload cancelled",
              error: null,
              retryable: true,
              speedBps: null,
            });
          } else {
            const message = friendlyUploadError(
              error instanceof Error ? error.message : "Could not upload the file",
            );
            patchUpload(job.id, {
              stage: "error",
              detail: null,
              error: message,
              retryable: true,
              speedBps: null,
            });
          }
        }
      }
    } finally {
      uploadAbortRef.current = null;
      uploadPumpingRef.current = false;
      if (uploadCancelRef.current) {
        setUploads((current) =>
          current.map((item) =>
            item.stage === "queued"
              ? { ...item, stage: "cancelled", detail: "Upload cancelled", retryable: true, speedBps: null }
              : item,
          ),
        );
      }
      if (saved > 0) {
        toast.success(saved === 1 ? "Recording uploaded" : `${saved} recordings uploaded`);
        await load();
      }
      if (uploadQueueRef.current.length > 0 && !uploadCancelRef.current) void pumpUploads();
    }
  }

  function cancelUploads() {
    uploadCancelRef.current = true;
    uploadQueueRef.current = [];
    uploadAbortRef.current?.abort();
    setUploads((current) =>
      current.map((item) =>
        item.stage === "queued"
          ? { ...item, stage: "cancelled", detail: "Upload cancelled", retryable: true, speedBps: null }
          : item,
      ),
    );
  }

  function retryUpload(id: string) {
    const file = uploadFilesRef.current.get(id);
    const item = uploads.find((row) => row.id === id);
    if (!file || !item) return;
    const problem = validateRecordingUpload(file);
    if (problem) {
      patchUpload(id, { stage: "error", error: problem, retryable: false });
      return;
    }
    patchUpload(id, {
      stage: "queued",
      bytesSent: 0,
      bytesTotal: file.size,
      detail: `Saving to ${item.destination}`,
      error: null,
      retryable: false,
      speedBps: null,
    });
    uploadQueueRef.current.push({ id, file, parentId: item.parentId });
    void pumpUploads();
  }

  function dismissUpload(id: string) {
    uploadFilesRef.current.delete(id);
    uploadSpeedRef.current.delete(id);
    setUploads((current) => current.filter((item) => item.id !== id));
  }

  function clearFinishedUploads() {
    setUploads((current) => current.filter((item) => isUploadActive(item.stage)));
  }

  React.useEffect(() => {
    const busy = uploads.some((item) => isUploadActive(item.stage));
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploads]);
  const activeLinks = React.useMemo(() => {
    const map = new Map<string, LinkRow[]>();
    for (const link of links ?? []) {
      if (link.status !== "active") continue;
      map.set(link.nodeId, [...(map.get(link.nodeId) ?? []), link]);
    }
    return map;
  }, [links]);

  const searching = query.trim().length > 0;
  const rows = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle
      ? all.filter((node) => node.name.toLowerCase().includes(needle))
      : all.filter((node) => node.parentId === folderId);
    return [...list].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      const order =
        sort.key === "size"
          ? (a.kind === "folder" ? countFiles(all, a.id) : (a.size ?? 0)) -
            (b.kind === "folder" ? countFiles(all, b.id) : (b.size ?? 0))
          : sortByName(a, b);
      return sort.dir === "asc" ? order : -order;
    });
  }, [all, folderId, query, sort]);

  const crumbs = breadcrumb(all, folderId);
  const activeCount = (links ?? []).filter((link) => link.status === "active").length;
  const selectedNodes = rows.filter((node) => selectedIds.has(node.id));
  const allVisibleSelected = rows.length > 0 && rows.every((node) => selectedIds.has(node.id));
  const someVisibleSelected = rows.some((node) => selectedIds.has(node.id));

  React.useEffect(() => {
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
  }, [folderId, query]);

  React.useEffect(() => {
    setSelectedIds((current) => {
      const live = new Set(all.map((node) => node.id));
      const next = new Set([...current].filter((id) => live.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [all]);

  function toggleSelected(id: string, shiftKey: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (shiftKey && lastSelectedIdRef.current) {
        const ids = rows.map((node) => node.id);
        const start = ids.indexOf(lastSelectedIdRef.current);
        const end = ids.indexOf(id);
        if (start >= 0 && end >= 0) {
          const [from, to] = start < end ? [start, end] : [end, start];
          for (let index = from; index <= to; index += 1) next.add(ids[index]);
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    lastSelectedIdRef.current = id;
  }

  function toggleSelectAll() {
    setSelectedIds((current) => {
      if (rows.length > 0 && rows.every((node) => current.has(node.id))) return new Set();
      return new Set(rows.map((node) => node.id));
    });
  }

  function openNode(node: Node) {
    if (node.kind === "folder") openFolder(node.id);
    else setPlaying(node);
  }

  async function saveName() {
    if (!nameDialog) return;
    const name = nameDialog.value.trim();
    if (!name) return;
    const res = await fetch("/api/class-recordings/nodes", {
      method: nameDialog.mode === "create" ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        nameDialog.mode === "create" ? { parentId: folderId, name } : { id: nameDialog.id, name },
      ),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      toast.error(body.error || "Could not save the name");
      return;
    }
    toast.success(nameDialog.mode === "create" ? "Folder created" : "Renamed");
    setSelectedIds(new Set());
    if (nameDialog.mode === "rename" && nameDialog.id && folderId) {
      const renamed = all.map((node) => (node.id === nameDialog.id ? { ...node, name } : node));
      if (breadcrumb(renamed, folderId).some((node) => node.id === nameDialog.id)) {
        setPendingFolderId(folderId);
        syncFolderUrl(folderId, "replace", renamed);
      }
    }
    setNameDialog(null);
    await load();
  }

  async function saveMove(parentId: string | null) {
    if (!moveIds || moveIds.length === 0) return;
    setBulkBusy(true);
    let moved = 0;
    let firstError: string | null = null;
    try {
      for (const id of moveIds) {
        const res = await fetch("/api/class-recordings/nodes", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, parentId }),
        });
        const body = (await res.json()) as { error?: string };
        if (!res.ok) {
          firstError = body.error || "Could not move the item";
          break;
        }
        moved += 1;
      }
      if (moved > 0) {
        toast.success(moved === 1 ? "Moved" : `${moved} items moved`);
        if (folderId && moveIds.some((id) => breadcrumb(all, folderId).some((node) => node.id === id))) {
          const movedNodes = all.map((node) => (moveIds.includes(node.id) ? { ...node, parentId } : node));
          setPendingFolderId(folderId);
          syncFolderUrl(folderId, "replace", movedNodes);
        }
        setSelectedIds(new Set());
        await load();
      }
      if (firstError) toast.error(firstError);
      else setMoveIds(null);
    } finally {
      setBulkBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteNodes || deleteNodes.length === 0) return;
    setBulkBusy(true);
    let deleted = 0;
    let firstError: string | null = null;
    try {
      for (const node of deleteNodes) {
        const res = await fetch(`/api/class-recordings/nodes?id=${encodeURIComponent(node.id)}`, {
          method: "DELETE",
        });
        const body = (await res.json()) as { error?: string };
        if (!res.ok) {
          firstError = body.error || "Could not delete the item";
          break;
        }
        deleted += 1;
      }
      if (deleted > 0) {
        toast.success(deleted === 1 ? "Deleted" : `${deleted} items deleted`);
        if (folderId && deleteNodes.some((node) => breadcrumb(all, folderId).some((crumb) => crumb.id === node.id))) {
          setPendingFolderId(deleteNodes[0]?.parentId ?? null);
          syncFolderUrl(deleteNodes[0]?.parentId ?? null, "replace");
        }
        setSelectedIds(new Set());
        await load();
      }
      if (firstError) toast.error(firstError);
      else setDeleteNodes(null);
    } finally {
      setBulkBusy(false);
    }
  }

  function toggleSort(key: Sort["key"]) {
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" },
    );
  }

  function showLinks(node: Node | null) {
    setLinksFor(node);
    setLinksOpen(true);
  }

  const actions = (node: Node) => (
    <ItemMenu
      node={node}
      linkCount={activeLinks.get(node.id)?.length ?? 0}
      canManage={canManageAccess}
      onOpen={() => openNode(node)}
      onShare={() => setShareNode(node)}
      onLinks={() => showLinks(node)}
      onRename={() => setNameDialog({ mode: "rename", id: node.id, value: node.name })}
      onMove={() => setMoveIds([node.id])}
      onDelete={() => setDeleteNodes([node])}
    />
  );

  const uploading = uploads.some((item) => isUploadActive(item.stage));

  return (
    <div
      className="relative mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 md:p-6"
      onDragEnter={(event) => {
        if (!canManageAccess || ![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        dragCountRef.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!canManageAccess || ![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        if (!canManageAccess) return;
        event.preventDefault();
        dragCountRef.current = Math.max(0, dragCountRef.current - 1);
        if (dragCountRef.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        if (!canManageAccess) return;
        event.preventDefault();
        dragCountRef.current = 0;
        setDragging(false);
        enqueueUploads(event.dataTransfer.files);
      }}
    >
      {dragging ? <UploadDropOverlay destination={destinationLabel} /> : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Class recordings</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Course folders sorted by class date. Play a recording here, or share it with a link that expires.
          </p>
          {canManageAccess ? (
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Upload an MP4 or a zip folder into the folder you have open, or drop the files on this page.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => showLinks(null)}>
              <Link2 className="mr-2 h-4 w-4" />
              Shared links
              {activeCount > 0 ? (
                <span className="ml-2 rounded-full bg-emerald-100 px-1.5 text-xs font-semibold tabular-nums text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {activeCount}
                </span>
              ) : null}
            </Button>
            {canManageAccess ? (
              <>
                <Button variant="outline" size="sm" onClick={() => setAccessOpen(true)}>
                  <Users className="mr-2 h-4 w-4" />
                  Folder access
                </Button>
                <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                  <Upload className="mr-2 h-4 w-4" />
                  {uploading ? "Add files" : "Upload"}
                </Button>
                <Button size="sm" onClick={() => setNameDialog({ mode: "create", value: "" })}>
                  <FolderPlus className="mr-2 h-4 w-4" />
                  New folder
                </Button>
              </>
            ) : null}
          </div>
      </div>

      {notice ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {notice}
        </p>
      ) : null}

      <UploadPanel
        items={uploads}
        destination={
          uploads.find((item) => isUploadActive(item.stage))?.destination ??
          uploads[0]?.destination ??
          destinationLabel
        }
        onAddMore={() => fileInputRef.current?.click()}
        onCancel={cancelUploads}
        onRetry={retryUpload}
        onDismiss={dismissUpload}
        onClearFinished={clearFinishedUploads}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Folder path" className="flex min-h-9 min-w-0 flex-wrap items-center gap-0.5 text-sm">
          {searching ? (
            <span className="px-2 text-muted-foreground">
              {rows.length} {rows.length === 1 ? "result" : "results"} in every folder
            </span>
          ) : (
            <>
              <CrumbButton current={folderId === null} onClick={() => openFolder(null)}>
                All courses
              </CrumbButton>
              {crumbs.map((crumb, index) => (
                <React.Fragment key={crumb.id}>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
                  <CrumbButton current={index === crumbs.length - 1} onClick={() => openFolder(crumb.id)}>
                    {crumb.name}
                  </CrumbButton>
                </React.Fragment>
              ))}
            </>
          )}
        </nav>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search all recordings"
            aria-label="Search all recordings"
            className="h-9 pl-8 pr-8"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {nodes === null ? (
        <div className="overflow-hidden rounded-lg border">
          {Array.from({ length: 7 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3 border-b px-4 py-3 last:border-b-0">
              <Skeleton className="h-8 w-8 rounded-md" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="ml-auto h-4 w-20" />
            </div>
          ))}
        </div>
      ) : error ? (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-14 text-center">
          <p className="text-sm text-muted-foreground">
            {searching
              ? `Nothing matches “${query.trim()}”. Try part of a course code or a date.`
              : canManageAccess
                ? "This folder is empty. Drop an MP4 or a zip folder here, or use Upload."
                : "This folder is empty. New class recordings appear here after Zoom finishes processing them."}
          </p>
          {!searching && canManageAccess ? (
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload className="mr-2 h-4 w-4" />
                Upload
              </Button>
              <Button variant="outline" size="sm" onClick={() => setNameDialog({ mode: "create", value: "" })}>
                <FolderPlus className="mr-2 h-4 w-4" />
                New folder
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {canManageAccess && selectedNodes.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
              <p className="text-sm font-medium" role="status" aria-live="polite">
                {selectedNodes.length} selected
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={selectedNodes.length !== 1 || bulkBusy}
                  title={selectedNodes.length === 1 ? "Rename the selected item" : "Select one item to rename"}
                  onClick={() => {
                    const node = selectedNodes[0];
                    if (node) setNameDialog({ mode: "rename", id: node.id, value: node.name });
                  }}
                >
                  <Pencil className="h-4 w-4" />
                  Rename
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => setMoveIds(selectedNodes.map((node) => node.id))}
                >
                  <FolderInput className="h-4 w-4" />
                  Move
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => setDeleteNodes(selectedNodes)}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
                  Clear
                </Button>
              </div>
            </div>
          ) : null}
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {canManageAccess ? (
                  <TableHead className="w-12 pr-0">
                    <div className="flex h-10 w-10 items-center justify-center">
                      <Checkbox
                        checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                        onCheckedChange={() => toggleSelectAll()}
                        aria-label={allVisibleSelected ? "Clear selection" : "Select all items in this folder"}
                      />
                    </div>
                  </TableHead>
                ) : null}
                <TableHead>
                  <SortButton label="Name" active={sort.key === "name"} dir={sort.dir} onClick={() => toggleSort("name")} />
                </TableHead>
                <TableHead className="hidden w-40 sm:table-cell">
                  <SortButton label="Size" active={sort.key === "size"} dir={sort.dir} onClick={() => toggleSort("size")} />
                </TableHead>
                <TableHead className="hidden w-52 md:table-cell">Shared with</TableHead>
                <TableHead className="w-24 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((node) => {
                const shared = activeLinks.get(node.id);
                const location = searching ? folderPath(all, node.parentId) : null;
                return (
                  <TableRow
                    key={node.id}
                    className={cn("group cursor-pointer", selectedIds.has(node.id) && "bg-muted/60")}
                    data-state={selectedIds.has(node.id) ? "selected" : undefined}
                    onClick={() => openNode(node)}
                  >
                    {canManageAccess ? (
                      <TableCell
                        className="w-12 py-1 pr-0"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="flex h-10 w-10 items-center justify-center">
                          <Checkbox
                            checked={selectedIds.has(node.id)}
                            onCheckedChange={() => toggleSelected(node.id, false)}
                            onClick={(event) => {
                              if (event.shiftKey) {
                                event.preventDefault();
                                toggleSelected(node.id, true);
                              }
                            }}
                            aria-label={`Select ${node.name}`}
                          />
                        </div>
                      </TableCell>
                    ) : null}
                    <TableCell className="py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            "grid h-9 w-9 shrink-0 place-items-center rounded-md",
                            node.kind === "folder"
                              ? "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
                              : "bg-muted text-foreground/70 group-hover:bg-primary group-hover:text-primary-foreground",
                          )}
                        >
                          {node.kind === "folder" ? <Folder className="h-[18px] w-[18px]" /> : <PlayCircle className="h-[18px] w-[18px]" />}
                        </span>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openNode(node);
                            }}
                            className="block max-w-full truncate text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                          >
                            {node.name}
                          </button>
                          {location !== null ? (
                            <p className="truncate text-xs text-muted-foreground">{location || "All courses"}</p>
                          ) : node.kind === "folder" ? (
                            <p className="text-xs text-muted-foreground sm:hidden">{childSummary(all, node.id)}</p>
                          ) : (
                            <p className="text-xs tabular-nums text-muted-foreground sm:hidden">{formatSize(node.size)}</p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-sm tabular-nums text-muted-foreground sm:table-cell">
                      {node.kind === "folder" ? childSummary(all, node.id) : formatSize(node.size)}
                    </TableCell>
                    <TableCell className="hidden md:table-cell" onClick={(event) => event.stopPropagation()}>
                      {shared ? (
                        <button
                          type="button"
                          onClick={() => showLinks(node)}
                          title="See this item's links"
                          className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Badge
                            variant="outline"
                            className="max-w-[12rem] gap-1 border-emerald-200 bg-emerald-50 font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
                          >
                            <Link2 className="h-3 w-3 shrink-0" />
                            <span className="truncate">{sharedLabel(shared)}</span>
                          </Badge>
                        </button>
                      ) : (
                        <span className="text-sm text-muted-foreground/60">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-right" onClick={(event) => event.stopPropagation()}>
                      <div className="flex items-center justify-end gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                          aria-label={`Share ${node.name} with a student`}
                          title="Share with a student"
                          onClick={() => setShareNode(node)}
                        >
                          <Share2 className="h-4 w-4" />
                        </Button>
                        {actions(node)}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        </div>
      )}

      <PlayerSheet
        node={playing}
        path={playing ? folderPath(all, playing.parentId) : ""}
        shared={playing ? activeLinks.get(playing.id) : undefined}
        onShare={() => playing && setShareNode(playing)}
        onLinks={() => playing && showLinks(playing)}
        onClose={() => setPlaying(null)}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,.mp4,.zip,application/zip,application/x-zip-compressed"
        multiple
        className="hidden"
        aria-label="Upload MP4 recordings or a zip folder"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          enqueueUploads(files);
        }}
      />

      <Dialog open={nameDialog !== null} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{nameDialog?.mode === "create" ? "New folder" : "Rename"}</DialogTitle>
            {nameDialog?.mode === "create" ? (
              <DialogDescription>
                It goes inside {crumbs.length ? crumbs[crumbs.length - 1].name : "All courses"}.
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <Input
            autoFocus
            value={nameDialog?.value ?? ""}
            onChange={(event) =>
              setNameDialog((current) => (current ? { ...current, value: event.target.value } : current))
            }
            placeholder={nameDialog?.mode === "create" ? "Folder name" : "Name"}
            aria-label="Name"
            onKeyDown={(event) => {
              if (event.key === "Enter") void saveName();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNameDialog(null)}>
              Cancel
            </Button>
            <Button onClick={() => void saveName()} disabled={!nameDialog?.value.trim()}>
              {nameDialog?.mode === "create" ? "Create folder" : "Save name"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MoveDialog
        nodes={all}
        moveIds={moveIds}
        busy={bulkBusy}
        onClose={() => setMoveIds(null)}
        onMove={saveMove}
      />
      <ShareDialog node={shareNode} onClose={() => setShareNode(null)} onCreated={() => void loadLinks()} />

      <Dialog open={deleteNodes !== null} onOpenChange={(open) => !open && !bulkBusy && setDeleteNodes(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {deletePreview.length > 1
                ? `Delete ${deletePreview.length} items?`
                : `Delete ${deletePreview[0]?.name ?? "item"}?`}
            </DialogTitle>
            <DialogDescription>
              {deletePreview.length > 1
                ? "They disappear from Class recordings and their share links stop working. The video files stay in storage."
                : "It disappears from Class recordings and its share links stop working. The video file stays in storage."}
            </DialogDescription>
          </DialogHeader>
          {deletePreview.length > 1 ? (
            <ul className="max-h-40 overflow-auto rounded-md border px-3 py-2 text-sm">
              {deletePreview.map((node) => (
                <li key={node.id} className="truncate py-0.5">
                  {node.name}
                </li>
              ))}
            </ul>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteNodes(null)} disabled={bulkBusy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()} disabled={bulkBusy}>
              {bulkBusy ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LinksDialog
        open={linksOpen}
        links={links}
        focus={linksFor}
        onClearFocus={() => setLinksFor(null)}
        onOpenChange={setLinksOpen}
        onChanged={() => void loadLinks()}
      />
      {canManageAccess ? (
        <>
          <FolderAccessDialog
            open={accessOpen}
            courses={all.filter((node) => node.parentId === null && node.sourceCode)}
            onOpenChange={setAccessOpen}
          />
        </>
      ) : null}
    </div>
  );
}

function CrumbButton({
  current,
  onClick,
  children,
}: {
  current: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={current ? "page" : undefined}
      className={cn(
        "max-w-[16rem] truncate rounded-md px-2 py-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        current ? "font-medium text-foreground" : "text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function SortButton({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: Sort["dir"];
  onClick: () => void;
}) {
  const Arrow = dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground",
        active && "text-foreground",
      )}
    >
      {label}
      {active ? <Arrow className="h-3.5 w-3.5" /> : null}
    </button>
  );
}

function ItemMenu({
  node,
  linkCount,
  canManage,
  onOpen,
  onShare,
  onLinks,
  onRename,
  onMove,
  onDelete,
}: {
  node: Node;
  linkCount: number;
  canManage: boolean;
  onOpen: () => void;
  onShare: () => void;
  onLinks: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
          aria-label={`More actions for ${node.name}`}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={onOpen}>
          {node.kind === "folder" ? <Folder className="mr-2 h-4 w-4" /> : <PlayCircle className="mr-2 h-4 w-4" />}
          {node.kind === "folder" ? "Open" : "Play"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onShare}>
          <Share2 className="mr-2 h-4 w-4" />
          Share with a student…
        </DropdownMenuItem>
        {linkCount > 0 ? (
          <DropdownMenuItem onSelect={onLinks}>
            <Link2 className="mr-2 h-4 w-4" />
            See links ({linkCount})
          </DropdownMenuItem>
        ) : null}
        {canManage ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onRename}>
              <Pencil className="mr-2 h-4 w-4" />
              Rename…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onMove}>
              <FolderInput className="mr-2 h-4 w-4" />
              Move…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDelete} className="text-destructive focus:text-destructive">
              <Trash2 className="mr-2 h-4 w-4" />
              Delete…
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PlayerSheet({
  node,
  path,
  shared,
  onShare,
  onLinks,
  onClose,
}: {
  node: Node | null;
  path: string;
  shared: LinkRow[] | undefined;
  onShare: () => void;
  onLinks: () => void;
  onClose: () => void;
}) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!node) return;
    let active = true;
    setUrl(null);
    setFailed(null);
    void (async () => {
      const res = await fetch(`/api/class-recordings/playback?nodeId=${encodeURIComponent(node.id)}`);
      const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!active) return;
      if (!res.ok || !body.url) setFailed(body.error || "Could not open the recording");
      else setUrl(body.url);
    })();
    return () => {
      active = false;
    };
  }, [node]);

  const links = [...(shared ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <Sheet open={node !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <div className="aspect-video w-full shrink-0 bg-black">
          {url ? (
            <video key={url} src={url} controls autoPlay playsInline className="h-full w-full" />
          ) : failed ? (
            <div className="grid h-full place-items-center px-6 text-center text-sm text-white/80">{failed}</div>
          ) : (
            <Skeleton className="h-full w-full rounded-none bg-white/10" />
          )}
        </div>
        <div className="flex flex-col gap-6 p-5 sm:p-6">
          <SheetHeader className="space-y-1 text-left">
            <SheetTitle className="text-xl leading-7">{node?.name}</SheetTitle>
            <SheetDescription>
              {path || "All courses"}
              {node?.size ? <span className="tabular-nums"> · {formatSize(node.size)}</span> : null}
            </SheetDescription>
          </SheetHeader>

          <section aria-labelledby="sheet-links" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h3 id="sheet-links" className="text-sm font-medium">
                {links.length ? `Shared with ${links.length} ${links.length === 1 ? "student" : "students"}` : "Not shared yet"}
              </h3>
              <Button size="sm" onClick={onShare}>
                <Share2 className="mr-2 h-4 w-4" />
                Share with a student
              </Button>
            </div>
            {links.length ? (
              <ul className="divide-y rounded-lg border">
                {links.slice(0, 6).map((link) => (
                  <li key={link.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-sm font-medium", !link.studentName && "text-muted-foreground")}>
                        {link.studentName ?? "No student name"}
                      </p>
                      <p className="text-xs tabular-nums text-muted-foreground">
                        Until {formatDay(link.expiresAt)}, {opensLabel(link.opens)}
                      </p>
                    </div>
                    <CopyLinkButton url={link.url} compact />
                  </li>
                ))}
              </ul>
            ) : null}
            {links.length > 6 ? (
              <Button variant="link" size="sm" className="h-auto self-start p-0" onClick={onLinks}>
                See all {links.length} links
              </Button>
            ) : null}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function CopyLinkButton({ url, compact = false }: { url: string | null; compact?: boolean }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!url) {
    return (
      <span
        className="shrink-0 text-xs text-muted-foreground"
        title="This link was made before link addresses were saved, so it can't be copied again. Make a new one if you need it."
      >
        Address not saved
      </span>
    );
  }
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("shrink-0", compact && "h-8")}
      onClick={async (event) => {
        event.stopPropagation();
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          toast.success("Link copied");
        } catch {
          toast.error("Could not copy. Select the link and copy it by hand.");
        }
      }}
    >
      {copied ? <Check className="mr-1.5 h-4 w-4 text-emerald-600" /> : <Copy className="mr-1.5 h-4 w-4" />}
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

function MoveDialog({
  nodes,
  moveIds,
  busy,
  onClose,
  onMove,
}: {
  nodes: Node[];
  moveIds: string[] | null;
  busy: boolean;
  onClose: () => void;
  onMove: (parentId: string | null) => Promise<void>;
}) {
  const [parentId, setParentId] = React.useState(ROOT);
  const lastMoveIdsRef = React.useRef<string[]>([]);
  if (moveIds) lastMoveIdsRef.current = moveIds;
  const activeIds = moveIds ?? lastMoveIdsRef.current;
  const moving = activeIds
    .map((id) => nodes.find((node) => node.id === id))
    .filter((node): node is Node => !!node);
  React.useEffect(() => {
    const first = moveIds?.[0] ? nodes.find((node) => node.id === moveIds[0]) : undefined;
    if (first) setParentId(first.parentId ?? ROOT);
  }, [moveIds, nodes]);
  const blocked = new Set<string>();
  for (const node of moving) {
    blocked.add(node.id);
    collectDescendants(nodes, node.id, blocked);
  }
  const destinations = nodes
    .filter((node) => node.kind === "folder" && !blocked.has(node.id))
    .map((node) => ({ id: node.id, path: folderPath(nodes, node.id) }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));

  return (
    <Dialog open={moveIds !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {moving.length > 1 ? `Move ${moving.length} items` : `Move ${moving[0]?.name ?? "item"}`}
          </DialogTitle>
          <DialogDescription>
            {moving.length > 1 ? "Choose the folder they should go in." : "Choose the folder it should go in."}
          </DialogDescription>
        </DialogHeader>
        <Select value={parentId} onValueChange={setParentId}>
          <SelectTrigger aria-label="Destination folder">
            <SelectValue placeholder="Choose a folder" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ROOT}>All courses</SelectItem>
            {destinations.map((folder) => (
              <SelectItem key={folder.id} value={folder.id}>
                {folder.path}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void onMove(parentId === ROOT ? null : parentId)} disabled={busy}>
            {busy ? "Moving…" : "Move here"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const EXPIRY_PRESETS = [
  { label: "1 week", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
];

function ExpiryPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="link-expiry">Link works until</Label>
      <div className="flex flex-wrap gap-2">
        {EXPIRY_PRESETS.map((preset) => {
          const date = daysFromNow(preset.days);
          return (
            <Button
              key={preset.days}
              type="button"
              size="sm"
              variant={value === date ? "default" : "outline"}
              onClick={() => onChange(date)}
            >
              {preset.label}
            </Button>
          );
        })}
        <Input
          id="link-expiry"
          type="date"
          min={daysFromNow(1)}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-9 w-auto"
        />
      </div>
    </div>
  );
}

function ShareDialog({
  node,
  onClose,
  onCreated,
}: {
  node: Node | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [student, setStudent] = React.useState("");
  const [date, setDate] = React.useState(() => daysFromNow(30));
  const [created, setCreated] = React.useState<{ url: string; student: string } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [touched, setTouched] = React.useState(false);

  React.useEffect(() => {
    if (node) {
      setStudent("");
      setDate(daysFromNow(30));
      setCreated(null);
      setTouched(false);
    }
  }, [node]);

  const nameMissing = !student.trim();

  async function create() {
    if (!node) return;
    setTouched(true);
    if (nameMissing || !date) return;
    setSaving(true);
    const res = await fetch("/api/class-recordings/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: node.id, expiresAt: date, studentName: student.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    setSaving(false);
    if (!res.ok || !body.url) {
      toast.error(body.error || "Could not create the link");
      return;
    }
    setCreated({ url: body.url, student: student.trim() });
    onCreated();
    try {
      await navigator.clipboard.writeText(body.url);
      toast.success(`Link for ${student.trim()} created and copied`);
    } catch {
      toast.success(`Link for ${student.trim()} created`);
    }
  }

  return (
    <Dialog open={node !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{created ? `Link for ${created.student}` : "Share with a student"}</DialogTitle>
          <DialogDescription>
            {created
              ? `Send this to ${created.student}. It works until ${formatDay(`${date}T12:00:00Z`)}, and you can copy it again from Shared links.`
              : `${node?.name ?? ""}. Make one link per student so you can see who opened it. The video can't be downloaded from the link.`}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="flex gap-2">
            <Input
              readOnly
              value={created.url}
              aria-label="Link"
              onFocus={(event) => event.currentTarget.select()}
              className="font-normal"
            />
            <CopyLinkButton url={created.url} />
          </div>
        ) : (
          <form
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="student-name">Student name</Label>
              <Input
                id="student-name"
                autoFocus
                autoComplete="off"
                value={student}
                maxLength={120}
                onChange={(event) => setStudent(event.target.value)}
                onBlur={() => setTouched(true)}
                placeholder="Full name, as in the CRM"
                aria-invalid={touched && nameMissing}
                aria-describedby={touched && nameMissing ? "student-name-error" : undefined}
              />
              {touched && nameMissing ? (
                <p id="student-name-error" className="text-sm text-destructive">
                  Enter the student&apos;s name so you can find this link later.
                </p>
              ) : null}
            </div>
            <ExpiryPicker value={date} onChange={setDate} />
            <button type="submit" hidden aria-hidden tabIndex={-1} />
          </form>
        )}
        <DialogFooter>
          {created ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setCreated(null);
                  setStudent("");
                  setTouched(false);
                }}
              >
                Share with another student
              </Button>
              <Button onClick={onClose}>Done</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={() => void create()} disabled={saving || !date}>
                <Link2 className="mr-2 h-4 w-4" />
                {saving ? "Creating link…" : "Create link"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const STATUS_STYLE: Record<LinkRow["status"], { label: string; className: string }> = {
  active: {
    label: "Active",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
  },
  revoked: { label: "Off", className: "border-border bg-muted text-muted-foreground" },
  expired: {
    label: "Expired",
    className: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
  },
};

function LinksDialog({
  open,
  links,
  focus,
  onClearFocus,
  onOpenChange,
  onChanged,
}: {
  open: boolean;
  links: LinkRow[] | null;
  focus: Node | null;
  onClearFocus: () => void;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [filter, setFilter] = React.useState<"active" | "revoked" | "expired" | "all">("active");
  const [query, setQuery] = React.useState("");
  const [extend, setExtend] = React.useState<LinkRow | null>(null);
  const [extendDate, setExtendDate] = React.useState(() => daysFromNow(30));
  const [naming, setNaming] = React.useState<{ link: LinkRow; value: string } | null>(null);

  React.useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  async function patch(
    id: string,
    change: { status?: "active" | "revoked"; expiresAt?: string; studentName?: string },
    done: string,
  ) {
    const res = await fetch("/api/class-recordings/links", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...change }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast.error(body.error || "Could not update the link");
      return false;
    }
    toast.success(done);
    onChanged();
    return true;
  }

  const needle = query.trim().toLowerCase();
  const scoped = (links ?? []).filter(
    (link) =>
      (!focus || link.nodeId === focus.id) &&
      (!needle ||
        (link.studentName ?? "").toLowerCase().includes(needle) ||
        link.nodeName.toLowerCase().includes(needle) ||
        link.nodePath.toLowerCase().includes(needle)),
  );
  const counts = {
    active: scoped.filter((link) => link.status === "active").length,
    revoked: scoped.filter((link) => link.status === "revoked").length,
    expired: scoped.filter((link) => link.status === "expired").length,
    all: scoped.length,
  };
  const shown = scoped.filter((link) => filter === "all" || link.status === filter);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          onOpenChange(value);
          if (!value) onClearFocus();
        }}
      >
        <DialogContent className="flex max-h-[90vh] flex-col gap-4 sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Shared links</DialogTitle>
            <DialogDescription>
              Every link names the student it was made for. Copy a link again at any time, or turn it off.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <Tabs value={filter} onValueChange={(value) => setFilter(value as typeof filter)}>
              <TabsList>
                <TabsTrigger value="active">Active ({counts.active})</TabsTrigger>
                <TabsTrigger value="revoked">Off ({counts.revoked})</TabsTrigger>
                <TabsTrigger value="expired">Expired ({counts.expired})</TabsTrigger>
                <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="relative md:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search students or recordings"
                aria-label="Search students or recordings"
                className="h-9 pl-8"
              />
            </div>
          </div>

          {focus ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Showing links to</span>
              <span className="inline-flex max-w-[20rem] items-center gap-1 rounded-md border bg-muted px-2 py-0.5 font-medium">
                <span className="truncate">{focus.name}</span>
                <button
                  type="button"
                  onClick={onClearFocus}
                  aria-label="Show links to every item"
                  className="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            </div>
          ) : null}

          <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
            {links === null ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : shown.length === 0 ? (
              <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                {needle
                  ? `No links match “${query.trim()}”.`
                  : filter === "active"
                    ? "No links are open right now. Use Share on a folder or recording to make one for a student."
                    : "No links here."}
              </p>
            ) : (
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-background">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Student</TableHead>
                    <TableHead className="hidden lg:table-cell">Shared item</TableHead>
                    <TableHead className="w-24">Status</TableHead>
                    <TableHead className="hidden w-28 sm:table-cell">Expires</TableHead>
                    <TableHead className="hidden w-32 md:table-cell">Viewers</TableHead>
                    <TableHead className="w-44 text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((link) => {
                    const style = STATUS_STYLE[link.status];
                    return (
                      <TableRow key={link.id}>
                        <TableCell className="py-2.5">
                          {link.studentName ? (
                            <p className="truncate font-medium">{link.studentName}</p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setNaming({ link, value: "" })}
                              className="text-sm text-muted-foreground underline decoration-dotted underline-offset-4 hover:text-foreground"
                            >
                              Add student name
                            </button>
                          )}
                          <p className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted-foreground lg:hidden">
                            {link.kind === "folder" ? <Folder className="h-3 w-3 shrink-0" /> : <PlayCircle className="h-3 w-3 shrink-0" />}
                            <span className="truncate">{link.nodeName}</span>
                          </p>
                        </TableCell>
                        <TableCell className="hidden max-w-[18rem] lg:table-cell">
                          <div className="flex min-w-0 items-center gap-2">
                            {link.kind === "folder" ? (
                              <Folder className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" />
                            ) : (
                              <PlayCircle className="h-4 w-4 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate text-sm">{link.nodeName}</span>
                          </div>
                          {link.nodePath ? (
                            <p className="mt-0.5 truncate pl-6 text-xs text-muted-foreground">{link.nodePath}</p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={cn("font-medium", style.className)}>
                            {style.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="hidden text-sm tabular-nums sm:table-cell">
                          {formatDay(link.expiresAt)}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {link.opens === 0 ? (
                            <span className="text-sm text-muted-foreground">Not opened</span>
                          ) : (
                            <Popover>
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  className="rounded text-left text-sm tabular-nums underline decoration-dotted underline-offset-4 hover:text-foreground"
                                >
                                  {opensLabel(link.opens)}, {link.ips.length} {link.ips.length === 1 ? "IP" : "IPs"}
                                </button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-64">
                                <p className="mb-2 text-sm font-medium">IP addresses</p>
                                <ul className="max-h-56 space-y-1 overflow-y-auto text-sm tabular-nums text-muted-foreground">
                                  {link.ips.map((ip) => (
                                    <li key={ip}>{ip}</li>
                                  ))}
                                </ul>
                              </PopoverContent>
                            </Popover>
                          )}
                        </TableCell>
                        <TableCell className="py-2.5">
                          <div className="flex items-center justify-end gap-1">
                            <CopyLinkButton url={link.url} compact />
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  aria-label={`More actions for ${link.studentName ?? "this link"}`}
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-52">
                                {link.url ? (
                                  <DropdownMenuItem onSelect={() => window.open(link.url as string, "_blank", "noopener")}>
                                    <ExternalLink className="mr-2 h-4 w-4" />
                                    Open link
                                  </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuItem
                                  onSelect={() => setNaming({ link, value: link.studentName ?? "" })}
                                >
                                  <Pencil className="mr-2 h-4 w-4" />
                                  {link.studentName ? "Change student name…" : "Add student name…"}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setExtendDate(daysFromNow(30));
                                    setExtend(link);
                                  }}
                                >
                                  <CalendarClock className="mr-2 h-4 w-4" />
                                  Change expiry date…
                                </DropdownMenuItem>
                                {link.status === "revoked" ? (
                                  <DropdownMenuItem
                                    onSelect={() => void patch(link.id, { status: "active" }, "Link turned on")}
                                  >
                                    <Link2 className="mr-2 h-4 w-4" />
                                    Turn on
                                  </DropdownMenuItem>
                                ) : link.status === "active" ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onSelect={() => void patch(link.id, { status: "revoked" }, "Link turned off")}
                                    >
                                      <Link2Off className="mr-2 h-4 w-4" />
                                      Turn off
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={extend !== null} onOpenChange={(value) => !value && setExtend(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change expiry date</DialogTitle>
            <DialogDescription>
              {extend?.studentName ? `${extend.studentName}'s link` : "The link"} to {extend?.nodeName} keeps the
              same address. An expired link starts working again.
            </DialogDescription>
          </DialogHeader>
          <ExpiryPicker value={extendDate} onChange={setExtendDate} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setExtend(null)}>
              Cancel
            </Button>
            <Button
              disabled={!extendDate}
              onClick={async () => {
                if (!extend) return;
                const ok = await patch(extend.id, { expiresAt: extendDate }, "Expiry date changed");
                if (ok) setExtend(null);
              }}
            >
              Save date
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={naming !== null} onOpenChange={(value) => !value && setNaming(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{naming?.link.studentName ? "Change student name" : "Add student name"}</DialogTitle>
            <DialogDescription>For the link to {naming?.link.nodeName}.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (!naming || !naming.value.trim()) return;
              const ok = await patch(naming.link.id, { studentName: naming.value.trim() }, "Student name saved");
              if (ok) setNaming(null);
            }}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="rename-student">Student name</Label>
              <Input
                id="rename-student"
                autoFocus
                autoComplete="off"
                maxLength={120}
                value={naming?.value ?? ""}
                onChange={(event) =>
                  setNaming((current) => (current ? { ...current, value: event.target.value } : current))
                }
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNaming(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!naming?.value.trim()}>
                Save name
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function FolderAccessDialog({
  open,
  courses,
  onOpenChange,
}: {
  open: boolean;
  courses: Node[];
  onOpenChange: (open: boolean) => void;
}) {
  const { data: profiles } = useProfiles();
  const [grants, setGrants] = React.useState<Record<string, string[]>>({});
  const [profileId, setProfileId] = React.useState("");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    void (async () => {
      const res = await fetch("/api/class-recordings/access");
      const body = (await res.json()) as { grants?: Record<string, string[]>; error?: string };
      if (!active) return;
      if (!res.ok) {
        setLoadError(body.error || "Could not load folder access");
        return;
      }
      setLoadError(null);
      setGrants(body.grants ?? {});
    })();
    return () => {
      active = false;
    };
  }, [open]);

  React.useEffect(() => {
    setSelected(profileId ? (grants[profileId] ?? []) : []);
  }, [profileId, grants]);

  const people = (profiles ?? []).filter((profile) => profile.is_active);
  const sortedCourses = [...courses].sort(sortByName);

  async function save() {
    if (!profileId) return;
    setSaving(true);
    const res = await fetch("/api/class-recordings/access", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId, courseCodes: selected }),
    });
    const body = (await res.json()) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      toast.error(body.error || "Could not save folder access");
      return;
    }
    toast.success("Folder access saved");
    setGrants((current) => ({ ...current, [profileId]: selected }));
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Folder access</DialogTitle>
          <DialogDescription>Choose a person, then tick every course folder they can watch.</DialogDescription>
        </DialogHeader>
        {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
        <Select value={profileId} onValueChange={setProfileId}>
          <SelectTrigger aria-label="Person">
            <SelectValue placeholder="Choose a person" />
          </SelectTrigger>
          <SelectContent>
            {people.map((person) => (
              <SelectItem key={person.id} value={person.id}>
                {person.full_name || person.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div
          className={cn(
            "grid max-h-72 gap-1 overflow-y-auto rounded-lg border p-2",
            !profileId && "pointer-events-none opacity-50",
          )}
        >
          {sortedCourses.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No course folders yet.</p>
          ) : null}
          {sortedCourses.map((course) => (
            <label
              key={course.id}
              className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-accent"
            >
              <Checkbox
                checked={selected.includes(course.sourceCode ?? "")}
                onCheckedChange={(checked) => {
                  const code = course.sourceCode ?? "";
                  setSelected((current) =>
                    checked ? [...new Set([...current, code])] : current.filter((item) => item !== code),
                  );
                }}
              />
              <span>{course.name}</span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!profileId || saving}>
            {saving ? "Saving…" : "Save access"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function breadcrumb(nodes: Node[], folderId: string | null): Node[] {
  const crumbs: Node[] = [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let current = folderId ? byId.get(folderId) : undefined;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    crumbs.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return crumbs;
}

function folderPath(nodes: Node[], id: string | null): string {
  return breadcrumb(nodes, id)
    .map((node) => node.name)
    .join(" / ");
}

/** Path stored after /dashboard/class-recordings so refresh and back reopen the same folder. */
function folderUrlPath(nodes: Node[], id: string | null): string {
  if (!id) return "";
  return breadcrumb(nodes, id)
    .map((node) => node.name)
    .join("/");
}

function folderFromPathname(pathname: string): string {
  if (!pathname.startsWith(`${RECORDINGS_PATH}/`)) return "";
  return pathname
    .slice(RECORDINGS_PATH.length + 1)
    .split("/")
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    })
    .join("/");
}

function resolveFolderId(nodes: Node[], path: string): string | null {
  const parts = path
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  let parentId: string | null = null;
  let current: Node | undefined;
  for (const part of parts) {
    current = nodes.find(
      (node) => node.kind === "folder" && node.parentId === parentId && node.name === part,
    );
    if (!current) return null;
    parentId = current.id;
  }
  return current?.id ?? null;
}

function countFiles(nodes: Node[], folderId: string): number {
  return nodes.filter((node) => node.parentId === folderId && node.kind === "file").length;
}

function childSummary(nodes: Node[], folderId: string): string {
  const children = nodes.filter((node) => node.parentId === folderId);
  const files = children.filter((node) => node.kind === "file").length;
  const folders = children.length - files;
  const parts: string[] = [];
  if (folders) parts.push(`${folders} ${folders === 1 ? "folder" : "folders"}`);
  if (files || !folders) parts.push(`${files} ${files === 1 ? "recording" : "recordings"}`);
  return parts.join(", ");
}

function collectDescendants(nodes: Node[], id: string, into: Set<string>) {
  for (const node of nodes) {
    if (node.parentId === id && !into.has(node.id)) {
      into.add(node.id);
      collectDescendants(nodes, node.id, into);
    }
  }
}

function sharedLabel(links: LinkRow[]): string {
  const names = links.map((link) => link.studentName).filter((name): name is string => !!name);
  if (links.length === 1) return names[0] ?? "1 link";
  if (names.length === 0) return `${links.length} links`;
  return `${names[0]} and ${links.length - 1} more`;
}

function opensLabel(opens: number): string {
  return opens === 0 ? "not opened" : `${opens} ${opens === 1 ? "open" : "opens"}`;
}

function daysFromNow(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}
