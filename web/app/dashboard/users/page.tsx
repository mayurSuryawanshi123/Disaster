import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getVerifiedUserContext,
  hasPermission,
  isDistrictInCtxScope,
  isGlobalScopeActor,
  isShelterInCtxScope,
  isTalukaInCtxScope,
  isTeamInCtxScope,
} from "@/lib/auth-server";
import { UsersTableView } from "@/components/users-table-view";

export const metadata: Metadata = {
  title: "Users & Roles — DisasterOps",
};

export default async function DashboardUsersPage() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }

  const canRead = hasPermission(ctx, "users.view") || ctx.role === "officer";
  if (!canRead) {
    redirect("/dashboard");
  }

  const canCreateStaff = hasPermission(ctx, "users.manage_roles");

  const [{ data: districts }, { data: talukas }, { data: shelters }, { data: teams }] =
    await Promise.all([
      ctx.supabase.from("districts").select("id, name").order("name", { ascending: true }),
      ctx.supabase
        .from("talukas")
        .select("id, name, district_id")
        .order("name", { ascending: true }),
      canCreateStaff
        ? ctx.supabase
            .from("shelters")
            .select("id, name, taluka_id, talukas(district_id)")
            .eq("is_active", true)
            .order("name", { ascending: true })
        : Promise.resolve({ data: [] }),
      canCreateStaff
        ? ctx.supabase
            .from("rescue_teams")
            .select("id, name, taluka_id, talukas(district_id)")
            .eq("is_active", true)
            .order("name", { ascending: true })
        : Promise.resolve({ data: [] }),
    ]);

  const isGlobal = isGlobalScopeActor(ctx);
  const availDistricts = isGlobal
    ? districts || []
    : (districts || []).filter((d) => isDistrictInCtxScope(ctx, d.id));
  const availTalukas = isGlobal
    ? talukas || []
    : (talukas || []).filter((t) => isTalukaInCtxScope(ctx, t.id, t.district_id));
  const availShelters = isGlobal
    ? (shelters || []).map((s) => ({ id: s.id, name: s.name, taluka_id: s.taluka_id }))
    : (shelters || [])
        .filter((s) => {
          const d = (s.talukas as unknown as { district_id?: string } | null)?.district_id;
          return isShelterInCtxScope(ctx, s.id, s.taluka_id, d);
        })
        .map((s) => ({ id: s.id, name: s.name, taluka_id: s.taluka_id }));
  const availTeams = isGlobal
    ? (teams || []).map((t) => ({ id: t.id, name: t.name, taluka_id: t.taluka_id }))
    : (teams || [])
        .filter((t) => {
          const d = (t.talukas as unknown as { district_id?: string } | null)?.district_id;
          return isTeamInCtxScope(ctx, t.id, t.taluka_id, d);
        })
        .map((t) => ({ id: t.id, name: t.name, taluka_id: t.taluka_id }));

  return (
    <UsersTableView
      districts={districts || []}
      actorRole={ctx.role}
      canCreateStaff={canCreateStaff}
      scopeOptions={{
        districts: availDistricts,
        talukas: availTalukas,
        shelters: availShelters,
        teams: availTeams,
      }}
    />
  );
}
