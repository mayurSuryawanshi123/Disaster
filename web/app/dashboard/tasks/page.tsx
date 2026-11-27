import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { TasksBoardView } from "@/components/tasks-board-view";

export const metadata: Metadata = {
  title: "Operational Tasks — DisasterOps",
};

export default async function TasksPage() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }

  if (!hasPermission(ctx, "tasks.view_all")) {
    redirect("/dashboard/my-tasks");
  }

  const [{ data: districts }, { data: staffProfiles }] = await Promise.all([
    ctx.supabase.from("districts").select("id, name").order("name", { ascending: true }),
    ctx.supabase
      .from("profiles")
      .select("id, full_name, role")
      .in("role", ["volunteer", "shelter_manager", "rescue_manager", "officer", "authority"])
      .eq("is_active", true)
      .order("full_name", { ascending: true }),
  ]);

  return (
    <TasksBoardView
      districts={districts || []}
      assignees={(staffProfiles || []).map((p) => ({
        id: p.id,
        full_name: p.full_name || "Staff",
      }))}
      canCreate={hasPermission(ctx, "tasks.create")}
    />
  );
}
