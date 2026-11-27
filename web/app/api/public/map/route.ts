import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  fetchPublicAlerts,
  fetchPublicDistrictsAndTalukas,
  fetchPublicRiskLatest,
  fetchPublicShelters,
  fetchPublicStatus,
  fetchPublicVerifiedIncidents,
} from "@/lib/public-data";

export const revalidate = 60;

export async function GET() {
  const [riskRes, alertRes, shelterRes, incRes, statusRes, geoRes] =
    await Promise.all([
      fetchPublicRiskLatest(),
      fetchPublicAlerts(),
      fetchPublicShelters(),
      fetchPublicVerifiedIncidents(),
      fetchPublicStatus(),
      fetchPublicDistrictsAndTalukas(),
    ]);

  const geoPath = path.join(
    process.cwd(),
    "public",
    "geo",
    "pune-division-districts.geojson"
  );
  const hasDistrictGeoJson = fs.existsSync(geoPath);

  const nowMs = Date.now();
  const activeAlerts = alertRes.data.filter(
    (a) => new Date(a.valid_until).getTime() > nowMs
  );

  return NextResponse.json(
    {
      risks: riskRes.data,
      alerts: activeAlerts,
      shelters: shelterRes.data,
      incidents: incRes.data,
      status: statusRes.data,
      districts: geoRes.data.districts,
      hasDistrictGeoJson,
      errors: {
        risks: riskRes.error,
        alerts: alertRes.error,
        shelters: shelterRes.error,
        incidents: incRes.error,
      },
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    }
  );
}
