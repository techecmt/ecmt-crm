"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Upload } from "lucide-react";
import { toast } from "sonner";

import { Notice } from "@/components/certificates/certificates-page-client";
import { api, can, type CertScope, type Course } from "@/components/certificates/client";
import { statusLabel, TemplateDetailSheet } from "@/components/certificates/template-detail";
import { Badge } from "@/components/ui/badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { STANDARD_PLACEHOLDERS } from "@/lib/certificates/template-data";

interface TemplateSummary {
  id: string;
  name: string;
  kind: "certificate" | "marksheet";
  course_id: string | null;
  course_code: string | null;
  original_file_name: string;
  revision: number;
  status: "draft" | "ready" | "retired";
  is_active: boolean;
  field_count: number;
  updated_at: string;
}

interface Inspection {
  placeholders: string[];
  unmapped: string[];
}

const ALL_COURSES = "__all__";
const DAY = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric" });

export function TemplatesPanel({ collegeId, scope }: { collegeId: string; scope: CertScope }) {
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [showRetired, setShowRetired] = React.useState(false);
  const templates = useQuery({
    queryKey: ["certificates", "templates", collegeId],
    queryFn: () => api<{ templates: TemplateSummary[] }>(`/api/certificates/templates?collegeId=${collegeId}`),
  });

  const all = templates.data?.templates ?? [];
  const hidden = all.filter((t) => !t.is_active && t.status === "retired").length;
  const rows = showRetired ? all : all.filter((t) => t.is_active || t.status !== "retired");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Word templates with fields in double braces, e.g. <code className="text-xs">{"{{studentName}}"}</code>. One
          template per course and type is in use; a template for &ldquo;All courses&rdquo; covers courses without their
          own. Open a template to preview it, check its fonts and choose what each field prints.
        </p>
        <div className="flex items-center gap-3">
          {hidden > 0 ? (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Switch checked={showRetired} onCheckedChange={setShowRetired} />
              Show {hidden} not in use
            </label>
          ) : null}
          {can(scope, "templates.manage") ? (
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="mr-2 h-4 w-4" />
              Upload template
            </Button>
          ) : null}
        </div>
      </div>

      {templates.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : templates.error ? (
        <Notice>{(templates.error as Error).message}</Notice>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates yet for this college.</p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Course</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((t) => {
                const status = statusLabel(t);
                return (
                  <TableRow
                    key={t.id}
                    className={`cursor-pointer ${t.is_active || t.status === "draft" ? "" : "opacity-70"}`}
                    onClick={() => setOpenId(t.id)}
                  >
                    <TableCell>
                      <button type="button" className="text-left font-medium hover:underline" onClick={() => setOpenId(t.id)}>
                        {t.name}
                      </button>
                      <p className="text-xs text-muted-foreground">
                        {t.original_file_name} · rev {t.revision}
                      </p>
                    </TableCell>
                    <TableCell>{t.kind === "marksheet" ? "Mark sheet" : "Certificate"}</TableCell>
                    <TableCell className="font-mono text-sm">{t.course_code ?? "All courses"}</TableCell>
                    <TableCell>
                      <Badge variant={status.variant}>{status.text}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{DAY.format(new Date(t.updated_at))}</TableCell>
                    <TableCell>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <UploadDialog
        collegeId={collegeId}
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onUploaded={(id) => setOpenId(id)}
      />
      <TemplateDetailSheet templateId={openId} collegeId={collegeId} onOpenChange={(open) => !open && setOpenId(null)} />
    </div>
  );
}

function UploadDialog({
  collegeId,
  open,
  onOpenChange,
  onUploaded,
}: {
  collegeId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded: (templateId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = React.useState<"certificate" | "marksheet">("certificate");
  const [courseId, setCourseId] = React.useState(ALL_COURSES);
  const [name, setName] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [makeActive, setMakeActive] = React.useState(true);
  const courses = useQuery({
    queryKey: ["certificates", "courses", collegeId],
    queryFn: () => api<{ courses: Course[] }>(`/api/certificates/courses?collegeId=${collegeId}`),
    enabled: open,
  });

  React.useEffect(() => {
    if (open) {
      setName("");
      setFile(null);
      setMakeActive(true);
    }
  }, [open]);

  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.set("collegeId", collegeId);
      form.set("kind", kind);
      form.set("courseId", courseId === ALL_COURSES ? "" : courseId);
      form.set("name", name);
      form.set("makeActive", String(makeActive));
      if (file) form.set("file", file);
      return api<{ template: { id: string }; inspection: Inspection }>("/api/certificates/templates", {
        method: "POST",
        body: form,
      });
    },
    onSuccess: async ({ template, inspection }) => {
      if (inspection.unmapped.length > 0) {
        toast.warning(`Uploaded. Choose what these fields fill with: ${inspection.unmapped.join(", ")}`, {
          duration: 10_000,
        });
      } else {
        toast.success(makeActive ? "Template uploaded and in use" : "Template uploaded");
      }
      await queryClient.invalidateQueries({ queryKey: ["certificates", "templates", collegeId] });
      onOpenChange(false);
      onUploaded(template.id);
    },
    onError: (error: Error) => toast.error(error.message, { duration: 10_000 }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload a Word template</DialogTitle>
          <DialogDescription>
            Standard fields are set up automatically: {STANDARD_PLACEHOLDERS.join(", ")}. Any other field can be set up
            after upload.
          </DialogDescription>
        </DialogHeader>
        <form
          id="upload-template"
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            upload.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="template-kind">Type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as "certificate" | "marksheet")}>
                <SelectTrigger id="template-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="certificate">Certificate</SelectItem>
                  <SelectItem value="marksheet">Mark sheet</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="template-course">Course</Label>
              <Select value={courseId} onValueChange={setCourseId}>
                <SelectTrigger id="template-course">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_COURSES}>All courses</SelectItem>
                  {(courses.data?.courses ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="template-name">Name</Label>
            <Input
              id="template-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Diploma in Caregiving — Certificate"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="template-file">Word file (.docx)</Label>
            <Input
              id="template-file"
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              required
            />
          </div>
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={makeActive} onCheckedChange={setMakeActive} className="mt-0.5" />
            <span>
              Use it straight away
              <span className="block text-xs text-muted-foreground">
                Replaces the template now in use for this course and type. Turn off to check it first.
              </span>
            </span>
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="upload-template" disabled={!file || upload.isPending}>
            {upload.isPending ? "Uploading…" : "Upload"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
