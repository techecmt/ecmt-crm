import { toast } from "sonner";

export type BulkDownloadMode = "certificate" | "marksheet" | "both";

export async function downloadMergedCertificates(input: {
  intakeId: string;
  issueIds: string[];
  mode: BulkDownloadMode;
  batchLabel: string;
}): Promise<void> {
  const response = await fetch("/api/certificates/bulk-download", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Download failed (${response.status})`);
  }
  const blob = await response.blob();
  const header = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(header);
  const fileName = match?.[1] ?? "certificates.pdf";
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function runBulkDownload(
  input: Parameters<typeof downloadMergedCertificates>[0],
  setPending: (value: boolean) => void,
): void {
  setPending(true);
  void downloadMergedCertificates(input)
    .then(() => toast.success("Download started"))
    .catch((error: Error) => toast.error(error.message, { duration: 10_000 }))
    .finally(() => setPending(false));
}