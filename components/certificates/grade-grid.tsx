"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { toast } from "sonner";

import { api, type EnrollmentResult } from "@/components/certificates/client";
import { ResultBadge } from "@/components/certificates/status";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface GradeGrid {
  intakeId: string;
  subjects: { id: string; code: string; name: string }[];
  grades: string[];
  passGrades: string[];
  rows: {
    enrollmentId: string;
    fullName: string;
    certificateNo: string | null;
    status: string;
    locked: boolean;
    grades: Record<string, string | null>;
  }[];
}

type Draft = Record<string, Record<string, string | null>>;
const CLEAR = "__none__";

function cellKey(enrollmentId: string, subjectId: string) {
  return `${enrollmentId}:${subjectId}`;
}

/** Every student × every subject in one table; only changed cells are sent. */
export function GradeGridDialog({
  intakeId,
  title,
  canEdit,
  open,
  onOpenChange,
  onSaved,
}: {
  intakeId: string;
  title: string;
  canEdit: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const key = ["certificates", "grade-grid", intakeId];
  const grid = useQuery({
    queryKey: key,
    queryFn: () => api<{ grid: GradeGrid }>(`/api/certificates/grades?intakeId=${intakeId}`),
    enabled: open,
    staleTime: 0,
  });
  const [draft, setDraft] = React.useState<Draft>({});
  const [confirmClose, setConfirmClose] = React.useState(false);

  const data = grid.data?.grid;
  React.useEffect(() => {
    if (data) setDraft(Object.fromEntries(data.rows.map((r) => [r.enrollmentId, { ...r.grades }])));
  }, [data]);

  const changes = React.useMemo(() => {
    if (!data) return [];
    const list: { enrollmentId: string; subjectId: string; grade: string | null }[] = [];
    for (const row of data.rows) {
      for (const subject of data.subjects) {
        const before = row.grades[subject.id] ?? null;
        const after = draft[row.enrollmentId]?.[subject.id] ?? null;
        if (before !== after) list.push({ enrollmentId: row.enrollmentId, subjectId: subject.id, grade: after });
      }
    }
    return list;
  }, [data, draft]);
  const changed = new Set(changes.map((c) => cellKey(c.enrollmentId, c.subjectId)));

  const save = useMutation({
    mutationFn: () =>
      api<{ saved: number; errors: string[]; grid: GradeGrid }>("/api/certificates/grades", {
        method: "POST",
        body: JSON.stringify({ intakeId, changes }),
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(key, { grid: result.grid });
      if (result.saved) toast.success(`Grades saved for ${result.saved} student${result.saved === 1 ? "" : "s"}`);
      for (const e of result.errors.slice(0, 3)) toast.error(e, { duration: 10_000 });
      onSaved();
      if (result.errors.length === 0) onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const pass = new Set((data?.passGrades ?? []).map((g) => g.toUpperCase()));
  const resultFor = (enrollmentId: string, status: string): EnrollmentResult => {
    if (status === "withdrawn") return "withdrawn";
    const values = (data?.subjects ?? []).map((s) => draft[enrollmentId]?.[s.id] ?? null);
    if (values.some((v) => v && !pass.has(v.toUpperCase()))) return "fail";
    if (values.length === 0 || values.some((v) => !v)) return "pending";
    return "pass";
  };

  const requestClose = (next: boolean) => {
    if (!next && changes.length > 0) setConfirmClose(true);
    else onOpenChange(next);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={requestClose}>
        <DialogContent className="flex h-[90vh] max-w-[min(96vw,80rem)] flex-col gap-4 overflow-hidden sm:max-w-[min(96vw,80rem)]">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {data
                ? `Pass grades: ${data.passGrades.join(", ") || "—"}. Any other grade fails the student. Students already issued are locked.`
                : "Loading grades…"}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
            {grid.isLoading || !data ? (
              grid.error ? (
                <p className="p-4 text-sm text-red-700">{(grid.error as Error).message}</p>
              ) : (
                <div className="space-y-2 p-3">
                  {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              )
            ) : data.subjects.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">This course has no subjects set up.</p>
            ) : (
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-20 bg-muted">
                  <tr>
                    <th scope="col" className="sticky left-0 z-30 min-w-56 border-b bg-muted px-3 py-2 text-left font-medium">
                      Student
                    </th>
                    {data.subjects.map((s, i) => (
                      <th
                        key={s.id}
                        scope="col"
                        className="min-w-24 border-b px-2 py-2 text-left align-bottom font-medium"
                        title={s.name}
                      >
                        <span className="block text-xs font-normal text-muted-foreground">{i + 1}</span>
                        <span className="line-clamp-2 max-w-32 text-xs leading-tight">{s.name}</span>
                      </th>
                    ))}
                    <th scope="col" className="min-w-36 border-b px-3 py-2 text-left font-medium">
                      Result
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => {
                    const disabled = !canEdit || row.locked || row.status === "withdrawn";
                    return (
                      <tr key={row.enrollmentId} className="hover:bg-muted/30">
                        <th
                          scope="row"
                          className="sticky left-0 z-10 border-b bg-background px-3 py-1.5 text-left font-normal"
                        >
                          <span className="flex items-center gap-1.5 font-medium">
                            {row.locked ? <Lock className="h-3 w-3 text-muted-foreground" aria-label="Issued, locked" /> : null}
                            {row.fullName}
                          </span>
                          <span className="block font-mono text-xs text-muted-foreground">{row.certificateNo ?? ""}</span>
                        </th>
                        {data.subjects.map((s) => {
                          const value = draft[row.enrollmentId]?.[s.id] ?? null;
                          const failing = Boolean(value && !pass.has(value.toUpperCase()));
                          const dirty = changed.has(cellKey(row.enrollmentId, s.id));
                          return (
                            <td key={s.id} className="border-b px-2 py-1.5">
                              <Select
                                value={value ?? CLEAR}
                                disabled={disabled}
                                onValueChange={(v) =>
                                  setDraft((d) => ({
                                    ...d,
                                    [row.enrollmentId]: { ...d[row.enrollmentId], [s.id]: v === CLEAR ? null : v },
                                  }))
                                }
                              >
                                <SelectTrigger
                                  aria-label={`${s.name} grade for ${row.fullName}`}
                                  className={cn(
                                    "h-8 w-20 tabular-nums",
                                    failing && "border-red-400 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300",
                                    dirty && !failing && "border-sky-400 bg-sky-50 dark:bg-sky-950",
                                  )}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={CLEAR}>—</SelectItem>
                                  {data.grades.map((g) => (
                                    <SelectItem key={g} value={g}>
                                      {g}
                                      {pass.has(g.toUpperCase()) ? "" : " (fail)"}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </td>
                          );
                        })}
                        <td className="border-b px-3 py-1.5">
                          <ResultBadge result={resultFor(row.enrollmentId, row.status)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {changes.length === 0
                ? "No unsaved changes."
                : `${changes.length} unsaved change${changes.length === 1 ? "" : "s"}, highlighted in blue.`}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => requestClose(false)}>
                {changes.length ? "Cancel" : "Close"}
              </Button>
              {canEdit ? (
                <Button disabled={changes.length === 0 || save.isPending} onClick={() => save.mutate()}>
                  {save.isPending ? "Saving…" : "Save grades"}
                </Button>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved grades?</AlertDialogTitle>
            <AlertDialogDescription>
              {changes.length} change{changes.length === 1 ? " has" : "s have"} not been saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmClose(false);
                onOpenChange(false);
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
