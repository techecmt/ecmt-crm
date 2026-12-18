"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, type GradeSheet, type RosterRow } from "@/components/certificates/client";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";

const CLEAR = "__none__";

export function GradeSheetPanel({
  enrollment,
  canEdit,
  onOpenChange,
  onSaved,
}: {
  enrollment: RosterRow | null;
  canEdit: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const enrollmentId = enrollment?.enrollment_id ?? "";
  const key = ["certificates", "grades", enrollmentId];
  const sheet = useQuery({
    queryKey: key,
    queryFn: () => api<{ sheet: GradeSheet }>(`/api/certificates/grades?enrollmentId=${enrollmentId}`),
    enabled: Boolean(enrollmentId),
  });
  const [draft, setDraft] = React.useState<Record<string, string | null>>({});

  React.useEffect(() => {
    if (sheet.data) {
      setDraft(Object.fromEntries(sheet.data.sheet.subjects.map((s) => [s.id, s.grade])));
    }
  }, [sheet.data]);

  const save = useMutation({
    mutationFn: () =>
      api<{ sheet: GradeSheet }>("/api/certificates/grades", {
        method: "PUT",
        body: JSON.stringify({ enrollmentId, grades: draft }),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      toast.success("Grades saved");
      onSaved();
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const data = sheet.data?.sheet;
  const editable = canEdit && data && !data.locked;
  const pass = new Set((data?.passGrades ?? []).map((g) => g.toUpperCase()));

  return (
    <Sheet open={Boolean(enrollment)} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col sm:max-w-lg">
        <SheetHeader className="space-y-1 text-left">
          <SheetTitle>{enrollment?.full_name ?? "Grades"}</SheetTitle>
          <SheetDescription className="font-mono">{enrollment?.locked_certificate_no ?? ""}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-auto py-4">
          {sheet.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : sheet.error ? (
            <p className="text-sm text-red-700">{(sheet.error as Error).message}</p>
          ) : data && data.subjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">This course has no subjects set up.</p>
          ) : data ? (
            <div className="flex flex-col gap-3">
              {data.locked ? (
                <p className="text-sm text-muted-foreground">The certificate has been issued, so grades are locked.</p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Pass grades: {data.passGrades.join(", ") || "—"}. Any other grade means the student failed and gets no
                certificate.
              </p>
              {data.subjects.map((subject, index) => {
                const value = draft[subject.id] ?? null;
                const failing = value && !pass.has(value.toUpperCase());
                return (
                  <div key={subject.id} className="grid grid-cols-[1fr_7rem] items-center gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {index + 1}. {subject.name}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">{subject.code}</p>
                    </div>
                    <Select
                      disabled={!editable}
                      value={value ?? CLEAR}
                      onValueChange={(v) => setDraft((d) => ({ ...d, [subject.id]: v === CLEAR ? null : v }))}
                    >
                      <SelectTrigger
                        aria-label={`Grade for ${subject.name}`}
                        className={failing ? "border-red-400 text-red-700 dark:text-red-300" : undefined}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={CLEAR}>—</SelectItem>
                        {data.grades.map((grade) => (
                          <SelectItem key={grade} value={grade}>
                            {grade}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {editable ? (
          <SheetFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : "Save grades"}
            </Button>
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
