import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { ADJACENT_DISTRICTS, haversineKm } from "@/lib/resources";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (
    !hasPermission(ctx, "tasks.create") &&
    !hasPermission(ctx, "incidents.verify") &&
    !hasPermission(ctx, "resources.approve")
  ) {
    return NextResponse.json(
      { error: "Forbidden: insufficient permissions for incident response suggestions." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid incident ID." }, { status: 400 });
  }

  const { data: incident, error: incErr } = await ctx.supabase
    .from("incidents")
    .select(
      `
      id,
      taluka_id,
      lat,
      lon,
      talukas (
        id,
        name,
        lat,
        lon,
        district_id,
        districts (id, name)
      )
    `
    )
    .eq("id", params.id)
    .single();

  if (incErr || !incident) {
    return NextResponse.json({ error: "Incident not found." }, { status: 404 });
  }

  const taluka = incident.talukas as unknown as {
    id: string;
    name: string;
    lat: number;
    lon: number;
    district_id: string;
    districts: { id: string; name: string } | null;
  } | null;

  if (!taluka) {
    return NextResponse.json({ error: "Incident taluka missing." }, { status: 400 });
  }

  const refLat = incident.lat ?? taluka.lat;
  const refLon = incident.lon ?? taluka.lon;
  const districtName = taluka.districts?.name || "";
  const allowedDistrictNames = new Set(
    ADJACENT_DISTRICTS[districtName] || [districtName]
  );

  const [{ data: teams }, { data: shelters }, { data: stock }] = await Promise.all([
    ctx.supabase
      .from("rescue_teams")
      .select(
        `
        id,
        name,
        taluka_id,
        member_count,
        speciality,
        status,
        lat,
        lon,
        is_active,
        talukas (id, name, lat, lon, district_id, districts (id, name))
      `
      )
      .eq("is_active", true)
      .eq("status", "available"),
    ctx.supabase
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
        status,
        has_food,
        has_water,
        has_medical,
        is_active,
        talukas (id, name, district_id, districts (id, name))
      `
      )
      .eq("is_active", true)
      .neq("status", "closed")
      .neq("status", "full"),
    ctx.supabase
      .from("resource_stock")
      .select(
        `
        id,
        resource_type_id,
        taluka_id,
        quantity_available,
        resource_types (id, name, unit, category),
        talukas (id, name, lat, lon, district_id, districts (id, name))
      `
      )
      .gt("quantity_available", 0),
  ]);

  // 1. Teams: available in same or adjacent district, sorted by Haversine distance
  const suggestedTeams = (teams || [])
    .map((team) => {
      const t = team.talukas as unknown as {
        id: string;
        name: string;
        lat: number;
        lon: number;
        district_id: string;
        districts: { id: string; name: string } | null;
      } | null;
      const tDistName = t?.districts?.name || "";
      if (!allowedDistrictNames.has(tDistName)) return null;
      const tLat = team.lat ?? t?.lat ?? refLat;
      const tLon = team.lon ?? t?.lon ?? refLon;
      const distanceKm = Number(haversineKm(refLat, refLon, tLat, tLon).toFixed(1));
      return {
        id: team.id,
        name: team.name,
        speciality: team.speciality,
        member_count: team.member_count,
        status: team.status,
        taluka_name: t?.name || "—",
        district_name: tDistName,
        is_same_district: t?.district_id === taluka.district_id,
        distance_km: distanceKm,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.distance_km - b.distance_km);

  // 2. Shelters: open/near_full with space in same district, sorted by Haversine distance
  const suggestedShelters = (shelters || [])
    .map((sh) => {
      const t = sh.talukas as unknown as {
        id: string;
        name: string;
        district_id: string;
        districts: { id: string; name: string } | null;
      } | null;
      if (t?.district_id !== taluka.district_id) return null;
      const availableBeds = sh.capacity - sh.current_occupancy;
      if (availableBeds <= 0) return null;
      const distanceKm = Number(haversineKm(refLat, refLon, sh.lat, sh.lon).toFixed(1));
      return {
        id: sh.id,
        name: sh.name,
        address: sh.address,
        status: sh.status,
        capacity: sh.capacity,
        current_occupancy: sh.current_occupancy,
        available_beds: availableBeds,
        taluka_name: t?.name || "—",
        distance_km: distanceKm,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.distance_km - b.distance_km);

  // 3. Stock: available > 0 in same district, sorted by distance then quantity
  const suggestedStock = (stock || [])
    .map((st) => {
      const t = st.talukas as unknown as {
        id: string;
        name: string;
        lat: number;
        lon: number;
        district_id: string;
      } | null;
      const rt = st.resource_types as unknown as {
        id: string;
        name: string;
        unit: string;
        category: string;
      } | null;
      if (t?.district_id !== taluka.district_id || !rt) return null;
      const distanceKm = Number(haversineKm(refLat, refLon, t.lat, t.lon).toFixed(1));
      return {
        stock_id: st.id,
        resource_type_id: rt.id,
        resource_name: rt.name,
        unit: rt.unit,
        category: rt.category,
        from_taluka_id: t.id,
        taluka_name: t.name,
        quantity_available: st.quantity_available,
        distance_km: distanceKm,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.distance_km - b.distance_km || b.quantity_available - a.quantity_available);

  return NextResponse.json({
    reference: {
      lat: refLat,
      lon: refLon,
      taluka_name: taluka.name,
      district_name: districtName,
    },
    teams: suggestedTeams,
    shelters: suggestedShelters,
    stock: suggestedStock,
  });
}
