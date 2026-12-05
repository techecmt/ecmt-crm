"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Folder, Play } from "lucide-react";

import { formatDay, formatSize, sortByName } from "@/components/class-recordings/format";
import { ProtectedPlayer } from "@/components/class-recordings/protected-player";
import { cn } from "@/lib/utils";

type Node = {
  id: string;
  parentId: string | null;
  kind: "folder" | "file";
  name: string;
  size: number | null;
};

type Share = {
  root: { id: string; kind: "folder" | "file"; name: string };
  expiresAt: string;
  viewer: { ip: string };
  nodes: Node[];
};

/*
 * Palette, from the CRM's own navy:
 *   night  #0D1424  page ground
 *   deck   #151E33  raised rows
 *   line   #232E48  dividers
 *   paper  #E9EDF5  text
 *   mist   #8B97B1  secondary text
 *   lamp   #F4B740  the one accent: play, progress, now playing
 */
const SCHOOL = "Edusphere College of Management and Technology";

const THEME = {
  "--player-accent": "#F4B740",
  "--player-on-accent": "#1A1405",
} as React.CSSProperties;

export function SharedRecordingClient({ token }: { token: string }) {
  const [share, setShare] = React.useState<Share | null>(null);
  const [unavailable, setUnavailable] = React.useState(false);
  const [folderId, setFolderId] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      const res = await fetch(`/api/public/recordings/${encodeURIComponent(token)}`, { cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as Partial<Share> & { error?: string };
      if (!active) return;
      if (!res.ok || !body.root || !body.nodes) {
        setUnavailable(true);
        return;
      }
      const loaded = body as Share;
      setShare(loaded);
      if (loaded.root.kind === "file") {
        setSelectedId(loaded.root.id);
      } else {
        setFolderId(loaded.root.id);
        setSelectedId(firstFile(loaded.nodes, loaded.root.id)?.id ?? null);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  // Casual saving: no right-click menu, no Save/Print/View source shortcuts.
  React.useEffect(() => {
    function block(event: Event) {
      event.preventDefault();
    }
    function keys(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && ["s", "u", "p"].includes(key)) event.preventDefault();
    }
    document.addEventListener("contextmenu", block);
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("keydown", keys);
    };
  }, []);

  const nodes = React.useMemo(() => share?.nodes ?? [], [share]);
  const selected = nodes.find((node) => node.id === selectedId) ?? null;

  const loadUrl = React.useCallback(
    async (resume: boolean) => {
      if (!selectedId) return null;
      const res = await fetch(`/api/public/recordings/${encodeURIComponent(token)}/play`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: selectedId, resume }),
        cache: "no-store",
      });
      if (res.status === 404) {
        setUnavailable(true);
        return null;
      }
      const body = (await res.json().catch(() => ({}))) as { url?: string };
      return res.ok && body.url ? body.url : null;
    },
    [selectedId, token],
  );

  if (unavailable) return <Unavailable />;

  const watermark = share ? `${share.viewer.ip} · ${formatDay(new Date().toISOString())}` : "";
  const trail = share && selected ? pathTo(nodes, selected.id).slice(0, -1) : [];
  const children = nodes.filter((node) => node.parentId === folderId).sort(sortByName);
  const folders = children.filter((node) => node.kind === "folder");
  const files = children.filter((node) => node.kind === "file");
  const isFolderShare = share?.root.kind === "folder";
  const crumbs = folderId ? pathTo(nodes, folderId) : [];

  return (
    <div
      style={THEME}
      className="min-h-[100dvh] bg-[#0D1424] text-[#E9EDF5] antialiased print:hidden [color-scheme:dark]"
    >
      <header className="mx-auto flex w-full max-w-7xl flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 lg:py-4">
        <span className="text-[15px] font-semibold leading-5 tracking-tight">{SCHOOL}</span>
        {share ? (
          <span className="shrink-0 text-xs text-[#8B97B1] sm:text-sm">Available until {formatDay(share.expiresAt)}</span>
        ) : null}
      </header>

      <main
        className={cn(
          "mx-auto w-full lg:px-6 lg:pb-12",
          isFolderShare
            ? "max-w-7xl lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr] lg:gap-x-8"
            : "max-w-5xl",
        )}
      >
          {/* On phones the player stays pinned while the list scrolls beneath it. */}
          <div className="sticky top-0 z-20 bg-[#0D1424] lg:static lg:col-start-1 lg:row-start-1">
            {share ? (
              selected ? (
                <ProtectedPlayer
                  sourceKey={selected.id}
                  title={selected.name}
                  watermark={watermark}
                  loadUrl={loadUrl}
                  className="lg:rounded-lg"
                />
              ) : (
                <div className="grid aspect-video w-full place-items-center bg-black/40 px-6 text-center text-sm text-[#8B97B1] lg:rounded-lg">
                  Choose a recording from the list to start watching.
                </div>
              )
            ) : (
              <div className="aspect-video w-full animate-pulse bg-[#151E33] lg:rounded-lg" />
            )}
          </div>

          <div className="px-4 pb-2 pt-4 sm:px-6 lg:col-start-1 lg:row-start-2 lg:px-0 lg:pt-5">
            {share ? (
              <>
                <h1 className="text-[22px] font-semibold leading-7 tracking-tight sm:text-[28px] sm:leading-[34px]">
                  {selected?.name ?? share.root.name}
                </h1>
                <p className="mt-1.5 text-sm text-[#8B97B1]">
                  {trail.length ? trail.map((node) => node.name).join(" / ") : share.root.name}
                  {selected?.size ? <span className="tabular-nums"> · {formatSize(selected.size)}</span> : null}
                </p>
              </>
            ) : (
              <div className="space-y-2">
                <div className="h-7 w-2/3 animate-pulse rounded bg-[#151E33]" />
                <div className="h-4 w-1/3 animate-pulse rounded bg-[#151E33]" />
              </div>
            )}
          </div>

        {isFolderShare ? (
          <aside className="mt-4 border-t border-[#232E48] px-2 pb-10 pt-3 sm:px-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:self-start lg:rounded-lg lg:border lg:bg-[#111A2C] lg:p-2">
            <nav aria-label="Folders" className="flex min-h-11 items-center gap-1 px-2 text-sm">
              {crumbs.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setFolderId(crumbs[crumbs.length - 2].id)}
                  aria-label="Back to the previous folder"
                  className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-md text-[#8B97B1] hover:bg-white/5 hover:text-[#E9EDF5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B740]"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              ) : null}
              <h2 className="truncate font-medium">
                {crumbs.length ? crumbs[crumbs.length - 1].name : "Recordings"}
              </h2>
              {folderId ? (
                <span className="ml-auto shrink-0 text-xs tabular-nums text-[#8B97B1]">
                  {countAll(nodes, folderId)} {countAll(nodes, folderId) === 1 ? "recording" : "recordings"}
                </span>
              ) : null}
            </nav>

            <ul className="mt-1 flex flex-col gap-0.5">
              {folders.map((folder) => (
                <li key={folder.id}>
                  <button
                    type="button"
                    onClick={() => setFolderId(folder.id)}
                    className="flex min-h-14 w-full items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B740]"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-[#151E33] text-[#8B97B1]">
                      <Folder className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{folder.name}</span>
                      <span className="block text-xs text-[#8B97B1]">{summary(nodes, folder.id)}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#8B97B1]" />
                  </button>
                </li>
              ))}
              {files.map((file) => {
                const current = file.id === selectedId;
                return (
                  <li key={file.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(file.id);
                        if (window.matchMedia("(max-width: 1023px)").matches) {
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }
                      }}
                      aria-current={current ? "true" : undefined}
                      className={cn(
                        "relative flex min-h-14 w-full items-center gap-3 rounded-md px-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B740]",
                        current ? "bg-[#F4B740]/10" : "hover:bg-white/5",
                      )}
                    >
                      <span
                        className={cn(
                          "grid h-10 w-10 shrink-0 place-items-center rounded-md",
                          current ? "bg-[#F4B740] text-[#1A1405]" : "bg-[#151E33] text-[#E9EDF5]",
                        )}
                      >
                        <Play className="ml-0.5 h-4 w-4 fill-current" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[15px] font-medium", current && "text-[#F4B740]")}>
                          {file.name}
                        </span>
                        <span className="block text-xs tabular-nums text-[#8B97B1]">
                          {current ? "Now playing" : formatSize(file.size)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {folders.length === 0 && files.length === 0 ? (
                <li className="px-2 py-6 text-sm text-[#8B97B1]">This folder has no recordings yet.</li>
              ) : null}
            </ul>
          </aside>
        ) : null}
      </main>
    </div>
  );
}

function Unavailable() {
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[#0D1424] px-6 text-[#E9EDF5]">
      <div className="max-w-sm">
        <p className="text-[15px] font-semibold tracking-tight">{SCHOOL}</p>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">This link isn&apos;t available</h1>
        <p className="mt-2 text-[15px] leading-6 text-[#8B97B1]">
          It has expired or been turned off. Ask your course team for a new link.
        </p>
      </div>
    </main>
  );
}

function firstFile(nodes: Node[], folderId: string): Node | null {
  const queue = [folderId];
  while (queue.length) {
    const id = queue.shift() as string;
    const children = nodes.filter((node) => node.parentId === id).sort(sortByName);
    const file = children.find((node) => node.kind === "file");
    if (file) return file;
    queue.push(...children.filter((node) => node.kind === "folder").map((node) => node.id));
  }
  return null;
}

function pathTo(nodes: Node[], id: string): Node[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const path: Node[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

function countAll(nodes: Node[], folderId: string): number {
  let total = 0;
  const queue = [folderId];
  while (queue.length) {
    const id = queue.shift() as string;
    for (const node of nodes) {
      if (node.parentId !== id) continue;
      if (node.kind === "file") total += 1;
      else queue.push(node.id);
    }
  }
  return total;
}

function summary(nodes: Node[], folderId: string): string {
  const children = nodes.filter((node) => node.parentId === folderId);
  const files = children.filter((node) => node.kind === "file").length;
  const folders = children.length - files;
  const parts = [];
  if (folders) parts.push(`${folders} ${folders === 1 ? "folder" : "folders"}`);
  parts.push(`${files} ${files === 1 ? "recording" : "recordings"}`);
  return parts.join(", ");
}
