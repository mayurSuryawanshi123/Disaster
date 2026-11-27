import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { TaskDetailView } from "@/components/task-detail-view";

export const metadata: Metadata = {
  title: "Task Detail — DisasterOps",
};

export default async function TaskDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }
  if (ctx.role === "citizen") {
    redirect("/dashboard");
  }

  const [{ data: memberships }, { data: ledTeams }, { data: profiles }, { data: teams }, { data: taskRow }] =
    await Promise.all([
      ctx.supabase.from("team_members").select("team_id").eq("user_id", ctx.userId),
      ctx.supabase.from("rescue_teams").select("id").eq("lead_user_id", ctx.userId),
      ctx.supabase
        .from("profiles")
        .select("id, full_name, role")
        .in("role", ["volunteer", "shelter_manager", "rescue_manager", "officer", "authority"])
        .eq("is_active", true)
        .order("full_name", { ascending: true }),
      ctx.supabase
        .from("rescue_teams")
        .select("id, name")
        .eq("is_active", true)
        .order("name", { ascending: true }),
      ctx.supabase
        .from("tasks")
        .select("assigned_team")
        .eq("id", params.id)
        .maybeSingle(),
    ]);

  const myTeams = new Set([
    ...(memberships || []).map((m) => m.team_id),
    ...(ledTeams || []).map((t) => t.id),
  ]);
  const isTeamAssignee = Boolean(
    taskRow?.assigned_team && myTeams.has(taskRow.assigned_team)
  );

  return (
    <TaskDetailView
      taskId={params.id}
      actorId={ctx.userId}
      actorCanAssign={hasPermission(ctx, "tasks.assign") || hasPermission(ctx, "teams.assign")}
      actorCanCancel={
        ctx.role === "admin" || ctx.role === "authority" || ctx.role === "officer"
      }
      isTeamAssignee={isTeamAssignee}
      candidates={(profiles || []).map((p) => ({
        id: p.id,
        full_name: p.full_name || "Staff",
        role: p.role,
      }))}
      teams={teams || []}
    />
  );
}
