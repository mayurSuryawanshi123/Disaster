import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { SheltersView, ShelterRow } from "@/components/shelters-view";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Shelters",
};

export default async function SheltersPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userRole: UserRole = "citizen";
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

  return (
    <SheltersView
      initialShelters={(shelters as unknown as ShelterRow[]) || []}
      districts={districts || []}
      talukas={talukas || []}
      userRole={userRole}
    />
  );
}
