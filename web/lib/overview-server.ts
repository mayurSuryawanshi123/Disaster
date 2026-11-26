import { createServerSupabaseClient } from "@/lib/supabase-server";
import { UserRole } from "@/lib/rbac";
import { DisasterType, DISASTER_TYPE_LABELS } from "@/lib/incidents";
import { fetchLatestPredictionRunAt } from "@/lib/backend-internal";
import {
  HAZARD_CATEGORIES,
  LatestPredictionItem,
  RiskLevel,
} from "@/lib/risk-data";

export interface OverviewData {
  counts: Record<RiskLevel, number>;
  topRisks: {
    taluka_id: string;
    taluka_name: string;
    district_name: string;
    disaster_type: DisasterType;
    disaster_label: string;
    risk_level: RiskLevel;
    risk_score: number;
  }[];
  hazardBreakdown: {
    type: DisasterType;
    label: string;
    highCount: number;
    criticalCount: number;
    totalElevated: number;
  }[];
  lastPredictionAt: string | null;
  lastIngestionAt: string | null;
  hasPredictions: boolean;
  staffStats: {
    pendingAlerts: number;
    openIncidentsByStatus: Record<string, number>;
  } | null;
}

export async function fetchDashboardOverviewData(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  role: UserRole
): Promise<OverviewData> {
  // Single query on predictions_latest for all 58 x 6 predictions
  const [{ data: preds }, { data: latestIngest }] = await Promise.all([
    supabase.from("predictions_latest").select("*"),
    supabase
      .from("ingestion_runs")
      .select("finished_at, started_at, status")
      .in("status", ["success", "partial"])
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const rows: LatestPredictionItem[] = (preds as LatestPredictionItem[]) || [];

  // Group by taluka for Overall highest risk
  const byTaluka = new Map<string, LatestPredictionItem[]>();
  for (const r of rows) {
    const arr = byTaluka.get(r.taluka_id) || [];
    arr.push(r);
    byTaluka.set(r.taluka_id, arr);
  }

  const counts: Record<RiskLevel, number> = {
    critical: 0,
    high: 0,
    moderate: 0,
    low: 0,
  };

  byTaluka.forEach((items) => {
    let best = items[0];
    for (const it of items) {
      if (it.risk_score > best.risk_score) {
        best = it;
      }
    }
    counts[best.risk_level] = (counts[best.risk_level] || 0) + 1;
  });

  // Top 10 highest risk predictions right now
  const sortedRows = [...rows].sort((a, b) => b.risk_score - a.risk_score);
  const topRisks = sortedRows.slice(0, 10).map((r) => ({
    taluka_id: r.taluka_id,
    taluka_name: r.taluka_name,
    district_name: r.district_name,
    disaster_type: r.disaster_type,
    disaster_label: DISASTER_TYPE_LABELS[r.disaster_type],
    risk_level: r.risk_level,
    risk_score: r.risk_score,
  }));

  // Hazard breakdown: count of talukas at High or Critical per hazard type
  const hazardBreakdown = HAZARD_CATEGORIES.map((cat) => {
    const matching = rows.filter((r) => r.disaster_type === cat);
    const highCount = matching.filter((r) => r.risk_level === "high").length;
    const criticalCount = matching.filter((r) => r.risk_level === "critical").length;
    return {
      type: cat,
      label: DISASTER_TYPE_LABELS[cat],
      highCount,
      criticalCount,
      totalElevated: highCount + criticalCount,
    };
  });

  // Fetch last prediction run timestamp cleanly via FastAPI backend
  let lastPredictionAt: string | null = rows[0]?.created_at || null;
  const latestRunAt = await fetchLatestPredictionRunAt();
  if (latestRunAt) {
    lastPredictionAt = latestRunAt;
  }

  const lastIngestionAt =
    latestIngest?.finished_at || latestIngest?.started_at || null;

  // Authority & Admin only stats: pending alerts & open incidents by status
  let staffStats: OverviewData["staffStats"] = null;
  if (role === "authority" || role === "admin") {
    const [{ count: pendingCount }, { data: openIncidents }] = await Promise.all([
      supabase
        .from("alert_events")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      supabase
        .from("incidents")
        .select("status")
        .in("status", ["reported", "verified", "in_progress"]),
    ]);

    const openByStatus: Record<string, number> = {
      reported: 0,
      verified: 0,
      in_progress: 0,
    };
    for (const inc of openIncidents || []) {
      openByStatus[inc.status] = (openByStatus[inc.status] || 0) + 1;
    }

    staffStats = {
      pendingAlerts: pendingCount ?? 0,
      openIncidentsByStatus: openByStatus,
    };
  }

  return {
    counts,
    topRisks,
    hazardBreakdown,
    lastPredictionAt,
    lastIngestionAt,
    hasPredictions: rows.length > 0,
    staffStats,
  };
}
