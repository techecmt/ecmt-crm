import { NextRequest, NextResponse } from "next/server";

import { openShare } from "@/lib/recordings/library-store";
import { clientIp } from "@/lib/recordings/request-ip";

const PRIVATE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const ip = clientIp(request.headers);
  const opened = await openShare(token, {
    ip,
    userAgent: request.headers.get("user-agent"),
  });
  if (!opened) {
    return NextResponse.json({ error: "This link is not available" }, { status: 404, headers: PRIVATE });
  }
  // The viewer's address is printed on the player as a watermark.
  return NextResponse.json({ ...opened, viewer: { ip } }, { headers: PRIVATE });
}
