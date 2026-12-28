"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleDashed,
  Clock,
  FileCheck2,
  Layers,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Notice, useCertificatesUrl } from "@/components/certificates/certificates-page-client";
import { api, can, formatDay, type CertScope, type Course } from "@/components/certificates/client";
import { RosterPanel } from "@/components/certificates/roster-panel";
import { BatchProgressBar, progressSummary, type ProgressCounts } from "@/components/certificates/status";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface CollegeBatch {
  id: string;
  course_id: string;
  code: string;
  label: string | null;
  start_date: string | null;
  end_date: string | null;
  is_active: boolean;
  created_at: string;
  course: Pick<Course, "id" | "code" | "title" | "is_graded" | "number_pattern">;
  progress: ProgressCounts;
}

type Focus = "all" | "pending" | "submitted" | "ready" | "issued";

const ALL_COURSES = "__all__";

export function BatchesPanel({ collegeId, scope }: { collegeId: string; scope: CertScope }) {
  const { params, set } = useCertificatesUrl();
  const [search, setSearch] = React.useState("");
  const [courseFilter, setCourseFilter] = React.useState(ALL_COURSES);
  const [focus, setFocus] = React.useState<Focus>("all");
  const [createOpen, setCreateOpen] = React.useState(false);

  const batchesKey = ["certificates", "college-batches", collegeId];
  const batches = useQuery({
    queryKey: batchesKey,
    queryFn: () => api<{ batches: CollegeBatch[] }>(`/api/certificates/batches?collegeId=${collegeId}`),
  });
  const courses = useQuery({
    queryKey: ["certificates", "courses", collegeId],
    queryFn: () => api<{ courses: Course[] }>(`/api/certificates/courses?collegeId=${collegeId}`),
  });

  const all = React.useMemo(() => batches.data?.batches ?? [], [batches.data]);
  const openId = params.get("batch");
  const open = all.find((b) => b.id === openId);

  const totals = React.useMemo(() => {
    const t = { batches: all.length, students: 0, pending: 0, submitted: 0, ready: 0, issued: 0 };
    for (const b of all) {
      t.students += b.progress.students;
      t.pending += b.progress.pending;
      t.submitted += b.progress.submitted;
      t.ready += b.progress.ready;
      t.issued += b.progress.issued;
    }
    return t;
  }, [all]);

  const coursesWithBatches = React.useMemo(() => {
    const seen = new Map<string, CollegeBatch["course"]>();
    for (const b of all) seen.set(b.course.id, b.course);
    return [...seen.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [all]);

  const visible = React.useMemo(() => {
    const needle = search.trim().toLowerCase();
    return all.filter((b) => {
      if (courseFilter !== ALL_COURSES && b.course.id !== courseFilter) return false;
      if (focus === "pending" && b.progress.pending === 0) return false;
      if (focus === "submitted" && b.progress.submitted === 0) return false;
      if (focus === "ready" && b.progress.ready === 0) return false;
      if (focus === "issued" && b.progress.issued === 0) return false;
      if (!needle) return true;
      return `${b.course.code}-${b.code} ${b.code} ${b.label ?? ""} ${b.course.title}`.toLowerCase().includes(needle);
    });
  }, [all, courseFilter, focus, search]);

  if (openId && open) {
    return (
      <RosterPanel
        course={{ ...open.course, college_id: collegeId }}
        batch={{ ...open, student_count: open.progress.students }}
        scope={scope}
        onBack={() => set({ batch: null })}
        onChanged={() => void batches.refetch()}
      />
    );
  }

  const filtered = search.trim() !== "" || courseFilter !== ALL_COURSES || focus !== "all";
  const canCreate = can(scope, "batches.manage");

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Overview" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard icon={Layers} label="Batches" value={totals.batches} loading={batches.isLoading}
          active={focus === "all"} onClick={() => setFocus("all")} />
        <StatCard icon={Users} label="Students" value={totals.students} loading={batches.isLoading}
          active={false} onClick={() => setFocus("all")} />
        <StatCard icon={CircleDashed} label="Awaiting grades" value={totals.pending} loading={batches.isLoading}
          active={focus === "pending"} onClick={() => setFocus(focus === "pending" ? "all" : "pending")} />
        <StatCard icon={Clock} label="Waiting for approval" value={totals.submitted} loading={batches.isLoading}
          active={focus === "submitted"} onClick={() => setFocus(focus === "submitted" ? "all" : "submitted")} />
        <StatCard icon={Sparkles} label="Ready to generate" value={totals.ready} loading={batches.isLoading}
          tone="emerald" active={focus === "ready"} onClick={() => setFocus(focus === "ready" ? "all" : "ready")} />
        <StatCard icon={FileCheck2} label="Issued" value={totals.issued} loading={batches.isLoading}
          tone="sky" active={focus === "issued"} onClick={() => setFocus(focus === "issued" ? "all" : "issued")} />
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search batch or course"
            aria-label="Search batches"
            className="pl-8"
          />
        </div>
        <Select value={courseFilter} onValueChange={setCourseFilter}>
          <SelectTrigger className="sm:w-72" aria-label="Filter by course">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_COURSES}>All courses</SelectItem>
            {coursesWithBatches.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.code} · {c.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              setCourseFilter(ALL_COURSES);
              setFocus("all");
            }}
          >
            <X className="mr-1 h-4 w-4" />
            Clear
          </Button>
        ) : null}
        {canCreate ? (
          <Button className="sm:ml-auto" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            New batch
          </Button>
        ) : null}
      </div>

      {batches.isLoading ? (
        <div className="space-y-2 rounded-lg border p-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : batches.error ? (
        <Notice>{(batches.error as Error).message}</Notice>
      ) : all.length === 0 ? (
        <EmptyState
          title="No batches yet"
          body="Create a batch for a course, then add its students. Each student gets a locked certificate number straight away."
          action={canCreate ? { label: "Create the first batch", onClick: () => setCreateOpen(true) } : undefined}
        />
      ) : visible.length === 0 ? (
        <EmptyState title="No batches match" body="Try another search or course, or clear the filters." />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-[30%]">Batch</TableHead>
                <TableHead className="hidden lg:table-cell">Course</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="text-right">Students</TableHead>
                <TableHead className="w-[28%]">Progress</TableHead>
                <TableHead className="w-8">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((b) => (
                <TableRow
                  key={b.id}
                  className="cursor-pointer"
                  onClick={() => set({ batch: b.id })}
                >
                  <TableCell>
                    <button
                      type="button"
                      className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        set({ batch: b.id });
                      }}
                    >
                      <span className="font-mono text-sm font-semibold">
                        {b.course.code}-{b.code}
                      </span>
                      {b.label && b.label !== `${b.course.code}-${b.code}` ? (
                        <span className="block text-xs text-muted-foreground">{b.label}</span>
                      ) : null}
                    </button>
                  </TableCell>
                  <TableCell className="hidden max-w-[18rem] lg:table-cell">
                    <span className="line-clamp-1 text-sm text-muted-foreground" title={b.course.title}>
                      {b.course.title}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatDay(b.start_date)} – {formatDay(b.end_date)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{b.progress.students}</TableCell>
                  <TableCell>
                    <BatchProgressBar progress={b.progress} />
                    <p className="mt-1.5 text-xs text-muted-foreground">{progressSummary(b.progress)}</p>
                  </TableCell>
                  <TableCell>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <NewBatchDialog
        courses={courses.data?.courses ?? []}
        defaultCourseId={courseFilter === ALL_COURSES ? "" : courseFilter}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={async (id) => {
          await batches.refetch();
          set({ batch: id });
        }}
      />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  loading,
  active,
  tone,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  loading: boolean;
  active: boolean;
  tone?: "emerald" | "sky";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex cursor-pointer flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-colors duration-200",
        "hover:border-foreground/20 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active && "border-foreground/30 bg-muted/40",
      )}
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon
          className={cn(
            "h-3.5 w-3.5",
            tone === "emerald" && "text-emerald-600 dark:text-emerald-400",
            tone === "sky" && "text-sky-600 dark:text-sky-400",
          )}
        />
        {label}
      </span>
      {loading ? (
        <Skeleton className="h-7 w-10" />
      ) : (
        <span className="text-2xl font-semibold tabular-nums tracking-tight">{value}</span>
      )}
    </button>
  );
}

export function EmptyState({
  title,
  body,
  action,
  icon: Icon = Layers,
}: {
  title: string;
  body: string;
  action?: { label: string; onClick: () => void };
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-14 text-center">
      <div className="rounded-full bg-muted p-3">
        <Icon className="h-6 w-6 text-muted-foreground" />
      </div>
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        <p className="max-w-md text-sm text-muted-foreground">{body}</p>
      </div>
      {action ? (
        <Button onClick={action.onClick}>
          <Plus className="mr-2 h-4 w-4" />
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

function CoursePicker({
  courses,
  value,
  onChange,
}: {
  courses: Course[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = courses.find((c) => c.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id="batch-course"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="h-auto min-h-9 w-full justify-between whitespace-normal px-3 text-left font-normal"
        >
          <span className="min-w-0 flex-1 break-words">
            {selected ? (
              <>
                <span className="mr-1 font-mono text-xs text-muted-foreground">{selected.code}</span> {selected.title}
              </>
            ) : (
              <span className="text-muted-foreground">Search courses…</span>
            )}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command>
          <CommandInput placeholder="Course name or code" />
          <CommandList>
            <CommandEmpty>No course found.</CommandEmpty>
            <CommandGroup>
              {courses.map((c) => (
                <CommandItem
                  key={c.id}
                  value={`${c.code} ${c.title}`}
                  className="items-start"
                  onSelect={() => {
                    onChange(c.id);
                    setOpen(false);
                  }}
                >
                  <Check className={cn("mr-2 mt-0.5 h-4 w-4 shrink-0", c.id === value ? "opacity-100" : "opacity-0")} />
                  <span className="mr-2 shrink-0 font-mono text-xs leading-5 text-muted-foreground">{c.code}</span>
                  <span className="min-w-0 flex-1 break-words">{c.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function NewBatchDialog({
  courses,
  defaultCourseId,
  open,
  onOpenChange,
  onCreated,
}: {
  courses: Course[];
  defaultCourseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (batchId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [courseId, setCourseId] = React.useState("");
  const [code, setCode] = React.useState("");
  const [label, setLabel] = React.useState("");
  const [startDate, setStartDate] = React.useState("");
  const [endDate, setEndDate] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setCourseId(defaultCourseId);
      setCode("");
      setLabel("");
      setStartDate("");
      setEndDate("");
    }
  }, [open, defaultCourseId]);

  const course = courses.find((c) => c.id === courseId);
  const datesInvalid = Boolean(startDate && endDate && endDate < startDate);

  const create = useMutation({
    mutationFn: () =>
      api<{ batch: { id: string; code: string } }>("/api/certificates/batches", {
        method: "POST",
        body: JSON.stringify({ courseId, code, label, startDate, endDate }),
      }),
    onSuccess: ({ batch }) => {
      toast.success(`Batch ${course?.code}-${batch.code} created`);
      void queryClient.invalidateQueries({ queryKey: ["certificates", "batches", courseId] });
      onOpenChange(false);
      onCreated(batch.id);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const example = course
    ? course.number_pattern
        .replace("{COURSE}", course.code)
        .replace(/\{BATCH\}|\{INTAKE\}/, code.trim().toUpperCase() || "40")
        .replace("{ID}", "S1234567A")
        .replace("{YEAR}", (startDate || "2026").slice(0, 4))
        .replace(/\{SEQ:(\d+)\}/, (_, w: string) => "1".padStart(Number(w), "0"))
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New batch</DialogTitle>
          <DialogDescription>Students are added after the batch is created.</DialogDescription>
        </DialogHeader>
        <form
          id="new-batch"
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="batch-course">Course</Label>
            <CoursePicker courses={courses} value={courseId} onChange={setCourseId} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="batch-code">Batch number</Label>
            <Input
              id="batch-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="40"
              className="font-mono"
              required
              aria-describedby="batch-code-help"
            />
            <p id="batch-code-help" className="break-words text-xs text-muted-foreground">
              {example ? (
                <>
                  First certificate number will be <span className="font-mono text-foreground">{example}</span>. The batch
                  number cannot change once students are added.
                </>
              ) : (
                "Choose a course to see the certificate number format."
              )}
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="batch-label">
              Name for reference <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="batch-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={course ? `${course.code}-${code || "40"} · Jan 2026 intake` : "Jan 2026 intake"}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="batch-start">Course start date</Label>
              <Input id="batch-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="batch-end">Course end date</Label>
              <Input
                id="batch-end"
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                required
                aria-invalid={datesInvalid}
                aria-describedby={datesInvalid ? "batch-end-error" : undefined}
              />
            </div>
          </div>
          {datesInvalid ? (
            <p id="batch-end-error" className="-mt-2 text-xs text-red-700 dark:text-red-400">
              The end date is before the start date.
            </p>
          ) : null}
        </form>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="new-batch" disabled={create.isPending || !courseId || datesInvalid}>
            {create.isPending ? "Creating…" : "Create batch"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
