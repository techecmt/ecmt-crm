import { NextRequest, NextResponse } from "next/server";

import { signRecordingReadUrl } from "@/lib/recordings/gcs";
import { sharedFileObject } from "@/lib/recordings/library-store";
import { clientIp } from "@/lib/recordings/request-ip";

/** Public playback URLs live only a few minutes; the player asks again when one runs out. */
const PUBLIC_URL_SECONDS = 5 * 60;
const PRIVATE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const body = (await request.json().catch(() => null)) as { nodeId?: unknown; resume?: unknown } | null;
  const nodeId = typeof body?.nodeId === "string" ? body.nodeId : "";
  if (!nodeId) return NextResponse.json({ error: "Choose a recording" }, { status: 400, headers: PRIVATE });
  const file = await sharedFileObject(
    token,
    nodeId,
    {
      ip: clientIp(request.headers),
      userAgent: request.headers.get("user-agent"),
    },
    { record: body?.resume !== true },
  );
  if (!file) return NextResponse.json({ error: "This link is not available" }, { status: 404, headers: PRIVATE });
  return NextResponse.json(
    {
      url: signRecordingReadUrl(file.object, PUBLIC_URL_SECONDS),
      name: file.name,
      expiresIn: PUBLIC_URL_SECONDS,
    },
    { headers: PRIVATE },
  );
}
