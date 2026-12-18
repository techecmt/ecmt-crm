import { NextRequest } from "next/server";

import { certRoute, requiredString } from "@/lib/certificates/api";
import { getRoster } from "@/lib/certificates/store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const intakeId = request.nextUrl.searchParams.get("intakeId") ?? "";
  return certRoute(async () => ({ roster: await getRoster(requiredString(intakeId, "Choose a batch")) }))();
}
