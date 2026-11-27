import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { UserRole } from "@/lib/rbac";
import { getMfaSecret } from "@/lib/api-url";
import { roleHasPermission, type Permission } from "@/lib/permissions";

export interface StaffScopeRow {
  id: string;
  user_id: string;
  district_id: string | null;
  taluka_id: string | null;
  shelter_id: string | null;
  team_id: string | null;
}

export interface VerifiedUserContext {
  userId: string;
  email: string;
  role: UserRole;
  fullName: string;
  isActive: boolean;
  scopes: StaffScopeRow[];
  supabase: ReturnType<typeof createServerSupabaseClient>;
}

/**
 * Verifies the user's Supabase session, valid 2FA `mfa` cookie, and reads role + active status + scopes
 * strictly from `public.profiles` and `public.staff_scopes` server-side.
 * Returns null if unauthenticated, unverified, or suspended (`is_active = false`).
 */
export async function getVerifiedUserContext(): Promise<VerifiedUserContext | null> {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const cookieStore = cookies();
  const mfaCookie = cookieStore.get("mfa")?.value;
  if (!mfaCookie) {
    return null;
  }

  const mfaSecret = getMfaSecret();
  if (!mfaSecret) {
    return null;
  }
  try {
    const secretKey = new TextEncoder().encode(mfaSecret);
    const { payload } = await jwtVerify(mfaCookie, secretKey, {
      algorithms: ["HS256"],
    });
    if (payload.sub !== user.id || payload.type !== "mfa") {
      return null;
    }
  } catch {
    return null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, full_name, is_active")
    .eq("id", user.id)
    .single();

  if (!profile) {
    return null;
  }

  // Suspended accounts are strictly rejected across all server routes & pages
  if ((profile as { is_active?: boolean | null }).is_active === false) {
    return null;
  }

  let scopes: StaffScopeRow[] = [];
  const role = (profile.role as UserRole) || "citizen";
  if (role !== "citizen" && role !== "admin") {
    const { data: scopeRows } = await supabase
      .from("staff_scopes")
      .select("id, user_id, district_id, taluka_id, shelter_id, team_id")
      .eq("user_id", user.id);
    scopes = (scopeRows as StaffScopeRow[]) || [];
  }

  return {
    userId: user.id,
    email: user.email || "",
    role,
    fullName: profile.full_name || "User",
    isActive: true,
    scopes,
    supabase,
  };
}

export function hasPermission(ctx: VerifiedUserContext, perm: Permission): boolean {
  if (!ctx.isActive) return false;
  return roleHasPermission(ctx.role, perm);
}

/**
 * Legacy pre-010 authority accounts with zero explicit `staff_scopes` rows retain
 * division-wide access so existing authority workflows keep working seamlessly.
 * As soon as any scope row is assigned, authority is bound strictly to its scopes.
 */
export function isGlobalScopeActor(ctx: VerifiedUserContext): boolean {
  if (ctx.role === "admin") return true;
  if (ctx.role === "authority" && ctx.scopes.length === 0) return true;
  return false;
}

export function isDistrictInCtxScope(
  ctx: VerifiedUserContext,
  districtId: string | null | undefined
): boolean {
  if (isGlobalScopeActor(ctx)) return true;
  if (!districtId || ctx.scopes.length === 0) return false;
  return ctx.scopes.some((s) => s.district_id === districtId);
}

export function isTalukaInCtxScope(
  ctx: VerifiedUserContext,
  talukaId: string | null | undefined,
  talukaDistrictId?: string | null
): boolean {
  if (isGlobalScopeActor(ctx)) return true;
  if (!talukaId || ctx.scopes.length === 0) return false;
  return ctx.scopes.some(
    (s) =>
      s.taluka_id === talukaId ||
      (talukaDistrictId ? s.district_id === talukaDistrictId : false)
  );
}

export function isShelterInCtxScope(
  ctx: VerifiedUserContext,
  shelterId: string | null | undefined,
  talukaId?: string | null,
  districtId?: string | null
): boolean {
  if (isGlobalScopeActor(ctx)) return true;
  if (!shelterId || ctx.scopes.length === 0) return false;
  return ctx.scopes.some(
    (s) =>
      s.shelter_id === shelterId ||
      (talukaId ? s.taluka_id === talukaId : false) ||
      (districtId ? s.district_id === districtId : false)
  );
}

export function isTeamInCtxScope(
  ctx: VerifiedUserContext,
  teamId: string | null | undefined,
  talukaId?: string | null,
  districtId?: string | null
): boolean {
  if (isGlobalScopeActor(ctx)) return true;
  if (!teamId || ctx.scopes.length === 0) return false;
  return ctx.scopes.some(
    (s) =>
      s.team_id === teamId ||
      (talukaId ? s.taluka_id === talukaId : false) ||
      (districtId ? s.district_id === districtId : false)
  );
}
