import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import {
  createIncidentSchema,
  DISASTER_TYPES,
  SEVERITY_LEVELS,
  INCIDENT_STATUSES,
  DisasterType,
  SeverityLevel,
  IncidentStatus,
} from "@/lib/incidents";

const PAGE_SIZE = 20;

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const districtId = searchParams.get("district_id") || "";
  const typeParam = searchParams.get("type") || "";
  const severityParam = searchParams.get("severity") || "";
  const statusParam = searchParams.get("status") || "";
  const pageRaw = Number.parseInt(searchParams.get("page") || "1", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;

  // Optional district filter via taluka IDs in that district
  let districtTalukaIds: string[] | null = null;
  if (districtId) {
    const { data: talukasInDistrict, error: talukaErr } = await ctx.supabase
      .from("talukas")
      .select("id")
      .eq("district_id", districtId);

    if (talukaErr) {
      return NextResponse.json(
        { error: "Failed to filter by district." },
        { status: 500 }
      );
    }

    districtTalukaIds = (talukasInDistrict || []).map((t) => t.id);
    if (districtTalukaIds.length === 0) {
      return NextResponse.json({
        incidents: [],
        total: 0,
        page,
        pageSize: PAGE_SIZE,
      });
    }
  }

  let query = ctx.supabase
    .from("incidents")
    .select(
      `
      id,
      reporter_id,
      taluka_id,
      type,
      severity,
      title,
      description,
      lat,
      lon,
      photo_url,
      status,
      is_guest,
      guest_category,
      created_at,
      updated_at,
      talukas (
        id,
        name,
        lat,
        lon,
        district_id,
        districts (
          id,
          name
        )
      )
    `,
      { count: "exact" }
    );

  // Citizens can only ever read their own incidents (defense in depth alongside RLS)
  if (ctx.role === "citizen") {
    query = query.eq("reporter_id", ctx.userId);
  }

  if (districtTalukaIds) {
    query = query.in("taluka_id", districtTalukaIds);
  }

  if (typeParam && (DISASTER_TYPES as readonly string[]).includes(typeParam)) {
    query = query.eq("type", typeParam as DisasterType);
  }

  if (
    severityParam &&
    (SEVERITY_LEVELS as readonly string[]).includes(severityParam)
  ) {
    query = query.eq("severity", severityParam as SeverityLevel);
  }

  if (
    statusParam &&
    (INCIDENT_STATUSES as readonly string[]).includes(statusParam)
  ) {
    query = query.eq("status", statusParam as IncidentStatus);
  }

  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    incidents: data || [],
    total: count ?? 0,
    page,
    pageSize: PAGE_SIZE,
  });
}

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createIncidentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Validation failed.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const input = parsed.data;

  // Verify taluka exists within Pune Division
  const { data: taluka, error: talukaError } = await ctx.supabase
    .from("talukas")
    .select("id, name")
    .eq("id", input.taluka_id)
    .single();

  if (talukaError || !taluka) {
    return NextResponse.json(
      { error: "Selected taluka does not exist." },
      { status: 400 }
    );
  }

  // Insert incident (always status = 'reported', reporter_id = verified userId)
  const { data: created, error: insertError } = await ctx.supabase
    .from("incidents")
    .insert({
      reporter_id: ctx.userId,
      taluka_id: input.taluka_id,
      type: input.type,
      severity: input.severity,
      title: input.title,
      description: input.description,
      lat: input.lat ?? null,
      lon: input.lon ?? null,
      photo_url: input.photo_url ?? null,
      status: "reported",
    })
    .select()
    .single();

  if (insertError || !created) {
    return NextResponse.json(
      { error: insertError?.message || "Failed to create incident." },
      { status: 500 }
    );
  }

  try {
    await writeAuditLog({
      userId: ctx.userId,
      action: "incident.created",
      entity: "incident",
      entityId: created.id,
      details: {
        taluka_id: input.taluka_id,
        taluka_name: taluka.name,
        type: input.type,
        severity: input.severity,
        title: input.title,
        reporter_role: ctx.role,
      },
    });
  } catch (auditErr: unknown) {
    const msg =
      auditErr instanceof Error ? auditErr.message : "Audit log write failed.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  return NextResponse.json({ incident: created }, { status: 201 });
}
