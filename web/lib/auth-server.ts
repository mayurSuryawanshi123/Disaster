import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { UserRole } from "@/lib/rbac";
import { getMfaSecret } from "@/lib/api-url";

export interface VerifiedUserContext {
  userId: string;
  email: string;
  role: UserRole;
  fullName: string;
  supabase: ReturnType<typeof createServerSupabaseClient>;
}

/**
 * Verifies the user's Supabase session, valid 2FA `mfa` cookie, and reads role
 * strictly from `public.profiles` server-side. Returns null if unauthenticated or unverified.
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
    .select("role, full_name")
    .eq("id", user.id)
    .single();

  if (!profile) {
    return null;
  }

  return {
    userId: user.id,
    email: user.email || "",
    role: (profile.role as UserRole) || "citizen",
    fullName: profile.full_name || "User",
    supabase,
  };
}
