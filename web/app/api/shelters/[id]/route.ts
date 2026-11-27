import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getVerifiedUserContext,
  hasPermission,
  isShelterInCtxScope,
} from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import { updateShelterSchema } from "@/lib/resources";

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "shelters.manage")) {
    return NextResponse.json(
      { error: "Forbidden: shelters.manage permission required." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid shelter ID." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateShelterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed." },
      { status: 400 }
    );
  }

  const { data: existing, error: fetchErr } = await ctx.supabase
    .from("shelters")
    .select("*, talukas(district_id)")
    .eq("id", params.id)
    .single();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Shelter not found." }, { status: 404 });
  }

  const shDistrictId =
    (existing.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isShelterInCtxScope(ctx, params.id, existing.taluka_id, shDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: shelter is outside your assigned scope." },
      { status: 403 }
    );
  }

  const input = parsed.data;
  if (input.capacity !== undefined && input.capacity < existing.current_occupancy) {
    return NextResponse.json(
      {
        error: `Capacity (${input.capacity}) cannot be less than current occupancy (${existing.current_occupancy}).`,
      },
      { status: 400 }
    );
  }

  const updateFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v !== undefined) updateFields[k] = v;
  }

  // If reopening from closed without specifying non-closed status, trigger recalculates from occupancy
  if (existing.status === "closed" && input.status === undefined) {
    updateFields.status = "closed";
  }

  const { data: updated, error: updateErr } = await ctx.supabase
    .from("shelters")
    .update(updateFields)
    .eq("id", params.id)
    .select(
      `
      *,
      talukas (
        id,
        name,
        district_id,
        districts (id, name)
      )
    `
    )
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || "Failed to update shelter." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "shelter.updated",
    entity: "shelter",
    entityId: params.id,
    details: {
      before: existing,
      after: updated,
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ shelter: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (ctx.role !== "authority" && ctx.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: only authority or admin can deactivate shelters." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid shelter ID." }, { status: 400 });
  }

  const { data: existing, error: fetchErr } = await ctx.supabase
    .from("shelters")
    .select("*, talukas(district_id)")
    .eq("id", params.id)
    .single();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Shelter not found." }, { status: 404 });
  }

  const shDistrictId =
    (existing.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isShelterInCtxScope(ctx, params.id, existing.taluka_id, shDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: shelter is outside your assigned scope." },
      { status: 403 }
    );
  }

  if (!existing.is_active) {
    return NextResponse.json({ shelter: existing });
  }

  const { data: updated, error: updateErr } = await ctx.supabase
    .from("shelters")
    .update({ is_active: false })
    .eq("id", params.id)
    .select()
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || "Failed to deactivate shelter." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "shelter.deactivated",
    entity: "shelter",
    entityId: params.id,
    details: {
      before: { is_active: existing.is_active },
      after: { is_active: false },
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ shelter: updated });
}
