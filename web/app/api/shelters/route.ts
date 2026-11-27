import { NextResponse } from "next/server";
import {
  getVerifiedUserContext,
  hasPermission,
  isTalukaInCtxScope,
} from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import { createShelterSchema, SHELTER_STATUSES, ShelterStatus } from "@/lib/resources";

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const districtId = searchParams.get("district_id") || "";
  const statusParam = searchParams.get("status") || "";
  const search = (searchParams.get("q") || "").trim().toLowerCase();
  const includeInactive =
    searchParams.get("include_inactive") === "true" &&
    hasPermission(ctx, "shelters.manage");

  let query = ctx.supabase
    .from("shelters")
    .select(
      `
      id,
      name,
      taluka_id,
      address,
      lat,
      lon,
      capacity,
      current_occupancy,
      contact_name,
      contact_phone,
      has_food,
      has_water,
      has_medical,
      status,
      is_active,
      created_at,
      updated_at,
      talukas (
        id,
        name,
        district_id,
        districts (
          id,
          name
        )
      )
    `
    )
    .order("name", { ascending: true });

  if (!includeInactive) {
    query = query.eq("is_active", true);
  }

  if (statusParam && (SHELTER_STATUSES as readonly string[]).includes(statusParam)) {
    query = query.eq("status", statusParam as ShelterStatus);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let rows = data || [];

  if (districtId) {
    rows = rows.filter((r) => {
      const t = r.talukas as unknown as { district_id?: string } | null;
      return t?.district_id === districtId;
    });
  }

  if (search) {
    rows = rows.filter((r) => {
      const t = r.talukas as unknown as { name?: string; districts?: { name?: string } | null } | null;
      const haystack = `${r.name} ${r.address} ${t?.name || ""} ${t?.districts?.name || ""}`.toLowerCase();
      return haystack.includes(search);
    });
  }

  return NextResponse.json({ shelters: rows });
}

export async function POST(request: Request) {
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createShelterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;

  const { data: taluka } = await ctx.supabase
    .from("talukas")
    .select("id, name, district_id")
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

  const insertPayload: Record<string, unknown> = {
    name: input.name,
    taluka_id: input.taluka_id,
    address: input.address,
    lat: input.lat,
    lon: input.lon,
    capacity: input.capacity,
    current_occupancy: input.current_occupancy,
    contact_name: input.contact_name,
    contact_phone: input.contact_phone,
    has_food: input.has_food,
    has_water: input.has_water,
    has_medical: input.has_medical,
    is_active: true,
  };
  if (input.status === "closed") {
    insertPayload.status = "closed";
  }

  const { data: created, error } = await ctx.supabase
    .from("shelters")
    .insert(insertPayload)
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

  if (error || !created) {
    return NextResponse.json({ error: error?.message || "Failed to create shelter." }, { status: 500 });
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "shelter.created",
    entity: "shelter",
    entityId: created.id,
    details: {
      before: null,
      after: created,
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ shelter: created }, { status: 201 });
}
