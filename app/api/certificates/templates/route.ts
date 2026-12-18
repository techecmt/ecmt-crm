import { NextRequest } from "next/server";

import { certRoute, requiredString } from "@/lib/certificates/api";
import { listTemplates, uploadTemplate } from "@/lib/certificates/templates";

export const dynamic = "force-dynamic";

const MAX_TEMPLATE_BYTES = 15 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const collegeId = request.nextUrl.searchParams.get("collegeId") ?? "";
  return certRoute(async () => ({ templates: await listTemplates(requiredString(collegeId, "Choose a college")) }))();
}

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  return certRoute(async () => {
    if (!form) throw new Error("Upload a template file");
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("Upload a template file");
    if (file.size > MAX_TEMPLATE_BYTES) throw new Error("Template is larger than 15 MB");
    const kind = form.get("kind");
    if (kind !== "certificate" && kind !== "marksheet") throw new Error("Choose certificate or mark sheet");
    const courseId = form.get("courseId");
    const name = form.get("name");
    return uploadTemplate({
      collegeId: requiredString(form.get("collegeId"), "Choose a college"),
      courseId: typeof courseId === "string" && courseId ? courseId : null,
      kind,
      name: typeof name === "string" ? name : "",
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      makeActive: form.get("makeActive") !== "false",
    });
  })();
}
