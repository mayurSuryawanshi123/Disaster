import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { updateAllocationStatusSchema } from "@/lib/resources";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (ctx.role === "citizen") {
    return NextResponse.json(
      { error: "Forbidden: citizens cannot access allocations API." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid allocation ID." }, { status: 400 });
  }

  const { data: allocation, error } = await ctx.supabase
    .from("allocations")
    .select(
      `
      *,
      incidents (
        id,
        title,
        type,
        severity,
        status,
        talukas (id, name, district_id, districts (id, name))
      ),
      resource_types (id, name, unit, category),
      shelters (id, name, address, status, capacity, current_occupancy),
      rescue_teams (id, name, speciality, status, member_count),
      from_taluka:talukas!allocations_from_taluka_id_fkey (id, name, districts (id, name))
    `
    )
    .eq("id", params.id)
    .single();

  if (error || !allocation) {
    return NextResponse.json({ error: "Allocation not found or forbidden." }, { status: 404 });
  }

  if (ctx.role === "volunteer") {
    if (!allocation.team_id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const [{ data: membership }, { data: teamLead }] = await Promise.all([
      ctx.supabase
        .from("team_members")
        .select("team_id")
        .eq("team_id", allocation.team_id)
        .eq("user_id", ctx.userId)
        .maybeSingle(),
      ctx.supabase
        .from("rescue_teams")
        .select("id")
        .eq("id", allocation.team_id)
        .eq("lead_user_id", ctx.userId)
        .maybeSingle(),
    ]);
    if (!membership && !teamLead) {
      return NextResponse.json(
        { error: "Forbidden: you can only view allocations assigned to your team." },
        { status: 403 }
      );
    }
  }

  const { data: events } = await ctx.supabase
    .from("allocation_events")
    .select("*")
    .eq("allocation_id", params.id)
    .order("created_at", { ascending: true });

  return NextResponse.json({
    allocation,
    events: events || [],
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
    return NextResponse.json(
      { error: "Forbidden: citizens cannot modify allocations." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid allocation ID." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateAllocationStatusSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid status transition payload." },
      { status: 400 }
    );
  }

  const { status, note } = parsed.data;

  // All role checks, forward-only checks, row locks, stock checks, and audit/event logging
  // are executed atomically inside the database SECURITY DEFINER function.
  const { data, error } = await ctx.supabase.rpc("advance_allocation_status", {
    p_allocation_id: params.id,
    p_new_status: status,
    p_note: note || null,
  });

  if (error) {
    const msg = error.message || "Failed to update allocation status.";
    const lower = msg.toLowerCase();
    const httpStatus = lower.includes("forbidden")
      ? 403
      : lower.includes("not found")
        ? 404
        : 400;
    return NextResponse.json({ error: msg }, { status: httpStatus });
  }

  return NextResponse.json({ allocation: data });
}
