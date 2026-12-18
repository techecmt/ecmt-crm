import { ClassRecordingsPageClient } from "@/components/class-recordings/class-recordings-page-client";
import { requireModule } from "@/lib/auth";
import { isAdminRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ClassRecordingsPage() {
  const profile = await requireModule("class_recordings");
  return <ClassRecordingsPageClient canManageAccess={isAdminRole(profile.role)} />;
}
