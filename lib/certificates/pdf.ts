import "server-only";

/**
 * Converts a filled .docx to PDF through the Gotenberg service
 * (services/pdf-renderer, LibreOffice with the college's fonts installed).
 *
 *   CERT_PDF_RENDERER_URL       e.g. https://cert-pdf-renderer-xxxx.a.run.app
 *   CERT_PDF_RENDERER_USERNAME  basic auth, set on the service too
 *   CERT_PDF_RENDERER_PASSWORD
 */

const TIMEOUT_MS = 90_000;

export function pdfRendererConfigured(): boolean {
  return Boolean(process.env.CERT_PDF_RENDERER_URL?.trim());
}

export async function convertDocxToPdf(docx: Uint8Array, fileName = "document.docx"): Promise<Uint8Array> {
  const baseUrl = process.env.CERT_PDF_RENDERER_URL?.trim().replace(/\/+$/, "");
  if (!baseUrl) {
    throw new Error("The PDF renderer is not set up yet (CERT_PDF_RENDERER_URL is missing)");
  }

  const form = new FormData();
  form.append(
    "files",
    new Blob([docx as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
    fileName,
  );

  const headers: Record<string, string> = {};
  const user = process.env.CERT_PDF_RENDERER_USERNAME;
  const password = process.env.CERT_PDF_RENDERER_PASSWORD;
  if (user && password) {
    headers.Authorization = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
  }

  const response = await fetch(`${baseUrl}/forms/libreoffice/convert`, {
    method: "POST",
    headers,
    body: form,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`PDF renderer returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  const pdf = new Uint8Array(await response.arrayBuffer());
  if (pdf.length < 5 || String.fromCharCode(...pdf.slice(0, 5)) !== "%PDF-") {
    throw new Error("PDF renderer did not return a PDF");
  }
  return pdf;
}
