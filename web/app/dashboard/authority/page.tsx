import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  getVerifiedUserContext,
  isGlobalScopeActor,
  isShelterInCtxScope,
  isTalukaInCtxScope,
  isTeamInCtxScope,
} from "@/lib/auth-server";
import {
  AuthorityCommandView,
  type AuthorityAlertRow,
  type AuthorityIncidentRow,
  type AuthorityIngestionRow,
  type AuthorityShelterRow,
  type AuthorityStockRow,
  type AuthorityTeamRow,
  type PendingAllocationRow,
} from "@/components/authority-command-view";
import { ALL_ROLES } from "@/lib/permissions";
import { isTaskOverdue, type TaskPriority, type TaskStatus } from "@/lib/tasks";

export const metadata: Metadata = {
  title: "Authority Command — DisasterOps",
};

export default async function AuthorityPage() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }
  if (ctx.role !== "authority" && ctx.role !== "admin") {
    redirect("/dashboard");
  }

  const [
    { data: districts },
    { data: talukas },
    { data: allocs },
    { data: alertEvents },
    { data: alerts },
    { data: incidents },
    { data: shelters },
    { data: stockRows },
    { data: teams },
    { data: tasks },
    { data: profiles },
    { data: ingestionRuns },
  ] = await Promise.all([
    ctx.supabase.from("districts").select("id, name").order("name", { ascending: true }),
    ctx.supabase.from("talukas").select("id, name, district_id").order("name", { ascending: true }),
    ctx.supabase
      .from("allocations")
      .select(
        `
        id, kind, quantity, note, created_at, status,
        incidents (id, title, taluka_id, talukas(district_id)),
        resource_types (name, unit),
        shelters (name),
        rescue_teams (name)
      `
      )
      .eq("status", "requested")
      .order("created_at", { ascending: true })
      .limit(25),
    ctx.supabase
      .from("alert_events")
      .select("id, taluka_id, status")
      .eq("status", "pending"),
    ctx.supabase
      .from("alerts")
      .select("id, disaster_type, level, title, taluka_ids, valid_until, status, source, created_at")
      .eq("status", "sent")
      .order("created_at", { ascending: false })
      .limit(20),
    ctx.supabase
      .from("incidents")
      .select(
        "id, title, type, severity, status, is_guest, created_at, taluka_id, talukas(id, name, district_id)"
      )
      .in("status", ["reported", "verified", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(30),
    ctx.supabase
      .from("shelters")
      .select("id, name, taluka_id, capacity, current_occupancy, status, talukas(name, district_id)")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    ctx.supabase
      .from("resource_stock")
      .select(
        "id, quantity_available, taluka_id, resource_types(name, unit), talukas(name, district_id)"
      )
      .lt("quantity_available", 20)
      .order("quantity_available", { ascending: true })
      .limit(25),
    ctx.supabase
      .from("rescue_teams")
      .select("id, name, speciality, status, member_count, taluka_id, talukas(name, district_id)")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    ctx.supabase
      .from("tasks")
      .select("id, title, priority, status, due_at, taluka_id, talukas(district_id)")
      .not("due_at", "is", null)
      .order("due_at", { ascending: true })
      .limit(40),
    ctx.supabase
      .from("profiles")
      .select("id, role, is_active")
      .eq("is_active", true),
    ctx.supabase
      .from("ingestion_runs")
      .select("id, started_at, finished_at, status, talukas_ok, talukas_failed, error")
      .order("started_at", { ascending: false })
      .limit(8),
  ]);

  const scopeLabel = isGlobalScopeActor(ctx)
    ? "Pune Division (All 5 Districts)"
    : ctx.scopes
        .map((s) => districts?.find((d) => d.id === s.district_id)?.name)
        .filter(Boolean)
        .join(", ") || "Assigned Scope";

  const scopedPendingAllocs = ((allocs as unknown as PendingAllocationRow[]) || []).filter(
    (a) => {
      const inc = a.incidents as unknown as {
        taluka_id?: string;
        talukas?: { district_id?: string } | null;
      } | null;
      return !inc?.taluka_id || isTalukaInCtxScope(ctx, inc.taluka_id, inc.talukas?.district_id);
    }
  );

  const pendingAlertCount = (alertEvents || []).filter((e) =>
    isTalukaInCtxScope(ctx, e.taluka_id)
  ).length;

  const scopedAlerts = ((alerts as unknown as AuthorityAlertRow[]) || []).filter(
    (a) =>
      isGlobalScopeActor(ctx) ||
      (a.taluka_ids || []).some((tid) => isTalukaInCtxScope(ctx, tid))
  );

  const scopedIncidents = ((incidents as unknown as AuthorityIncidentRow[]) || []).filter((inc) =>
    isTalukaInCtxScope(ctx, inc.taluka_id, inc.talukas?.district_id)
  );

  const scopedShelters = ((shelters as unknown as AuthorityShelterRow[]) || []).filter((s) =>
    isShelterInCtxScope(ctx, s.id, s.taluka_id, s.talukas?.district_id)
  );

  const scopedLowStock = ((stockRows as unknown as AuthorityStockRow[]) || []).filter((st) =>
    isTalukaInCtxScope(ctx, st.taluka_id, st.talukas?.district_id)
  );

  const scopedTeams = ((teams as unknown as AuthorityTeamRow[]) || []).filter((tm) =>
    isTeamInCtxScope(ctx, tm.id, tm.taluka_id, tm.talukas?.district_id)
  );

  const overdueTasks = (tasks || [])
    .filter(
      (t) =>
        isTalukaInCtxScope(
          ctx,
          t.taluka_id,
          (t.talukas as unknown as { district_id?: string } | null)?.district_id
        ) && isTaskOverdue(t.due_at, t.status as TaskStatus)
    )
    .map((t) => ({
      id: t.id,
      title: t.title,
      priority: t.priority as TaskPriority,
      status: t.status as TaskStatus,
      due_at: t.due_at,
    }));

  const countMap: Record<string, number> = {};
  for (const r of ALL_ROLES) countMap[r] = 0;
  for (const p of profiles || []) {
    if (ctx.role !== "admin" && p.role === "admin") continue;
    countMap[p.role] = (countMap[p.role] || 0) + 1;
  }

  const isGlobal = isGlobalScopeActor(ctx);
  const scopeOptions = {
    districts: isGlobal
      ? districts || []
      : (districts || []).filter((d) => isTalukaInCtxScope(ctx, null, d.id) || ctx.scopes.some((s) => s.district_id === d.id)),
    talukas: isGlobal
      ? talukas || []
      : (talukas || []).filter((t) => isTalukaInCtxScope(ctx, t.id, t.district_id)),
    shelters: scopedShelters.map((s) => ({ id: s.id, name: s.name, taluka_id: s.taluka_id })),
    teams: scopedTeams.map((tm) => ({ id: tm.id, name: tm.name, taluka_id: tm.taluka_id })),
  };

  return (
    <AuthorityCommandView
      role={ctx.role}
      scopeLabel={scopeLabel}
      pendingAllocations={scopedPendingAllocs}
      pendingAlertEventsCount={pendingAlertCount}
      activeAlerts={scopedAlerts}
      activeIncidents={scopedIncidents}
      shelters={scopedShelters}
      lowStockItems={scopedLowStock}
      rescueTeams={scopedTeams}
      overdueTasks={overdueTasks}
      staffCounts={ALL_ROLES.filter((r) => ctx.role === "admin" || r !== "admin").map((r) => ({
        role: r,
        count: countMap[r] || 0,
      }))}
      ingestionRuns={(ingestionRuns as AuthorityIngestionRow[]) || []}
      scopeOptions={scopeOptions}
    />
  );
}
