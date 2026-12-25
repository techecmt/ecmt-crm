import { NextRequest } from "next/server";

import { certRoute, readJson } from "@/lib/certificates/api";
import { issueCertificate, type IssueResult } from "@/lib/certificates/issue";
import { issuedAtFor } from "@/lib/certificates/template-data";

export const dynamic = "force-dynamic";
// Each certificate is a LibreOffice render; a batch can take a while.
export const maxDuration = 300;

const MAX_PER_REQUEST = 50;

export async function POST(request: NextRequest) {
  const body = await readJson<{ enrollmentIds: unknown[]; issueDate?: unknown }>(request);
  return certRoute(async () => {
    const ids = (Array.isArray(body.enrollmentIds) ? body.enrollmentIds : []).filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
    if (ids.length === 0) throw new Error("Choose at least one student");
    if (ids.length > MAX_PER_REQUEST) throw new Error(`Generate at most ${MAX_PER_REQUEST} at a time`);
    if (body.issueDate !== undefined && typeof body.issueDate !== "string") throw new Error("Choose a valid issue date");
    const issuedAt = issuedAtFor(body.issueDate);
    const results: IssueResult[] = [];
    // One at a time: keeps the renderer and the batch's number order predictable.
    for (const id of [...new Set(ids)]) results.push(await issueCertificate(id, issuedAt));
    return { results };
  })();
}
