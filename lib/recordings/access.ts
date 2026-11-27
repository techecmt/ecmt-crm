import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

export async function grantsByProfile(): Promise<Map<string, string[]>> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recording_folder_grants")
    .select("profile_id, course_code");
  if (error) throw new Error(error.message);

  const grants = new Map<string, string[]>();
  for (const row of data ?? []) {
    const profileId = row.profile_id as string;
    const code = row.course_code as string;
    const codes = grants.get(profileId) ?? [];
    codes.push(code);
    grants.set(profileId, codes);
  }
  return grants;
}

export async function replaceFolderGrants(input: {
  profileId: string;
  courseCodes: string[];
  grantedBy: string;
}): Promise<void> {
  const supabase = createAdminClient();
  const { error: deleteError } = await supabase
    .from("recording_folder_grants")
    .delete()
    .eq("profile_id", input.profileId);
  if (deleteError) throw new Error(deleteError.message);
  if (input.courseCodes.length === 0) return;

  const { error } = await supabase.from("recording_folder_grants").insert(
    input.courseCodes.map((courseCode) => ({
      profile_id: input.profileId,
      course_code: courseCode,
      granted_by: input.grantedBy,
    })),
  );
  if (error) throw new Error(error.message);
}
