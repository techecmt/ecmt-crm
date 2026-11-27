"use client";

import * as React from "react";
import { ChevronLeft, Folder, Play } from "lucide-react";

import { Button } from "@/components/ui/button";

type Node = {
  id: string;
  parentId: string | null;
  kind: "folder" | "file";
  name: string;
  size: number | null;
};

export function SharedRecordingClient({ token }: { token: string }) {
  const [nodes, setNodes] = React.useState<Node[] | null>(null);
  const [rootId, setRootId] = React.useState<string | null>(null);
  const [folderId, setFolderId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [video, setVideo] = React.useState<{ name: string; url: string } | null>(null);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      const res = await fetch(`/api/public/recordings/${encodeURIComponent(token)}`);
      const body = (await res.json()) as {
        root?: { id: string; kind: "folder" | "file"; name: string };
        nodes?: Node[];
        error?: string;
      };
      if (!active) return;
      if (!res.ok || !body.root || !body.nodes) {
        setError(body.error || "This link is not available");
        setNodes([]);
        return;
      }
      setRootId(body.root.id);
      setFolderId(body.root.kind === "folder" ? body.root.id : null);
      setNodes(body.nodes);
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const root = nodes?.find((node) => node.id === rootId) ?? null;
  const visibleChildren =
    root?.kind === "file"
      ? (nodes ?? []).filter((node) => node.id === root.id)
      : (nodes ?? []).filter((node) => node.parentId === folderId);

  async function play(node: Node) {
    const res = await fetch(`/api/public/recordings/${encodeURIComponent(token)}/play`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: node.id }),
    });
    const body = (await res.json()) as { url?: string; name?: string; error?: string };
    if (!res.ok || !body.url) {
      setError(body.error || "This link is not available");
      return;
    }
    setVideo({ name: body.name || node.name, url: body.url });
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 p-6">
      <div>
        <p className="text-sm text-muted-foreground">Edusphere class recording</p>
        <h1 className="mt-1 text-2xl font-semibold">{root?.name ?? "Recording"}</h1>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {nodes === null ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {root?.kind === "folder" && folderId && folderId !== root.id ? (
        <Button
          variant="ghost"
          size="sm"
          className="w-fit"
          onClick={() => {
            const current = nodes?.find((node) => node.id === folderId);
            setFolderId(current?.parentId ?? root.id);
          }}
        >
          <ChevronLeft className="mr-1 h-4 w-4" />
          Back
        </Button>
      ) : null}
      <div className="grid gap-3">
        {visibleChildren
          .filter((node) => node.kind === "folder")
          .map((folder) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => setFolderId(folder.id)}
              className="flex items-center gap-3 rounded-lg border px-4 py-3 text-left hover:bg-accent"
            >
              <Folder className="h-5 w-5 text-muted-foreground" />
              <span className="font-medium">{folder.name}</span>
            </button>
          ))}
        {visibleChildren
          .filter((node) => node.kind === "file")
          .map((file) => (
            <div key={file.id} className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3">
              <div>
                <p className="font-medium">{file.name}</p>
                <p className="text-xs text-muted-foreground">{formatSize(file.size ?? 0)}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void play(file)}>
                <Play className="mr-1 h-4 w-4" />
                Play
              </Button>
            </div>
          ))}
      </div>
      {video ? (
        <video key={video.url} controls autoPlay className="w-full rounded-md bg-black">
          <source src={video.url} type="video/mp4" />
        </video>
      ) : null}
    </main>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
