"use client";

import { Ban, CircleCheck, CircleDashed, CircleX, Clock, FileCheck2, ShieldCheck, Undo2 } from "lucide-react";

import type { ApprovalStatus, EnrollmentResult } from "@/components/certificates/client";
import { cn } from "@/lib/utils";

/** Result badges pair an icon and a word with the colour, never colour alone. */
const RESULT = {
  pass: {
    label: "Passed",
    icon: CircleCheck,
    className: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
  },
  fail: {
    label: "Failed",
    icon: CircleX,
    className: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
  },
  pending: {
    label: "Awaiting grades",
    icon: CircleDashed,
    className: "border-border bg-muted/60 text-muted-foreground",
  },
  withdrawn: {
    label: "Withdrawn",
    icon: Ban,
    className: "border-border bg-muted/60 text-muted-foreground",
  },
} satisfies Record<EnrollmentResult, { label: string; icon: typeof CircleCheck; className: string }>;

export function ResultBadge({ result, pendingLabel }: { result: EnrollmentResult | null; pendingLabel?: string }) {
  const r = RESULT[result ?? "pending"];
  const Icon = r.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
        r.className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {result === "pending" || !result ? pendingLabel ?? r.label : r.label}
    </span>
  );
}

export function IssuedBadge({ revoked = false }: { revoked?: boolean }) {
  if (revoked) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
        <Ban className="h-3.5 w-3.5" aria-hidden />
        Revoked
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300">
      <FileCheck2 className="h-3.5 w-3.5" aria-hidden />
      Issued
    </span>
  );
}

const APPROVAL = {
  submitted: {
    label: "Waiting for approval",
    icon: Clock,
    className: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
  },
  approved: {
    label: "Approved",
    icon: ShieldCheck,
    className: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
  },
  returned: {
    label: "Sent back",
    icon: Undo2,
    className: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
  },
} satisfies Record<Exclude<ApprovalStatus, "draft">, { label: string; icon: typeof Clock; className: string }>;

export function ApprovalBadge({ status }: { status: Exclude<ApprovalStatus, "draft"> }) {
  const a = APPROVAL[status];
  const Icon = a.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
        a.className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {a.label}
    </span>
  );
}

export interface ProgressCounts {
  students: number;
  pending: number;
  passed: number;
  failed: number;
  withdrawn: number;
  issued: number;
  toSubmit: number;
  submitted: number;
  returned: number;
  ready: number;
}

/**
 * One bar per batch: issued, passed (not yet issued), failed, awaiting grades.
 * The text summary next to it carries the same information for screen readers.
 */
export function BatchProgressBar({ progress, className }: { progress: ProgressCounts; className?: string }) {
  const total = Math.max(progress.students, 1);
  const segments = [
    { value: progress.issued, className: "bg-sky-500" },
    { value: Math.max(progress.passed - progress.issued, 0), className: "bg-emerald-500" },
    { value: progress.failed, className: "bg-red-400" },
    { value: progress.pending + progress.withdrawn, className: "bg-muted-foreground/20" },
  ];
  return (
    <div className={cn("flex h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      {progress.students > 0
        ? segments.map((s, i) =>
            s.value > 0 ? (
              <div key={i} className={s.className} style={{ width: `${(s.value / total) * 100}%` }} />
            ) : null,
          )
        : null}
    </div>
  );
}

export function progressSummary(p: ProgressCounts): string {
  if (p.students === 0) return "No students yet";
  const parts: string[] = [];
  if (p.issued) parts.push(`${p.issued} issued`);
  if (p.ready) parts.push(`${p.ready} ready to generate`);
  if (p.submitted) parts.push(`${p.submitted} waiting for approval`);
  if (p.returned) parts.push(`${p.returned} sent back`);
  if (p.toSubmit) parts.push(`${p.toSubmit} to submit`);
  if (p.pending) parts.push(`${p.pending} awaiting grades`);
  if (p.failed) parts.push(`${p.failed} failed`);
  return parts.join(" · ") || `${p.students} students`;
}
