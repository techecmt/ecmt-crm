"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleSlash, Download, Eye, FileUp, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { api, type Course } from "@/components/certificates/client";
import { TemplatePreviewDialog } from "@/components/certificates/template-preview";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  canonicalSourceKey,
  DATE_FORMAT_PRESETS,
  SOURCE_OPTIONS,
  resolveFieldValue,
  sourceOption,
  validateField,
  type IssueSnapshot,
  type TemplateField,
} from "@/lib/certificates/template-data";

interface TemplateDetail {
  template: {
    id: string;
    college_id: string;
    name: string;
    kind: "certificate" | "marksheet";
    course_id: string | null;
    course_code: string | null;
    course_title: string | null;
    original_file_name: string;
    revision: number;
    status: "draft" | "ready" | "retired";
    is_active: boolean;
    created_at: string;
    updated_at: string;
  };
  inspection: { placeholders: string[]; unmapped: string[]; fonts: string[]; embeddedFonts: boolean };
  fields: { name: string; origin: "saved" | "standard" | "none"; mapping: TemplateField | null }[];
  unusedMappings: string[];
  sample: IssueSnapshot;
  usedInIssues: number;
  rendererConfigured: boolean;
  canManage: boolean;
}

const ALL_COURSES = "__all__";
const NO_SOURCE = "__none__";
const NO_FORMAT = "__default__";
const WHEN = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function statusLabel(t: { is_active: boolean; status: string }) {
  if (t.is_active) return { text: "In use", variant: "default" as const };
  if (t.status === "draft") return { text: "Needs field setup", variant: "destructive" as const };
  return { text: "Not in use", variant: "outline" as const };
}

export function TemplateDetailSheet({
  templateId,
  collegeId,
  onOpenChange,
}: {
  templateId: string | null;
  collegeId: string;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const key = ["certificates", "template", templateId];
  const detail = useQuery({
    queryKey: key,
    queryFn: () => api<{ detail: TemplateDetail }>(`/api/certificates/templates/${templateId}`),
    enabled: Boolean(templateId),
  });
  const courses = useQuery({
    queryKey: ["certificates", "courses", collegeId],
    queryFn: () => api<{ courses: Course[] }>(`/api/certificates/courses?collegeId=${collegeId}`),
    enabled: Boolean(templateId),
  });

  const apply = (data: { detail: TemplateDetail }, message: string) => {
    queryClient.setQueryData(key, data);
    void queryClient.invalidateQueries({ queryKey: ["certificates", "templates", collegeId] });
    toast.success(message);
  };
  const patch = useMutation({
    mutationFn: (input: { body: object; message: string }) =>
      api<{ detail: TemplateDetail }>(`/api/certificates/templates/${templateId}`, {
        method: "PATCH",
        body: JSON.stringify(input.body),
      }).then((data) => ({ data, message: input.message })),
    onSuccess: ({ data, message }) => apply(data, message),
    onError: (error: Error) => toast.error(error.message, { duration: 10_000 }),
  });
  const replace = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.set("file", file);
      return api<{ detail: TemplateDetail }>(`/api/certificates/templates/${templateId}`, { method: "PUT", body: form });
    },
    onSuccess: (data) => apply(data, `Word file replaced (revision ${data.detail.template.revision})`),
    onError: (error: Error) => toast.error(error.message, { duration: 12_000 }),
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/certificates/templates/${templateId}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Template deleted");
      void queryClient.invalidateQueries({ queryKey: ["certificates", "templates", collegeId] });
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message, { duration: 10_000 }),
  });

  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const d = detail.data?.detail;
  const busy = patch.isPending || replace.isPending || remove.isPending;

  return (
    <Sheet open={Boolean(templateId)} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-3xl">
        {detail.isLoading || !d ? (
          <div className="space-y-3 pt-6">
            {/* Radix needs a title even while loading, for screen readers. */}
            <SheetHeader className="sr-only">
              <SheetTitle>{detail.error ? "Template could not be opened" : "Loading template"}</SheetTitle>
              <SheetDescription>Template details, fonts and fields</SheetDescription>
            </SheetHeader>
            {detail.error ? (
              <p className="text-sm text-red-700">{(detail.error as Error).message}</p>
            ) : (
              <>
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-64 w-full" />
              </>
            )}
          </div>
        ) : (
          <>
            <SheetHeader className="space-y-2 pr-8 text-left">
              <SheetTitle>{d.template.name}</SheetTitle>
              <SheetDescription asChild>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant={statusLabel(d.template).variant}>{statusLabel(d.template).text}</Badge>
                  <Badge variant="secondary">{d.template.kind === "marksheet" ? "Mark sheet" : "Certificate"}</Badge>
                  <Badge variant="secondary">{d.template.course_code ?? "All courses"}</Badge>
                  <span className="text-muted-foreground">
                    {d.template.original_file_name} · revision {d.template.revision} · updated{" "}
                    {WHEN.format(new Date(d.template.updated_at))}
                  </span>
                </div>
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-wrap gap-2 py-4">
              <Button size="sm" onClick={() => setPreviewOpen(true)}>
                <Eye className="mr-2 h-4 w-4" />
                Preview
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href={`/api/certificates/templates/${d.template.id}/file`}>
                  <Download className="mr-2 h-4 w-4" />
                  Download Word file
                </a>
              </Button>
              {d.canManage ? (
                <>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>
                    <FileUp className="mr-2 h-4 w-4" />
                    {replace.isPending ? "Uploading…" : "Replace Word file"}
                  </Button>
                  <input
                    ref={fileInput}
                    type="file"
                    className="hidden"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) replace.mutate(file);
                    }}
                  />
                  {d.template.is_active ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => patch.mutate({ body: { inUse: false }, message: "Template is no longer in use" })}
                    >
                      <CircleSlash className="mr-2 h-4 w-4" />
                      Stop using
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy || d.inspection.unmapped.length > 0}
                      onClick={() => patch.mutate({ body: { inUse: true }, message: "Template is now in use" })}
                    >
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Use this template
                    </Button>
                  )}
                  {!d.template.is_active && d.usedInIssues === 0 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-700 hover:text-red-800"
                      disabled={busy}
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>

            <div className="space-y-1 pb-4 text-sm text-muted-foreground">
              {d.template.is_active ? (
                <p>
                  Used for new {d.template.kind === "marksheet" ? "mark sheets" : "certificates"} of{" "}
                  {d.template.course_code ? `${d.template.course_code} · ${d.template.course_title}` : "every course without its own template"}.
                </p>
              ) : null}
              <p>
                {d.usedInIssues > 0
                  ? `Used for ${d.usedInIssues} issued certificate${d.usedInIssues === 1 ? "" : "s"}; those PDFs are already stored and do not change.`
                  : "Not used for any issued certificate yet."}
              </p>
              {!d.rendererConfigured ? (
                <p>The PDF renderer is not set up yet, so the preview shows the Word file drawn in the browser.</p>
              ) : null}
            </div>

            {d.inspection.unmapped.length > 0 ? (
              <p className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                Choose what these fields fill with before the template can be used: {d.inspection.unmapped.join(", ")}
              </p>
            ) : null}

            <Separator />
            <DetailsForm
              key={`${d.template.id}-${d.template.updated_at}`}
              detail={d}
              courses={courses.data?.courses ?? []}
              disabled={!d.canManage || busy}
              onSave={(body) => patch.mutate({ body, message: "Template details saved" })}
            />

            <Separator />
            <section className="space-y-2 py-4">
              <h3 className="text-sm font-semibold">Fonts</h3>
              {d.inspection.fonts.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {d.inspection.fonts.map((font) => (
                    <Badge key={font} variant="secondary" className="font-normal">
                      {font}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No fonts named; Word defaults are used.</p>
              )}
              <p className="text-xs text-muted-foreground">
                Each font must be installed in the PDF renderer (services/pdf-renderer/fonts), or LibreOffice substitutes
                another and the layout can shift.{d.inspection.embeddedFonts ? " This file also embeds its fonts." : ""}
              </p>
            </section>

            <Separator />
            <FieldsEditor
              key={`${d.template.id}-${d.template.revision}-${d.template.updated_at}`}
              detail={d}
              disabled={!d.canManage || busy}
              saving={patch.isPending}
              onSave={(fields) => patch.mutate({ body: { fields }, message: "Field mappings saved" })}
            />
          </>
        )}

        {d ? (
          <TemplatePreviewDialog
            key={`${d.template.id}-${d.template.revision}-${d.template.updated_at}`}
            templateId={d.template.id}
            name={d.template.name}
            rendererConfigured={d.rendererConfigured}
            open={previewOpen}
            onOpenChange={setPreviewOpen}
          />
        ) : null}

        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this template?</AlertDialogTitle>
              <AlertDialogDescription>
                {d?.template.name} and its Word file are removed permanently. It has never been used for a certificate.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={() => remove.mutate()}>
                Delete template
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}

function DetailsForm({
  detail,
  courses,
  disabled,
  onSave,
}: {
  detail: TemplateDetail;
  courses: Course[];
  disabled: boolean;
  onSave: (body: { name: string; courseId: string | null }) => void;
}) {
  const [name, setName] = React.useState(detail.template.name);
  const [courseId, setCourseId] = React.useState(detail.template.course_id ?? ALL_COURSES);
  const dirty = name.trim() !== detail.template.name || courseId !== (detail.template.course_id ?? ALL_COURSES);

  return (
    <section className="grid gap-3 py-4">
      <h3 className="text-sm font-semibold">Details</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="template-detail-name">Name</Label>
          <Input id="template-detail-name" value={name} disabled={disabled} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="template-detail-course">Course</Label>
          <Select value={courseId} onValueChange={setCourseId} disabled={disabled}>
            <SelectTrigger id="template-detail-course">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_COURSES}>All courses (fallback)</SelectItem>
              {courses.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {!disabled && dirty ? (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => onSave({ name, courseId: courseId === ALL_COURSES ? null : courseId })}>
            Save details
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** "upper fit:40" -> "UPPER CASE, shrink past 40 letters" */
function textFormatLabel(format: string): string {
  const fit = /fit:(\d+)/i.exec(format)?.[1];
  const letterCase = /^upper/i.test(format) ? "UPPER CASE, " : /^lower/i.test(format) ? "lower case, " : "";
  const label = fit ? `${letterCase}shrink past ${fit} letters` : format;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function emptyField(name: string): TemplateField {
  return { placeholder: `{{${name}}}`, field_type: "text", source_key: null, format: null, static_value: null, subject_index: null };
}

function FieldsEditor({
  detail,
  disabled,
  saving,
  onSave,
}: {
  detail: TemplateDetail;
  disabled: boolean;
  saving: boolean;
  onSave: (fields: TemplateField[]) => void;
}) {
  const initial = React.useMemo(
    () =>
      Object.fromEntries(
        detail.fields.map((f) => [
          f.name,
          f.mapping ? { ...f.mapping, source_key: canonicalSourceKey(f.mapping.source_key) } : emptyField(f.name),
        ]),
      ),
    [detail.fields],
  );
  const [draft, setDraft] = React.useState<Record<string, TemplateField>>(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const subjectCount = Math.max(detail.sample.modules.length, 1);

  const update = (name: string, change: Partial<TemplateField>) =>
    setDraft((current) => ({ ...current, [name]: { ...current[name], ...change } }));

  const chooseSource = (name: string, key: string) => {
    const option = SOURCE_OPTIONS.find((o) => o.key === key);
    if (!option) return update(name, { source_key: null, field_type: "text" });
    update(name, {
      field_type: option.field_type,
      source_key: option.key === "static" ? null : option.key,
      format: option.date ? "d MMMM yyyy" : null,
      subject_index: option.indexed ? draft[name].subject_index ?? 1 : null,
      static_value: option.key === "static" ? draft[name].static_value ?? "" : null,
    });
  };

  const problems = Object.values(draft)
    .map((f) => validateField(f))
    .filter((p): p is string => Boolean(p));

  return (
    <section className="space-y-3 py-4">
      <div>
        <h3 className="text-sm font-semibold">Fields</h3>
        <p className="text-xs text-muted-foreground">
          Every {"{{field}}"} in the Word file and what it fills with. Examples use a sample student
          {detail.template.course_code ? ` on ${detail.template.course_code}` : ""}.
        </p>
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Field</TableHead>
              <TableHead>Fills with</TableHead>
              <TableHead>Format</TableHead>
              <TableHead>Example</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {detail.fields.map(({ name, origin }) => {
              const field = draft[name];
              const option = sourceOption(field);
              const problem = validateField(field);
              let example = "";
              if (!problem) {
                try {
                  example = resolveFieldValue(field, detail.sample) ?? "— (no value)";
                } catch {
                  example = "";
                }
              }
              return (
                <TableRow key={name} className="align-top">
                  <TableCell className="font-mono text-xs">
                    {`{{${name}}}`}
                    {origin === "standard" && !dirty ? (
                      <p className="mt-1 font-sans text-[11px] text-muted-foreground">standard</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="min-w-56">
                    <div className="flex gap-2">
                      <Select value={option?.key ?? NO_SOURCE} onValueChange={(v) => chooseSource(name, v)} disabled={disabled}>
                        <SelectTrigger className="h-8 text-xs" aria-label={`What ${name} fills with`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_SOURCE} disabled>
                            Choose…
                          </SelectItem>
                          {SOURCE_OPTIONS.map((o) => (
                            <SelectItem key={o.key} value={o.key}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {option?.indexed ? (
                        <Select
                          value={String(field.subject_index ?? 1)}
                          onValueChange={(v) => update(name, { subject_index: Number(v) })}
                          disabled={disabled}
                        >
                          <SelectTrigger className="h-8 w-16 text-xs" aria-label={`Subject number for ${name}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: Math.max(subjectCount, field.subject_index ?? 1, 12) }, (_, i) => (
                              <SelectItem key={i + 1} value={String(i + 1)}>
                                {i + 1}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : null}
                    </div>
                    {option?.key === "static" ? (
                      <Input
                        className="mt-2 h-8 text-xs"
                        placeholder="Text to print"
                        value={field.static_value ?? ""}
                        disabled={disabled}
                        onChange={(e) => update(name, { static_value: e.target.value })}
                      />
                    ) : null}
                  </TableCell>
                  <TableCell className="min-w-40">
                    {option?.date ? (
                      <Select
                        value={field.format || NO_FORMAT}
                        onValueChange={(v) => update(name, { format: v === NO_FORMAT ? null : v })}
                        disabled={disabled}
                      >
                        <SelectTrigger className="h-8 text-xs" aria-label={`Date format for ${name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_FORMAT}>d MMMM yyyy</SelectItem>
                          {[...new Set([...DATE_FORMAT_PRESETS, ...(field.format ? [field.format] : [])])]
                            .filter((f) => f !== "d MMMM yyyy")
                            .map((f) => (
                              <SelectItem key={f} value={f}>
                                {f}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    ) : option?.text ? (
                      <Select
                        value={field.format || NO_FORMAT}
                        onValueChange={(v) => update(name, { format: v === NO_FORMAT ? null : v })}
                        disabled={disabled}
                      >
                        <SelectTrigger className="h-8 text-xs" aria-label={`Letter case for ${name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_FORMAT}>As entered</SelectItem>
                          <SelectItem value="upper">UPPER CASE</SelectItem>
                          <SelectItem value="lower">lower case</SelectItem>
                          {field.format && !["upper", "lower"].includes(field.format) ? (
                            <SelectItem value={field.format}>{textFormatLabel(field.format)}</SelectItem>
                          ) : null}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {problem ? <span className="text-xs text-amber-700 dark:text-amber-400">Needs setup</span> : example}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {detail.unusedMappings.length ? (
        <p className="text-xs text-muted-foreground">
          Saved mappings no longer in the file (removed on save): {detail.unusedMappings.join(", ")}
        </p>
      ) : null}
      {!disabled ? (
        <div className="flex items-center justify-end gap-3">
          {problems.length ? <span className="text-xs text-amber-700 dark:text-amber-400">{problems[0]}</span> : null}
          {dirty ? (
            <Button size="sm" variant="outline" onClick={() => setDraft(initial)}>
              Undo changes
            </Button>
          ) : null}
          <Button
            size="sm"
            disabled={saving || problems.length > 0 || (!dirty && detail.inspection.unmapped.length === 0 && detail.unusedMappings.length === 0 && detail.fields.every((f) => f.origin === "saved"))}
            onClick={() => onSave(Object.values(draft))}
          >
            {saving ? "Saving…" : "Save fields"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
