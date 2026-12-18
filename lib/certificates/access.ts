import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { getCertScope } from "./store";

export interface CertRole {
  key: string;
  name: string;
  description: string;
}

export interface StaffAccess {
  id: string;
  full_name: string | null;
  email: string;
  grants: { id: string; role_key: string; college_id: string | null }[];
}

async function requireRolesManage() {
  const scope = await getCertScope();
  if (!scope.permissions.includes("roles.manage")) {
    throw new Error("Only certificate admins can change access");
  }
}

export async function listAccess(): Promise<{ roles: CertRole[]; staff: StaffAccess[] }> {
  await requireRolesManage();
  const supabase = await createClient();
  const [{ data: roles, error: roleError }, { data: grants, error: grantError }] = await Promise.all([
    supabase.from("cert_roles").select("key, name, description").order("sort_order"),
    supabase.from("cert_user_roles").select("id, user_id, role_key, college_id"),
  ]);
  if (roleError) throw new Error(roleError.message);
  if (grantError) throw new Error(grantError.message);

  // Staff names come from profiles; read with the service role after the check above.
  const { data: profiles, error: profileError } = await createAdminClient()
    .from("profiles")
    .select("id, full_name, email")
    .eq("is_active", true)
    .order("full_name");
  if (profileError) throw new Error(profileError.message);

  const byUser = new Map<string, StaffAccess["grants"]>();
  for (const grant of grants ?? []) {
    const list = byUser.get(grant.user_id as string) ?? [];
    list.push({ id: grant.id as string, role_key: grant.role_key as string, college_id: grant.college_id as string | null });
    byUser.set(grant.user_id as string, list);
  }
  return {
    roles: (roles ?? []) as CertRole[],
    staff: (profiles ?? []).map((p) => ({
      id: p.id as string,
      full_name: p.full_name as string | null,
      email: p.email as string,
      grants: byUser.get(p.id as string) ?? [],
    })),
  };
}

export async function grantRole(input: { userId: string; roleKey: string; collegeId: string | null }) {
  await requireRolesManage();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase.from("cert_user_roles").insert({
    user_id: input.userId,
    role_key: input.roleKey,
    college_id: input.collegeId,
    granted_by: user?.id ?? null,
  });
  if (error) throw new Error(error.code === "23505" ? "That access is already granted" : error.message);
}

export async function revokeRole(grantId: string) {
  await requireRolesManage();
  const supabase = await createClient();
  const { error } = await supabase.from("cert_user_roles").delete().eq("id", grantId);
  if (error) throw new Error(error.message);
}
