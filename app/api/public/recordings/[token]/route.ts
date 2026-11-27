import { NextRequest, NextResponse } from "next/server";

import { openShare } from "@/lib/recordings/library-store";
import { clientIp } from "@/lib/recordings/request-ip";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const opened = await openShare(token, {
    ip: clientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });
  if (!opened) return NextResponse.json({ error: "This link is not available" }, { status: 404 });
  return NextResponse.json(opened);
}
