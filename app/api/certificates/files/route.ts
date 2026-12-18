import { NextRequest } from "next/server";

import { certRoute, requiredString } from "@/lib/certificates/api";
import { issuedFileLinks } from "@/lib/certificates/issue";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const issueId = request.nextUrl.searchParams.get("issueId") ?? "";
  return certRoute(async () => ({ files: await issuedFileLinks(requiredString(issueId, "Choose a certificate")) }))();
}
