"use client";

import * as React from "react";
import { ChevronLeft, Folder, FolderPlus, Link2, Play, Users } from "lucide-react";
import { toast } from "sonner";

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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useProfiles } from "@/lib/hooks/use-profiles";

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
  nodeName: string;
  kind: "folder" | "file";
  expiresAt: string;
  status: "active" | "revoked" | "expired";
  opens: number;
  ips: string[];
};

const ROOT = "root";

export function ClassRecordingsPageClient({
  canManageAccess,
}: {
  canManageAccess: boolean;
}) {
  const [nodes, setNodes] = React.useState<Node[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [folderId, setFolderId] = React.useState<string | null>(null);
  const [video, setVideo] = React.useState<{ name: string; url: string } | null>(null);
  const [accessOpen, setAccessOpen] = React.useState(false);
  const [linksOpen, setLinksOpen] = React.useState(false);
  const [nameDialog, setNameDialog] = React.useState<{
    mode: "create" | "rename";
    id?: string;
    value: string;
  } | null>(null);
  const [moveId, setMoveId] = React.useState<string | null>(null);
  const [shareNode, setShareNode] = React.useState<Node | null>(null);
  const [deleteId, setDeleteId] = React.useState<string | null>(null);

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

  React.useEffect(() => {
    void load();
  }, [load]);

  const current = nodes?.find((node) => node.id === folderId) ?? null;
  const children = (nodes ?? [])
    .filter((node) => node.parentId === folderId)
    .sort(sortNodes);
  const folders = children.filter((node) => node.kind === "folder");
  const files = children.filter((node) => node.kind === "file");
  const crumbs = breadcrumb(nodes ?? [], folderId);

  async function play(node: Node) {
    const res = await fetch(`/api/class-recordings/playback?nodeId=${encodeURIComponent(node.id)}`);
    const body = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !body.url) {
      toast.error(body.error || "Could not open the recording");
      return;
    }
    setVideo({ name: node.name, url: body.url });
  }

  async function saveName() {
    if (!nameDialog) return;
    const name = nameDialog.value.trim();
    if (!name) return;
    const res =
      nameDialog.mode === "create"
        ? await fetch("/api/class-recordings/nodes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ parentId: folderId, name }),
          })
        : await fetch("/api/class-recordings/nodes", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: nameDialog.id, name }),
          });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      toast.error(body.error || "Could not save the name");
      return;
    }
    setNameDialog(null);
    await load();
  }

  async function saveMove(parentId: string | null) {
    if (!moveId) return;
    const res = await fetch("/api/class-recordings/nodes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: moveId, parentId }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      toast.error(body.error || "Could not move the item");
      return;
    }
    setMoveId(null);
    await load();
  }

  async function confirmDelete() {
    if (!deleteId) return;
    const res = await fetch(`/api/class-recordings/nodes?id=${encodeURIComponent(deleteId)}`, {
      method: "DELETE",
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      toast.error(body.error || "Could not delete the item");
      return;
    }
    if (folderId === deleteId) setFolderId(null);
    setDeleteId(null);
    await load();
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Class recordings</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Open a course, then a date. Rename items, move them into another folder, or share a
            public link that expires on a date you choose.
          </p>
        </div>
        {canManageAccess ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setNameDialog({ mode: "create", value: "" })}>
              <FolderPlus className="mr-2 h-4 w-4" />
              New folder
            </Button>
            <Button variant="outline" onClick={() => setLinksOpen(true)}>
              <Link2 className="mr-2 h-4 w-4" />
              Links
            </Button>
            <Button variant="outline" onClick={() => setAccessOpen(true)}>
              <Users className="mr-2 h-4 w-4" />
              Folder access
            </Button>
          </div>
        ) : null}
      </div>

      {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
      {nodes === null ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-28 rounded-lg" />
          ))}
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : (
        <section className="flex flex-col gap-4">
          {folderId ? (
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <Button variant="ghost" size="sm" onClick={() => setFolderId(current?.parentId ?? null)}>
                <ChevronLeft className="mr-1 h-4 w-4" />
                Back
              </Button>
              {crumbs.map((crumb) => (
                <Button key={crumb.id} variant="ghost" size="sm" onClick={() => setFolderId(crumb.id)}>
                  {crumb.name}
                </Button>
              ))}
            </div>
          ) : null}

          {folders.length === 0 && files.length === 0 ? (
            <p className="text-sm text-muted-foreground">This folder is empty.</p>
          ) : null}

          {folders.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {folders.map((folder) => (
                <div key={folder.id} className="rounded-lg border bg-card">
                  <button
                    type="button"
                    onClick={() => setFolderId(folder.id)}
                    className="flex w-full flex-col items-start px-4 py-4 text-left hover:bg-accent"
                  >
                    <Folder className="h-5 w-5 text-muted-foreground" />
                    <span className="mt-3 text-lg font-semibold">{folder.name}</span>
                    <span className="text-sm text-muted-foreground">{childSummary(nodes ?? [], folder.id)}</span>
                  </button>
                  {canManageAccess ? (
                    <ItemActions
                      onRename={() => setNameDialog({ mode: "rename", id: folder.id, value: folder.name })}
                      onMove={() => setMoveId(folder.id)}
                      onShare={() => setShareNode(folder)}
                      onDelete={() => setDeleteId(folder.id)}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {files.length > 0 ? (
            <ul className="divide-y rounded-lg border">
              {files.map((file) => (
                <li key={file.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{file.name}</p>
                    <p className="text-xs text-muted-foreground">{formatSize(file.size ?? 0)}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => play(file)}>
                      <Play className="mr-1 h-4 w-4" />
                      Play
                    </Button>
                    {canManageAccess ? (
                      <ItemActions
                        onRename={() => setNameDialog({ mode: "rename", id: file.id, value: file.name })}
                        onMove={() => setMoveId(file.id)}
                        onShare={() => setShareNode(file)}
                        onDelete={() => setDeleteId(file.id)}
                      />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      )}

      <Dialog open={video !== null} onOpenChange={(open) => !open && setVideo(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{video?.name}</DialogTitle>
          </DialogHeader>
          {video ? (
            <video key={video.url} controls autoPlay className="max-h-[70vh] w-full rounded-md bg-black">
              <source src={video.url} type="video/mp4" />
            </video>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={nameDialog !== null} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{nameDialog?.mode === "create" ? "New folder" : "Rename"}</DialogTitle>
          </DialogHeader>
          <Input
            value={nameDialog?.value ?? ""}
            onChange={(event) =>
              setNameDialog((current) => (current ? { ...current, value: event.target.value } : current))
            }
            placeholder="Folder name"
            onKeyDown={(event) => {
              if (event.key === "Enter") void saveName();
            }}
          />
          <DialogFooter>
            <Button onClick={() => void saveName()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MoveDialog
        nodes={nodes ?? []}
        moveId={moveId}
        onClose={() => setMoveId(null)}
        onMove={saveMove}
      />
      <ShareDialog node={shareNode} onClose={() => setShareNode(null)} />
      <Dialog open={deleteId !== null} onOpenChange={(open) => !open && setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this item?</DialogTitle>
            <DialogDescription>
              It disappears from Class recordings. The video file stays in storage.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canManageAccess ? (
        <>
          <LinksDialog open={linksOpen} onOpenChange={setLinksOpen} />
          <FolderAccessDialog
            open={accessOpen}
            courses={(nodes ?? []).filter((node) => node.parentId === null && node.sourceCode)}
            onOpenChange={setAccessOpen}
          />
        </>
      ) : null}
    </div>
  );
}

function ItemActions({
  onRename,
  onMove,
  onShare,
  onDelete,
}: {
  onRename: () => void;
  onMove: () => void;
  onShare: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 px-3 pb-3">
      <Button variant="ghost" size="sm" onClick={onRename}>
        Rename
      </Button>
      <Button variant="ghost" size="sm" onClick={onMove}>
        Move
      </Button>
      <Button variant="ghost" size="sm" onClick={onShare}>
        Share
      </Button>
      <Button variant="ghost" size="sm" onClick={onDelete}>
        Delete
      </Button>
    </div>
  );
}

function MoveDialog({
  nodes,
  moveId,
  onClose,
  onMove,
}: {
  nodes: Node[];
  moveId: string | null;
  onClose: () => void;
  onMove: (parentId: string | null) => Promise<void>;
}) {
  const [parentId, setParentId] = React.useState(ROOT);
  const moving = nodes.find((node) => node.id === moveId);
  const blocked = new Set<string>();
  if (moving) {
    blocked.add(moving.id);
    collectDescendants(nodes, moving.id, blocked);
  }
  const destinations = nodes.filter((node) => node.kind === "folder" && !blocked.has(node.id));

  return (
    <Dialog open={moveId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {moving?.name}</DialogTitle>
          <DialogDescription>Choose the folder that should contain it.</DialogDescription>
        </DialogHeader>
        <Select value={parentId} onValueChange={setParentId}>
          <SelectTrigger>
            <SelectValue placeholder="Choose a folder" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ROOT}>Class recordings</SelectItem>
            {destinations.map((folder) => (
              <SelectItem key={folder.id} value={folder.id}>
                {folderPath(nodes, folder.id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button onClick={() => void onMove(parentId === ROOT ? null : parentId)}>Move</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ShareDialog({ node, onClose }: { node: Node | null; onClose: () => void }) {
  const [date, setDate] = React.useState(defaultExpiryDate);
  const [url, setUrl] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (node) {
      setDate(defaultExpiryDate());
      setUrl(null);
    }
  }, [node]);

  async function create() {
    if (!node) return;
    setSaving(true);
    const res = await fetch("/api/class-recordings/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: node.id, expiresAt: date }),
    });
    const body = (await res.json()) as { url?: string; error?: string };
    setSaving(false);
    if (!res.ok || !body.url) {
      toast.error(body.error || "Could not create the link");
      return;
    }
    setUrl(body.url);
  }

  return (
    <Dialog open={node !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share {node?.name}</DialogTitle>
          <DialogDescription>
            Anyone with the link can open this {node?.kind === "folder" ? "folder" : "recording"} until
            the expiry date.
          </DialogDescription>
        </DialogHeader>
        <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        {url ? (
          <div className="flex gap-2">
            <Input readOnly value={url} />
            <Button
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(url);
                toast.success("Link copied");
              }}
            >
              Copy
            </Button>
          </div>
        ) : null}
        <DialogFooter>
          <Button onClick={() => void create()} disabled={saving || !date}>
            Create link
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LinksDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [links, setLinks] = React.useState<LinkRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/class-recordings/links");
    const body = (await res.json()) as { links?: LinkRow[]; error?: string };
    if (!res.ok) {
      setError(body.error || "Could not load links");
      setLinks([]);
      return;
    }
    setError(null);
    setLinks(body.links ?? []);
  }, []);

  React.useEffect(() => {
    if (open) void load();
  }, [open, load]);

  async function setStatus(id: string, status: "active" | "revoked") {
    const res = await fetch("/api/class-recordings/links", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      toast.error(body.error || "Could not update the link");
      return;
    }
    await load();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Shared links</DialogTitle>
          <DialogDescription>
            {links ? `${links.length} links` : "Loading links"}
          </DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="max-h-[60vh] overflow-y-auto">
          <ul className="divide-y">
            {(links ?? []).map((link) => (
              <li key={link.id} className="flex flex-col gap-2 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{link.nodeName}</p>
                    <p className="text-muted-foreground">
                      {link.kind === "folder" ? "Folder" : "File"} · expires {formatWhen(link.expiresAt)} ·{" "}
                      {link.status} · {link.opens} {link.opens === 1 ? "open" : "opens"} · {link.ips.length}{" "}
                      {link.ips.length === 1 ? "IP" : "IPs"}
                    </p>
                  </div>
                  {link.status !== "expired" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void setStatus(link.id, link.status === "revoked" ? "active" : "revoked")}
                    >
                      {link.status === "revoked" ? "Turn on" : "Turn off"}
                    </Button>
                  ) : null}
                </div>
                {link.ips.length > 0 ? (
                  <p className="text-xs text-muted-foreground">{link.ips.join(", ")}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Folder access</DialogTitle>
          <DialogDescription>Choose a person, then tick every course folder they can view.</DialogDescription>
        </DialogHeader>
        {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
        <Select value={profileId} onValueChange={setProfileId}>
          <SelectTrigger>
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
        <div className="grid max-h-64 gap-2 overflow-y-auto">
          {courses.map((course) => (
            <label key={course.id} className="flex items-center gap-2 text-sm">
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
          <Button onClick={() => void save()} disabled={!profileId || saving}>
            Save access
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function breadcrumb(nodes: Node[], folderId: string | null): Node[] {
  const crumbs: Node[] = [];
  let current = nodes.find((node) => node.id === folderId) ?? null;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    crumbs.unshift(current);
    current = nodes.find((node) => node.id === current?.parentId) ?? null;
  }
  return crumbs;
}

function folderPath(nodes: Node[], id: string): string {
  return breadcrumb(nodes, id)
    .map((node) => node.name)
    .join(" / ");
}

function childSummary(nodes: Node[], folderId: string): string {
  const children = nodes.filter((node) => node.parentId === folderId);
  const folders = children.filter((node) => node.kind === "folder").length;
  const files = children.filter((node) => node.kind === "file").length;
  return `${files} ${files === 1 ? "recording" : "recordings"} · ${folders} ${folders === 1 ? "folder" : "folders"}`;
}

function collectDescendants(nodes: Node[], id: string, into: Set<string>) {
  for (const node of nodes) {
    if (node.parentId === id && !into.has(node.id)) {
      into.add(node.id);
      collectDescendants(nodes, node.id, into);
    }
  }
}

function sortNodes(a: Node, b: Node): number {
  const aTime = Date.parse(a.name);
  const bTime = Date.parse(b.name);
  if (!Number.isNaN(aTime) && !Number.isNaN(bTime)) return bTime - aTime;
  return a.name.localeCompare(b.name);
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-SG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Singapore",
  }).format(date);
}

function defaultExpiryDate(): string {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return date.toISOString().slice(0, 10);
}
