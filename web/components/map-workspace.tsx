"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { ChevronLeft, ChevronRight, RefreshCw, List, Map as MapIcon, X } from "lucide-react";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TalukaDrawer } from "@/components/taluka-drawer";
import { DistrictDrawer } from "@/components/district-drawer";
import { DISASTER_TYPE_LABELS } from "@/lib/incidents";
import {
  DISTRICT_GEOJSON_PATH,
  MAX_GEOJSON_BYTES_WARN,
  ValidatedDistrictFeature,
  validateDistrictGeoJson,
} from "@/lib/district-geojson";
import { RISK_COLORS, RISK_LEVEL_STYLES, type RiskLevel } from "@/lib/risk";
import {
  HAZARD_OPTIONS,
  HazardSelection,
  LatestPredictionItem,
  RISK_LEVEL_ORDER,
} from "@/lib/risk-data";
import { formatDateTimeIST } from "@/lib/format";
import { RiskBadge } from "@/components/shared/badges";
import { FreshnessIndicator } from "@/components/shared/freshness-indicator";
import { EmptyState } from "@/components/shared/state-views";
import { Disclaimer } from "@/components/shared/disclaimer";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import type {
  FlyTarget,
  MapEarthquakePoint,
  MapIncidentPoint,
  MapShelterPoint,
  MapTalukaPoint,
  MapTeamPoint,
} from "@/components/leaflet-map";

const DynamicLeafletMap = dynamic(() => import("@/components/leaflet-map"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-zinc-100 text-xs text-zinc-500">
      Loading interactive map...
    </div>
  ),
});

interface DistrictOption {
  id: string;
  name: string;
}

interface MapWorkspaceProps {
  initialPredictions: LatestPredictionItem[];
  initialIncidents: MapIncidentPoint[];
  initialEarthquakes: MapEarthquakePoint[];
  initialShelters?: MapShelterPoint[];
  initialTeams?: MapTeamPoint[];
  userRole?: string;
  districts: DistrictOption[];
  hasDistrictGeoJson: boolean;
  initialLastUpdatedAt: string | null;
  initialTalukaId: string | null;
  initialMinLevel: string | null;
}

type MinLevelFilter = "all" | "moderate" | "high" | "critical";

function parseInitialLevel(raw: string | null): MinLevelFilter {
  if (raw === "moderate" || raw === "high" || raw === "critical") return raw;
  return "all";
}

export function MapWorkspace({
  initialPredictions,
  initialIncidents,
  initialEarthquakes,
  initialShelters = [],
  initialTeams = [],
  userRole = "citizen",
  districts,
  hasDistrictGeoJson,
  initialLastUpdatedAt,
  initialTalukaId,
  initialMinLevel,
}: MapWorkspaceProps) {
  const [predictions, setPredictions] = React.useState<LatestPredictionItem[]>(initialPredictions);
  const [incidents, setIncidents] = React.useState<MapIncidentPoint[]>(initialIncidents);
  const [earthquakes, setEarthquakes] = React.useState<MapEarthquakePoint[]>(initialEarthquakes);
  const [shelters, setShelters] = React.useState<MapShelterPoint[]>(initialShelters);
  const [teams, setTeams] = React.useState<MapTeamPoint[]>(initialTeams);
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<string | null>(initialLastUpdatedAt);

  const [basemap, setBasemap] = React.useState<"satellite" | "street">("satellite");
  const [selectedHazard, setSelectedHazard] = React.useState<HazardSelection>("overall");
  const [selectedDistrictIds, setSelectedDistrictIds] = React.useState<string[]>([]);
  const [minLevel, setMinLevel] = React.useState<MinLevelFilter>(() =>
    parseInitialLevel(initialMinLevel)
  );
  const [searchText, setSearchText] = React.useState("");

  const [showRisk, setShowRisk] = React.useState(true);
  const [showIncidents, setShowIncidents] = React.useState(true);
  const [showEarthquakes, setShowEarthquakes] = React.useState(false);
  const [showShelters, setShowShelters] = React.useState(false);
  const [showTeams, setShowTeams] = React.useState(false);

  // District boundaries layer state (ON by default in memory, never refetched on poll)
  const [showDistricts, setShowDistricts] = React.useState(true);
  const [districtCollection, setDistrictCollection] = React.useState<
    FeatureCollection<Polygon | MultiPolygon> | null
  >(null);
  const [districtFeatures, setDistrictFeatures] = React.useState<ValidatedDistrictFeature[]>([]);
  const [districtError, setDistrictError] = React.useState<string | null>(null);
  const [districtNoticeDismissed, setDistrictNoticeDismissed] = React.useState(false);
  const geoFetchedRef = React.useRef(false);
  const geoLoadPromiseRef = React.useRef<
    Promise<
      | { ok: true; featureCollection: FeatureCollection<Polygon | MultiPolygon>; features: ValidatedDistrictFeature[] }
      | { ok: false; reason: string; warnings?: string[] }
    > | null
  >(null);

  const [panelCollapsed, setPanelCollapsed] = React.useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = React.useState(false);
  const [listViewOpen, setListViewOpen] = React.useState(false);
  const [selectedTalukaId, setSelectedTalukaId] = React.useState<string | null>(initialTalukaId);
  const [selectedDistrict, setSelectedDistrict] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  const [flyTarget, setFlyTarget] = React.useState<FlyTarget | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [tick, setTick] = React.useState(0);

  void hasDistrictGeoJson;

  // Fetch local district GeoJSON ONCE on mount; validate & cache in state (StrictMode-safe)
  React.useEffect(() => {
    let active = true;

    const applyOutcome = (
      outcome:
        | { ok: true; featureCollection: FeatureCollection<Polygon | MultiPolygon>; features: ValidatedDistrictFeature[] }
        | { ok: false; reason: string; warnings?: string[] }
    ) => {
      if (!active) return;
      if (outcome.ok) {
        setDistrictCollection(outcome.featureCollection);
        setDistrictFeatures(outcome.features);
        setDistrictError(null);
      } else {
        const msg = `District boundaries unavailable: ${outcome.reason}`;
        setDistrictError(msg);
        setShowDistricts(false);
        setDistrictCollection(null);
        setDistrictFeatures([]);
        if (process.env.NODE_ENV === "development") {
          console.warn(
            `[DisasterOps] ${DISTRICT_GEOJSON_PATH} failed validation: ${outcome.reason}`,
            outcome.warnings || []
          );
        }
      }
    };

    if (!geoFetchedRef.current || !geoLoadPromiseRef.current) {
      geoFetchedRef.current = true;
      geoLoadPromiseRef.current = fetch(DISTRICT_GEOJSON_PATH)
        .then(async (res) => {
          if (!res.ok) {
            return {
              ok: false as const,
              reason: `HTTP ${res.status} (${res.statusText || "file not found"})`,
            };
          }
          const rawText = await res.text();
          if (
            process.env.NODE_ENV === "development" &&
            rawText.length > MAX_GEOJSON_BYTES_WARN
          ) {
            console.warn(
              `[DisasterOps] ${DISTRICT_GEOJSON_PATH} is ${(rawText.length / 1024).toFixed(
                0
              )} KB (>500 KB). Consider simplifying polygon tolerances for faster rendering.`
            );
          }

          let parsed: unknown;
          try {
            parsed = JSON.parse(rawText);
          } catch {
            return { ok: false as const, reason: "Invalid JSON syntax" };
          }

          const result = validateDistrictGeoJson(parsed, districts);
          if (!result.valid || !result.featureCollection) {
            return {
              ok: false as const,
              reason: result.errorReason || "Invalid GeoJSON structure",
              warnings: result.warnings,
            };
          }

          if (process.env.NODE_ENV === "development" && result.warnings.length > 0) {
            console.warn(
              `[DisasterOps] ${DISTRICT_GEOJSON_PATH} warnings:`,
              result.warnings
            );
          }

          return {
            ok: true as const,
            featureCollection: result.featureCollection,
            features: result.features,
          };
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Network error";
          return { ok: false as const, reason: msg };
        });
    }

    geoLoadPromiseRef.current.then(applyOutcome);

    return () => {
      active = false;
    };
  }, [districts]);

  const refreshData = React.useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/map", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setPredictions(data.predictions || []);
      setIncidents(data.incidents || []);
      setEarthquakes(data.earthquakes || []);
      if (Array.isArray(data.shelters)) setShelters(data.shelters);
      if (Array.isArray(data.teams)) setTeams(data.teams);
      setLastUpdatedAt(data.lastUpdatedAt || null);
    } catch {
      // Retain existing markers on transient error
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Poll every 60s when visible; also re-tick relative timestamp every 60s
  React.useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (document.visibilityState === "visible") {
          setTick((t) => t + 1);
          refreshData();
        }
      }, 60000);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        setTick((t) => t + 1);
        startPolling();
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    if (document.visibilityState === "visible") {
      startPolling();
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [refreshData]);

  // Taluka click takes precedence and keeps URL ?taluka=<id> synced
  const handleSelectTaluka = React.useCallback((talukaId: string | null) => {
    setSelectedTalukaId(talukaId);
    if (talukaId) {
      setSelectedDistrict(null);
    }
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (talukaId) {
        url.searchParams.set("taluka", talukaId);
      } else {
        url.searchParams.delete("taluka");
      }
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const handleSelectDistrict = React.useCallback(
    (districtId: string, districtName: string) => {
      setSelectedTalukaId(null);
      setSelectedDistrict({ id: districtId, name: districtName });
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("taluka");
        window.history.replaceState({}, "", url.toString());
      }
    },
    []
  );

  // Aggregate one marker per taluka for selected hazard
  const talukaMarkers = React.useMemo<MapTalukaPoint[]>(() => {
    const byTaluka = new Map<string, LatestPredictionItem[]>();
    for (const p of predictions) {
      const arr = byTaluka.get(p.taluka_id) || [];
      arr.push(p);
      byTaluka.set(p.taluka_id, arr);
    }

    const result: MapTalukaPoint[] = [];
    byTaluka.forEach((items) => {
      let chosen: LatestPredictionItem | undefined;
      if (selectedHazard === "overall") {
        chosen = [...items].sort((a, b) => b.risk_score - a.risk_score)[0];
      } else {
        chosen = items.find((i) => i.disaster_type === selectedHazard);
      }
      if (!chosen) return;

      if (
        selectedDistrictIds.length > 0 &&
        !selectedDistrictIds.includes(chosen.district_id)
      ) {
        return;
      }

      if (
        minLevel !== "all" &&
        RISK_LEVEL_ORDER[chosen.risk_level] < RISK_LEVEL_ORDER[minLevel]
      ) {
        return;
      }

      result.push({
        taluka_id: chosen.taluka_id,
        taluka_name: chosen.taluka_name,
        district_id: chosen.district_id,
        district_name: chosen.district_name,
        lat: chosen.lat,
        lon: chosen.lon,
        risk_score: chosen.risk_score,
        risk_level: chosen.risk_level,
        driving_type: chosen.disaster_type,
        is_informational: chosen.is_informational,
      });
    });

    return result.sort((a, b) => b.risk_score - a.risk_score);
  }, [predictions, selectedHazard, selectedDistrictIds, minLevel]);

  const mapIncidentPinsCount = React.useMemo(
    () => incidents.filter((i) => i.lat !== null && i.lon !== null).length,
    [incidents]
  );

  const filteredShelters = React.useMemo(() => {
    if (selectedDistrictIds.length === 0) return shelters;
    return shelters.filter(
      (s) => s.talukas?.district_id && selectedDistrictIds.includes(s.talukas.district_id)
    );
  }, [shelters, selectedDistrictIds]);

  const filteredTeams = React.useMemo(() => {
    if (userRole === "citizen") return [];
    if (selectedDistrictIds.length === 0) return teams;
    return teams.filter(
      (t) => t.talukas?.district_id && selectedDistrictIds.includes(t.talukas.district_id)
    );
  }, [teams, selectedDistrictIds, userRole]);

  // All unique talukas for search autocomplete
  const allTalukasForSearch = React.useMemo(() => {
    const map = new Map<string, { id: string; name: string; district: string; lat: number; lon: number }>();
    for (const p of predictions) {
      if (!map.has(p.taluka_id)) {
        map.set(p.taluka_id, {
          id: p.taluka_id,
          name: p.taluka_name,
          district: p.district_name,
          lat: p.lat,
          lon: p.lon,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [predictions]);

  const searchMatches = React.useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    return allTalukasForSearch.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 6);
  }, [searchText, allTalukasForSearch]);

  const flyToTaluka = (t: { id: string; lat: number; lon: number }) => {
    setFlyTarget({ lat: t.lat, lon: t.lon, seq: Date.now() });
    handleSelectTaluka(t.id);
    setSearchText("");
    setMobileSheetOpen(false);
  };

  const toggleDistrict = (districtId: string) => {
    setSelectedDistrictIds((prev) =>
      prev.includes(districtId)
        ? prev.filter((id) => id !== districtId)
        : [...prev, districtId]
    );
  };

  const firstPred = predictions[0];
  void tick;

  const districtToggleDisabled = Boolean(districtError) || !districtCollection;

  const controlsBody = (
    <div className="space-y-4 text-xs">
      {/* Dismissible Amber Warning if District GeoJSON Unavailable */}
      {districtError && !districtNoticeDismissed && (
        <div
          role="status"
          className="rounded-[8px] border border-amber-200 bg-amber-50 p-2.5 text-amber-800 flex items-start justify-between gap-2"
        >
          <span className="leading-snug">{districtError}</span>
          <button
            type="button"
            onClick={() => setDistrictNoticeDismissed(true)}
            aria-label="Dismiss district boundary notice"
            className="text-amber-800 hover:text-amber-950 p-0.5 rounded-[4px]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Search Box */}
      <div className="space-y-1.5 relative">
        <label htmlFor="taluka-search" className="font-medium text-zinc-700 block">
          Search Taluka
        </label>
        <Input
          id="taluka-search"
          type="text"
          placeholder="Type taluka name..."
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && searchMatches.length > 0) {
              e.preventDefault();
              flyToTaluka(searchMatches[0]);
            }
          }}
          className="h-10 sm:h-8 text-xs"
        />
        {searchMatches.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-zinc-200 rounded-[8px] z-20 divide-y divide-zinc-200">
            {searchMatches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => flyToTaluka(m)}
                className="w-full text-left px-3 py-2 hover:bg-zinc-50 flex items-center justify-between"
              >
                <span className="font-medium text-zinc-900">{m.name}</span>
                <span className="text-zinc-500">{m.district}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Hazard Segmented Control */}
      <div className="space-y-1.5">
        <span className="font-medium text-zinc-700 block">Hazard Layer</span>
        <div
          role="group"
          aria-label="Hazard selector"
          className="grid grid-cols-2 gap-1 rounded-[8px] border border-zinc-200 bg-zinc-100 p-1"
        >
          {HAZARD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setSelectedHazard(opt.value)}
              aria-pressed={selectedHazard === opt.value}
              className={`px-2 min-h-[34px] sm:min-h-[28px] rounded-[6px] text-left transition-[color,background-color] duration-120 ease-out ${
                selectedHazard === opt.value
                  ? "bg-white text-zinc-900 font-medium border border-zinc-200"
                  : "text-zinc-600 hover:text-zinc-900 border border-transparent"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Basemap Segmented Control */}
      <div className="space-y-1.5">
        <span className="font-medium text-zinc-700 block">Basemap</span>
        <div
          role="group"
          aria-label="Basemap selector"
          className="grid grid-cols-2 gap-1 rounded-[8px] border border-zinc-200 bg-zinc-100 p-1"
        >
          <button
            type="button"
            onClick={() => setBasemap("satellite")}
            aria-pressed={basemap === "satellite"}
            className={`px-2 min-h-[34px] sm:min-h-[28px] rounded-[6px] text-center transition-[color,background-color] duration-120 ease-out ${
              basemap === "satellite"
                ? "bg-white text-zinc-900 font-medium border border-zinc-200"
                : "text-zinc-600 hover:text-zinc-900 border border-transparent"
            }`}
          >
            Satellite
          </button>
          <button
            type="button"
            onClick={() => setBasemap("street")}
            aria-pressed={basemap === "street"}
            className={`px-2 min-h-[34px] sm:min-h-[28px] rounded-[6px] text-center transition-[color,background-color] duration-120 ease-out ${
              basemap === "street"
                ? "bg-white text-zinc-900 font-medium border border-zinc-200"
                : "text-zinc-600 hover:text-zinc-900 border border-transparent"
            }`}
          >
            Street
          </button>
        </div>
      </div>

      {/* Layer Toggles */}
      <div className="space-y-2">
        <span className="font-medium text-zinc-700 block">Map Layers</span>
        <label className="flex items-center gap-2 cursor-pointer text-zinc-700">
          <input
            type="checkbox"
            checked={showRisk}
            onChange={(e) => setShowRisk(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300"
          />
          <span className="tabular-nums">Risk markers ({talukaMarkers.length})</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-zinc-700">
          <input
            type="checkbox"
            checked={showIncidents}
            onChange={(e) => setShowIncidents(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300"
          />
          <span className="tabular-nums">Open incidents ({mapIncidentPinsCount})</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-zinc-700">
          <input
            type="checkbox"
            checked={showEarthquakes}
            onChange={(e) => setShowEarthquakes(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300"
          />
          <span className="tabular-nums">Earthquakes 7d ({earthquakes.length})</span>
        </label>
        <label
          title={districtError || "Toggle Pune Division district boundaries"}
          className={`flex items-center gap-2 text-zinc-700 ${
            districtToggleDisabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
          }`}
        >
          <input
            type="checkbox"
            checked={showDistricts && !districtToggleDisabled}
            disabled={districtToggleDisabled}
            onChange={(e) => setShowDistricts(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300"
          />
          <span>District boundaries</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-zinc-700">
          <input
            type="checkbox"
            checked={showShelters}
            onChange={(e) => setShowShelters(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300"
          />
          <span className="tabular-nums">Shelters ({filteredShelters.length})</span>
        </label>
        {userRole !== "citizen" && (
          <label className="flex items-center gap-2 cursor-pointer text-zinc-700">
            <input
              type="checkbox"
              checked={showTeams}
              onChange={(e) => setShowTeams(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300"
            />
            <span className="tabular-nums">Rescue teams ({filteredTeams.length})</span>
          </label>
        )}
      </div>

      {/* District Multi-Select */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-700">Districts</span>
          {selectedDistrictIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedDistrictIds([])}
              className="text-zinc-500 hover:text-zinc-900 underline underline-offset-2"
            >
              All
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {districts.map((d) => (
            <label key={d.id} className="flex items-center gap-1.5 cursor-pointer text-zinc-700">
              <input
                type="checkbox"
                checked={selectedDistrictIds.includes(d.id)}
                onChange={() => toggleDistrict(d.id)}
                className="h-3.5 w-3.5 rounded border-zinc-300"
              />
              <span className="truncate">{d.name}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Minimum Risk Level */}
      <div className="space-y-1.5">
        <label htmlFor="min-risk-select" className="font-medium text-zinc-700 block">
          Minimum Risk Level
        </label>
        <select
          id="min-risk-select"
          value={minLevel}
          onChange={(e) => setMinLevel(e.target.value as MinLevelFilter)}
          className="h-10 sm:h-8 w-full rounded-[8px] border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900"
        >
          <option value="all">All levels</option>
          <option value="moderate">Moderate+</option>
          <option value="high">High+</option>
          <option value="critical">Critical only</option>
        </select>
      </div>

      {/* Refresh & List View Toggle */}
      <div className="flex items-center gap-2 pt-1">
        <Button
          variant="outline"
          size="sm"
          onClick={refreshData}
          disabled={refreshing}
          className="flex-1"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
        </Button>
        <Button
          variant={listViewOpen ? "secondary" : "outline"}
          size="sm"
          onClick={() => setListViewOpen((v) => !v)}
          className="flex-1"
        >
          {listViewOpen ? (
            <>
              <MapIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Map view</span>
            </>
          ) : (
            <>
              <List className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>List view</span>
            </>
          )}
        </Button>
      </div>

      {/* Mobile Legend + Freshness + Disclaimer */}
      <div className="border-t border-zinc-200 pt-3 space-y-2">
        <div className="md:hidden space-y-1.5">
          <span className="font-medium text-zinc-700 block">Risk Legend</span>
          <div className="grid grid-cols-2 gap-1.5">
            {(["low", "moderate", "high", "critical"] as RiskLevel[]).map((lvl) => (
              <div key={lvl} className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: RISK_COLORS[lvl] }}
                />
                <span>{RISK_LEVEL_STYLES[lvl].label}</span>
              </div>
            ))}
          </div>
        </div>

        <FreshnessIndicator timestamp={lastUpdatedAt} prefix="Updated" />
        {firstPred && (
          <p className="text-zinc-500 tabular-nums">
            Predicted {formatDateTimeIST(firstPred.created_at)} IST · Valid until{" "}
            {formatDateTimeIST(firstPred.valid_until)} IST
          </p>
        )}
        <Disclaimer className="pt-0" />
      </div>
    </div>
  );

  return (
    <div className="relative w-full h-[calc(100vh-52px)] overflow-hidden flex flex-col md:flex-row bg-zinc-50">
      {/* Desktop Left Control Panel */}
      <div
        className={`hidden md:flex flex-col bg-white border-r border-zinc-200 transition-[width] duration-120 ease-out z-10 ${
          panelCollapsed ? "w-12" : "w-72"
        }`}
      >
        <div className="h-11 px-3 border-b border-zinc-200 flex items-center justify-between">
          {!panelCollapsed && (
            <span className="text-xs font-semibold text-zinc-900">
              Map Controls
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setPanelCollapsed((c) => !c)}
            aria-label={panelCollapsed ? "Expand panel" : "Collapse panel"}
            className="h-8 w-8"
          >
            {panelCollapsed ? (
              <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
            )}
          </Button>
        </div>
        {!panelCollapsed && (
          <div className="flex-1 overflow-y-auto p-3.5">{controlsBody}</div>
        )}
      </div>

      {/* Map or Accessible List View Area */}
      <div className="relative flex-1 h-full min-w-0">
        {predictions.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center p-6">
            <EmptyState
              message="No predictions yet. An admin can run the prediction job from the Predictions page."
              className="max-w-sm"
            />
          </div>
        ) : listViewOpen ? (
          <div className="w-full h-full overflow-y-auto p-4 md:p-6 bg-zinc-50">
            <div className="max-w-4xl mx-auto">
              <DataTable>
                <DataTableHead>
                  <tr>
                    <DataTableHeaderCell>Taluka</DataTableHeaderCell>
                    <DataTableHeaderCell>District</DataTableHeaderCell>
                    <DataTableHeaderCell>Hazard</DataTableHeaderCell>
                    <DataTableHeaderCell>Level</DataTableHeaderCell>
                    <DataTableHeaderCell numeric>Score</DataTableHeaderCell>
                    <DataTableHeaderCell>Action</DataTableHeaderCell>
                  </tr>
                </DataTableHead>
                <tbody>
                  {talukaMarkers.map((pt) => (
                    <DataTableRow key={pt.taluka_id}>
                      <DataTableCell className="font-medium text-zinc-900">
                        {pt.taluka_name}
                      </DataTableCell>
                      <DataTableCell className="text-zinc-600">
                        {pt.district_name}
                      </DataTableCell>
                      <DataTableCell>
                        {DISASTER_TYPE_LABELS[pt.driving_type]}
                      </DataTableCell>
                      <DataTableCell>
                        <RiskBadge level={pt.risk_level} />
                      </DataTableCell>
                      <DataTableCell numeric className="font-medium text-zinc-900">
                        {pt.risk_score}
                      </DataTableCell>
                      <DataTableCell>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSelectTaluka(pt.taluka_id)}
                        >
                          Inspect
                        </Button>
                      </DataTableCell>
                    </DataTableRow>
                  ))}
                </tbody>
              </DataTable>
            </div>
          </div>
        ) : (
          <>
            <DynamicLeafletMap
              basemap={basemap}
              showRisk={showRisk}
              showIncidents={showIncidents}
              showEarthquakes={showEarthquakes}
              showDistricts={showDistricts && !districtToggleDisabled}
              showShelters={showShelters}
              showTeams={showTeams}
              userRole={userRole}
              districtCollection={districtCollection}
              districtFeatures={districtFeatures}
              selectedHazard={selectedHazard}
              talukaPoints={talukaMarkers}
              incidents={incidents}
              earthquakes={earthquakes}
              shelters={filteredShelters}
              teams={filteredTeams}
              selectedTalukaId={selectedTalukaId}
              flyTarget={flyTarget}
              onSelectTaluka={handleSelectTaluka}
              onSelectDistrict={handleSelectDistrict}
            />

            {/* Small White Legend Card Bottom-Left */}
            <div
              aria-label="Risk legend"
              className="hidden md:block absolute bottom-4 left-4 z-[450] rounded-[8px] border border-zinc-200 bg-white px-3 py-2.5 text-xs"
            >
              <p className="font-medium text-zinc-700 mb-1.5">Risk Level</p>
              <div className="flex items-center gap-3">
                {(["low", "moderate", "high", "critical"] as RiskLevel[]).map((lvl) => (
                  <div key={lvl} className="flex items-center gap-1.5 text-zinc-700">
                    <span
                      className="h-2.5 w-2.5 rounded-full inline-block"
                      style={{ backgroundColor: RISK_COLORS[lvl] }}
                      aria-hidden="true"
                    />
                    <span>{RISK_LEVEL_STYLES[lvl].label}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Mobile Bottom Sheet Controls */}
        <div className="md:hidden fixed inset-x-0 bottom-0 z-[900] bg-white border-t border-zinc-200">
          <div className="px-4 py-2 flex items-center justify-between gap-2">
            <div className="text-xs text-zinc-700 truncate">
              <strong className="font-medium text-zinc-900">
                {HAZARD_OPTIONS.find((h) => h.value === selectedHazard)?.label}
              </strong>{" "}
              · <span className="tabular-nums">{talukaMarkers.length} talukas</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setListViewOpen((v) => !v)}
              >
                {listViewOpen ? "Map" : "List"}
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() => setMobileSheetOpen((o) => !o)}
              >
                {mobileSheetOpen ? "Hide" : "Filters"}
              </Button>
            </div>
          </div>
          {mobileSheetOpen && (
            <div className="max-h-[60vh] overflow-y-auto p-4 border-t border-zinc-200">
              {controlsBody}
            </div>
          )}
        </div>
      </div>

      {/* Right-Side Taluka Detail Drawer (takes precedence over district panel) */}
      {selectedTalukaId && (
        <TalukaDrawer
          talukaId={selectedTalukaId}
          allPredictions={predictions}
          selectedHazard={selectedHazard}
          onClose={() => handleSelectTaluka(null)}
        />
      )}

      {/* Right-Side District Summary Drawer (when no taluka is open) */}
      {!selectedTalukaId && selectedDistrict && (
        <DistrictDrawer
          districtId={selectedDistrict.id}
          districtName={selectedDistrict.name}
          allPredictions={predictions}
          incidents={incidents}
          selectedHazard={selectedHazard}
          onClose={() => setSelectedDistrict(null)}
        />
      )}
    </div>
  );
}
