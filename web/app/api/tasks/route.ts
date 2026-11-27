import { NextResponse } from "next/server";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { createTaskSchema, isTaskOverdue, TASK_PRIORITIES, TASK_STATUSES, TASK_TYPES } from "@/lib/tasks";

function mapRpcStatus(msg: string): number {
  const lower = (msg || "").toLowerCase();
  if (lower.includes("forbidden")) return 403;
  if (lower.includes("unauthorized")) return 401;
  if (lower.includes("not found")) return 404;
  return 400;
}

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role === "citizen") {
    return NextResponse.json(
      { error: "Forbidden: tasks are restricted to staff roles." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const mineOnly = searchParams.get("mine") === "true";
  const districtId = searchParams.get("district_id") || "";
  const typeParam = searchParams.get("type") || "";
  const priorityParam = searchParams.get("priority") || "";
  const statusParam = searchParams.get("status") || "";
  const assigneeParam = searchParams.get("assignee_id") || "";
  const overdueOnly = searchParams.get("overdue") === "true";

  let query = ctx.supabase
    .from("tasks")
    .select(
      `
      id,
      title,
      description,
      type,
      priority,
      status,
      incident_id,
      shelter_id,
      allocation_id,
      taluka_id,
      assigned_to,
      assigned_team,
      created_by,
      due_at,
      created_at,
      updated_at,
      completed_at,
      blocked_reason,
      talukas (id, name, district_id, districts (id, name)),
      shelters (id, name),
      rescue_teams (id, name, status),
      incidents (id, title, type, severity, status)
    `
    )
    .order("created_at", { ascending: false });

  if (typeParam && (TASK_TYPES as readonly string[]).includes(typeParam)) {
    query = query.eq("type", typeParam);
  }
  if (priorityParam && (TASK_PRIORITIES as readonly string[]).includes(priorityParam)) {
    query = query.eq("priority", priorityParam);
  }
  if (statusParam && (TASK_STATUSES as readonly string[]).includes(statusParam)) {
    query = query.eq("status", statusParam);
  }
  if (assigneeParam) {
    query = query.eq("assigned_to", assigneeParam);
  }

  if (mineOnly) {
    const [{ data: memberships }, { data: ledTeams }] = await Promise.all([
      ctx.supabase.from("team_members").select("team_id").eq("user_id", ctx.userId),
      ctx.supabase
        .from("rescue_teams")
        .select("id")
        .eq("lead_user_id", ctx.userId)
        .eq("is_active", true),
    ]);
    const myTeamIds = Array.from(
      new Set([
        ...(memberships || []).map((m) => m.team_id),
        ...(ledTeams || []).map((t) => t.id),
      ])
    );
    if (myTeamIds.length > 0) {
      query = query.or(
        `assigned_to.eq.${ctx.userId},assigned_team.in.(${myTeamIds.join(",")})`
      );
    } else {
      query = query.eq("assigned_to", ctx.userId);
    }
  }

  const { data: tasks, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let rows = (tasks || []) as Array<Record<string, unknown>>;

  if (districtId) {
    rows = rows.filter((t) => {
      const taluka = t.talukas as { district_id?: string } | null;
      return taluka?.district_id === districtId;
    });
  }

  if (overdueOnly) {
    rows = rows.filter((t) =>
      isTaskOverdue(
        (t.due_at as string | null) ?? null,
        t.status as (typeof TASK_STATUSES)[number]
      )
    );
  }

  // Enrich assignee display names without returning phone numbers
  const userIds = Array.from(
    new Set(
      rows
        .flatMap((t) => [t.assigned_to as string | null, t.created_by as string | null])
        .filter((v): v is string => Boolean(v))
    )
  );
  const namesMap: Record<string, { full_name: string; role: string }> = {};
  if (userIds.length > 0) {
    const { data: profs } = await ctx.supabase
      .from("profiles")
      .select("id, full_name, role")
      .in("id", userIds);
    for (const p of profs || []) {
      namesMap[p.id] = { full_name: p.full_name || "Staff", role: p.role };
    }
  }

  const enriched = rows.map((r) => ({
    ...r,
    assignee_profile: r.assigned_to ? namesMap[r.assigned_to as string] || null : null,
    creator_profile: r.created_by ? namesMap[r.created_by as string] || null : null,
  }));

  return NextResponse.json({ tasks: enriched });
}

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "tasks.create")) {
    return NextResponse.json(
      { error: "Forbidden: tasks.create permission required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid task payload." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const { data: created, error } = await ctx.supabase.rpc("create_task_guarded", {
    p_title: input.title,
    p_description: input.description || "",
    p_type: input.type,
    p_priority: input.priority,
    p_taluka_id: input.taluka_id,
    p_incident_id: input.incident_id ?? null,
    p_shelter_id: input.shelter_id ?? null,
    p_allocation_id: input.allocation_id ?? null,
    p_assigned_to: input.assigned_to ?? null,
    p_assigned_team: input.assigned_team ?? null,
    p_due_at: input.due_at ? new Date(input.due_at).toISOString() : null,
  });

  if (error) {
    return NextResponse.json(
      { error: error.message || "Failed to create task." },
      { status: mapRpcStatus(error.message) }
    );
  }

  return NextResponse.json({ task: created }, { status: 201 });
}
