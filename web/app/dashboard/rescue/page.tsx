import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { RescueTasksView } from "@/components/rescue-tasks-view";
import { AllocationRow } from "@/components/allocations-view";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Rescue Operations",
};

export default async function RescueOpsPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let role: UserRole = "volunteer";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile) {
      role = profile.role as UserRole;
    }
  }

  let teamNames: string[] = [];
  let teamIds: string[] = [];

  if (user) {
    const [{ data: memberships }, { data: ledTeams }] = await Promise.all([
      supabase
        .from("team_members")
        .select("team_id, rescue_teams(id, name)")
        .eq("user_id", user.id),
      supabase
        .from("rescue_teams")
        .select("id, name")
        .eq("lead_user_id", user.id)
        .eq("is_active", true),
    ]);

    const nameSet = new Set<string>();
    const idSet = new Set<string>();
    for (const m of memberships || []) {
      idSet.add(m.team_id);
      const rt = m.rescue_teams as unknown as { name?: string } | null;
      if (rt?.name) nameSet.add(rt.name);
    }
    for (const lt of ledTeams || []) {
      idSet.add(lt.id);
      nameSet.add(lt.name);
    }
    teamIds = Array.from(idSet);
    teamNames = Array.from(nameSet);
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
        talukas (id, name, district_id, districts (id, name))
      ),
      resource_types (id, name, unit),
      shelters (id, name, address, status),
      rescue_teams (id, name, speciality, status),
      from_taluka:talukas!allocations_from_taluka_id_fkey (id, name, districts (id, name))
    `
    )
    .order("created_at", { ascending: false });

  if (role === "volunteer") {
    if (teamIds.length > 0) {
      query = query.in("team_id", teamIds);
    } else {
      query = query.eq("id", "00000000-0000-0000-0000-000000000000");
    }
  } else {
    query = query.eq("kind", "team");
  }

  const { data: tasks } = await query;

  return (
    <RescueTasksView
      initialTasks={(tasks as unknown as AllocationRow[]) || []}
      userRole={role}
      teamNames={teamNames}
    />
  );
}
