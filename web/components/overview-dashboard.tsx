"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, ArrowUpRight } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { OverviewData } from "@/lib/overview-server";
import { RISK_COLORS, RISK_LEVEL_STYLES, type RiskLevel } from "@/lib/risk";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { RiskBadge } from "@/components/shared/badges";
import { FreshnessIndicator } from "@/components/shared/freshness-indicator";
import { EmptyState } from "@/components/shared/state-views";
import { Disclaimer } from "@/components/shared/disclaimer";
import { UserRole } from "@/lib/rbac";

interface OverviewDashboardProps {
  initialData: OverviewData;
  userRole: UserRole;
}

const STAT_CARDS: { level: RiskLevel; label: string; href: string }[] = [
  { level: "critical", label: "Critical", href: "/dashboard/map?level=critical" },
  { level: "high", label: "High", href: "/dashboard/map?level=high" },
  { level: "moderate", label: "Moderate", href: "/dashboard/map?level=moderate" },
  { level: "low", label: "Low", href: "/dashboard/map" },
];

export function OverviewDashboard({ initialData, userRole }: OverviewDashboardProps) {
  const [data, setData] = React.useState<OverviewData>(initialData);
  const [refreshing, setRefreshing] = React.useState(false);
  const [syncingWeather, setSyncingWeather] = React.useState(false);
  const [syncNotice, setSyncNotice] = React.useState<string | null>(null);

  const refreshOverview = React.useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/overview", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as OverviewData;
      setData(next);
    } catch {
      // Retain existing overview data on network hiccup
    } finally {
      setRefreshing(false);
    }
  }, []);

  const syncLiveWeather = React.useCallback(async () => {
    setSyncingWeather(true);
    setSyncNotice(null);
    try {
      const res = await fetch("/api/weather/ingest", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncNotice(json.error || "Weather sync failed.");
        return;
      }
      await refreshOverview();
    } catch {
      setSyncNotice("Unable to reach weather ingestion backend.");
    } finally {
      setSyncingWeather(false);
    }
  }, [refreshOverview]);

  // Poll every 60s while tab is visible (Page Visibility API)
  React.useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (document.visibilityState === "visible") {
          refreshOverview();
        }
      }, 60000);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        startPolling();
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    if (document.visibilityState === "visible") {
      startPolling();
    }
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshOverview]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pune Division Risk Overview"
        description="58 talukas across Pune, Satara, Sangli, Solapur, and Kolhapur"
        meta={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <FreshnessIndicator
              timestamp={data.lastPredictionAt}
              prefix="Predictions updated"
              showExactIST
            />
            <FreshnessIndicator
              timestamp={data.lastIngestionAt}
              prefix="Weather updated"
            />
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(userRole === "admin" || userRole === "authority") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void syncLiveWeather()}
                disabled={syncingWeather || refreshing}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-zinc-600 ${syncingWeather ? "animate-spin" : ""}`}
                  strokeWidth={1.75}
                />
                <span>{syncingWeather ? "Syncing Weather..." : "Sync Live Weather"}</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={refreshOverview}
              disabled={refreshing || syncingWeather}
            >
              <RefreshCw className="h-3.5 w-3.5 text-zinc-600" strokeWidth={1.75} />
              <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
            </Button>
          </div>
        }
      />

      {syncNotice && (
        <div
          role="alert"
          className="rounded-[6px] border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800"
        >
          {syncNotice}
        </div>
      )}

      {!data.hasPredictions ? (
        <EmptyState
          message="No hazard predictions have been generated yet."
          action={
            userRole === "admin" ? (
              <Link href="/dashboard/predictions">
                <Button size="sm" variant="secondary">
                  Go to Predictions
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Row 1: 4 Stat Cards (2x2 on mobile, 4-up on desktop) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {STAT_CARDS.map((card) => (
              <StatCard
                key={card.level}
                label={`${card.label} talukas`}
                value={data.counts[card.level]}
                dotLevel={card.level}
                href={card.href}
                hint="View on map"
                rightSlot={
                  <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
                }
              />
            ))}
          </div>

          {/* Row 2: Two-column layout (Highest risk list left wider, chart right) */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle>Highest risk right now</CardTitle>
                <CardDescription>
                  Top 10 talukas by current risk score — click to inspect on map
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-[8px] border border-zinc-200 divide-y divide-zinc-200">
                  {data.topRisks.map((item, idx) => (
                    <Link
                      key={`${item.taluka_id}-${item.disaster_type}-${idx}`}
                      href={`/dashboard/map?taluka=${item.taluka_id}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-zinc-50 transition-[background-color] duration-120 ease-out"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-zinc-900 truncate">
                          {item.taluka_name}
                          <span className="text-zinc-500 font-normal">
                            {" "}
                            · {item.district_name}
                          </span>
                        </div>
                        <div className="text-xs text-zinc-500">{item.disaster_label}</div>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        <div className="flex items-center gap-2">
                          <div className="hidden sm:block h-1 w-12 rounded-full bg-zinc-100 overflow-hidden">
                            <div
                              className={`h-full ${RISK_LEVEL_STYLES[item.risk_level].barClass}`}
                              style={{ width: `${Math.min(100, Math.max(0, item.risk_score))}%` }}
                            />
                          </div>
                          <span className="text-sm font-semibold text-zinc-900 tabular-nums w-7 text-right">
                            {item.risk_score}
                          </span>
                        </div>
                        <RiskBadge level={item.risk_level} />
                      </div>
                    </Link>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Hazard breakdown</CardTitle>
                <CardDescription>
                  Talukas at High or Critical per hazard category
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.hazardBreakdown}
                      margin={{ top: 10, right: 8, left: -18, bottom: 32 }}
                      barSize={16}
                    >
                      <CartesianGrid
                        stroke="#71717a"
                        strokeOpacity={0.2}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 12, fill: "#52525b" }}
                        axisLine={{ stroke: "#e4e4e7" }}
                        tickLine={false}
                        interval={0}
                        angle={-18}
                        textAnchor="end"
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 12, fill: "#52525b" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#ffffff",
                          borderColor: "#e4e4e7",
                          fontSize: "12px",
                          borderRadius: "8px",
                          boxShadow: "none",
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: "12px" }} />
                      <Bar
                        dataKey="highCount"
                        name="High"
                        stackId="a"
                        fill={RISK_COLORS.high}
                        radius={[0, 0, 0, 0]}
                      />
                      <Bar
                        dataKey="criticalCount"
                        name="Critical"
                        stackId="a"
                        fill={RISK_COLORS.critical}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Row 3: Authority & Admin Operational Summary */}
          {data.staffStats && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <StatCard
                label="Pending alert outbox"
                value={data.staffStats.pendingAlerts}
                href="/dashboard/authority"
                hint="Queued alerts awaiting dispatch"
                rightSlot={
                  <span className="text-xs font-medium text-zinc-700 inline-flex items-center gap-1">
                    Authority command
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </span>
                }
              />

              <div className="rounded-[8px] border border-zinc-200 bg-white p-4 sm:p-5 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-600">
                    Open incidents by status
                  </span>
                  <Link
                    href="/dashboard/incidents"
                    className="text-xs font-medium text-zinc-900 hover:underline underline-offset-4 inline-flex items-center gap-1"
                  >
                    <span>View all</span>
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </Link>
                </div>
                <div className="grid grid-cols-3 gap-3 text-sm tabular-nums">
                  <div>
                    <span className="text-xs text-zinc-500 block">Reported</span>
                    <span className="text-[20px] leading-7 font-semibold text-zinc-900">
                      {data.staffStats.openIncidentsByStatus.reported || 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-zinc-500 block">Verified</span>
                    <span className="text-[20px] leading-7 font-semibold text-zinc-900">
                      {data.staffStats.openIncidentsByStatus.verified || 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-zinc-500 block">In Progress</span>
                    <span className="text-[20px] leading-7 font-semibold text-zinc-900">
                      {data.staffStats.openIncidentsByStatus.in_progress || 0}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <Disclaimer />
        </>
      )}
    </div>
  );
}
