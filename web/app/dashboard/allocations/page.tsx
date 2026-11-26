import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { AllocationsView, AllocationRow } from "@/components/allocations-view";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Allocations",
};

export default async function AllocationsPage() {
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

  if (userRole === "citizen") {
    redirect("/dashboard");
  }

  let query = supabase
    .from("allocations")
    .select(
      `
      id,
      incident_id,
      kind,
      resource_type_id,
      quantity,
      shelter_id,
      team_id,
      from_taluka_id,
      status,
      note,
      created_at,
      updated_at,
      incidents (
        id,
        title,
        type,
        severity,
        status,
        talukas (
          id,
          name,
          district_id,
          districts (id, name)
        )
      ),
      resource_types (id, name, unit),
      shelters (id, name, address, status),
      rescue_teams (id, name, speciality, status),
      from_taluka:talukas!allocations_from_taluka_id_fkey (
        id,
        name,
        districts (id, name)
      )
    `
    )
    .order("created_at", { ascending: false });

  if (userRole === "volunteer" && user) {
    const [{ data: memberships }, { data: ledTeams }] = await Promise.all([
      supabase.from("team_members").select("team_id").eq("user_id", user.id),
      supabase
        .from("rescue_teams")
        .select("id")
        .eq("lead_user_id", user.id)
        .eq("is_active", true),
    ]);
    const teamIds = Array.from(
      new Set([
        ...(memberships || []).map((m) => m.team_id),
        ...(ledTeams || []).map((t) => t.id),
      ])
    );
    if (teamIds.length > 0) {
      query = query.in("team_id", teamIds);
    } else {
      query = query.eq("id", "00000000-0000-0000-0000-000000000000");
    }
  }

  const [{ data: allocations }, { data: districts }] = await Promise.all([
    query,
    supabase.from("districts").select("id, name").order("name", { ascending: true }),
  ]);

  return (
    <AllocationsView
      initialAllocations={(allocations as unknown as AllocationRow[]) || []}
      districts={districts || []}
      userRole={userRole}
    />
  );
}
