"use client";

import * as React from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISASTER_TYPE_LABELS } from "@/lib/incidents";
import {
  HAZARD_OPTIONS,
  HazardSelection,
  LatestPredictionItem,
} from "@/lib/risk-data";
import { RISK_LEVEL_STYLES, type RiskLevel } from "@/lib/risk";
import { RiskBadge } from "@/components/shared/badges";
import type { MapIncidentPoint } from "@/components/leaflet-map";

interface DistrictDrawerProps {
  districtId: string;
  districtName: string;
  allPredictions: LatestPredictionItem[];
  incidents: MapIncidentPoint[];
  selectedHazard: HazardSelection;
  onClose: () => void;
}

const LEVELS_ORDER: RiskLevel[] = ["critical", "high", "moderate", "low"];

export function DistrictDrawer({
  districtId,
  districtName,
  allPredictions,
  incidents,
  selectedHazard,
  onClose,
}: DistrictDrawerProps) {
  const stats = React.useMemo(() => {
    const districtPreds = allPredictions.filter((p) => p.district_id === districtId);

    const byTaluka = new Map<string, LatestPredictionItem[]>();
    const talukaIdSet = new Set<string>();
    for (const p of districtPreds) {
      talukaIdSet.add(p.taluka_id);
      const arr = byTaluka.get(p.taluka_id) || [];
      arr.push(p);
      byTaluka.set(p.taluka_id, arr);
    }

    const counts: Record<RiskLevel, number> = {
      critical: 0,
      high: 0,
      moderate: 0,
      low: 0,
    };

    let drivingItem: LatestPredictionItem | null = null;

    byTaluka.forEach((items) => {
      let chosen: LatestPredictionItem | undefined;
      if (selectedHazard === "overall") {
        chosen = [...items].sort((a, b) => b.risk_score - a.risk_score)[0];
      } else {
        chosen = items.find((i) => i.disaster_type === selectedHazard);
      }
      if (!chosen) return;
      counts[chosen.risk_level] = (counts[chosen.risk_level] || 0) + 1;
      if (!drivingItem || chosen.risk_score > drivingItem.risk_score) {
        drivingItem = chosen;
      }
    });

    const activeIncidentsCount = incidents.filter(
      (inc) => inc.taluka_id && talukaIdSet.has(inc.taluka_id)
    ).length;

    return {
      totalTalukas: byTaluka.size,
      counts,
      drivingItem: drivingItem as LatestPredictionItem | null,
      activeIncidentsCount,
    };
  }, [allPredictions, incidents, districtId, selectedHazard]);

  const hazardLabel =
    HAZARD_OPTIONS.find((h) => h.value === selectedHazard)?.label || "Overall";

  const encodedDistrictName = encodeURIComponent(districtName);

  return (
    <div
      role="dialog"
      aria-label={`${districtName} District summary`}
      className="fixed inset-y-0 right-0 z-[1150] w-full sm:w-[400px] bg-white border-l border-zinc-200 flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="p-4 border-b border-zinc-200 flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-[20px] leading-7 font-semibold text-zinc-900">
            {districtName} District
          </h2>
          <p className="text-xs text-zinc-600 tabular-nums">
            Pune Division · {stats.totalTalukas} talukas · Filter: {hazardLabel}
          </p>
        </div>
        <Button
          variant="outline"
          size="icon"
          onClick={onClose}
          aria-label="Close district panel"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </Button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Peak District Risk
          </h3>
          {stats.drivingItem ? (
            <div className="rounded-[8px] border border-zinc-200 bg-white p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <RiskBadge level={stats.drivingItem.risk_level} />
                <span className="text-sm font-semibold text-zinc-900 tabular-nums">
                  Score {stats.drivingItem.risk_score}
                </span>
              </div>
              <p className="text-sm text-zinc-700">
                {RISK_LEVEL_STYLES[stats.drivingItem.risk_level].label},{" "}
                {DISASTER_TYPE_LABELS[stats.drivingItem.disaster_type]} in{" "}
                <strong className="font-medium text-zinc-900">
                  {stats.drivingItem.taluka_name}
                </strong>{" "}
                <span className="tabular-nums">
                  (score {stats.drivingItem.risk_score})
                </span>
              </p>
            </div>
          ) : (
            <p className="text-xs text-zinc-500 rounded-[8px] border border-zinc-200 p-3">
              No predictions loaded for this district yet.
            </p>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Talukas by Risk Level
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            {LEVELS_ORDER.map((lvl) => (
              <div
                key={lvl}
                className="rounded-[8px] border border-zinc-200 bg-white px-3 py-2.5 flex items-center justify-between text-xs"
              >
                <span className="inline-flex items-center gap-1.5 text-zinc-600">
                  <span
                    className={`h-2 w-2 rounded-full ${RISK_LEVEL_STYLES[lvl].dotClass}`}
                    aria-hidden="true"
                  />
                  <span>{RISK_LEVEL_STYLES[lvl].label}</span>
                </span>
                <span className="text-sm font-semibold text-zinc-900 tabular-nums">
                  {stats.counts[lvl]}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Incidents
          </h3>
          <div className="rounded-[8px] border border-zinc-200 bg-white p-3.5 flex items-center justify-between text-sm">
            <span className="text-zinc-600">Active incidents you can view</span>
            <span className="font-semibold text-zinc-900 tabular-nums">
              {stats.activeIncidentsCount}
            </span>
          </div>
        </section>
      </div>

      {/* Footer Navigation Links */}
      <div className="p-4 border-t border-zinc-200 bg-zinc-50 space-y-2">
        <Link
          href={`/dashboard/predictions?district=${encodedDistrictName}`}
          className="block"
        >
          <Button variant="secondary" size="sm" className="w-full">
            View district predictions
          </Button>
        </Link>
        <Link
          href={`/dashboard/incidents?district=${encodedDistrictName}`}
          className="block"
        >
          <Button variant="outline" size="sm" className="w-full">
            View incidents
          </Button>
        </Link>
      </div>
    </div>
  );
}
