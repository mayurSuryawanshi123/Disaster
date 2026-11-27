import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getVerifiedUserContext,
  hasPermission,
  isShelterInCtxScope,
  isTalukaInCtxScope,
  isTeamInCtxScope,
} from "@/lib/auth-server";
import { TaskCreateForm } from "@/components/task-create-form";

export const metadata: Metadata = {
  title: "New Task — DisasterOps",
};

export default async function NewTaskPage({
  searchParams,
}: {
  searchParams: {
    incident_id?: string;
    shelter_id?: string;
    team_id?: string;
    taluka_id?: string;
    type?: string;
    title?: string;
  };
}) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }

  if (!hasPermission(ctx, "tasks.create")) {
    redirect("/dashboard/my-tasks");
  }

  const [{ data: talukas }, { data: shelters }, { data: teams }, { data: profiles }] =
    await Promise.all([
      ctx.supabase
        .from("talukas")
        .select("id, name, district_id")
        .order("name", { ascending: true }),
      ctx.supabase
        .from("shelters")
        .select("id, name, taluka_id, talukas(district_id)")
        .eq("is_active", true)
        .order("name", { ascending: true }),
      ctx.supabase
        .from("rescue_teams")
        .select("id, name, taluka_id, talukas(district_id)")
        .eq("is_active", true)
        .order("name", { ascending: true }),
      ctx.supabase
        .from("profiles")
        .select("id, full_name, role, taluka_id, talukas(district_id)")
        .in("role", ["volunteer", "shelter_manager", "rescue_manager", "officer", "authority"])
        .eq("is_active", true)
        .order("full_name", { ascending: true }),
    ]);

  const scopedTalukas = (talukas || []).filter((t) =>
    isTalukaInCtxScope(ctx, t.id, t.district_id)
  );
  const scopedShelters = (shelters || [])
    .filter((s) => {
      const d = (s.talukas as unknown as { district_id?: string } | null)?.district_id;
      return isShelterInCtxScope(ctx, s.id, s.taluka_id, d);
    })
    .map((s) => ({ id: s.id, name: s.name, taluka_id: s.taluka_id }));

  const scopedTeams = (teams || [])
    .filter((t) => {
      const d = (t.talukas as unknown as { district_id?: string } | null)?.district_id;
      return isTeamInCtxScope(ctx, t.id, t.taluka_id, d);
    })
    .map((t) => ({ id: t.id, name: t.name, taluka_id: t.taluka_id }));

  const candidates = (profiles || []).map((p) => ({
    id: p.id,
    full_name: p.full_name || "Staff",
    role: p.role,
    district_id:
      (p.talukas as unknown as { district_id?: string } | null)?.district_id ?? null,
  }));

  return (
    <TaskCreateForm
      actorRole={ctx.role}
      talukas={scopedTalukas}
      shelters={scopedShelters}
      teams={scopedTeams}
      candidates={candidates}
      prefill={searchParams}
    />
  );
}
