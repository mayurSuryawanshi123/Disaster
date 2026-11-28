import type { Metadata } from "next";
import {
  getVerifiedUserContext,
  isGlobalScopeActor,
  isShelterInCtxScope,
} from "@/lib/auth-server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { SheltersView, ShelterRow } from "@/components/shelters-view";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Shelters",
};

export default async function SheltersPage() {
  const ctx = await getVerifiedUserContext();
  const supabase = ctx?.supabase || createServerSupabaseClient();
  let userRole: UserRole = ctx?.role || "citizen";

  if (!ctx) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();
      if (profile?.role) {
        userRole = profile.role as UserRole;
      }
    }
  }

  const [{ data: shelters }, { data: districts }, { data: talukas }] =
    await Promise.all([
      supabase
        .from("shelters")
        .select(
          `
          id,
          name,
          taluka_id,
          address,
          lat,
          lon,
          capacity,
          current_occupancy,
          contact_name,
          contact_phone,
          has_food,
          has_water,
          has_medical,
          status,
          is_active,
          updated_at,
          talukas (
            id,
            name,
            district_id,
            districts (id, name)
          )
        `
        )
        .eq("is_active", true)
        .order("name", { ascending: true }),
      supabase.from("districts").select("id, name").order("name", { ascending: true }),
      supabase
        .from("talukas")
        .select("id, name, district_id, lat, lon")
        .order("name", { ascending: true }),
    ]);

  const rows = (shelters as unknown as ShelterRow[]) || [];
  const scopedShelterIds =
    ctx && !isGlobalScopeActor(ctx) && userRole === "shelter_manager"
      ? rows
          .filter((s) =>
            isShelterInCtxScope(ctx, s.id, s.taluka_id, s.talukas?.district_id)
          )
          .map((s) => s.id)
      : null;

  return (
    <SheltersView
      initialShelters={rows}
      districts={districts || []}
      talukas={talukas || []}
      userRole={userRole}
      scopedShelterIds={scopedShelterIds}
    />
  );
}
