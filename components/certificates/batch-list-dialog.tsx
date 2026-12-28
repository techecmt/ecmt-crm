"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, RefreshCw } from "lucide-react";

import { PdfFrame, useObjectUrl } from "@/components/certificates/certificate-dialogs";
import type { Batch, Course, RosterRow } from "@/components/certificates/client";
import { Button } from "@/components/ui/button";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  LIST_TITLES,
  onBatchList,
  type BatchListKind,
  type BatchListStudents,
  type Signatory,
} from "@/lib/certificates/batch-list";
import { singaporeDate } from "@/lib/certificates/template-data";

const EDUSPHERE_ID = "397f834c-bcc0-4b66-87f6-80755fe78d1a";

interface Signatories {
  preparedBy: Signatory;
  approvedBy: Signatory;
}

interface ListInput extends Signatories {
  date: string;
  students: BatchListStudents;
}

const storageKey = (collegeId: string) => `certificates:list-signatories:${collegeId}`;

/** The names last used for this college on this browser, else those on the college's own sheet. */
function savedSignatories(collegeId: string): Signatories {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(collegeId)) ?? "null") as Signatories | null;
    if (typeof saved?.preparedBy?.name === "string" && typeof saved?.approvedBy?.name === "string") return saved;
  } catch {
    // Unreadable or blocked storage: use the defaults.
  }
  const edusphere = collegeId === EDUSPHERE_ID;
  return {
    preparedBy: { name: edusphere ? "Aiza" : "", title: "Programme Manager" },
    approvedBy: { name: edusphere ? "Mohamed Tahir" : "", title: "Member, Academic Board" },
  };
}

export function BatchListDialog({
  kind,
  batch,
  course,
  rows,
  onClose,
}: {
  kind: BatchListKind;
  batch: Batch;
  course: Pick<Course, "code" | "college_id">;
  rows: RosterRow[];
  onClose: () => void;
}) {
  const passed = rows.filter((r) => onBatchList(r, "passed")).length;
  const all = rows.filter((r) => onBatchList(r, "all")).length;
  const [draft, setDraft] = React.useState<ListInput>(() => ({
    ...savedSignatories(course.college_id),
    date: singaporeDate(new Date().toISOString()),
    students: passed > 0 ? "passed" : "all",
  }));
  const [shown, setShown] = React.useState(draft);
  const stale = JSON.stringify(draft) !== JSON.stringify(shown);

  const list = useQuery({
    queryKey: ["certificates", "list", batch.id, kind, shown],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/certificates/lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intakeId: batch.id, kind, ...shown }),
        signal,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Could not make the list (${response.status})`);
      }
      return response.blob();
    },
    // Students and grades can change between openings.
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const url = useObjectUrl(list.data);
  const ready = Boolean(url) && !stale && !list.isFetching && !list.error;

  const update = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const { preparedBy, approvedBy } = draft;
      localStorage.setItem(storageKey(course.college_id), JSON.stringify({ preparedBy, approvedBy }));
    } catch {
      // Storage is blocked: the names just will not be remembered.
    }
    setShown(draft);
  };

  const person = (key: "preparedBy" | "approvedBy", legend: string) => (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      {(["name", "title"] as const).map((field) => (
        <Input
          key={field}
          value={draft[key][field]}
          maxLength={80}
          placeholder={field === "name" ? "Name" : "Job title"}
          aria-label={`${legend}: ${field === "name" ? "name" : "job title"}`}
          onChange={(e) => setDraft({ ...draft, [key]: { ...draft[key], [field]: e.target.value } })}
        />
      ))}
    </fieldset>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-6xl md:h-[calc(100dvh-2rem)] md:grid-cols-[18rem_minmax(0,1fr)] md:gap-6 md:overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-col gap-4 md:overflow-y-auto md:p-1">
          <DialogHeader className="pr-8 text-left md:pr-0">
            <DialogTitle>{LIST_TITLES[kind]}</DialogTitle>
            <DialogDescription>
              {kind === "graduates"
                ? "Students, dates and grades, for approval."
                : "Students sign this when they collect their certificate."}
            </DialogDescription>
          </DialogHeader>
          <form id="batch-list" className="grid gap-4" onSubmit={update}>
            <div className="grid gap-1.5">
              <Label htmlFor="list-students">Students</Label>
              <Select
                value={draft.students}
                onValueChange={(v) => setDraft({ ...draft, students: v as BatchListStudents })}
              >
                <SelectTrigger id="list-students">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="passed" disabled={passed === 0}>
                    Passed only ({passed})
                  </SelectItem>
                  <SelectItem value="all">Whole batch ({all})</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Withdrawn students and revoked certificates are always left out.
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="list-date">List date</Label>
              <Input
                id="list-date"
                type="date"
                required
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              />
            </div>
            {person("preparedBy", "Prepared by")}
            {person("approvedBy", "Approved by")}
          </form>
          <DialogFooter className="gap-2 sm:gap-0 md:mt-auto">
            {stale ? (
              <Button type="submit" form="batch-list">
                <RefreshCw className="h-4 w-4" aria-hidden />
                Update preview
              </Button>
            ) : ready ? (
              <Button asChild>
                <a href={url!} download={`${course.code}-Intake ${batch.code}-${LIST_TITLES[kind]}.pdf`}>
                  <FileText className="h-4 w-4" aria-hidden />
                  Download PDF
                </a>
              </Button>
            ) : (
              <Button disabled>
                <FileText className="h-4 w-4" aria-hidden />
                Download PDF
              </Button>
            )}
          </DialogFooter>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col gap-2 md:pt-8">
          <PdfFrame
            className="h-[60dvh] md:h-auto md:flex-1"
            url={url}
            loading={list.isFetching}
            error={(list.error as Error | null)?.message ?? null}
            title={`${LIST_TITLES[kind]} for ${course.code}-${batch.code}`}
            onRetry={() => void list.refetch()}
          />
          <p className="text-xs text-muted-foreground">
            {stale
              ? "Your changes are not in this preview yet."
              : "The certificate date stays blank until a student's certificate is issued."}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
