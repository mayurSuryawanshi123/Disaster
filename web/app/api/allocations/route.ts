import { NextResponse } from "next/server";
import {
  getVerifiedUserContext,
  hasPermission,
  isTalukaInCtxScope,
} from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import {
  ALLOCATION_KINDS,
  ALLOCATION_STATUSES,
  AllocationKind,
  AllocationStatus,
  createAllocationSchema,
} from "@/lib/resources";

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Citizens cannot access allocations endpoint
  if (ctx.role === "citizen") {
    return NextResponse.json(
      { error: "Forbidden: allocations are restricted to responders and authorities." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status") || "";
  const kindParam = searchParams.get("kind") || "";
  const districtId = searchParams.get("district_id") || "";
  const incidentId = searchParams.get("incident_id") || "";

  let volunteerTeamIds: string[] | null = null;
  if (ctx.role === "volunteer") {
    const [{ data: memberships }, { data: ledTeams }] = await Promise.all([
      ctx.supabase
        .from("team_members")
        .select("team_id")
        .eq("user_id", ctx.userId),
      ctx.supabase
        .from("rescue_teams")
        .select("id")
        .eq("lead_user_id", ctx.userId)
        .eq("is_active", true),
    ]);

    volunteerTeamIds = Array.from(
      new Set([
        ...(memberships || []).map((m) => m.team_id),
        ...(ledTeams || []).map((t) => t.id),
      ])
    );

    if (volunteerTeamIds.length === 0) {
      return NextResponse.json({ allocations: [] });
    }
  }

  let query = ctx.supabase
    .from("allocations")
    .select(
      `
      id,
      incident_id,
      kind,
      resource_type_id,
      quantity,
      shelter_id,
      team_id,
      from_taluka_id,
      status,
      requested_by,
      approved_by,
      note,
      created_at,
      updated_at,
      incidents (
        id,
        title,
        type,
        severity,
        status,
        taluka_id,
        talukas (
          id,
          name,
          district_id,
          districts (id, name)
        )
      ),
      resource_types (id, name, unit, category),
      shelters (
        id,
        name,
        address,
        status,
        capacity,
        current_occupancy,
        talukas (id, name, district_id, districts (id, name))
      ),
      rescue_teams (
        id,
        name,
        speciality,
        status,
        member_count,
        talukas (id, name, district_id, districts (id, name))
      ),
      from_taluka:talukas!allocations_from_taluka_id_fkey (
        id,
        name,
        district_id,
        districts (id, name)
      )
    `
    )
    .order("created_at", { ascending: false });

  if (volunteerTeamIds) {
    query = query.in("team_id", volunteerTeamIds);
  }

  if (statusParam && (ALLOCATION_STATUSES as readonly string[]).includes(statusParam)) {
    query = query.eq("status", statusParam as AllocationStatus);
  }

  if (kindParam && (ALLOCATION_KINDS as readonly string[]).includes(kindParam)) {
    query = query.eq("kind", kindParam as AllocationKind);
  }

  if (incidentId) {
    query = query.eq("incident_id", incidentId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let rows = data || [];
  if (districtId) {
    rows = rows.filter((r) => {
      const inc = r.incidents as unknown as {
        talukas?: { district_id?: string } | null;
      } | null;
      return inc?.talukas?.district_id === districtId;
    });
  }

  return NextResponse.json({ allocations: rows });
}

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const canRequestOrApprove =
    hasPermission(ctx, "resources.approve") ||
    hasPermission(ctx, "resources.request") ||
    hasPermission(ctx, "teams.assign");

  if (!canRequestOrApprove) {
    return NextResponse.json(
      { error: "Forbidden: resources.request or resources.approve permission required." },
      { status: 403 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createAllocationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;

  // Verify incident exists & falls within actor's scope
  const { data: incident } = await ctx.supabase
    .from("incidents")
    .select("id, title, status, taluka_id, talukas(district_id)")
    .eq("id", input.incident_id)
    .single();

  if (!incident) {
    return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  }

  const incDistrictId =
    (incident.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isTalukaInCtxScope(ctx, incident.taluka_id, incDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: target incident is outside your assigned scope." },
      { status: 403 }
    );
  }

  const insertPayload: Record<string, unknown> = {
    incident_id: input.incident_id,
    kind: input.kind,
    resource_type_id: input.kind === "resource" ? input.resource_type_id : null,
    quantity:
      input.kind === "resource"
        ? input.quantity
        : input.kind === "shelter" && input.quantity
          ? input.quantity
          : null,
    from_taluka_id: input.kind === "resource" ? input.from_taluka_id : null,
    shelter_id: input.kind === "shelter" ? input.shelter_id : null,
    team_id: input.kind === "team" ? input.team_id : null,
    status: "requested",
    requested_by: ctx.userId,
    note: input.note || null,
  };

  if (input.kind === "shelter" && input.shelter_id) {
    const { data: shelter } = await ctx.supabase
      .from("shelters")
      .select("id, is_active, status")
      .eq("id", input.shelter_id)
      .single();
    if (!shelter || !shelter.is_active) {
      return NextResponse.json({ error: "Selected shelter not found or inactive." }, { status: 400 });
    }
    if (shelter.status === "closed") {
      return NextResponse.json({ error: "Selected shelter is closed." }, { status: 400 });
    }
  }

  if (input.kind === "team" && input.team_id) {
    const { data: team } = await ctx.supabase
      .from("rescue_teams")
      .select("id, is_active, status")
      .eq("id", input.team_id)
      .single();
    if (!team || !team.is_active) {
      return NextResponse.json({ error: "Selected rescue team not found or inactive." }, { status: 400 });
    }
  }

  const { data: created, error: insertErr } = await ctx.supabase
    .from("allocations")
    .insert(insertPayload)
    .select()
    .single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: insertErr?.message || "Failed to create allocation request." },
      { status: 500 }
    );
  }

  const { error: eventErr } = await ctx.supabase.from("allocation_events").insert({
    allocation_id: created.id,
    user_id: ctx.userId,
    old_status: null,
    new_status: "requested",
    note: input.note || `Allocation requested (${input.kind})`,
  });

  if (eventErr) {
    return NextResponse.json(
      { error: `Allocation created, but failed to log event: ${eventErr.message}` },
      { status: 500 }
    );
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "allocation.requested",
    entity: "allocation",
    entityId: created.id,
    details: {
      before: null,
      after: created,
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ allocation: created }, { status: 201 });
}
