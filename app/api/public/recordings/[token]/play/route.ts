import { NextRequest, NextResponse } from "next/server";

import { signRecordingReadUrl } from "@/lib/recordings/gcs";
import { sharedFileObject } from "@/lib/recordings/library-store";
import { clientIp } from "@/lib/recordings/request-ip";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const body = (await request.json().catch(() => null)) as { nodeId?: unknown } | null;
  const nodeId = typeof body?.nodeId === "string" ? body.nodeId : "";
  if (!nodeId) return NextResponse.json({ error: "Choose a recording" }, { status: 400 });
  const file = await sharedFileObject(token, nodeId, {
    ip: clientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });
  if (!file) return NextResponse.json({ error: "This link is not available" }, { status: 404 });
  return NextResponse.json({ url: signRecordingReadUrl(file.object), name: file.name });
}
