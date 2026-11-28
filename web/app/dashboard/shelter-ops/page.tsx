import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getVerifiedUserContext,
  hasPermission,
  isShelterInCtxScope,
  isTalukaInCtxScope,
} from "@/lib/auth-server";
import { ShelterOpsView, type ScopedShelterItem } from "@/components/shelter-ops-view";
import type { TaskStatus } from "@/lib/tasks";

export const metadata: Metadata = {
  title: "Shelter Operations — DisasterOps",
};

export default async function ShelterOpsPage() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }

  if (
    !hasPermission(ctx, "shelters.update_occupancy") &&
    !hasPermission(ctx, "shelters.manage")
  ) {
    redirect("/dashboard");
  }

  const [{ data: shelters }, { data: incidents }, { data: resourceTypes }, { data: talukas }, { data: tasks }] =
    await Promise.all([
      ctx.supabase
        .from("shelters")
        .select(
          `
          id, name, taluka_id, address, capacity, current_occupancy, status,
          has_food, has_water, has_medical,
          talukas (id, name, district_id, districts (id, name))
        `
        )
        .eq("is_active", true)
        .order("name", { ascending: true }),
      ctx.supabase
        .from("incidents")
        .select("id, title, taluka_id, status, talukas(district_id)")
        .in("status", ["verified", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(25),
      ctx.supabase.from("resource_types").select("id, name, unit").order("name", { ascending: true }),
      ctx.supabase.from("talukas").select("id, name, district_id").order("name", { ascending: true }),
      ctx.supabase
        .from("tasks")
        .select("id, title, status, shelter_id, due_at")
        .not("shelter_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

  const scopedShelters = ((shelters as unknown as ScopedShelterItem[]) || []).filter((s) =>
    isShelterInCtxScope(ctx, s.id, s.taluka_id, s.talukas?.district_id)
  );
  const scopedShelterIds = new Set(scopedShelters.map((s) => s.id));

  const scopedIncidents = (incidents || [])
    .filter((i) => {
      const d = (i.talukas as unknown as { district_id?: string } | null)?.district_id;
      return isTalukaInCtxScope(ctx, i.taluka_id, d);
    })
    .map((i) => ({ id: i.id, title: i.title, taluka_id: i.taluka_id }));

  const scopedTalukas = (talukas || [])
    .filter(
      (t) =>
        isTalukaInCtxScope(ctx, t.id, t.district_id) ||
        scopedShelters.some((s) => s.taluka_id === t.id)
    )
    .map((t) => ({ id: t.id, name: t.name }));

  const shelterTasks = (tasks || [])
    .filter((t) => t.shelter_id && scopedShelterIds.has(t.shelter_id))
    .map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status as TaskStatus,
      shelter_id: t.shelter_id,
      due_at: t.due_at,
    }));

  return (
    <ShelterOpsView
      initialShelters={scopedShelters}
      incidents={scopedIncidents}
      resourceTypes={resourceTypes || []}
      talukas={scopedTalukas}
      shelterTasks={shelterTasks}
    />
  );
}
