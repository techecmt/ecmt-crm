import type { Metadata } from "next";

import { SharedRecordingClient } from "@/components/class-recordings/shared-recording-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Class recording · Edusphere College of Management and Technology",
  robots: { index: false, follow: false },
};

export default async function SharedRecordingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <SharedRecordingClient token={token} />;
}
