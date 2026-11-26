"use client";

import * as React from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Marker,
  Tooltip as LeafletTooltip,
  Popup,
  GeoJSON,
  Pane,
  useMap,
} from "react-leaflet";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { DISASTER_TYPE_LABELS, DisasterType, STATUS_LABELS, IncidentStatus } from "@/lib/incidents";
import { RISK_COLORS, type RiskLevel } from "@/lib/risk";
import { HazardSelection, RISK_LABELS, formatIST } from "@/lib/risk-data";
import type { ValidatedDistrictFeature } from "@/lib/district-geojson";

export interface MapTalukaPoint {
  taluka_id: string;
  taluka_name: string;
  district_id: string;
  district_name: string;
  lat: number;
  lon: number;
  risk_score: number;
  risk_level: RiskLevel;
  driving_type: DisasterType;
  is_informational: boolean;
}

export interface MapIncidentPoint {
  id: string;
  taluka_id?: string;
  title: string;
  type: DisasterType;
  severity: RiskLevel;
  status: IncidentStatus;
  lat: number | null;
  lon: number | null;
  created_at: string;
}

export interface MapEarthquakePoint {
  usgs_id: string;
  event_time: string;
  magnitude: number;
  depth_km: number | null;
  lat: number;
  lon: number;
  place: string | null;
}

export interface MapShelterPoint {
  id: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  capacity: number;
  current_occupancy: number;
  status: "open" | "near_full" | "full" | "closed";
  contact_name: string;
  contact_phone: string;
  has_food: boolean;
  has_water: boolean;
  has_medical: boolean;
  talukas?: { id: string; name: string; district_id: string } | null;
}

export interface MapTeamPoint {
  id: string;
  name: string;
  speciality: string;
  status: "available" | "deployed" | "off_duty";
  member_count: number;
  lat: number | null;
  lon: number | null;
  talukas?: { id: string; name: string; district_id: string; lat: number; lon: number } | null;
}

export interface FlyTarget {
  lat: number;
  lon: number;
  seq: number;
}

interface LeafletMapProps {
  basemap: "satellite" | "street";
  showRisk: boolean;
  showIncidents: boolean;
  showEarthquakes: boolean;
  showDistricts: boolean;
  showShelters?: boolean;
  showTeams?: boolean;
  userRole?: string;
  districtCollection: FeatureCollection<Polygon | MultiPolygon> | null;
  districtFeatures: ValidatedDistrictFeature[];
  selectedHazard: HazardSelection;
  talukaPoints: MapTalukaPoint[];
  incidents: MapIncidentPoint[];
  earthquakes: MapEarthquakePoint[];
  shelters?: MapShelterPoint[];
  teams?: MapTeamPoint[];
  selectedTalukaId: string | null;
  flyTarget: FlyTarget | null;
  onSelectTaluka: (talukaId: string) => void;
  onSelectDistrict: (districtId: string, districtName: string) => void;
}

const PUNE_DIVISION_BOUNDS: L.LatLngBoundsExpression = [
  [15.6, 73.0],
  [19.2, 76.4],
];

const MAX_PAN_BOUNDS: L.LatLngBoundsExpression = [
  [14.8, 72.0],
  [20.2, 77.5],
];

const INCIDENT_TYPE_LETTERS: Record<DisasterType, string> = {
  flood: "F",
  landslide: "L",
  fire: "R",
  earthquake: "E",
  cyclone: "C",
  heavy_rain: "H",
  other: "O",
};

const iconCache = new Map<string, L.DivIcon>();

function getIncidentDivIcon(type: DisasterType, severity: RiskLevel): L.DivIcon {
  const key = `${type}:${severity}`;
  const cached = iconCache.get(key);
  if (cached) return cached;

  const bg = RISK_COLORS[severity] || "#18181b";
  const letter = INCIDENT_TYPE_LETTERS[type] || "I";
  const icon = L.divIcon({
    className: "",
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    html: `<div style="width:20px;height:20px;background:${bg};color:#ffffff;border:1.5px solid #ffffff;border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;font-family:Inter,sans-serif;">${letter}</div>`,
  });
  iconCache.set(key, icon);
  return icon;
}

function getDistrictLineWeight(zoom: number): number {
  if (zoom <= 7) return 1;
  if (zoom <= 10) return 1.5;
  return 2;
}

function getDistrictLineColor(basemap: "satellite" | "street"): string {
  return basemap === "street" ? "#52525b" : "#ffffff";
}

class DistrictLayerErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(err: unknown) {
    if (process.env.NODE_ENV === "development") {
      console.warn("[DisasterOps] District layer error boundary caught:", err);
    }
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function MapViewportController({ flyTarget }: { flyTarget: FlyTarget | null }) {
  const map = useMap();
  const initializedRef = React.useRef(false);

  React.useEffect(() => {
    if (!initializedRef.current) {
      map.fitBounds(PUNE_DIVISION_BOUNDS, { padding: [20, 20] });
      initializedRef.current = true;
    }
  }, [map]);

  React.useEffect(() => {
    if (flyTarget) {
      map.flyTo([flyTarget.lat, flyTarget.lon], 10, { duration: 0.7 });
    }
  }, [map, flyTarget]);

  return null;
}

const DistrictsLayer = React.memo(function DistrictsLayer({
  districtCollection,
  districtFeatures,
  basemap,
  onSelectDistrict,
}: {
  districtCollection: FeatureCollection<Polygon | MultiPolygon>;
  districtFeatures: ValidatedDistrictFeature[];
  basemap: "satellite" | "street";
  onSelectDistrict: (districtId: string, districtName: string) => void;
}) {
  const map = useMap();
  const geoJsonRef = React.useRef<L.GeoJSON | null>(null);
  const basemapRef = React.useRef(basemap);
  const onSelectRef = React.useRef(onSelectDistrict);
  const [showLabels, setShowLabels] = React.useState<boolean>(() => {
    const z = map.getZoom();
    return z >= 8 && z <= 10;
  });

  basemapRef.current = basemap;
  onSelectRef.current = onSelectDistrict;

  const baseStyleFn = React.useCallback((): L.PathOptions => {
    const stroke = getDistrictLineColor(basemapRef.current);
    const weight = getDistrictLineWeight(map.getZoom());
    return {
      color: stroke,
      weight,
      opacity: 0.85,
      fillColor: stroke,
      fillOpacity: 0.01,
    };
  }, [map]);

  // Update line weight on zoomend (not on every render) and toggle labels at zoom 8..10
  React.useEffect(() => {
    const handleZoomEnd = () => {
      const z = map.getZoom();
      setShowLabels(z >= 8 && z <= 10);
      geoJsonRef.current?.setStyle(baseStyleFn);
    };

    handleZoomEnd();
    map.on("zoomend", handleZoomEnd);
    return () => {
      map.off("zoomend", handleZoomEnd);
    };
  }, [map, baseStyleFn]);

  // Update stroke color cleanly when basemap toggles between Satellite and Street
  React.useEffect(() => {
    geoJsonRef.current?.setStyle(baseStyleFn);
  }, [basemap, baseStyleFn]);

  const onEachFeature = React.useCallback(
    (feature: Feature, layer: L.Layer) => {
      const props = (feature.properties || {}) as {
        __districtId?: string;
        __districtName?: string;
      };
      const districtId = props.__districtId || "";
      const districtName = props.__districtName || "District";

      layer.on({
        mouseover: (e: L.LeafletMouseEvent) => {
          const target = e.target as L.Path;
          target.setStyle({
            weight: getDistrictLineWeight(map.getZoom()) + 1,
            opacity: 1,
          });
        },
        mouseout: (e: L.LeafletMouseEvent) => {
          const target = e.target as L.Path;
          target.setStyle({
            weight: getDistrictLineWeight(map.getZoom()),
            opacity: 0.85,
          });
        },
        click: (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          if (districtId) {
            onSelectRef.current(districtId, districtName);
          }
        },
      });
    },
    [map]
  );

  const labelClass =
    basemap === "street"
      ? "district-name-label district-name-label--street"
      : "district-name-label";

  return (
    <Pane name="districts" style={{ zIndex: 350 }}>
      <GeoJSON
        ref={geoJsonRef}
        data={districtCollection}
        pane="districts"
        style={baseStyleFn}
        onEachFeature={onEachFeature}
      />
      {showLabels &&
        districtFeatures.map((df) => (
          <CircleMarker
            key={`label-${df.districtId}-${basemap}`}
            center={df.centroid}
            radius={0}
            pane="districts"
            interactive={false}
            pathOptions={{ stroke: false, fill: false }}
          >
            <LeafletTooltip
              permanent
              direction="center"
              className={labelClass}
              interactive={false}
            >
              {df.districtName}
            </LeafletTooltip>
          </CircleMarker>
        ))}
    </Pane>
  );
});

const RiskMarkersLayer = React.memo(function RiskMarkersLayer({
  points,
  selectedHazard,
  selectedTalukaId,
  onSelectTaluka,
}: {
  points: MapTalukaPoint[];
  selectedHazard: HazardSelection;
  selectedTalukaId: string | null;
  onSelectTaluka: (id: string) => void;
}) {
  return (
    <>
      {points.map((pt) => {
        const radius = 8 + (Math.max(0, Math.min(100, pt.risk_score)) / 100) * 8;
        const color = RISK_COLORS[pt.risk_level];
        const isSelected = pt.taluka_id === selectedTalukaId;
        const isCritical = pt.risk_level === "critical";

        return (
          <React.Fragment key={pt.taluka_id}>
            {isCritical && (
              <CircleMarker
                center={[pt.lat, pt.lon]}
                radius={radius + 5}
                pathOptions={{
                  color: RISK_COLORS.critical,
                  fillColor: "transparent",
                  fillOpacity: 0,
                  weight: 2,
                  className: "critical-pulse-ring",
                }}
                interactive={false}
              />
            )}
            <CircleMarker
              center={[pt.lat, pt.lon]}
              radius={radius}
              pathOptions={{
                color: isSelected ? "#18181b" : "#ffffff",
                weight: isSelected ? 2.5 : 1.5,
                fillColor: color,
                fillOpacity: 0.85,
              }}
              eventHandlers={{
                click: () => onSelectTaluka(pt.taluka_id),
              }}
            >
              <LeafletTooltip direction="top" offset={[0, -6]}>
                <div className="text-xs leading-snug">
                  <div className="font-semibold text-zinc-900">
                    {pt.taluka_name} ({pt.district_name})
                  </div>
                  <div className="text-zinc-700">
                    {RISK_LABELS[pt.risk_level]} &middot; Score {pt.risk_score}
                  </div>
                  {selectedHazard === "overall" && (
                    <div className="text-zinc-500">
                      Driven by {DISASTER_TYPE_LABELS[pt.driving_type]}
                    </div>
                  )}
                </div>
              </LeafletTooltip>
            </CircleMarker>
          </React.Fragment>
        );
      })}
    </>
  );
});

const IncidentsLayer = React.memo(function IncidentsLayer({
  incidents,
}: {
  incidents: MapIncidentPoint[];
}) {
  return (
    <>
      {incidents
        .filter((inc) => inc.lat !== null && inc.lon !== null)
        .map((inc) => (
          <Marker
            key={inc.id}
            position={[inc.lat as number, inc.lon as number]}
            icon={getIncidentDivIcon(inc.type, inc.severity)}
          >
            <Popup>
              <div className="text-xs space-y-1 min-w-[180px]">
                <div className="font-semibold text-zinc-900">{inc.title}</div>
                <div className="text-zinc-600">
                  {DISASTER_TYPE_LABELS[inc.type]} &middot; {RISK_LABELS[inc.severity]} &middot;{" "}
                  {STATUS_LABELS[inc.status]}
                </div>
                <a
                  href={`/dashboard/incidents/${inc.id}`}
                  className="inline-block font-medium text-zinc-900 underline underline-offset-4 pt-1"
                >
                  Open incident &rarr;
                </a>
              </div>
            </Popup>
          </Marker>
        ))}
    </>
  );
});

const EarthquakesLayer = React.memo(function EarthquakesLayer({
  earthquakes,
}: {
  earthquakes: MapEarthquakePoint[];
}) {
  return (
    <>
      {earthquakes.map((eq) => {
        const radius = Math.max(6, Math.min(20, eq.magnitude * 3));
        return (
          <CircleMarker
            key={eq.usgs_id}
            center={[eq.lat, eq.lon]}
            radius={radius}
            pathOptions={{
              color: "#52525b",
              weight: 1.5,
              fillColor: "#a1a1aa",
              fillOpacity: 0.6,
            }}
          >
            <LeafletTooltip direction="top">
              <div className="text-xs leading-snug">
                <div className="font-semibold text-zinc-900">
                  M{Number(eq.magnitude).toFixed(1)} Earthquake
                </div>
                <div className="text-zinc-700">
                  Depth: {eq.depth_km !== null ? `${Number(eq.depth_km).toFixed(1)} km` : "—"}
                </div>
                <div className="text-zinc-600">{eq.place || "Pune Division region"}</div>
                <div className="text-zinc-500">{formatIST(eq.event_time)} IST</div>
              </div>
            </LeafletTooltip>
          </CircleMarker>
        );
      })}
    </>
  );
});

const shelterIconCache = new Map<string, L.DivIcon>();
const teamIconCache = new Map<string, L.DivIcon>();

const SHELTER_COLORS: Record<string, string> = {
  open: "#16a34a",
  near_full: "#f59e0b",
  full: "#dc2626",
  closed: "#71717a",
};

const TEAM_COLORS: Record<string, string> = {
  available: "#16a34a",
  deployed: "#2563eb",
  off_duty: "#71717a",
};

function getShelterDivIcon(status: string): L.DivIcon {
  const cached = shelterIconCache.get(status);
  if (cached) return cached;
  const bg = SHELTER_COLORS[status] || "#16a34a";
  const icon = L.divIcon({
    className: "",
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    html: `<div style="width:18px;height:18px;background:${bg};color:#ffffff;border:1.5px solid #ffffff;border-radius:2px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;font-family:Inter,sans-serif;">S</div>`,
  });
  shelterIconCache.set(status, icon);
  return icon;
}

function getTeamDivIcon(status: string): L.DivIcon {
  const cached = teamIconCache.get(status);
  if (cached) return cached;
  const bg = TEAM_COLORS[status] || "#2563eb";
  const icon = L.divIcon({
    className: "",
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    html: `<div style="width:14px;height:14px;margin:2px;background:${bg};border:1.5px solid #ffffff;transform:rotate(45deg);display:flex;align-items:center;justify-content:center;"><span style="width:4px;height:4px;background:#ffffff;border-radius:9999px;display:block;"></span></div>`,
  });
  teamIconCache.set(status, icon);
  return icon;
}

const SheltersLayer = React.memo(function SheltersLayer({
  shelters,
}: {
  shelters: MapShelterPoint[];
}) {
  return (
    <>
      {shelters.map((s) => (
        <Marker
          key={`shelter-${s.id}`}
          position={[s.lat, s.lon]}
          icon={getShelterDivIcon(s.status)}
        >
          <Popup>
            <div className="text-xs space-y-1 min-w-[190px]">
              <div className="font-semibold text-zinc-900">{s.name}</div>
              <div className="text-zinc-600 capitalize">
                {s.status.replace("_", " ")} &middot; {s.current_occupancy}/{s.capacity} beds
              </div>
              <div className="text-zinc-500">{s.address}</div>
              <div className="text-zinc-600">
                Amenities:{" "}
                {[
                  s.has_food ? "Food" : null,
                  s.has_water ? "Water" : null,
                  s.has_medical ? "Medical" : null,
                ]
                  .filter(Boolean)
                  .join(", ") || "Basic"}
              </div>
              <div className="text-zinc-700">
                Contact: {s.contact_name} ({s.contact_phone})
              </div>
            </div>
          </Popup>
        </Marker>
      ))}
    </>
  );
});

const RescueTeamsLayer = React.memo(function RescueTeamsLayer({
  teams,
}: {
  teams: MapTeamPoint[];
}) {
  return (
    <>
      {teams
        .filter((t) => (t.lat ?? t.talukas?.lat) != null && (t.lon ?? t.talukas?.lon) != null)
        .map((t) => {
          const lat = (t.lat ?? t.talukas?.lat) as number;
          const lon = (t.lon ?? t.talukas?.lon) as number;
          return (
            <Marker
              key={`team-${t.id}`}
              position={[lat, lon]}
              icon={getTeamDivIcon(t.status)}
            >
              <Popup>
                <div className="text-xs space-y-1 min-w-[180px]">
                  <div className="font-semibold text-zinc-900">{t.name}</div>
                  <div className="text-zinc-600 capitalize">
                    {t.status.replace("_", " ")} &middot; {t.member_count} members
                  </div>
                  <div className="text-zinc-600">{t.speciality}</div>
                  {t.talukas?.name && (
                    <div className="text-zinc-500">Base: {t.talukas.name}</div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
    </>
  );
});

export default function LeafletMap({
  basemap,
  showRisk,
  showIncidents,
  showEarthquakes,
  showDistricts,
  showShelters = false,
  showTeams = false,
  userRole = "citizen",
  districtCollection,
  districtFeatures,
  selectedHazard,
  talukaPoints,
  incidents,
  earthquakes,
  shelters = [],
  teams = [],
  selectedTalukaId,
  flyTarget,
  onSelectTaluka,
  onSelectDistrict,
}: LeafletMapProps) {
  return (
    <MapContainer
      center={[17.8, 74.5]}
      zoom={8}
      minZoom={7}
      maxBounds={MAX_PAN_BOUNDS}
      maxBoundsViscosity={0.9}
      className="w-full h-full z-0"
    >
      <MapViewportController flyTarget={flyTarget} />

      {basemap === "satellite" ? (
        <>
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            attribution="Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
          />
          <TileLayer
            url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            attribution="Labels &copy; Esri"
          />
        </>
      ) : (
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
      )}

      {showDistricts && districtCollection && (
        <DistrictLayerErrorBoundary>
          <DistrictsLayer
            districtCollection={districtCollection}
            districtFeatures={districtFeatures}
            basemap={basemap}
            onSelectDistrict={onSelectDistrict}
          />
        </DistrictLayerErrorBoundary>
      )}

      {showRisk && (
        <RiskMarkersLayer
          points={talukaPoints}
          selectedHazard={selectedHazard}
          selectedTalukaId={selectedTalukaId}
          onSelectTaluka={onSelectTaluka}
        />
      )}

      {showIncidents && <IncidentsLayer incidents={incidents} />}

      {showEarthquakes && <EarthquakesLayer earthquakes={earthquakes} />}

      {showShelters && <SheltersLayer shelters={shelters} />}

      {showTeams && userRole !== "citizen" && <RescueTeamsLayer teams={teams} />}
    </MapContainer>
  );
}
