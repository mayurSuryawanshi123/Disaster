import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getVerifiedUserContext,
  hasPermission,
  isTalukaInCtxScope,
  isTeamInCtxScope,
} from "@/lib/auth-server";
import { RescueOpsView, type ScopedTeamItem } from "@/components/rescue-ops-view";
import type { TaskStatus } from "@/lib/tasks";

export const metadata: Metadata = {
  title: "Rescue Operations — DisasterOps",
};

export default async function RescueOpsPage() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }

  if (!hasPermission(ctx, "teams.manage")) {
    redirect("/dashboard");
  }

  const [{ data: teams }, { data: members }, { data: volunteers }, { data: incidents }, { data: tasks }] =
    await Promise.all([
      ctx.supabase
        .from("rescue_teams")
        .select(
          `
          id, name, taluka_id, member_count, speciality, status, lat, lon,
          talukas (id, name, district_id, districts (id, name))
        `
        )
        .eq("is_active", true)
        .order("name", { ascending: true }),
      ctx.supabase.from("team_members").select("team_id, user_id"),
      ctx.supabase
        .from("profiles")
        .select("id, full_name, taluka_id, talukas(district_id)")
        .eq("role", "volunteer")
        .eq("is_active", true)
        .order("full_name", { ascending: true }),
      ctx.supabase
        .from("incidents")
        .select("id, title, taluka_id, status, talukas(district_id)")
        .in("status", ["verified", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(25),
      ctx.supabase
        .from("tasks")
        .select("id, title, status, assigned_team")
        .not("assigned_team", "is", null)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

  const volMap = new Map(
    (volunteers || []).map((v) => [v.id, v.full_name || "Volunteer"])
  );

  const scopedTeams: ScopedTeamItem[] = ((teams as unknown as ScopedTeamItem[]) || [])
    .filter((t) => isTeamInCtxScope(ctx, t.id, t.taluka_id, t.talukas?.district_id))
    .map((t) => ({
      ...t,
      members: (members || [])
        .filter((m) => m.team_id === t.id)
        .map((m) => ({
          user_id: m.user_id,
          full_name: volMap.get(m.user_id) || "Volunteer",
          role: "volunteer",
        })),
    }));

  const scopedTeamIds = new Set(scopedTeams.map((t) => t.id));
  const scopedVolunteers = (volunteers || [])
    .filter((v) => {
      if (!v.taluka_id) return true;
      const d = (v.talukas as unknown as { district_id?: string } | null)?.district_id;
      return isTalukaInCtxScope(ctx, v.taluka_id, d);
    })
    .map((v) => ({ id: v.id, full_name: v.full_name || "Volunteer" }));

  const scopedIncidents = (incidents || [])
    .filter((i) => {
      const d = (i.talukas as unknown as { district_id?: string } | null)?.district_id;
      return isTalukaInCtxScope(ctx, i.taluka_id, d);
    })
    .map((i) => ({ id: i.id, title: i.title }));

  const teamTasks = (tasks || [])
    .filter((t) => t.assigned_team && scopedTeamIds.has(t.assigned_team))
    .map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status as TaskStatus,
      assigned_team: t.assigned_team,
    }));

  return (
    <RescueOpsView
      initialTeams={scopedTeams}
      volunteers={scopedVolunteers}
      incidents={scopedIncidents}
      teamTasks={teamTasks}
    />
  );
}
