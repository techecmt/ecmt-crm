"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, FileType2, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { api, formatDay, type IssuedFile, type IssuedVersion, type RosterRow } from "@/components/certificates/client";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { singaporeDate } from "@/lib/certificates/template-data";
import { cn } from "@/lib/utils";

type Kind = "certificate" | "marksheet";

export const KIND_LABELS: Record<string, string> = { certificate: "Certificate", marksheet: "Mark sheet" };

/** Shared by the preview window and the download menu. Links are signed for 5 minutes. */
export function useIssuedVersions(issueId: string, enabled = true) {
  return useQuery({
    queryKey: ["certificates", "files", issueId],
    queryFn: () => api<{ current: number; versions: IssuedVersion[] }>(`/api/certificates/files?issueId=${issueId}`),
    enabled,
    staleTime: 60_000,
    refetchInterval: enabled ? 240_000 : false,
  });
}

export function useObjectUrl(blob: Blob | undefined): string | null {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!blob) return setUrl(null);
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

/** A whole PDF page fitted to the space available. */
export function PdfFrame({
  url,
  loading,
  error,
  title,
  onRetry,
  className,
}: {
  url: string | null;
  loading: boolean;
  error: string | null;
  title: string;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <div className={cn("relative min-h-0 overflow-hidden rounded-md border bg-muted/40", className)} aria-busy={loading}>
      {url && !error ? (
        <iframe key={url} title={title} src={`${url}#toolbar=0&navpanes=0&view=Fit`} className="h-full w-full" />
      ) : null}
      {error ? (
        <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
          <p className="text-red-700 dark:text-red-400">{error}</p>
          <Button size="sm" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : loading || !url ? (
        <div
          role="status"
          className="absolute inset-0 flex items-center justify-center gap-2 bg-background/80 text-sm text-muted-foreground"
        >
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
          Preparing the preview…
        </div>
      ) : null}
    </div>
  );
}

function KindTabs({ kinds, value, onChange }: { kinds: string[]; value: string; onChange: (kind: Kind) => void }) {
  if (kinds.length < 2) return null;
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as Kind)}>
      <TabsList>
        {kinds.map((kind) => (
          <TabsTrigger key={kind} value={kind}>
            {KIND_LABELS[kind] ?? kind}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

// ---------------------------------------------------------------- issued certificate

/**
 * An issued certificate as stored. The Word file is not drawn in the browser:
 * browsers leave out Word text boxes, which these designs are made of. The PDF
 * is made from that same Word file, so it shows exactly what is in it.
 */
export function CertificatePreviewDialog({
  row,
  onOpenChange,
  onRegenerate,
}: {
  row: RosterRow & { issue_id: string };
  onOpenChange: (open: boolean) => void;
  onRegenerate?: () => void;
}) {
  const issued = useIssuedVersions(row.issue_id);
  const [chosen, setChosen] = React.useState<number | null>(null);
  const [kind, setKind] = React.useState<Kind>("certificate");
  const versions = issued.data?.versions ?? [];
  const version = versions.find((v) => v.version === (chosen ?? issued.data?.current));
  const kinds = [...new Set((version?.files ?? []).map((f) => f.kind))];
  const file = (format: string): IssuedFile | undefined =>
    version?.files.find((f) => f.kind === kind && f.format === format);
  const pdf = file("pdf");
  const docx = file("docx");

  const bytes = useQuery({
    queryKey: ["certificates", "file", pdf?.id],
    queryFn: async () => {
      const response = await fetch(pdf!.url);
      if (!response.ok) throw new Error("Could not load the PDF");
      return new Blob([await response.arrayBuffer()], { type: "application/pdf" });
    },
    enabled: Boolean(pdf),
    // A stored file never changes.
    staleTime: Infinity,
  });
  const url = useObjectUrl(bytes.data);
  const missing = version && !pdf ? "This version has no PDF" : null;
  const error = (issued.error as Error | null)?.message ?? (bytes.error as Error | null)?.message ?? missing;
  const old = Boolean(version && version.version !== issued.data?.current);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[calc(100dvh-2rem)] max-w-4xl flex-col gap-3 overflow-hidden sm:max-w-4xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="break-words leading-snug">{version?.name || row.full_name}</DialogTitle>
          <DialogDescription className="flex flex-wrap gap-x-3 gap-y-0.5">
            <span className="break-all font-mono">{row.issued_certificate_no ?? row.locked_certificate_no}</span>
            {version ? <span>Issue date {formatDay(version.issueDate)}</span> : null}
            {row.issue_status === "revoked" ? <span className="font-medium text-red-700 dark:text-red-400">Revoked</span> : null}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <KindTabs kinds={kinds} value={kind} onChange={setKind} />
          {versions.length > 1 && version ? (
            <Select value={String(version.version)} onValueChange={(v) => setChosen(Number(v))}>
              <SelectTrigger className="w-auto gap-2" aria-label="Version">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {versions.map((v) => (
                  <SelectItem key={v.version} value={String(v.version)}>
                    Version {v.version}
                    {v.version === issued.data?.current ? " (current)" : ""} · made {formatDay(singaporeDate(v.createdAt))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {url ? (
              <Button size="sm" variant="ghost" asChild>
                <a href={url} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-4 w-4" aria-hidden />
                  Open in new tab
                </a>
              </Button>
            ) : null}
            {docx ? (
              <Button size="sm" variant="outline" asChild>
                <a href={docx.url}>
                  <FileType2 className="h-4 w-4" aria-hidden />
                  Download Word
                </a>
              </Button>
            ) : null}
            {pdf ? (
              <Button size="sm" asChild>
                <a href={pdf.url}>
                  <FileText className="h-4 w-4" aria-hidden />
                  Download PDF
                </a>
              </Button>
            ) : null}
          </div>
        </div>

        {old ? (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            This is an old version. Version {issued.data?.current} replaced it.
          </p>
        ) : null}

        <PdfFrame
          className="flex-1"
          url={url}
          loading={issued.isLoading || bytes.isLoading}
          error={error}
          title={`${KIND_LABELS[kind]} for ${row.full_name}`}
          onRetry={() => {
            void issued.refetch();
            if (pdf) void bytes.refetch();
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground">
            {version?.note ? <>Reason for this version: {version.note}. </> : null}
            The PDF is made from the Word file, so both have the same content.
          </p>
          {onRegenerate ? (
            <Button variant="outline" size="sm" onClick={onRegenerate}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              Regenerate…
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- generate / regenerate

interface DraftInput {
  issueDate: string;
  name: string;
}

/** Form on one side, the exact PDF it would produce on the other. */
function DraftDialog({
  title,
  description,
  student,
  graded,
  endDate,
  initial,
  canEditName,
  pending,
  submitLabel,
  pendingLabel,
  previewNote,
  children,
  onCancel,
  onSubmit,
}: {
  title: string;
  description: string;
  student: RosterRow;
  graded: boolean;
  endDate: string | null;
  initial: DraftInput;
  canEditName: boolean;
  pending: boolean;
  submitLabel: string;
  pendingLabel: string;
  previewNote?: string;
  children?: React.ReactNode;
  onCancel: () => void;
  onSubmit: (input: DraftInput) => void;
}) {
  const [draft, setDraft] = React.useState(initial);
  const [shown, setShown] = React.useState(initial);
  const [kind, setKind] = React.useState<Kind>("certificate");
  const name = draft.name.replace(/\s+/g, " ").trim();
  const stale = name !== shown.name || draft.issueDate !== shown.issueDate;
  const beforeEnd = Boolean(draft.issueDate && endDate && draft.issueDate < endDate.slice(0, 10));

  const preview = useQuery({
    queryKey: ["certificates", "draft", student.enrollment_id, kind, shown.issueDate, shown.name],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/certificates/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enrollmentId: student.enrollment_id, kind, ...shown }),
        signal,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Could not build the preview (${response.status})`);
      }
      return response.blob();
    },
    // Templates and grades can change between openings.
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const url = useObjectUrl(preview.data);

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onCancel()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-5xl md:h-[calc(100dvh-2rem)] md:grid-cols-[20rem_minmax(0,1fr)] md:gap-6 md:overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-col gap-4 md:overflow-y-auto md:p-1">
          <DialogHeader className="pr-8 text-left md:pr-0">
            <DialogTitle className="leading-snug">{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <form
            id="certificate-draft"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!pending) onSubmit({ name, issueDate: draft.issueDate });
            }}
          >
            {canEditName ? (
              <div className="grid gap-1.5">
                <Label htmlFor="printed-name">Name on certificate</Label>
                <Input
                  id="printed-name"
                  required
                  maxLength={120}
                  value={draft.name}
                  disabled={pending}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="issue-date">Issue date</Label>
              <Input
                id="issue-date"
                type="date"
                required
                value={draft.issueDate}
                disabled={pending}
                aria-describedby={beforeEnd ? "issue-date-warning" : undefined}
                onChange={(e) => setDraft({ ...draft, issueDate: e.target.value })}
              />
              {beforeEnd ? (
                <p id="issue-date-warning" className="text-sm text-amber-700 dark:text-amber-400">
                  This is before the course ends ({formatDay(endDate)}).
                </p>
              ) : null}
            </div>
            {children}
          </form>
          <DialogFooter className="gap-2 sm:gap-0 md:mt-auto">
            <Button variant="outline" onClick={onCancel} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" form="certificate-draft" disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {pending ? pendingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col gap-2 md:pt-6">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            {graded ? (
              <KindTabs kinds={["certificate", "marksheet"]} value={kind} onChange={setKind} />
            ) : (
              <p className="text-sm font-medium">Preview</p>
            )}
            {stale ? (
              <Button
                size="sm"
                variant="outline"
                disabled={pending || !draft.issueDate || !name}
                onClick={() => setShown({ name, issueDate: draft.issueDate })}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                Update preview
              </Button>
            ) : null}
          </div>
          <PdfFrame
            className="h-[60dvh] md:h-auto md:flex-1"
            url={url}
            loading={preview.isFetching}
            error={(preview.error as Error | null)?.message ?? null}
            title={`Draft ${KIND_LABELS[kind].toLowerCase()} for ${student.full_name}`}
            onRetry={() => void preview.refetch()}
          />
          <p className="text-xs text-muted-foreground">
            {stale ? "Your changes are not in this preview yet." : previewNote ?? "Draft only. Nothing is saved yet."}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const printedName = (row: RosterRow) => (row.name_on_certificate || row.full_name).replace(/\s+/g, " ").trim();

export function GenerateDialog({
  students,
  graded,
  endDate,
  pending,
  onCancel,
  onGenerate,
}: {
  students: RosterRow[];
  graded: boolean;
  endDate: string | null;
  pending: boolean;
  onCancel: () => void;
  onGenerate: (issueDate: string) => void;
}) {
  const count = students.length;
  return (
    <DraftDialog
      title={`Generate ${count} certificate${count === 1 ? "" : "s"}`}
      description={`The issue date is printed on the certificate${graded ? " and mark sheet" : ""}.`}
      student={students[0]}
      graded={graded}
      endDate={endDate}
      initial={{ name: printedName(students[0]), issueDate: singaporeDate(new Date().toISOString()) }}
      canEditName={false}
      pending={pending}
      submitLabel="Generate"
      pendingLabel="Generating…"
      previewNote={count > 1 ? `Draft for ${students[0].full_name}, the first of ${count}. Nothing is saved yet.` : undefined}
      onCancel={onCancel}
      onSubmit={({ issueDate }) => onGenerate(issueDate)}
    />
  );
}

export function RegenerateDialog({
  row,
  graded,
  endDate,
  canEditName,
  onCancel,
  onDone,
}: {
  row: RosterRow & { issue_id: string };
  graded: boolean;
  endDate: string | null;
  canEditName: boolean;
  onCancel: () => void;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [note, setNote] = React.useState("");
  const regenerate = useMutation({
    mutationFn: (input: DraftInput) =>
      api<{ version: number }>("/api/certificates/issue", {
        method: "PATCH",
        body: JSON.stringify({
          issueId: row.issue_id,
          issueDate: input.issueDate,
          name: canEditName ? input.name : undefined,
          note,
        }),
      }),
    onSuccess: async ({ version }) => {
      toast.success(`Version ${version} is ready`);
      await queryClient.invalidateQueries({ queryKey: ["certificates", "files", row.issue_id] });
      onDone();
    },
    onError: (error: Error) => toast.error(error.message, { duration: 10_000 }),
  });

  return (
    <DraftDialog
      title="Regenerate certificate"
      description={`${row.issued_certificate_no ?? row.locked_certificate_no} keeps its number. The new version uses the current template and student details, and the old one stays in the history.`}
      student={row}
      graded={graded}
      endDate={endDate}
      initial={{ name: printedName(row), issueDate: singaporeDate(row.issued_at ?? new Date().toISOString()) }}
      canEditName={canEditName}
      pending={regenerate.isPending}
      submitLabel="Regenerate"
      pendingLabel="Regenerating…"
      onCancel={onCancel}
      onSubmit={(input) => regenerate.mutate(input)}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="regenerate-note">
          Reason <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id="regenerate-note"
          value={note}
          maxLength={500}
          disabled={regenerate.isPending}
          placeholder="Name spelling corrected"
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        If you already sent the old certificate to the student, send them the new one.
      </p>
    </DraftDialog>
  );
}
