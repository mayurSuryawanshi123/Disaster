import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";
import {
  DISASTER_TYPES,
  DisasterType,
} from "@/lib/incidents";
import { RiskLevel } from "@/lib/risk-data";

const PAGE_SIZE = 25;
const VALID_LEVELS: RiskLevel[] = ["low", "moderate", "high", "critical"];

function clampHistoryRange(startParam: string | null, endParam: string | null) {
  const now = new Date();
  const minAllowed = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
  const defaultStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  let startDate = startParam ? new Date(`${startParam}T00:00:00+05:30`) : defaultStart;
  if (Number.isNaN(startDate.getTime()) || startDate < minAllowed) {
    startDate = minAllowed;
  }

  let endDate = endParam ? new Date(`${endParam}T23:59:59+05:30`) : now;
  if (Number.isNaN(endDate.getTime()) || endDate > now) {
    endDate = now;
  }

  if (startDate > endDate) {
    startDate = defaultStart;
  }

  return {
    startIso: startDate.toISOString(),
    endIso: endDate.toISOString(),
  };
}

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const { startIso, endIso } = clampHistoryRange(
    searchParams.get("start"),
    searchParams.get("end")
  );
  const districtId = searchParams.get("district_id") || "";
  const talukaId = searchParams.get("taluka_id") || "";
  const q = (searchParams.get("q") || "").trim();
  const typeParam = searchParams.get("type") || "";
  const levelParam = searchParams.get("level") || "";
  const onlyChanges = searchParams.get("only_changes") === "true";
  const sortBy = searchParams.get("sort_by") === "risk_score" ? "risk_score" : "created_at";
  const sortDir = searchParams.get("sort_dir") === "asc" ? true : false;
  const pageRaw = Number.parseInt(searchParams.get("page") || "1", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;

  let query = ctx.supabase
    .from("predictions_with_prev")
    .select("*", { count: "exact" })
    .gte("created_at", startIso)
    .lte("created_at", endIso);

  if (districtId) {
    query = query.eq("district_id", districtId);
  }
  if (talukaId) {
    query = query.eq("taluka_id", talukaId);
  }
  if (q) {
    query = query.ilike("taluka_name", `%${q}%`);
  }
  if (typeParam && (DISASTER_TYPES as readonly string[]).includes(typeParam)) {
    query = query.eq("disaster_type", typeParam as DisasterType);
  }
  if (levelParam && VALID_LEVELS.includes(levelParam as RiskLevel)) {
    query = query.eq("risk_level", levelParam as RiskLevel);
  }
  if (onlyChanges) {
    query = query.eq("level_changed", true);
  }

  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const { data, count, error } = await query
    .order(sortBy, { ascending: sortDir })
    .order("id", { ascending: sortDir })
    .range(from, to);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // If a single taluka is selected, also load its chronological series for the multi-line chart
  let chartSeries: {
    created_at: string;
    disaster_type: DisasterType;
    risk_score: number;
  }[] = [];

  if (talukaId) {
    const { data: chartRows } = await ctx.supabase
      .from("predictions")
      .select("created_at, disaster_type, risk_score")
      .eq("taluka_id", talukaId)
      .gte("created_at", startIso)
      .lte("created_at", endIso)
      .order("created_at", { ascending: true })
      .limit(2000);
    chartSeries = (chartRows as typeof chartSeries) || [];
  }

  return NextResponse.json({
    rows: data || [],
    total: count ?? 0,
    page,
    pageSize: PAGE_SIZE,
    chartSeries,
  });
}
