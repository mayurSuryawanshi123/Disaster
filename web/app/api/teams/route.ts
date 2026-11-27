import { NextResponse } from "next/server";
import {
  getVerifiedUserContext,
  hasPermission,
  isTalukaInCtxScope,
} from "@/lib/auth-server";
import { fetchTeamDirectory } from "@/lib/backend-internal";
import { writeAuditLog } from "@/lib/audit";
import { maskPhoneNumber } from "@/lib/permissions";
import { createTeamSchema, TEAM_STATUSES, TeamStatus } from "@/lib/resources";

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (ctx.role === "citizen") {
    return NextResponse.json(
      { error: "Forbidden: rescue teams are restricted to responders." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const districtId = searchParams.get("district_id") || "";
  const statusParam = searchParams.get("status") || "";

  let query = ctx.supabase
    .from("rescue_teams")
    .select(
      `
      id,
      name,
      taluka_id,
      lead_user_id,
      member_count,
      speciality,
      status,
      lat,
      lon,
      is_active,
      created_at,
      updated_at,
      talukas (
        id,
        name,
        district_id,
        districts (id, name)
      )
    `
    )
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (statusParam && (TEAM_STATUSES as readonly string[]).includes(statusParam)) {
    query = query.eq("status", statusParam as TeamStatus);
  }

  const { data: teams, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let filteredTeams = teams || [];
  if (districtId) {
    filteredTeams = filteredTeams.filter((tm) => {
      const t = tm.talukas as unknown as { district_id?: string } | null;
      return t?.district_id === districtId;
    });
  }

  // Fetch team members and volunteer directory via FastAPI backend (after strict role check above)
  const teamIds = filteredTeams.map((t) => t.id);
  const canAssignVolunteers =
    hasPermission(ctx, "teams.manage") || hasPermission(ctx, "teams.assign");
  const { members, volunteers } = await fetchTeamDirectory(
    ctx.userId,
    teamIds,
    canAssignVolunteers
  );

  const membersByTeam = new Map<
    string,
    Array<{ user_id: string; full_name: string; phone: string; role: string }>
  >();

  for (const m of members) {
    const list = membersByTeam.get(m.team_id) || [];
    list.push({
      user_id: m.user_id,
      full_name: m.full_name,
      phone: ctx.role === "volunteer" ? "" : maskPhoneNumber(m.phone),
      role: m.role,
    });
    membersByTeam.set(m.team_id, list);
  }

  const availableVolunteers =
    hasPermission(ctx, "teams.manage") || hasPermission(ctx, "teams.assign")
      ? volunteers.map((v) => ({ ...v, phone: maskPhoneNumber(v.phone) }))
      : [];

  const enriched = filteredTeams.map((team) => ({
    ...team,
    members: membersByTeam.get(team.id) || [],
  }));

  return NextResponse.json({
    teams: enriched,
    availableVolunteers,
  });
}

export async function POST(request: Request) {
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createTeamSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const { data: taluka } = await ctx.supabase
    .from("talukas")
    .select("id, name, district_id, lat, lon")
    .eq("id", input.taluka_id)
    .single();

  if (!taluka) {
    return NextResponse.json({ error: "Selected taluka does not exist." }, { status: 400 });
  }

  if (!isTalukaInCtxScope(ctx, input.taluka_id, taluka.district_id)) {
    return NextResponse.json(
      { error: "Forbidden: selected taluka is outside your assigned scope." },
      { status: 403 }
    );
  }

  const { data: created, error } = await ctx.supabase
    .from("rescue_teams")
    .insert({
      name: input.name,
      taluka_id: input.taluka_id,
      lead_user_id: input.lead_user_id ?? null,
      member_count: input.member_count,
      speciality: input.speciality,
      status: input.status,
      lat: input.lat ?? taluka.lat,
      lon: input.lon ?? taluka.lon,
      is_active: true,
    })
    .select(
      `
      *,
      talukas (id, name, district_id, districts (id, name))
    `
    )
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || "Failed to create rescue team." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "rescue_team.created",
    entity: "rescue_team",
    entityId: created.id,
    details: {
      before: null,
      after: created,
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ team: created }, { status: 201 });
}
