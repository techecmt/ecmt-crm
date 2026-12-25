import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { fillDocx, listPlaceholders } from "./docx";
import { buildTemplateData, fitLimits, type IssueSnapshot, type TemplateField } from "./template-data";

export const TEMPLATES_BUCKET = "certificate-templates";
export const CERTIFICATES_BUCKET = "certificates";
export const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Template file bytes. Storage is read with the service role; callers check access first. */
export async function downloadTemplateFile(storagePath: string): Promise<Uint8Array> {
  const { data, error } = await createAdminClient().storage.from(TEMPLATES_BUCKET).download(storagePath);
  if (error || !data) throw new Error("Could not read the template file");
  return new Uint8Array(await data.arrayBuffer());
}

/** Saved placeholder mappings of a template (RLS: templates.read). */
export async function loadTemplateFields(templateId: string): Promise<TemplateField[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cert_template_fields")
    .select("placeholder, field_type, source_key, format, static_value, subject_index")
    .eq("template_id", templateId)
    .order("sort_order");
  if (error) throw new Error(error.message);
  return (data ?? []) as TemplateField[];
}

/** Fills a template for one snapshot. Throws, naming the fields, if any would be blank. */
export function fillTemplate(source: Uint8Array, fields: TemplateField[], snapshot: IssueSnapshot, label: string) {
  const { data, missing } = buildTemplateData({ placeholders: listPlaceholders(source), fields, snapshot });
  if (missing.length > 0) {
    throw new Error(`The ${label} template has fields with no value: ${missing.join(", ")}`);
  }
  return fillDocx(source, data, fitLimits(fields));
}
