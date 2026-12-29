import "server-only";

import { PDFDocument } from "pdf-lib";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { CERTIFICATES_BUCKET } from "./template-files";
import type { TemplateKind } from "./template-data";

export type BulkDownloadMode = "certificate" | "marksheet" | "both";

/** Vercel response body limit is 4.5 MB; merged cert PDFs add up quickly. */
export const BULK_DOWNLOAD_MAX_ISSUES = 40;

type IssuePdfPaths = {
  issueId: string;
  certificateNo: string;
  seq: number | null;
  paths: Partial<Record<TemplateKind, string>>;
};

async function loadIssuePdfPaths(issueId: string): Promise<IssuePdfPaths | null> {
  const supabase = await createClient();
  const { data: issue, error } = await supabase
    .from("cert_issues")
    .select(
      `id, certificate_no, current_version,
       cert_enrollments(certificate_seq),
       cert_issue_versions(version, cert_issue_files(kind, format, storage_path))`,
    )
    .eq("id", issueId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!issue) return null;

  const row = issue as unknown as {
    id: string;
    certificate_no: string;
    current_version: number;
    cert_enrollments: { certificate_seq: number | null } | { certificate_seq: number | null }[] | null;
    cert_issue_versions: {
      version: number;
      cert_issue_files: { kind: TemplateKind; format: string; storage_path: string }[];
    }[];
  };
  const enrollment = Array.isArray(row.cert_enrollments) ? row.cert_enrollments[0] : row.cert_enrollments;
  const version = row.cert_issue_versions.find((v) => v.version === row.current_version);
  const paths: Partial<Record<TemplateKind, string>> = {};
  for (const file of version?.cert_issue_files ?? []) {
    if (file.format !== "pdf") continue;
    paths[file.kind] = file.storage_path;
  }
  if (!paths.certificate && !paths.marksheet) return null;
  return {
    issueId: row.id,
    certificateNo: row.certificate_no,
    seq: enrollment?.certificate_seq ?? null,
    paths,
  };
}

async function downloadStoredPdf(storagePath: string): Promise<Uint8Array> {
  const { data, error } = await createAdminClient().storage.from(CERTIFICATES_BUCKET).download(storagePath);
  if (error || !data) throw new Error("Could not read a stored certificate file");
  return new Uint8Array(await data.arrayBuffer());
}

function orderedKinds(mode: BulkDownloadMode): TemplateKind[] {
  if (mode === "certificate") return ["certificate"];
  if (mode === "marksheet") return ["marksheet"];
  return ["certificate", "marksheet"];
}

function safeFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-");
}

/**
 * Merges current-version PDFs from storage into one file. Does not call Cloud Run.
 * Issues are sorted by batch sequence number, then certificate number.
 */
export async function mergedIssuedPdfs(input: {
  intakeId: string;
  issueIds: string[];
  mode: BulkDownloadMode;
  batchLabel: string;
}): Promise<{ bytes: Uint8Array; fileName: string; pageCount: number; issueCount: number }> {
  const uniqueIds = [...new Set(input.issueIds.filter(Boolean))];
  if (uniqueIds.length === 0) throw new Error("No issued certificates to download");
  if (uniqueIds.length > BULK_DOWNLOAD_MAX_ISSUES) {
    throw new Error(`Download at most ${BULK_DOWNLOAD_MAX_ISSUES} certificates at once`);
  }

  const supabase = await createClient();
  const { data: inBatch, error: batchError } = await supabase
    .from("cert_issues")
    .select("id, cert_enrollments!inner(intake_id)")
    .in("id", uniqueIds)
    .eq("cert_enrollments.intake_id", input.intakeId);
  if (batchError) throw new Error(batchError.message);
  const allowed = new Set((inBatch ?? []).map((row) => row.id as string));
  const forbidden = uniqueIds.filter((id) => !allowed.has(id));
  if (forbidden.length > 0) throw new Error("Some certificates are not in this batch");

  const loaded: IssuePdfPaths[] = [];
  for (const issueId of uniqueIds) {
    const paths = await loadIssuePdfPaths(issueId);
    if (paths) loaded.push(paths);
  }
  if (loaded.length === 0) throw new Error("None of the selected students have stored PDFs yet");

  loaded.sort((a, b) => {
    const seqA = a.seq ?? Number.MAX_SAFE_INTEGER;
    const seqB = b.seq ?? Number.MAX_SAFE_INTEGER;
    if (seqA !== seqB) return seqA - seqB;
    return a.certificateNo.localeCompare(b.certificateNo);
  });

  const merged = await PDFDocument.create();
  let pages = 0;
  const kinds = orderedKinds(input.mode);
  const missing: string[] = [];

  for (const issue of loaded) {
    for (const kind of kinds) {
      const path = issue.paths[kind];
      if (!path) {
        if (kind === "certificate" || input.mode !== "both") {
          missing.push(`${issue.certificateNo} (${kind})`);
        }
        continue;
      }
      const bytes = await downloadStoredPdf(path);
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const copied = await merged.copyPages(doc, doc.getPageIndices());
      for (const page of copied) merged.addPage(page);
      pages += copied.length;
    }
  }

  if (pages === 0) {
    throw new Error(
      missing.length
        ? `No PDFs found for: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`
        : "No PDFs to merge",
    );
  }

  const suffix =
    input.mode === "certificate" ? "certificates" : input.mode === "marksheet" ? "mark-sheets" : "certificates-and-mark-sheets";
  const fileName = `${safeFilePart(input.batchLabel)}-${suffix}.pdf`;
  const bytes = await merged.save();

  if (bytes.byteLength > 4_000_000) {
    throw new Error(
      "The combined PDF is too large to download here (over 4 MB). Download students in smaller groups or use individual downloads.",
    );
  }

  return { bytes, fileName, pageCount: pages, issueCount: loaded.length };
}