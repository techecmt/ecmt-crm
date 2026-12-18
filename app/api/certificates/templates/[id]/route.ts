import { NextRequest } from "next/server";

import { certRoute, readJson } from "@/lib/certificates/api";
import type { TemplateField } from "@/lib/certificates/template-data";
import {
  deleteTemplate,
  getTemplateDetail,
  replaceTemplateFile,
  saveFieldMappings,
  setTemplateInUse,
  updateTemplateDetails,
} from "@/lib/certificates/templates";

export const dynamic = "force-dynamic";

const MAX_TEMPLATE_BYTES = 15 * 1024 * 1024;
const FIELD_TYPES = new Set(["text", "date", "grade", "subject", "qr", "image", "static"]);

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  return certRoute(async () => ({ detail: await getTemplateDetail(id) }))();
}

/**
 * Body (any of):
 *   { name, courseId }            rename / move to another course (null = all courses)
 *   { inUse: true | false }       set in use or stop using
 *   { fields: TemplateField[] }   save placeholder mappings
 */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const body = await readJson<{ name: string; courseId: string | null; inUse: boolean; fields: unknown[] }>(request);
  return certRoute(async () => {
    if (typeof body.name === "string" || body.courseId !== undefined) {
      await updateTemplateDetails(id, {
        name: typeof body.name === "string" ? body.name : undefined,
        courseId: body.courseId === undefined ? undefined : typeof body.courseId === "string" && body.courseId ? body.courseId : null,
      });
    }
    if (Array.isArray(body.fields)) {
      const fields: TemplateField[] = body.fields.map((item) => {
        const f = (item ?? {}) as Record<string, unknown>;
        const type = typeof f.field_type === "string" && FIELD_TYPES.has(f.field_type) ? f.field_type : "text";
        return {
          placeholder: typeof f.placeholder === "string" ? f.placeholder : "",
          field_type: type as TemplateField["field_type"],
          source_key: typeof f.source_key === "string" ? f.source_key : null,
          format: typeof f.format === "string" ? f.format : null,
          static_value: typeof f.static_value === "string" ? f.static_value : null,
          subject_index: typeof f.subject_index === "number" ? f.subject_index : null,
        };
      });
      await saveFieldMappings(id, fields);
    }
    if (typeof body.inUse === "boolean") await setTemplateInUse(id, body.inUse);
    return { detail: await getTemplateDetail(id) };
  })();
}

/** Replace the Word file (multipart: file). */
export async function PUT(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const form = await request.formData().catch(() => null);
  return certRoute(async () => {
    const file = form?.get("file");
    if (!(file instanceof File)) throw new Error("Choose the new Word file");
    if (file.size > MAX_TEMPLATE_BYTES) throw new Error("Template is larger than 15 MB");
    await replaceTemplateFile(id, file.name, new Uint8Array(await file.arrayBuffer()));
    return { detail: await getTemplateDetail(id) };
  })();
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  return certRoute(async () => {
    await deleteTemplate(id);
    return { ok: true };
  })();
}
