import { NextRequest } from "next/server";

import { certRoute, readJson } from "@/lib/certificates/api";
import { approvalQueue, setApproval, type ApprovalAction } from "@/lib/certificates/store";

export const dynamic = "force-dynamic";

const ACTIONS: ApprovalAction[] = ["submit", "approve", "return"];
const MAX_PER_REQUEST = 200;

/** Batches with students waiting for approval or sent back. */
export const GET = certRoute(async () => ({ queue: await approvalQueue() }));

/** Submits, approves or sends back students. */
export async function POST(request: NextRequest) {
  const body = await readJson<{ enrollmentIds: unknown; action: unknown; note: unknown }>(request);
  return certRoute(async () => {
    const ids = (Array.isArray(body.enrollmentIds) ? body.enrollmentIds : []).filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
    if (ids.length === 0) throw new Error("Choose at least one student");
    if (ids.length > MAX_PER_REQUEST) throw new Error(`Choose at most ${MAX_PER_REQUEST} students at a time`);
    const action = ACTIONS.find((a) => a === body.action);
    if (!action) throw new Error("Unknown action");
    return setApproval([...new Set(ids)], action, typeof body.note === "string" ? body.note : null);
  })();
}
