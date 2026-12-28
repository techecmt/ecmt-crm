"use client";

import { Check, FileArchive, FileVideo, RotateCcw, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  formatUploadBytes,
  formatUploadEta,
  formatUploadSpeed,
  isUploadActive,
  remainingEtaSeconds,
  uploadStageLabel,
  type UploadStage,
} from "@/lib/recordings/upload-progress";
import { cn } from "@/lib/utils";

export type UploadItem = {
  id: string;
  name: string;
  size: number;
  kind: "mp4" | "zip";
  parentId: string | null;
  destination: string;
  stage: UploadStage;
  bytesSent: number;
  bytesTotal: number;
  detail: string | null;
  error: string | null;
  retryable: boolean;
  speedBps: number | null;
};

export function UploadPanel({
  items,
  destination,
  onAddMore,
  onCancel,
  onRetry,
  onDismiss,
  onClearFinished,
}: {
  items: UploadItem[];
  destination: string;
  onAddMore: () => void;
  onCancel: () => void;
  onRetry: (id: string) => void;
  onDismiss: (id: string) => void;
  onClearFinished: () => void;
}) {
  if (items.length === 0) return null;

  const active = items.filter((item) => isUploadActive(item.stage));
  const failed = items.filter((item) => item.stage === "error");
  const done = items.filter((item) => item.stage === "done");
  const cancelled = items.filter((item) => item.stage === "cancelled");
  const bytesSent = items.reduce((sum, item) => sum + item.bytesSent, 0);
  const bytesTotal = items.reduce((sum, item) => sum + Math.max(item.bytesTotal, item.size), 0);
  const overall = bytesTotal > 0 ? Math.min(100, Math.round((bytesSent / bytesTotal) * 100)) : 0;
  const current = active.find((item) => item.stage !== "queued") ?? active[0] ?? null;
  const speed = current?.speedBps ?? null;
  const eta = current ? remainingEtaSeconds(bytesSent, bytesTotal, speed) : null;
  const busy = active.length > 0;

  const summary = busy
    ? `Uploading ${Math.min(done.length + failed.length + cancelled.length + 1, items.length)} of ${items.length}`
    : failed.length
      ? `${done.length} saved, ${failed.length} failed`
      : cancelled.length && done.length === 0
        ? "Upload cancelled"
        : `${done.length} ${done.length === 1 ? "recording" : "recordings"} saved`;

  return (
    <section
      aria-labelledby="upload-panel-title"
      aria-busy={busy}
      className="rounded-lg border bg-card p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="upload-panel-title" className="text-sm font-semibold">
            {summary}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Saving to {destination}.
            {busy ? " Keep this page open until the uploads finish." : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onAddMore}>
            <Upload className="h-4 w-4" />
            Add more
          </Button>
          {busy ? (
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={onClearFinished}>
              Clear
            </Button>
          )}
        </div>
      </div>

      <div className="mt-3">
        {busy || bytesSent > 0 ? (
          <>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {formatUploadBytes(bytesSent)} of {formatUploadBytes(bytesTotal)}
              </span>
              <span className="tabular-nums">{overall}%</span>
            </div>
            <Progress value={overall} aria-label="Overall upload progress" />
          </>
        ) : null}
        <p className="mt-2 text-xs text-muted-foreground" role="status" aria-live="polite">
          {busy
            ? [current ? uploadStageLabel(current.stage) : "Waiting", formatUploadSpeed(speed), formatUploadEta(eta)]
                .filter(Boolean)
                .join(" · ")
            : failed.length
              ? "Choose an MP4 or a zip folder of MP4s, then upload again."
              : "You can play the new recordings from this folder."}
        </p>
      </div>

      <ul className="mt-4 flex flex-col gap-2">
        {items.map((item) => (
          <UploadRow
            key={item.id}
            item={item}
            onRetry={() => onRetry(item.id)}
            onDismiss={() => onDismiss(item.id)}
          />
        ))}
      </ul>
    </section>
  );
}

function UploadRow({
  item,
  onRetry,
  onDismiss,
}: {
  item: UploadItem;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const total = Math.max(item.bytesTotal, item.size);
  const percent = total > 0 ? Math.min(100, Math.round((item.bytesSent / total) * 100)) : 0;
  const Icon = item.kind === "zip" ? FileArchive : FileVideo;
  const active = isUploadActive(item.stage);

  return (
    <li
      className={cn(
        "rounded-md border px-3 py-2.5",
        item.stage === "error" && "border-destructive/30 bg-destructive/5",
        item.stage === "done" && "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/40",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground",
            item.stage === "done" && "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
            item.stage === "error" && "bg-destructive/10 text-destructive",
          )}
        >
          {item.stage === "done" ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium" title={item.name}>
                {item.name}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {uploadStageLabel(item.stage)}
                {item.detail ? ` · ${item.detail}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {active ? (
                <span className="tabular-nums text-xs text-muted-foreground">{percent}%</span>
              ) : null}
              {(item.stage === "error" || item.stage === "cancelled") && item.retryable ? (
                <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
                  <RotateCcw className="h-4 w-4" />
                  Try again
                </Button>
              ) : null}
              {!active ? (
                <button
                  type="button"
                  className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                  aria-label={`Dismiss ${item.name}`}
                  onClick={onDismiss}
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>
          {item.error ? (
            <p className="mt-1 text-sm text-destructive" role="alert">
              {item.error}
            </p>
          ) : (
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {formatUploadBytes(item.bytesSent)} of {formatUploadBytes(total)}
              {item.stage === "uploading" && item.speedBps
                ? ` · ${formatUploadSpeed(item.speedBps)}`
                : ""}
            </p>
          )}
          {active ? <Progress value={percent} className="mt-2 h-1.5" aria-label={`${item.name} upload progress`} /> : null}
        </div>
      </div>
    </li>
  );
}

export function UploadDropOverlay({ destination }: { destination: string }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/80 p-6 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border-2 border-dashed border-primary bg-card px-6 py-10 text-center shadow-lg">
        <Upload className="mx-auto h-8 w-8 text-primary" />
        <p className="mt-3 text-base font-semibold">Drop recordings to upload</p>
        <p className="mt-1 text-sm text-muted-foreground">
          MP4 files or a zip folder. They will be saved in {destination}.
        </p>
      </div>
    </div>
  );
}
