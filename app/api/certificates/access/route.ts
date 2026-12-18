import { NextRequest } from "next/server";

import { grantRole, listAccess, revokeRole } from "@/lib/certificates/access";
import { certRoute, readJson, requiredString } from "@/lib/certificates/api";

export const dynamic = "force-dynamic";

export async function GET() {
  return certRoute(() => listAccess())();
}

export async function POST(request: NextRequest) {
  const body = await readJson<{ userId: string; roleKey: string; collegeId: string | null }>(request);
  return certRoute(async () => {
    await grantRole({
      userId: requiredString(body.userId, "Choose a staff member"),
      roleKey: requiredString(body.roleKey, "Choose a role"),
      collegeId: typeof body.collegeId === "string" && body.collegeId ? body.collegeId : null,
    });
    return { ok: true };
  })();
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  return certRoute(async () => {
    await revokeRole(requiredString(id, "Choose an access entry"));
    return { ok: true };
  })();
}
