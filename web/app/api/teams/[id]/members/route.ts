import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getVerifiedUserContext,
  hasPermission,
  isTeamInCtxScope,
} from "@/lib/auth-server";
import { fetchUserProfileForTeam } from "@/lib/backend-internal";
import { writeAuditLog } from "@/lib/audit";
import { teamMemberSchema } from "@/lib/resources";

const uuidSchema = z.string().uuid();

export async function POST(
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

  const parsed = teamMemberSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed." },
      { status: 400 }
    );
  }

  const { user_id } = parsed.data;

  const { data: team } = await ctx.supabase
    .from("rescue_teams")
    .select("id, name, taluka_id, is_active, member_count, talukas(district_id)")
    .eq("id", params.id)
    .single();

  if (!team || !team.is_active) {
    return NextResponse.json({ error: "Rescue team not found." }, { status: 404 });
  }

  const teamDistrictId =
    (team.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isTeamInCtxScope(ctx, params.id, team.taluka_id, teamDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: rescue team is outside your assigned scope." },
      { status: 403 }
    );
  }

  const targetProfile = await fetchUserProfileForTeam(ctx.userId, user_id);

  if (!targetProfile) {
    return NextResponse.json({ error: "User profile not found." }, { status: 404 });
  }

  if (targetProfile.role !== "volunteer") {
    return NextResponse.json(
      { error: "Only users with the volunteer role can be assigned as team members." },
      { status: 400 }
    );
  }

  const { error: insertErr } = await ctx.supabase
    .from("team_members")
    .upsert({ team_id: params.id, user_id }, { onConflict: "team_id,user_id" });

  if (insertErr) {
    return NextResponse.json({ error: insertErr.message }, { status: 500 });
  }

  const { count } = await ctx.supabase
    .from("team_members")
    .select("*", { count: "exact", head: true })
    .eq("team_id", params.id);

  const newMemberCount = Math.max(team.member_count, count ?? 0);
  if (newMemberCount !== team.member_count) {
    await ctx.supabase
      .from("rescue_teams")
      .update({ member_count: newMemberCount })
      .eq("id", params.id);
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "rescue_team.member_added",
    entity: "team_members",
    entityId: `${params.id}:${user_id}`,
    details: {
      team_id: params.id,
      team_name: team.name,
      user_id,
      member_name: targetProfile.full_name,
      before: { member_present: false },
      after: { member_present: true },
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function DELETE(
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

  const { data: delTeam } = await ctx.supabase
    .from("rescue_teams")
    .select("id, taluka_id, talukas(district_id)")
    .eq("id", params.id)
    .single();

  if (!delTeam) {
    return NextResponse.json({ error: "Rescue team not found." }, { status: 404 });
  }
  const delDistrictId =
    (delTeam.talukas as unknown as { district_id?: string } | null)?.district_id ??
    null;
  if (!isTeamInCtxScope(ctx, params.id, delTeam.taluka_id, delDistrictId)) {
    return NextResponse.json(
      { error: "Forbidden: rescue team is outside your assigned scope." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("user_id") || "";
  if (!uuidSchema.safeParse(userId).success) {
    return NextResponse.json({ error: "Valid user_id query param is required." }, { status: 400 });
  }

  const { error: delErr } = await ctx.supabase
    .from("team_members")
    .delete()
    .eq("team_id", params.id)
    .eq("user_id", userId);

  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "rescue_team.member_removed",
    entity: "team_members",
    entityId: `${params.id}:${userId}`,
    details: {
      team_id: params.id,
      user_id: userId,
      before: { member_present: true },
      after: { member_present: false },
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ ok: true });
}
