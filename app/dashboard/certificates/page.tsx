import { Suspense } from "react";

import { CertificatesPageClient } from "@/components/certificates/certificates-page-client";
import { requireModule } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function CertificatesPage() {
  await requireModule("certificates");
  return (
    <Suspense>
      <CertificatesPageClient />
    </Suspense>
  );
}
