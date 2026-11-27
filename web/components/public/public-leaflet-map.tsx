"use client";

import * as React from "react";
import type LType from "leaflet";
import "leaflet/dist/leaflet.css";
import { RISK_COLORS, type RiskLevel } from "@/lib/risk";
import {
  DISTRICT_GEOJSON_PATH,
  validateDistrictGeoJson,
} from "@/lib/district-geojson";
import { PUNE_DIVISION_BOUNDS } from "@/lib/resources";
import {
  HAZARD_LABELS_I18N,
  LEVEL_LABELS_I18N,
  type AlertLang,
} from "@/lib/i18n-alerts";
import type {
  PublicDistrictRow,
  PublicRiskRow,
  PublicShelterRow,
  PublicVerifiedIncidentRow,
} from "@/lib/public-data";

export type PublicMapSelection =
  | { kind: "risk"; data: PublicRiskRow }
  | { kind: "shelter"; data: PublicShelterRow }
  | { kind: "incident"; data: PublicVerifiedIncidentRow };

interface PublicLeafletMapProps {
  lang: AlertLang;
  basemap: "street" | "satellite";
  risks: PublicRiskRow[];
  shelters: PublicShelterRow[];
  incidents: PublicVerifiedIncidentRow[];
  districts: PublicDistrictRow[];
  hasDistrictGeoJson: boolean;
  showRisks?: boolean;
  showShelters?: boolean;
  showIncidents?: boolean;
  selectedKey?: string | null;
  onSelect?: (sel: PublicMapSelection) => void;
  heightClass?: string;
}

const PUNE_CENTER: [number, number] = [18.1, 74.3];

export default function PublicLeafletMap({
  lang,
  basemap,
  risks,
  shelters,
  incidents,
  districts,
  hasDistrictGeoJson,
  showRisks = true,
  showShelters = true,
  showIncidents = true,
  selectedKey = null,
  onSelect,
  heightClass = "h-[460px] md:h-[540px]",
}: PublicLeafletMapProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<LType.Map | null>(null);
  const tileRef = React.useRef<LType.TileLayer | null>(null);
  const boundaryLayerRef = React.useRef<LType.LayerGroup | null>(null);
  const riskLayerRef = React.useRef<LType.LayerGroup | null>(null);
  const shelterLayerRef = React.useRef<LType.LayerGroup | null>(null);
  const incidentLayerRef = React.useRef<LType.LayerGroup | null>(null);
  const leafletRef = React.useRef<typeof LType | null>(null);
  const [mapReady, setMapReady] = React.useState(false);

  // Initialize Leaflet map once on client
  React.useEffect(() => {
    let active = true;
    async function init() {
      if (!containerRef.current || mapRef.current) return;
      const L = await import("leaflet");
      if (!active || !containerRef.current) return;
      leafletRef.current = L;

      const map = L.map(containerRef.current, {
        center: PUNE_CENTER,
        zoom: 8,
        minZoom: 7,
        maxZoom: 17,
        maxBounds: [
          [PUNE_DIVISION_BOUNDS.minLat - 0.5, PUNE_DIVISION_BOUNDS.minLon - 0.5],
          [PUNE_DIVISION_BOUNDS.maxLat + 0.5, PUNE_DIVISION_BOUNDS.maxLon + 0.5],
        ],
      });

      map.createPane("boundariesPane");
      map.getPane("boundariesPane")!.style.zIndex = "350";

      map.createPane("markersPane");
      map.getPane("markersPane")!.style.zIndex = "450";

      boundaryLayerRef.current = L.layerGroup().addTo(map);
      riskLayerRef.current = L.layerGroup().addTo(map);
      shelterLayerRef.current = L.layerGroup().addTo(map);
      incidentLayerRef.current = L.layerGroup().addTo(map);

      mapRef.current = map;
      setMapReady(true);
    }
    init();

    return () => {
      active = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Basemap tiles
  React.useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!mapReady || !map || !L) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
      tileRef.current = null;
    }

    const url =
      basemap === "satellite"
        ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

    const attribution =
      basemap === "satellite"
        ? "Tiles &copy; Esri"
        : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

    tileRef.current = L.tileLayer(url, { attribution, maxZoom: 18 }).addTo(map);
  }, [mapReady, basemap]);

  // District GeoJSON boundaries
  React.useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    const group = boundaryLayerRef.current;
    if (!mapReady || !map || !L || !group || !hasDistrictGeoJson) return;

    let cancelled = false;
    fetch(DISTRICT_GEOJSON_PATH)
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        if (cancelled || !raw) return;
        const geoResult = validateDistrictGeoJson(raw, districts);
        group.clearLayers();
        if (!geoResult.valid || !geoResult.featureCollection) return;

        L.geoJSON(
          geoResult.featureCollection as unknown as GeoJSON.GeoJsonObject,
          {
            pane: "boundariesPane",
            style: {
              color: basemap === "satellite" ? "#e4e4e7" : "#52525b",
              weight: 1.5,
              opacity: 0.75,
              fillOpacity: 0.04,
            },
          }
        ).addTo(group);
      })
      .catch(() => {
        // Ignore non-critical boundary overlay failure
      });

    return () => {
      cancelled = true;
    };
  }, [mapReady, districts, hasDistrictGeoJson, basemap]);

  // Markers for risks, shelters, coarse incidents
  React.useEffect(() => {
    const L = leafletRef.current;
    const rGroup = riskLayerRef.current;
    const sGroup = shelterLayerRef.current;
    const iGroup = incidentLayerRef.current;
    if (!mapReady || !L || !rGroup || !sGroup || !iGroup) return;

    rGroup.clearLayers();
    sGroup.clearLayers();
    iGroup.clearLayers();

    if (showRisks) {
      for (const r of risks) {
        if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
        const color = RISK_COLORS[r.risk_level as RiskLevel] || RISK_COLORS.low;
        const radius = 6 + Math.min(8, Math.round((r.risk_score / 100) * 8));
        const isSelected = selectedKey === `risk-${r.taluka_id}`;
        const name = lang === "mr" ? r.taluka_name_mr || r.taluka_name : r.taluka_name;
        const levelLabel = LEVEL_LABELS_I18N[lang][r.risk_level] || r.risk_level;

        const marker = L.circleMarker([r.lat, r.lon], {
          pane: "markersPane",
          radius: isSelected ? radius + 3 : radius,
          color: isSelected ? "#18181b" : "#ffffff",
          weight: isSelected ? 2.5 : 1.5,
          fillColor: color,
          fillOpacity: 0.88,
        });

        marker.bindTooltip(`${name} (${levelLabel})`, { direction: "top" });
        marker.on("click", () => {
          onSelect?.({ kind: "risk", data: r });
        });
        marker.addTo(rGroup);
      }
    }

    if (showShelters) {
      for (const s of shelters) {
        if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
        const isSelected = selectedKey === `shelter-${s.id}`;
        const fill =
          s.status === "full"
            ? "#d97706"
            : s.status === "near_full"
              ? "#0284c7"
              : "#0f766e";

        const marker = L.circleMarker([s.lat, s.lon], {
          pane: "markersPane",
          radius: isSelected ? 9 : 7,
          color: isSelected ? "#18181b" : "#ffffff",
          weight: isSelected ? 2.5 : 1.5,
          fillColor: fill,
          fillOpacity: 0.92,
        });
        marker.bindTooltip(s.name, { direction: "top" });
        marker.on("click", () => {
          onSelect?.({ kind: "shelter", data: s });
        });
        marker.addTo(sGroup);
      }
    }

    if (showIncidents) {
      for (const inc of incidents) {
        if (inc.lat === null || inc.lon === null) continue;
        const isSelected = selectedKey === `incident-${inc.id}`;
        const hazardLabel = HAZARD_LABELS_I18N[lang][inc.type] || inc.type;
        const marker = L.circleMarker([inc.lat, inc.lon], {
          pane: "markersPane",
          radius: isSelected ? 9 : 7,
          color: "#18181b",
          weight: 2,
          fillColor: RISK_COLORS[inc.severity as RiskLevel] || "#dc2626",
          fillOpacity: 0.9,
        });
        marker.bindTooltip(hazardLabel, { direction: "top" });
        marker.on("click", () => {
          onSelect?.({ kind: "incident", data: inc });
        });
        marker.addTo(iGroup);
      }
    }
  }, [
    mapReady,
    lang,
    risks,
    shelters,
    incidents,
    showRisks,
    showShelters,
    showIncidents,
    selectedKey,
    onSelect,
  ]);

  return (
    <div
      ref={containerRef}
      aria-label={
        lang === "mr" ? "पुणे विभाग आपत्ती धोका नकाशा" : "Pune Division Disaster Risk Map"
      }
      className={`w-full rounded-[8px] border border-zinc-200 bg-zinc-100 overflow-hidden ${heightClass}`}
    />
  );
}
