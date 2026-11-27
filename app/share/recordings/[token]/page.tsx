import { SharedRecordingClient } from "@/components/class-recordings/shared-recording-client";

export const dynamic = "force-dynamic";

export default async function SharedRecordingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <SharedRecordingClient token={token} />;
}
