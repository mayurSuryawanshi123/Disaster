import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getVerifiedUserContext,
  hasPermission,
  isTeamInCtxScope,
} from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import { updateTeamSchema } from "@/lib/resources";

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "teams.manage")) {
    return NextResponse.json(
      { error: "Forbidden: teams.manage permission required." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid team ID." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateTeamSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed." },
      { status: 400 }
    );
  }

  const { data: existing, error: fetchErr } = await ctx.supabase
    .from("rescue_teams")
    .select("*, talukas(district_id)")
    .eq("id", params.id)
    .single();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Rescue team not found." }, { status: 404 });
  }

  const teamDistrictId =
    (existing.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isTeamInCtxScope(ctx, params.id, existing.taluka_id, teamDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: rescue team is outside your assigned scope." },
      { status: 403 }
    );
  }

  const updateFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(parsed.data)) {
    if (v !== undefined) updateFields[k] = v;
  }

  const { data: updated, error: updateErr } = await ctx.supabase
    .from("rescue_teams")
    .update(updateFields)
    .eq("id", params.id)
    .select(
      `
      *,
      talukas (id, name, district_id, districts (id, name))
    `
    )
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || "Failed to update rescue team." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "rescue_team.updated",
    entity: "rescue_team",
    entityId: params.id,
    details: {
      before: existing,
      after: updated,
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ team: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "teams.manage")) {
    return NextResponse.json(
      { error: "Forbidden: teams.manage permission required." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid team ID." }, { status: 400 });
  }

  const { data: existing, error: fetchErr } = await ctx.supabase
    .from("rescue_teams")
    .select("*, talukas(district_id)")
    .eq("id", params.id)
    .single();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Rescue team not found." }, { status: 404 });
  }

  const teamDistrictId =
    (existing.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isTeamInCtxScope(ctx, params.id, existing.taluka_id, teamDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: rescue team is outside your assigned scope." },
      { status: 403 }
    );
  }

  if (existing.status === "deployed") {
    return NextResponse.json(
      { error: "Cannot deactivate a deployed rescue team. Complete or cancel its active allocation first." },
      { status: 409 }
    );
  }

  if (!existing.is_active) {
    return NextResponse.json({ team: existing });
  }

  const { data: updated, error: updateErr } = await ctx.supabase
    .from("rescue_teams")
    .update({ is_active: false, status: "off_duty" })
    .eq("id", params.id)
    .select()
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || "Failed to deactivate rescue team." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "rescue_team.deactivated",
    entity: "rescue_team",
    entityId: params.id,
    details: {
      before: { is_active: existing.is_active, status: existing.status },
      after: { is_active: false, status: "off_duty" },
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ team: updated });
}
