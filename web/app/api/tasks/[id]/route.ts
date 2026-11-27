import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { taskActionSchema } from "@/lib/tasks";

const uuidSchema = z.string().uuid();

function mapRpcStatus(msg: string): number {
  const lower = (msg || "").toLowerCase();
  if (lower.includes("forbidden")) return 403;
  if (lower.includes("unauthorized")) return 401;
  if (lower.includes("not found")) return 404;
  return 400;
}

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role === "citizen") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid task ID." }, { status: 400 });
  }

  const { data: task, error } = await ctx.supabase
    .from("tasks")
    .select(
      `
      *,
      talukas (id, name, lat, lon, district_id, districts (id, name)),
      shelters (id, name, address, status, capacity, current_occupancy),
      rescue_teams (id, name, status, speciality),
      incidents (id, title, type, severity, status, lat, lon, talukas (id, name, lat, lon, districts (id, name))),
      allocations (id, kind, status, quantity)
    `
    )
    .eq("id", params.id)
    .single();

  if (error || !task) {
    return NextResponse.json({ error: "Task not found or forbidden." }, { status: 404 });
  }

  const { data: events } = await ctx.supabase
    .from("task_events")
    .select("*")
    .eq("task_id", params.id)
    .order("created_at", { ascending: true });

  const userIds = Array.from(
    new Set(
      [
        task.assigned_to,
        task.created_by,
        ...(events || []).map((e) => e.user_id),
      ].filter((v): v is string => Boolean(v))
    )
  );

  const userMap: Record<string, { full_name: string; role: string }> = {};
  if (userIds.length > 0) {
    const { data: profs } = await ctx.supabase
      .from("profiles")
      .select("id, full_name, role")
      .in("id", userIds);
    for (const p of profs || []) {
      userMap[p.id] = { full_name: p.full_name || "Staff", role: p.role };
    }
  }

  return NextResponse.json({
    task,
    events: (events || []).map((e) => ({
      ...e,
      actor_profile: e.user_id ? userMap[e.user_id] || null : null,
    })),
    profiles: userMap,
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role === "citizen") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid task ID." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = taskActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid task action payload." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  if (input.action === "transition") {
    const { data, error } = await ctx.supabase.rpc("transition_task_status_guarded", {
      p_task_id: params.id,
      p_new_status: input.status,
      p_note: input.note || null,
    });
    if (error) {
      return NextResponse.json(
        { error: error.message || "Workflow transition rejected." },
        { status: mapRpcStatus(error.message) }
      );
    }
    return NextResponse.json({ task: data });
  }

  if (input.action === "assign") {
    const { data, error } = await ctx.supabase.rpc("assign_task_guarded", {
      p_task_id: params.id,
      p_assigned_to: input.assigned_to ?? null,
      p_assigned_team: input.assigned_team ?? null,
      p_note: input.note || null,
    });
    if (error) {
      return NextResponse.json(
        { error: error.message || "Assignment rejected." },
        { status: mapRpcStatus(error.message) }
      );
    }
    return NextResponse.json({ task: data });
  }

  const { data: eventRow, error: commentErr } = await ctx.supabase.rpc(
    "add_task_comment_guarded",
    {
      p_task_id: params.id,
      p_note: input.note,
    }
  );
  if (commentErr) {
    return NextResponse.json(
      { error: commentErr.message || "Failed to add comment." },
      { status: mapRpcStatus(commentErr.message) }
    );
  }
  return NextResponse.json({ event: eventRow });
}
