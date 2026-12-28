import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { hasEmbeddedFonts, listFonts, listPlaceholders } from "./docx";
import { convertDocxToPdf, pdfRendererConfigured } from "./pdf";
import {
  knownPlaceholder,
  placeholderName,
  sampleSnapshot,
  validateField,
  type IssueSnapshot,
  type TemplateField,
  type TemplateKind,
} from "./template-data";
import {
  DOCX_TYPE,
  TEMPLATES_BUCKET,
  downloadTemplateFile,
  fillTemplate,
  loadTemplateFields,
} from "./template-files";

/**
 * Certificate and mark sheet templates.
 *
 * Status:
 *   draft    – some placeholder has no mapping; cannot be used yet
 *   ready    – every placeholder maps to a value; is_active marks the one in use
 *   retired  – kept for reference, not used
 * Only one template is in use per college + course (or "all courses") + kind.
 */

export interface TemplateSummary {
  id: string;
  name: string;
  kind: TemplateKind;
  course_id: string | null;
  course_code: string | null;
  original_file_name: string;
  revision: number;
  status: "draft" | "ready" | "retired";
  is_active: boolean;
  field_count: number;
  updated_at: string;
}

export interface TemplateInspection {
  placeholders: string[];
  mapped: string[];
  unmapped: string[];
  fonts: string[];
  embeddedFonts: boolean;
}

export interface TemplateFieldStatus {
  name: string;
  origin: "saved" | "standard" | "none";
  mapping: TemplateField | null;
}

export interface TemplateDetail {
  template: TemplateSummary & {
    college_id: string;
    course_title: string | null;
    created_at: string;
  };
  inspection: TemplateInspection;
  fields: TemplateFieldStatus[];
  unusedMappings: string[];
  sample: IssueSnapshot;
  usedInIssues: number;
  rendererConfigured: boolean;
  canManage: boolean;
}

interface TemplateRow {
  id: string;
  college_id: string;
  name: string;
  kind: TemplateKind;
  course_id: string | null;
  storage_path: string;
  original_file_name: string;
  revision: number;
  status: "draft" | "ready" | "retired";
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const TEMPLATE_COLUMNS =
  "id, college_id, name, kind, course_id, storage_path, original_file_name, revision, status, is_active, created_at, updated_at";

// ---------------------------------------------------------------- reading

export async function listTemplates(collegeId: string): Promise<TemplateSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_templates")
    .select(
      "id, name, kind, course_id, original_file_name, revision, status, is_active, updated_at, cert_courses(code), cert_template_fields(count)",
    )
    .eq("college_id", collegeId)
    .order("is_active", { ascending: false })
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const r = row as unknown as TemplateSummary & {
      cert_courses: { code: string } | null;
      cert_template_fields: { count: number }[] | null;
    };
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      course_id: r.course_id,
      course_code: r.cert_courses?.code ?? null,
      original_file_name: r.original_file_name,
      revision: r.revision,
      status: r.status,
      is_active: r.is_active,
      field_count: r.cert_template_fields?.[0]?.count ?? 0,
      updated_at: r.updated_at,
    };
  });
}

async function getTemplateRow(templateId: string): Promise<TemplateRow> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("cert_templates").select(TEMPLATE_COLUMNS).eq("id", templateId).maybeSingle();
  if (error || !data) throw new Error(error?.message || "Template not found");
  return data as TemplateRow;
}

export function inspectTemplate(bytes: Uint8Array, saved: TemplateField[] = []): TemplateInspection {
  const placeholders = listPlaceholders(bytes);
  const savedNames = new Set(saved.map((f) => placeholderName(f.placeholder)));
  const isMapped = (name: string) => savedNames.has(name) || Boolean(knownPlaceholder(name));
  return {
    placeholders,
    mapped: placeholders.filter(isMapped),
    unmapped: placeholders.filter((name) => !isMapped(name)),
    fonts: listFonts(bytes),
    embeddedFonts: hasEmbeddedFonts(bytes),
  };
}

/** How many issued certificate versions were made from this template. */
async function issueCount(templateId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from("cert_issue_versions")
    .select("id", { count: "exact", head: true })
    .or(`template_ids->>certificate.eq.${templateId},template_ids->>marksheet.eq.${templateId}`);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function sampleFor(template: TemplateRow): Promise<IssueSnapshot> {
  const supabase = await createClient();
  const [{ data: college }, courseResult, subjectsResult, { data: scales }] = await Promise.all([
    supabase.from("colleges").select("id, name").eq("id", template.college_id).maybeSingle(),
    template.course_id
      ? supabase
          .from("cert_courses")
          .select("id, code, title, title_on_certificate, number_pattern")
          .eq("id", template.course_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    template.course_id
      ? supabase
          .from("cert_subjects")
          .select("code, name")
          .eq("course_id", template.course_id)
          .eq("is_active", true)
          .order("sort_order")
      : Promise.resolve({ data: [] }),
    supabase.from("cert_grade_scales").select("pass_grades").eq("is_default", true).limit(1),
  ]);
  const course = courseResult.data as
    | { id: string; code: string; title: string; title_on_certificate: string | null; number_pattern: string }
    | null;
  return sampleSnapshot({
    course: course
      ? { id: course.id, code: course.code, title: course.title, titleOnCertificate: course.title_on_certificate }
      : null,
    subjects: (subjectsResult.data ?? []) as { code: string; name: string }[],
    grades: ((scales?.[0]?.pass_grades as string[] | undefined) ?? []).slice(0, 2),
    institution: { id: template.college_id, name: (college?.name as string) ?? "" },
    numberPattern: course?.number_pattern,
  });
}

export async function getTemplateDetail(templateId: string): Promise<TemplateDetail> {
  const row = await getTemplateRow(templateId);
  const supabase = await createClient();
  const [source, saved, usedInIssues, sample, courseResult, { count: fieldCount }, canManage] = await Promise.all([
    downloadTemplateFile(row.storage_path),
    loadTemplateFields(templateId),
    issueCount(templateId),
    sampleFor(row),
    row.course_id
      ? supabase.from("cert_courses").select("code, title").eq("id", row.course_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("cert_template_fields").select("id", { count: "exact", head: true }).eq("template_id", templateId),
    canManageTemplates(row.college_id),
  ]);
  const inspection = inspectTemplate(source, saved);
  const savedByName = new Map(saved.map((f) => [placeholderName(f.placeholder), f]));
  const course = courseResult.data as { code: string; title: string } | null;

  return {
    template: {
      ...row,
      course_code: course?.code ?? null,
      course_title: course?.title ?? null,
      field_count: fieldCount ?? 0,
    },
    inspection,
    fields: inspection.placeholders.map((name) => {
      const own = savedByName.get(name);
      if (own) return { name, origin: "saved" as const, mapping: own };
      const standard = knownPlaceholder(name);
      return standard
        ? { name, origin: "standard" as const, mapping: standard }
        : { name, origin: "none" as const, mapping: null };
    }),
    unusedMappings: saved
      .map((f) => placeholderName(f.placeholder))
      .filter((name) => !inspection.placeholders.includes(name)),
    sample,
    usedInIssues,
    rendererConfigured: pdfRendererConfigured(),
    canManage,
  };
}

/** The original .docx bytes (access checked through the template row's RLS). */
export async function templateFile(templateId: string): Promise<{ bytes: Uint8Array; fileName: string }> {
  const row = await getTemplateRow(templateId);
  return { bytes: await downloadTemplateFile(row.storage_path), fileName: row.original_file_name };
}

/** Short-lived link to download the original .docx. */
export async function templateFileUrl(templateId: string): Promise<string> {
  const row = await getTemplateRow(templateId);
  const { data, error } = await createAdminClient()
    .storage.from(TEMPLATES_BUCKET)
    .createSignedUrl(row.storage_path, 120, { download: row.original_file_name });
  if (error || !data?.signedUrl) throw new Error("Could not create a download link");
  return data.signedUrl;
}

/**
 * The template filled with a sample student, or as designed with its {{fields}}
 * showing when `blank` is set. A PDF when the renderer is set
 * up, otherwise the filled .docx.
 */
export async function renderTemplatePreview(
  templateId: string,
  options: { format?: "pdf" | "docx"; blank?: boolean } = {},
): Promise<{ bytes: Uint8Array; contentType: string; fileName: string }> {
  const row = await getTemplateRow(templateId);
  const [source, fields, sample] = await Promise.all([
    downloadTemplateFile(row.storage_path),
    loadTemplateFields(templateId),
    sampleFor(row),
  ]);
  const docx = options.blank
    ? source
    : fillTemplate(source, fields, sample, row.kind === "marksheet" ? "mark sheet" : "certificate");
  const base = `preview-${row.original_file_name.replace(/\.docx$/i, "")}`.replace(/[^A-Za-z0-9._-]+/g, "_");
  if (options.format !== "docx" && pdfRendererConfigured()) {
    return { bytes: await convertDocxToPdf(docx, "preview.docx"), contentType: "application/pdf", fileName: `${base}.pdf` };
  }
  return { bytes: docx, contentType: DOCX_TYPE, fileName: `${base}.docx` };
}

// ---------------------------------------------------------------- changing

/**
 * RLS silently skips rows a user may not change, so changes check the
 * permission up front and fail loudly.
 */
export async function canManageTemplates(collegeId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cert_can", { p_perm: "templates.manage", p_college: collegeId });
  if (error) throw new Error(error.message);
  return data === true;
}

async function requireManage(collegeId: string): Promise<void> {
  if (!(await canManageTemplates(collegeId))) throw new Error("You can view templates but not change them");
}

function checkDocx(fileName: string, bytes: Uint8Array): TemplateInspection {
  if (!/\.docx$/i.test(fileName)) throw new Error("Upload a Word .docx file");
  const inspection = inspectTemplate(bytes);
  if (inspection.placeholders.length === 0) {
    throw new Error("No {{placeholders}} found. Add fields such as {{studentName}} to the template.");
  }
  return inspection;
}

async function storeFile(collegeId: string, bytes: Uint8Array): Promise<string> {
  const path = `${collegeId}/${randomUUID()}.docx`;
  const { error } = await createAdminClient()
    .storage.from(TEMPLATES_BUCKET)
    .upload(path, bytes, { contentType: DOCX_TYPE, upsert: false });
  if (error) throw new Error(`Could not store the template: ${error.message}`);
  return path;
}

/** Makes one template the one in use; others for the same college, course and kind are retired. */
async function retireOthers(row: Pick<TemplateRow, "id" | "college_id" | "kind" | "course_id">) {
  const supabase = await createClient();
  let query = supabase
    .from("cert_templates")
    .update({ is_active: false, status: "retired" })
    .eq("college_id", row.college_id)
    .eq("kind", row.kind)
    .eq("is_active", true)
    .neq("id", row.id);
  query = row.course_id ? query.eq("course_id", row.course_id) : query.is("course_id", null);
  const { error } = await query;
  if (error) throw new Error(error.message);
}

/** Saves standard mappings for any standard placeholder that has none yet. */
async function addStandardMappings(templateId: string, placeholders: string[], saved: TemplateField[]) {
  const savedNames = new Set(saved.map((f) => placeholderName(f.placeholder)));
  const rows = placeholders
    .filter((name) => !savedNames.has(name) && knownPlaceholder(name))
    .map((name) => ({
      ...knownPlaceholder(name)!,
      placeholder: `{{${name}}}`,
      template_id: templateId,
      sort_order: placeholders.indexOf(name),
      is_required: true,
    }));
  if (rows.length === 0) return;
  const supabase = await createClient();
  const { error } = await supabase.from("cert_template_fields").insert(rows);
  if (error) throw new Error(`Could not save the template fields: ${error.message}`);
}

/**
 * Stores a new template. With only known fields it is ready and, unless asked
 * otherwise, replaces the one in use. With other fields it stays a draft until
 * they are mapped.
 */
export async function uploadTemplate(input: {
  collegeId: string;
  courseId: string | null;
  kind: TemplateKind;
  name: string;
  fileName: string;
  bytes: Uint8Array;
  makeActive?: boolean;
}): Promise<{ template: { id: string }; inspection: TemplateInspection }> {
  await requireManage(input.collegeId);
  const inspection = checkDocx(input.fileName, input.bytes);
  const ready = inspection.unmapped.length === 0;
  const active = ready && input.makeActive !== false;

  const supabase = await createClient();
  const path = await storeFile(input.collegeId, input.bytes);
  const { data: template, error } = await supabase
    .from("cert_templates")
    .insert({
      college_id: input.collegeId,
      course_id: input.courseId,
      kind: input.kind,
      name: input.name.trim() || input.fileName.replace(/\.docx$/i, ""),
      storage_path: path,
      original_file_name: input.fileName,
      checksum: createHash("sha256").update(input.bytes).digest("hex"),
      status: ready ? (active ? "ready" : "retired") : "draft",
      is_active: active,
    })
    .select("id")
    .single();
  if (error) {
    await createAdminClient().storage.from(TEMPLATES_BUCKET).remove([path]);
    throw new Error(error.message);
  }

  await addStandardMappings(template.id as string, inspection.placeholders, []);
  if (active) {
    await retireOthers({ id: template.id as string, college_id: input.collegeId, kind: input.kind, course_id: input.courseId });
  }
  return { template: { id: template.id as string }, inspection };
}

/**
 * Replaces the Word file and bumps the revision. Saved mappings for fields
 * still in the file are kept. The old file stays in storage.
 */
export async function replaceTemplateFile(
  templateId: string,
  fileName: string,
  bytes: Uint8Array,
): Promise<TemplateInspection> {
  const row = await getTemplateRow(templateId);
  await requireManage(row.college_id);
  checkDocx(fileName, bytes);
  const saved = await loadTemplateFields(templateId);
  const inspection = inspectTemplate(bytes, saved);
  if (row.is_active && inspection.unmapped.length > 0) {
    throw new Error(
      `This template is in use, and the new file has fields with no mapping: ${inspection.unmapped.join(", ")}. ` +
        "Upload it as a new template, map its fields, then set it in use.",
    );
  }

  const supabase = await createClient();
  const path = await storeFile(row.college_id, bytes);
  const { error } = await supabase
    .from("cert_templates")
    .update({
      storage_path: path,
      original_file_name: fileName,
      checksum: createHash("sha256").update(bytes).digest("hex"),
      revision: row.revision + 1,
      status: inspection.unmapped.length > 0 ? "draft" : row.status === "draft" ? "retired" : row.status,
    })
    .eq("id", templateId);
  if (error) {
    await createAdminClient().storage.from(TEMPLATES_BUCKET).remove([path]);
    throw new Error(error.message);
  }

  const gone = saved
    .map((f) => f.placeholder)
    .filter((placeholder) => !inspection.placeholders.includes(placeholderName(placeholder)));
  if (gone.length > 0) {
    await supabase.from("cert_template_fields").delete().eq("template_id", templateId).in("placeholder", gone);
  }
  await addStandardMappings(templateId, inspection.placeholders, saved);
  return inspection;
}

export async function updateTemplateDetails(
  templateId: string,
  input: { name?: string; courseId?: string | null },
): Promise<void> {
  const row = await getTemplateRow(templateId);
  await requireManage(row.college_id);
  const patch: Record<string, unknown> = {};
  if (typeof input.name === "string") {
    if (!input.name.trim()) throw new Error("Give the template a name");
    patch.name = input.name.trim();
  }
  if (input.courseId !== undefined) patch.course_id = input.courseId;
  if (Object.keys(patch).length === 0) return;

  const supabase = await createClient();
  const { error } = await supabase.from("cert_templates").update(patch).eq("id", templateId);
  if (error) throw new Error(error.message);
  if (row.is_active && input.courseId !== undefined && input.courseId !== row.course_id) {
    await retireOthers({ ...row, course_id: input.courseId });
  }
}

/** Saves the mapping of every placeholder in the file. All must be valid. */
export async function saveFieldMappings(templateId: string, fields: TemplateField[]): Promise<void> {
  const row = await getTemplateRow(templateId);
  await requireManage(row.college_id);
  const placeholders = listPlaceholders(await downloadTemplateFile(row.storage_path));
  const byName = new Map(fields.map((f) => [placeholderName(f.placeholder), f]));

  const problems: string[] = [];
  const rows = placeholders.map((name, index) => {
    const field = byName.get(name);
    if (!field) {
      problems.push(`${name}: choose what it fills with`);
      return null;
    }
    const clean: TemplateField = {
      placeholder: `{{${name}}}`,
      field_type: field.field_type,
      source_key: field.field_type === "static" ? null : field.source_key,
      format: field.format?.trim() || null,
      static_value: field.field_type === "static" ? field.static_value ?? "" : null,
      subject_index: field.subject_index ?? null,
    };
    const problem = validateField(clean);
    if (problem) problems.push(problem);
    return { ...clean, template_id: templateId, sort_order: index, is_required: true };
  });
  if (problems.length > 0) throw new Error(problems.join("; "));

  const supabase = await createClient();
  const { error } = await supabase
    .from("cert_template_fields")
    .upsert(rows.filter((r) => r !== null), { onConflict: "template_id,placeholder" });
  if (error) throw new Error(error.message);
  await supabase
    .from("cert_template_fields")
    .delete()
    .eq("template_id", templateId)
    .not("placeholder", "in", `(${placeholders.map((n) => `"{{${n}}}"`).join(",")})`);

  if (row.status === "draft") {
    const { error: statusError } = await supabase
      .from("cert_templates")
      .update({ status: "retired" })
      .eq("id", templateId);
    if (statusError) throw new Error(statusError.message);
  }
}

export async function setTemplateInUse(templateId: string, inUse: boolean): Promise<void> {
  const row = await getTemplateRow(templateId);
  await requireManage(row.college_id);
  const supabase = await createClient();
  if (!inUse) {
    const { error } = await supabase
      .from("cert_templates")
      .update({ is_active: false, status: row.status === "draft" ? "draft" : "retired" })
      .eq("id", templateId);
    if (error) throw new Error(error.message);
    return;
  }

  const saved = await loadTemplateFields(templateId);
  const inspection = inspectTemplate(await downloadTemplateFile(row.storage_path), saved);
  if (inspection.unmapped.length > 0) {
    throw new Error(`Map these fields first: ${inspection.unmapped.join(", ")}`);
  }
  const { error } = await supabase
    .from("cert_templates")
    .update({ is_active: true, status: "ready" })
    .eq("id", templateId);
  if (error) throw new Error(error.message);
  await retireOthers(row);
}

/** Deletes a template that is not in use and was never used for a certificate. */
export async function deleteTemplate(templateId: string): Promise<void> {
  const row = await getTemplateRow(templateId);
  await requireManage(row.college_id);
  if (row.is_active) throw new Error("Stop using this template before deleting it");
  const used = await issueCount(templateId);
  if (used > 0) {
    throw new Error(`This template was used for ${used} certificate${used === 1 ? "" : "s"}, so it is kept. Retire it instead.`);
  }
  const supabase = await createClient();
  const { error } = await supabase.from("cert_templates").delete().eq("id", templateId);
  if (error) throw new Error(error.message);
  await createAdminClient().storage.from(TEMPLATES_BUCKET).remove([row.storage_path]);
}
