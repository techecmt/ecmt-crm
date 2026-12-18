import { NextRequest } from "next/server";

import { certRoute, readJson } from "@/lib/certificates/api";
import { issueCertificate, type IssueResult } from "@/lib/certificates/issue";

export const dynamic = "force-dynamic";
// Each certificate is a LibreOffice render; a batch can take a while.
export const maxDuration = 300;

const MAX_PER_REQUEST = 50;

export async function POST(request: NextRequest) {
  const body = await readJson<{ enrollmentIds: unknown[] }>(request);
  return certRoute(async () => {
    const ids = (Array.isArray(body.enrollmentIds) ? body.enrollmentIds : []).filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
    if (ids.length === 0) throw new Error("Choose at least one student");
    if (ids.length > MAX_PER_REQUEST) throw new Error(`Generate at most ${MAX_PER_REQUEST} at a time`);
    const results: IssueResult[] = [];
    // One at a time: keeps the renderer and the batch's number order predictable.
    for (const id of [...new Set(ids)]) results.push(await issueCertificate(id));
    return { results };
  })();
}
