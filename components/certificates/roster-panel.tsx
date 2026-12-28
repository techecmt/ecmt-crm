"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardList,
  Download,
  Eye,
  FileCheck2,
  Grid3x3,
  Hash,
  Lock,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { AddStudentsDialog } from "@/components/certificates/add-students-dialog";
import { EmptyState } from "@/components/certificates/batches-panel";
import {
  CertificatePreviewDialog,
  GenerateDialog,
  KIND_LABELS,
  RegenerateDialog,
  useIssuedVersions,
} from "@/components/certificates/certificate-dialogs";
import { BatchListDialog } from "@/components/certificates/batch-list-dialog";
import { Notice } from "@/components/certificates/certificates-page-client";
import {
  api,
  can,
  formatDay,
  ID_TYPE_LABELS,
  type Batch,
  type CertScope,
  type Course,
  type IssueResult,
  type RosterRow,
} from "@/components/certificates/client";
import { GradeGridDialog } from "@/components/certificates/grade-grid";
import { GradeSheetPanel } from "@/components/certificates/grade-sheet";
import { IssuedBadge, ResultBadge } from "@/components/certificates/status";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LIST_TITLES, type BatchListKind } from "@/lib/certificates/batch-list";
import { singaporeDate } from "@/lib/certificates/template-data";
import { cn } from "@/lib/utils";

type IssuedRow = RosterRow & { issue_id: string };

/** The number format in words a person can read: "ACIM-2026-[ID]-01". */
function numberFormat(pattern: string, courseCode: string, batch: Batch): string {
  return pattern
    .replace("{COURSE}", courseCode)
    .replace(/\{BATCH\}|\{INTAKE\}/, batch.code)
    .replace("{YEAR}", (batch.start_date ?? new Date().toISOString()).slice(0, 4))
    .replace("{ID}", "[ID]")
    .replace(/\{SEQ:(\d+)\}/, (_, width: string) => "1".padStart(Number(width), "0"))
    .replace("{SEQ}", "1");
}

type Filter = "all" | "pending" | "ready" | "issued" | "fail";

export function RosterPanel({
  course,
  batch,
  scope,
  onBack,
  onChanged,
}: {
  course: Pick<Course, "id" | "code" | "title" | "is_graded" | "number_pattern"> & { college_id: string };
  batch: Batch;
  scope: CertScope;
  onBack: () => void;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = React.useState(false);
  const [gridOpen, setGridOpen] = React.useState(false);
  const [gradeFor, setGradeFor] = React.useState<RosterRow | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [search, setSearch] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  /** Students waiting for an issue date in the generate dialog. */
  const [generateFor, setGenerateFor] = React.useState<string[] | null>(null);
  const [listKind, setListKind] = React.useState<BatchListKind | null>(null);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const [regenerateId, setRegenerateId] = React.useState<string | null>(null);
  const rosterKey = ["certificates", "roster", batch.id];

  const roster = useQuery({
    queryKey: rosterKey,
    queryFn: () => api<{ roster: RosterRow[] }>(`/api/certificates/roster?intakeId=${batch.id}`),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: rosterKey });
    onChanged();
  };

  const issue = useMutation({
    mutationFn: (input: { enrollmentIds: string[]; issueDate: string }) =>
      api<{ results: IssueResult[] }>("/api/certificates/issue", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: ({ results }) => {
      const done = results.filter((r) => r.ok);
      const failed = results.filter((r) => !r.ok);
      if (done.length) toast.success(`Generated ${done.length} certificate${done.length === 1 ? "" : "s"}`);
      for (const r of failed.slice(0, 3)) toast.error(r.error || "Could not generate", { duration: 10_000 });
      if (failed.length > 3) toast.error(`${failed.length - 3} more could not be generated`);
      setSelected(new Set());
      setGenerateFor(null);
      refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const setStatus = useMutation({
    mutationFn: (input: { enrollmentId: string; status: string }) =>
      api("/api/certificates/students", { method: "PATCH", body: JSON.stringify(input) }),
    onSuccess: refresh,
    onError: (error: Error) => toast.error(error.message),
  });

  const rows = React.useMemo(() => roster.data?.roster ?? [], [roster.data]);
  const isReady = (r: RosterRow) => r.result === "pass" && !r.issue_id && Boolean(r.locked_certificate_no);
  const counts = React.useMemo(
    () => ({
      all: rows.length,
      pending: rows.filter((r) => r.result === "pending").length,
      ready: rows.filter(isReady).length,
      issued: rows.filter((r) => r.issue_id).length,
      fail: rows.filter((r) => r.result === "fail").length,
      passed: rows.filter((r) => r.result === "pass").length,
      fullyGraded: rows.filter((r) => r.subject_count > 0 && r.graded_count >= r.subject_count).length,
      active: rows.filter((r) => r.enrollment_status !== "withdrawn").length,
    }),
    [rows],
  );

  const visible = React.useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "pending" && r.result !== "pending") return false;
      if (filter === "ready" && !isReady(r)) return false;
      if (filter === "issued" && !r.issue_id) return false;
      if (filter === "fail" && r.result !== "fail") return false;
      if (!needle) return true;
      return `${r.full_name} ${r.printed_id ?? ""} ${r.locked_certificate_no ?? ""}`.toLowerCase().includes(needle);
    });
  }, [rows, filter, search]);

  const canIssue = can(scope, "issue.create");
  const canWrite = can(scope, "students.write");
  const canGrade = can(scope, "grades.write");
  const selectable = visible.filter(isReady);
  const selectedReady = rows.filter((r) => selected.has(r.enrollment_id) && isReady(r));
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.enrollment_id));
  const someSelected = selectable.some((r) => selected.has(r.enrollment_id));
  const generateIds = selectedReady.length ? selectedReady.map((r) => r.enrollment_id) : rows.filter(isReady).map((r) => r.enrollment_id);

  const generateRows = rows.filter((r) => generateFor?.includes(r.enrollment_id));
  const issuedRow = (id: string | null) =>
    rows.find((r): r is IssuedRow => Boolean(id && r.issue_id) && r.enrollment_id === id);
  const previewRow = issuedRow(previewId);
  const regenerateRow = issuedRow(regenerateId);

  const toggle = (id: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground" onClick={onBack}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          All batches
        </Button>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xl font-semibold tracking-tight">
              <span className="font-mono">
                {course.code}-{batch.code}
              </span>
              {batch.label && batch.label !== `${course.code}-${batch.code}` ? (
                <span className="text-base font-normal text-muted-foreground">{batch.label}</span>
              ) : null}
            </h2>
            <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <dt className="sr-only">Course</dt>
                <dd>{course.title}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                <dt className="sr-only">Dates</dt>
                <dd>
                  {formatDay(batch.start_date)} – {formatDay(batch.end_date)}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5" aria-hidden />
                <dt className="sr-only">Certificate number format</dt>
                <dd className="font-mono text-xs">{numberFormat(course.number_pattern, course.code, batch)}</dd>
              </div>
            </dl>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {canWrite ? (
              <Button variant="outline" onClick={() => setAddOpen(true)}>
                <UserPlus className="mr-2 h-4 w-4" />
                Add students
              </Button>
            ) : null}
            {course.is_graded && rows.length > 0 ? (
              <Button variant="outline" onClick={() => setGridOpen(true)}>
                <Grid3x3 className="mr-2 h-4 w-4" />
                {canGrade ? "Enter grades" : "View grades"}
              </Button>
            ) : null}
            {rows.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline">
                    <ClipboardList className="h-4 w-4" aria-hidden />
                    Print lists
                    <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {(["graduates", "collection"] as const).map((kind) => (
                    <DropdownMenuItem key={kind} onSelect={() => setListKind(kind)}>
                      {LIST_TITLES[kind]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {canIssue ? (
              <Button disabled={generateIds.length === 0 || issue.isPending} onClick={() => setGenerateFor(generateIds)}>
                <FileCheck2 className="mr-2 h-4 w-4" />
                {issue.isPending
                  ? "Generating…"
                  : selectedReady.length
                    ? `Generate ${selectedReady.length} selected`
                    : counts.ready
                      ? `Generate for ${counts.ready} passed`
                      : counts.issued
                        ? "No one left to generate"
                        : "Generate"}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <Stepper
        loading={roster.isLoading}
        steps={[
          {
            label: "Students added",
            detail: rows.length ? `${rows.length} in batch` : "None yet",
            done: rows.length > 0,
          },
          course.is_graded
            ? {
                label: "Grades entered",
                detail: rows.length ? `${counts.fullyGraded} of ${counts.active} complete` : "—",
                done: rows.length > 0 && counts.pending === 0,
              }
            : {
                label: "Results marked",
                detail: rows.length ? `${counts.active - counts.pending} of ${counts.active} marked` : "—",
                done: rows.length > 0 && counts.pending === 0,
              },
          {
            label: "Results",
            detail: rows.length ? `${counts.passed} passed · ${counts.fail} failed` : "—",
            done: rows.length > 0 && counts.pending === 0,
          },
          {
            label: "Certificates",
            detail: counts.passed ? `${counts.issued} of ${counts.passed} issued` : "—",
            done: counts.passed > 0 && counts.issued >= counts.passed,
          },
        ]}
      />

      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter students">
          {(
            [
              ["all", "All", counts.all],
              ["pending", course.is_graded ? "Awaiting grades" : "Not marked", counts.pending],
              ["ready", "Ready", counts.ready],
              ["issued", "Issued", counts.issued],
              ["fail", "Failed", counts.fail],
            ] as const
          ).map(([value, label, count]) => (
            <Button
              key={value}
              size="sm"
              variant={filter === value ? "secondary" : "ghost"}
              aria-pressed={filter === value}
              className={cn("h-8", filter === value && "font-semibold")}
              onClick={() => setFilter(value)}
            >
              {label}
              <span className="ml-1.5 rounded-full bg-background/80 px-1.5 text-xs tabular-nums text-muted-foreground">
                {count}
              </span>
            </Button>
          ))}
        </div>
        <div className="relative md:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, ID or certificate no."
            aria-label="Search students"
            className="pl-8"
          />
        </div>
      </div>

      {roster.isLoading ? (
        <div className="space-y-2 rounded-lg border p-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : roster.error ? (
        <Notice>{(roster.error as Error).message}</Notice>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No students in this batch yet"
          body="Add students one at a time or paste a list from Excel. Each gets a locked certificate number the moment they are added."
          action={canWrite ? { label: "Add students", onClick: () => setAddOpen(true) } : undefined}
        />
      ) : visible.length === 0 ? (
        <EmptyState icon={Search} title="No students match" body="Try another filter or search." />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                {canIssue ? (
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all students ready for a certificate"
                      disabled={selectable.length === 0}
                      checked={allSelected ? true : someSelected ? "indeterminate" : false}
                      onCheckedChange={(on) => {
                        for (const r of selectable) toggle(r.enrollment_id, on === true);
                      }}
                    />
                  </TableHead>
                ) : null}
                <TableHead className="w-12">No.</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Certificate no.</TableHead>
                {course.is_graded ? <TableHead>Grades</TableHead> : null}
                <TableHead>Status</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => {
                const ready = isReady(row);
                const complete = row.subject_count > 0 && row.graded_count >= row.subject_count;
                return (
                  <TableRow key={row.enrollment_id} data-state={selected.has(row.enrollment_id) ? "selected" : undefined}>
                    {canIssue ? (
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${row.full_name}`}
                          disabled={!ready}
                          checked={selected.has(row.enrollment_id)}
                          onCheckedChange={(on) => toggle(row.enrollment_id, on === true)}
                        />
                      </TableCell>
                    ) : null}
                    <TableCell className="tabular-nums text-muted-foreground">
                      {row.certificate_seq ? String(row.certificate_seq).padStart(2, "0") : "—"}
                    </TableCell>
                    <TableCell>
                      <p className="font-medium leading-tight">{row.full_name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {ID_TYPE_LABELS[row.print_id_type] ?? "ID"}{" "}
                        <span className="font-mono">{row.printed_id ?? "—"}</span>
                      </p>
                    </TableCell>
                    <TableCell>
                      {row.locked_certificate_no ? (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-sm">
                          <Lock className="h-3 w-3 text-muted-foreground" aria-label="Locked" />
                          {row.locked_certificate_no}
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">Not assigned</span>
                      )}
                    </TableCell>
                    {course.is_graded ? (
                      <TableCell>
                        <button
                          type="button"
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-sm text-sm tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            complete ? "text-foreground" : "text-muted-foreground",
                          )}
                          onClick={() => setGradeFor(row)}
                          aria-label={`Grades for ${row.full_name}: ${row.graded_count} of ${row.subject_count}`}
                        >
                          {complete ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : null}
                          {row.graded_count}/{row.subject_count}
                        </button>
                      </TableCell>
                    ) : null}
                    <TableCell>
                      {row.issue_id ? (
                        <>
                          <IssuedBadge revoked={row.issue_status === "revoked"} />
                          {row.issued_at ? (
                            <p className="mt-1 whitespace-nowrap text-xs text-muted-foreground">
                              {formatDay(singaporeDate(row.issued_at))}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <ResultBadge result={row.result} pendingLabel={course.is_graded ? undefined : "Not marked"} />
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {row.issue_id ? (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setPreviewId(row.enrollment_id)}>
                              <Eye className="h-4 w-4" aria-hidden />
                              Preview
                            </Button>
                            <DownloadMenu issueId={row.issue_id} name={row.full_name} />
                          </>
                        ) : ready && canIssue ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={issue.isPending}
                            onClick={() => setGenerateFor([row.enrollment_id])}
                          >
                            Generate
                          </Button>
                        ) : null}
                        <RowMenu
                          row={row}
                          graded={course.is_graded}
                          canWrite={canWrite}
                          canRegenerate={canIssue && Boolean(row.issue_id) && row.issue_status === "issued"}
                          onRegenerate={() => setRegenerateId(row.enrollment_id)}
                          onGrades={() => setGradeFor(row)}
                          onStatus={(status) => setStatus.mutate({ enrollmentId: row.enrollment_id, status })}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <AddStudentsDialog batch={batch} course={course as Course} open={addOpen} onOpenChange={setAddOpen} onAdded={refresh} />
      {generateRows.length > 0 ? (
        <GenerateDialog
          students={generateRows}
          graded={course.is_graded}
          endDate={batch.end_date}
          pending={issue.isPending}
          onCancel={() => setGenerateFor(null)}
          onGenerate={(issueDate) =>
            issue.mutate({ enrollmentIds: generateRows.map((r) => r.enrollment_id), issueDate })
          }
        />
      ) : null}
      {listKind ? (
        <BatchListDialog
          kind={listKind}
          batch={batch}
          course={course}
          rows={rows}
          onClose={() => setListKind(null)}
        />
      ) : null}
      {previewRow ? (
        <CertificatePreviewDialog
          row={previewRow}
          onOpenChange={(open) => !open && setPreviewId(null)}
          onRegenerate={
            canIssue && previewRow.issue_status === "issued"
              ? () => {
                  setPreviewId(null);
                  setRegenerateId(previewRow.enrollment_id);
                }
              : undefined
          }
        />
      ) : null}
      {regenerateRow ? (
        <RegenerateDialog
          row={regenerateRow}
          graded={course.is_graded}
          endDate={batch.end_date}
          canEditName={canWrite}
          onCancel={() => setRegenerateId(null)}
          onDone={() => {
            setRegenerateId(null);
            setPreviewId(regenerateRow.enrollment_id);
            refresh();
          }}
        />
      ) : null}
      <GradeSheetPanel
        enrollment={gradeFor}
        canEdit={canGrade}
        onOpenChange={(open) => !open && setGradeFor(null)}
        onSaved={refresh}
      />
      {course.is_graded ? (
        <GradeGridDialog
          intakeId={batch.id}
          title={`${course.code}-${batch.code} grades`}
          canEdit={canGrade}
          open={gridOpen}
          onOpenChange={setGridOpen}
          onSaved={refresh}
        />
      ) : null}
    </div>
  );
}

function Stepper({
  steps,
  loading,
}: {
  steps: { label: string; detail: string; done: boolean }[];
  loading: boolean;
}) {
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3 md:grid-cols-4" aria-label="Batch progress">
      {steps.map((step, i) => {
        const state = step.done ? "done" : i === current ? "current" : "todo";
        return (
          <li key={step.label} className="flex items-start gap-3" aria-current={state === "current" ? "step" : undefined}>
            <span
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                state === "done" && "border-emerald-600 bg-emerald-600 text-white",
                state === "current" && "border-foreground text-foreground",
                state === "todo" && "border-border text-muted-foreground",
              )}
            >
              {state === "done" ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className={cn("block text-sm font-medium", state === "todo" && "text-muted-foreground")}>
                {step.label}
                <span className="sr-only">{state === "done" ? " (done)" : state === "current" ? " (next)" : ""}</span>
              </span>
              {loading ? (
                <Skeleton className="mt-1 h-3.5 w-24" />
              ) : (
                <span className="block text-xs text-muted-foreground">{step.detail}</span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function RowMenu({
  row,
  graded,
  canWrite,
  canRegenerate,
  onRegenerate,
  onGrades,
  onStatus,
}: {
  row: RosterRow;
  graded: boolean;
  canWrite: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
  onGrades: () => void;
  onStatus: (status: "active" | "completed" | "withdrawn") => void;
}) {
  const editable = canWrite && !row.issue_id;
  if (!graded && !editable && !canRegenerate) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`More actions for ${row.full_name}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {canRegenerate ? (
          <DropdownMenuItem onSelect={onRegenerate}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Regenerate…
          </DropdownMenuItem>
        ) : null}
        {graded ? (
          <DropdownMenuItem onSelect={onGrades}>
            <Pencil className="mr-2 h-4 w-4" />
            {row.issue_id ? "View grades" : "Edit grades"}
          </DropdownMenuItem>
        ) : null}
        {editable ? (
          <>
            {graded ? <DropdownMenuSeparator /> : null}
            {!graded && row.enrollment_status !== "completed" ? (
              <DropdownMenuItem onSelect={() => onStatus("completed")}>Mark as passed</DropdownMenuItem>
            ) : null}
            {row.enrollment_status !== "active" ? (
              <DropdownMenuItem onSelect={() => onStatus("active")}>Set back to in progress</DropdownMenuItem>
            ) : null}
            {row.enrollment_status !== "withdrawn" ? (
              <DropdownMenuItem onSelect={() => onStatus("withdrawn")}>Mark as withdrawn</DropdownMenuItem>
            ) : null}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DownloadMenu({ issueId, name }: { issueId: string; name: string }) {
  const [open, setOpen] = React.useState(false);
  const issued = useIssuedVersions(issueId, open);
  const files = issued.data?.versions.find((v) => v.version === issued.data.current)?.files ?? [];

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" aria-label={`Download files for ${name}`}>
          <Download className="h-4 w-4" aria-hidden />
          Download
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {issued.isLoading ? (
          <DropdownMenuItem disabled>Loading…</DropdownMenuItem>
        ) : issued.error ? (
          <DropdownMenuItem disabled>{(issued.error as Error).message}</DropdownMenuItem>
        ) : files.length === 0 ? (
          <DropdownMenuItem disabled>No files</DropdownMenuItem>
        ) : (
          files.map((file) => (
            <DropdownMenuItem key={file.id} asChild>
              <a href={file.url}>
                {KIND_LABELS[file.kind] ?? file.kind} · {file.format === "pdf" ? "PDF" : "Word"}
              </a>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
