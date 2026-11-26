import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import { DISASTER_TYPES, DisasterType } from "@/lib/incidents";
import { formatIST, RiskLevel } from "@/lib/risk-data";

const MAX_EXPORT_ROWS = 10000;
const VALID_LEVELS: RiskLevel[] = ["low", "moderate", "high", "critical"];

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Authority & Admin only
  if (ctx.role !== "authority" && ctx.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: only authority or admin users can export history CSV." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const startParam = searchParams.get("start");
  const endParam = searchParams.get("end");
  const districtId = searchParams.get("district_id") || "";
  const talukaId = searchParams.get("taluka_id") || "";
  const q = (searchParams.get("q") || "").trim();
  const typeParam = searchParams.get("type") || "";
  const levelParam = searchParams.get("level") || "";
  const onlyChanges = searchParams.get("only_changes") === "true";

  const now = new Date();
  const minAllowed = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
  const defaultStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  let startDate = startParam ? new Date(`${startParam}T00:00:00+05:30`) : defaultStart;
  if (Number.isNaN(startDate.getTime()) || startDate < minAllowed) startDate = minAllowed;
  let endDate = endParam ? new Date(`${endParam}T23:59:59+05:30`) : now;
  if (Number.isNaN(endDate.getTime()) || endDate > now) endDate = now;
  if (startDate > endDate) startDate = defaultStart;

  let query = ctx.supabase
    .from("predictions_with_prev")
    .select(
      "created_at, taluka_name, district_name, disaster_type, risk_level, previous_level, risk_score, reason, valid_until"
    )
    .gte("created_at", startDate.toISOString())
    .lte("created_at", endDate.toISOString());

  if (districtId) query = query.eq("district_id", districtId);
  if (talukaId) query = query.eq("taluka_id", talukaId);
  if (q) query = query.ilike("taluka_name", `%${q}%`);
  if (typeParam && (DISASTER_TYPES as readonly string[]).includes(typeParam)) {
    query = query.eq("disaster_type", typeParam as DisasterType);
  }
  if (levelParam && VALID_LEVELS.includes(levelParam as RiskLevel)) {
    query = query.eq("risk_level", levelParam as RiskLevel);
  }
  if (onlyChanges) {
    query = query.eq("level_changed", true);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(MAX_EXPORT_ROWS);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = data || [];

  try {
    await writeAuditLog({
      userId: ctx.userId,
      action: "export_history",
      entity: "predictions",
      entityId: "csv_export",
      details: {
        start: startDate.toISOString(),
        end: endDate.toISOString(),
        district_id: districtId || null,
        taluka_id: talukaId || null,
        q: q || null,
        type: typeParam || null,
        level: levelParam || null,
        only_changes: onlyChanges,
        row_count: rows.length,
        actor_role: ctx.role,
      },
    });
  } catch (auditErr: unknown) {
    const msg =
      auditErr instanceof Error ? auditErr.message : "Failed to write audit log.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  const headers = [
    "predicted_at_ist",
    "taluka",
    "district",
    "disaster_type",
    "risk_level",
    "previous_level",
    "risk_score",
    "reason",
    "valid_until_ist",
  ];

  const csvLines = [headers.join(",")];
  for (const r of rows) {
    csvLines.push(
      [
        csvEscape(formatIST(r.created_at)),
        csvEscape(r.taluka_name),
        csvEscape(r.district_name),
        csvEscape(r.disaster_type),
        csvEscape(r.risk_level),
        csvEscape(r.previous_level || ""),
        csvEscape(r.risk_score),
        csvEscape(r.reason || ""),
        csvEscape(formatIST(r.valid_until)),
      ].join(",")
    );
  }

  return new NextResponse(csvLines.join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="disasterops-prediction-history.csv"',
    },
  });
}
