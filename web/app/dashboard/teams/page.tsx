import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { fetchTeamDirectory } from "@/lib/backend-internal";
import { TeamsView, RescueTeamRow, VolunteerOption } from "@/components/teams-view";
import { roleHasPermission } from "@/lib/permissions";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Rescue Teams",
};

export default async function TeamsPage() {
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

  const [{ data: teams }, { data: districts }, { data: talukas }] = await Promise.all([
    supabase
      .from("rescue_teams")
      .select(
        `
        id,
        name,
        taluka_id,
        lead_user_id,
        member_count,
        speciality,
        status,
        lat,
        lon,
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

  const canAssignVolunteers =
    roleHasPermission(userRole, "teams.manage") || roleHasPermission(userRole, "teams.assign");
  const teamIds = (teams || []).map((t) => t.id);
  const { members, volunteers: dirVolunteers } = user
    ? await fetchTeamDirectory(
        user.id,
        teamIds,
        canAssignVolunteers
      )
    : { members: [], volunteers: [] };

  const membersMap = new Map<
    string,
    Array<{ user_id: string; full_name: string; phone: string; role: string }>
  >();

  for (const m of members) {
    const list = membersMap.get(m.team_id) || [];
    list.push({
      user_id: m.user_id,
      full_name: m.full_name,
      phone: userRole === "volunteer" ? "" : m.phone,
      role: m.role,
    });
    membersMap.set(m.team_id, list);
  }

  const volunteers: VolunteerOption[] = canAssignVolunteers ? dirVolunteers : [];

  const enrichedTeams: RescueTeamRow[] = (teams || []).map((t) => ({
    ...(t as unknown as Omit<RescueTeamRow, "members">),
    members: membersMap.get(t.id) || [],
  }));

  return (
    <TeamsView
      initialTeams={enrichedTeams}
      initialVolunteers={volunteers}
      districts={districts || []}
      talukas={talukas || []}
      userRole={userRole}
    />
  );
}
