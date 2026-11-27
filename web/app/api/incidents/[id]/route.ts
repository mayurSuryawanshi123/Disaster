import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getVerifiedUserContext,
  hasPermission,
  isTalukaInCtxScope,
} from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import { updateIncidentStatusSchema } from "@/lib/incidents";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid incident ID." }, { status: 400 });
  }

  const { data: incident, error } = await ctx.supabase
    .from("incidents")
    .select(
      `
      *,
      talukas (
        id,
        name,
        is_ghat,
        river_basin,
        seismic_zone,
        elevation_m,
        districts (
          id,
          name
        )
      )
    `
    )
    .eq("id", params.id)
    .single();

  if (error || !incident) {
    return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  }

  if (ctx.role === "citizen" && incident.reporter_id !== ctx.userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: updates } = await ctx.supabase
    .from("incident_updates")
    .select("*")
    .eq("incident_id", params.id)
    .order("created_at", { ascending: true });

  return NextResponse.json({
    incident,
    updates: updates || [],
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

  // Strict server-side RBAC + scope check: never trust client UI
  if (!hasPermission(ctx, "incidents.verify")) {
    return NextResponse.json(
      { error: "Forbidden: incidents.verify permission required." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid incident ID." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateIncidentStatusSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Invalid status update payload.",
      },
      { status: 400 }
    );
  }

  const { status: newStatus, note } = parsed.data;

  // Fetch existing incident to capture old_status & scope
  const { data: existing, error: fetchError } = await ctx.supabase
    .from("incidents")
    .select("id, status, taluka_id, talukas(district_id)")
    .eq("id", params.id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  }

  const incDistrictId =
    (existing.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isTalukaInCtxScope(ctx, existing.taluka_id, incDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: incident is outside your assigned district/taluka scope." },
      { status: 403 }
    );
  }

  const oldStatus = existing.status;

  // 1. Update incident status
  const { data: updated, error: updateError } = await ctx.supabase
    .from("incidents")
    .update({ status: newStatus })
    .eq("id", params.id)
    .select()
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to update incident status." },
      { status: 500 }
    );
  }

  // 2. Insert incident_updates timeline entry
  const { data: updateRow, error: timelineError } = await ctx.supabase
    .from("incident_updates")
    .insert({
      incident_id: params.id,
      user_id: ctx.userId,
      old_status: oldStatus,
      new_status: newStatus,
      note: note || null,
    })
    .select()
    .single();

  if (timelineError) {
    return NextResponse.json(
      { error: `Status updated, but failed to log update timeline: ${timelineError.message}` },
      { status: 500 }
    );
  }

  // 3. Write audit log via service-role helper
  try {
    await writeAuditLog({
      userId: ctx.userId,
      action: "incident.status_changed",
      entity: "incident",
      entityId: params.id,
      details: {
        old_status: oldStatus,
        new_status: newStatus,
        note: note || null,
        actor_role: ctx.role,
      },
    });
  } catch (auditErr: unknown) {
    const msg =
      auditErr instanceof Error ? auditErr.message : "Audit log write failed.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  return NextResponse.json({
    incident: updated,
    update: updateRow,
  });
}
