"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Layers, List, Map as MapIcon, MapPin, Phone, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoBadge, RiskBadge, SeverityBadge, StatusBadge } from "@/components/shared/badges";
import type { PublicMapSelection } from "@/components/public/public-leaflet-map";
import { formatDateTimeIST } from "@/lib/format";
import {
  HAZARD_LABELS_I18N,
  LEVEL_LABELS_I18N,
  PUBLIC_UI_I18N,
  withLang,
  type AlertLang,
} from "@/lib/i18n-alerts";
import {
  summarizeOverallTalukaRisks,
  type PublicDistrictRow,
  type PublicRiskRow,
  type PublicShelterRow,
  type PublicVerifiedIncidentRow,
} from "@/lib/public-data";
import { RISK_COLORS } from "@/lib/risk";

const PublicLeafletMap = dynamic(
  () => import("@/components/public/public-leaflet-map"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[460px] md:h-[540px] w-full rounded-[8px] border border-zinc-200 bg-zinc-100 animate-pulse flex items-center justify-center text-sm text-zinc-500">
        Loading map...
      </div>
    ),
  }
);

const HAZARD_FILTERS = [
  "overall",
  "flood",
  "heavy_rain",
  "landslide",
  "fire",
  "cyclone",
  "earthquake",
] as const;

interface PublicMapViewProps {
  lang: AlertLang;
  initialRisks: PublicRiskRow[];
  initialShelters: PublicShelterRow[];
  initialIncidents: PublicVerifiedIncidentRow[];
  initialDistricts: PublicDistrictRow[];
  hasDistrictGeoJson: boolean;
}

export function PublicMapView({
  lang,
  initialRisks,
  initialShelters,
  initialIncidents,
  initialDistricts,
  hasDistrictGeoJson,
}: PublicMapViewProps) {
  const ui = PUBLIC_UI_I18N[lang];
  const [risks, setRisks] = React.useState(initialRisks);
  const [shelters, setShelters] = React.useState(initialShelters);
  const [incidents, setIncidents] = React.useState(initialIncidents);
  const [hazardFilter, setHazardFilter] = React.useState<string>("overall");
  const [basemap, setBasemap] = React.useState<"street" | "satellite">("street");
  const [viewMode, setViewMode] = React.useState<"map" | "list">("map");
  const [showShelters, setShowShelters] = React.useState(true);
  const [showIncidents, setShowIncidents] = React.useState(true);
  const [selected, setSelected] = React.useState<PublicMapSelection | null>(null);

  // Visibility-gated 120-second polling against /api/public/map
  React.useEffect(() => {
    let active = true;
    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/public/map", { cache: "default" });
        if (!res.ok || !active) return;
        const json = await res.json();
        if (!active) return;
        if (Array.isArray(json.risks)) setRisks(json.risks);
        if (Array.isArray(json.shelters)) setShelters(json.shelters);
        if (Array.isArray(json.incidents)) setIncidents(json.incidents);
      } catch {
        // Silent fallback: keep last rendered snapshot
      }
    };

    const id = window.setInterval(poll, 120_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const displayedRisks = React.useMemo(() => {
    if (hazardFilter === "overall") {
      return summarizeOverallTalukaRisks(risks).overallRows;
    }
    return risks.filter((r) => r.disaster_type === hazardFilter);
  }, [risks, hazardFilter]);

  const selectedKey = React.useMemo(() => {
    if (!selected) return null;
    if (selected.kind === "risk") return `risk-${selected.data.taluka_id}`;
    if (selected.kind === "shelter") return `shelter-${selected.data.id}`;
    return `incident-${selected.data.id}`;
  }, [selected]);

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="rounded-[8px] border border-zinc-200 bg-white p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {HAZARD_FILTERS.map((h) => {
              const label =
                h === "overall"
                  ? lang === "mr"
                    ? "एकूण धोका"
                    : "Overall"
                  : HAZARD_LABELS_I18N[lang][h] || h;
              const active = hazardFilter === h;
              return (
                <button
                  key={h}
                  type="button"
                  onClick={() => {
                    setHazardFilter(h);
                    setSelected(null);
                  }}
                  className={`rounded-[6px] px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-zinc-900 text-white"
                      : "border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="View mode"
              className="inline-flex rounded-[6px] border border-zinc-200 bg-zinc-50 p-0.5 text-xs"
            >
              <button
                type="button"
                onClick={() => setViewMode("map")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 font-medium ${
                  viewMode === "map"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-700 hover:text-zinc-900"
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {ui.mapViewLabel}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 font-medium ${
                  viewMode === "list"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-700 hover:text-zinc-900"
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                {ui.listViewLabel}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100 text-xs text-zinc-600">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showShelters}
                onChange={(e) => setShowShelters(e.target.checked)}
                className="rounded border-zinc-300"
              />
              <span>
                {lang === "mr"
                  ? `निवारा केंद्रे (${shelters.length})`
                  : `Shelters (${shelters.length})`}
              </span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showIncidents}
                onChange={(e) => setShowIncidents(e.target.checked)}
                className="rounded border-zinc-300"
              />
              <span>
                {lang === "mr"
                  ? `पडताळलेल्या घटना (${incidents.length})`
                  : `Verified Incidents (${incidents.length})`}
              </span>
            </label>
          </div>

          {viewMode === "map" && (
            <button
              type="button"
              onClick={() =>
                setBasemap((b) => (b === "street" ? "satellite" : "street"))
              }
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-zinc-200 bg-white px-2.5 py-1 font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              {basemap === "street"
                ? lang === "mr"
                  ? "उपग्रह दृश्य"
                  : "Satellite view"
                : lang === "mr"
                  ? "रस्ता नकाशा"
                  : "Street map"}
            </button>
          )}
        </div>
      </div>

      {/* Main Map or List View + Tap Details Drawer */}
      {viewMode === "map" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-2">
            <PublicLeafletMap
              lang={lang}
              basemap={basemap}
              risks={displayedRisks}
              shelters={shelters.filter((s) => s.status !== "closed")}
              incidents={incidents}
              districts={initialDistricts}
              hasDistrictGeoJson={hasDistrictGeoJson}
              showShelters={showShelters}
              showIncidents={showIncidents}
              selectedKey={selectedKey}
              onSelect={setSelected}
            />

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600">
              {(["critical", "high", "moderate", "low"] as const).map((lvl) => (
                <span key={lvl} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full inline-block"
                    style={{ backgroundColor: RISK_COLORS[lvl] }}
                    aria-hidden="true"
                  />
                  {LEVEL_LABELS_I18N[lang][lvl]}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full inline-block bg-teal-700"
                  aria-hidden="true"
                />
                {lang === "mr" ? "निवारा केंद्र" : "Shelter"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full inline-block border-2 border-zinc-900 bg-red-600"
                  aria-hidden="true"
                />
                {lang === "mr" ? "घटना (अंदाजे स्थान)" : "Incident (coarse)"}
              </span>
            </div>
          </div>

          <div>
            <Card className="border-zinc-200 bg-white">
              <CardHeader className="pb-2 flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-semibold text-zinc-900">
                  {lang === "mr" ? "निवडलेला तपशील" : "Selected Marker Details"}
                </CardTitle>
                {selected && (
                  <button
                    type="button"
                    aria-label="Close selection"
                    onClick={() => setSelected(null)}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </CardHeader>
              <CardContent className="text-sm">
                {!selected ? (
                  <p className="text-xs text-zinc-500 leading-relaxed">
                    {lang === "mr"
                      ? "नकाशावरील कोणत्याही तालुक्याचा बिंदू, निवारा केंद्र किंवा घटनेवर टॅप/क्लिक करा."
                      : "Tap or click any taluka marker, open shelter, or verified incident pin on the map to inspect details."}
                  </p>
                ) : selected.kind === "risk" ? (
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-base font-semibold text-zinc-900">
                        {lang === "mr"
                          ? selected.data.taluka_name_mr || selected.data.taluka_name
                          : selected.data.taluka_name}
                      </h3>
                      <p className="text-xs text-zinc-500">
                        {lang === "mr"
                          ? selected.data.district_name_mr || selected.data.district_name
                          : selected.data.district_name}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <RiskBadge level={selected.data.risk_level} />
                      {lang === "mr" && (
                        <span className="text-xs font-medium text-zinc-700">
                          {LEVEL_LABELS_I18N[lang][selected.data.risk_level]}
                        </span>
                      )}
                      <span className="text-xs font-medium text-zinc-800">
                        {HAZARD_LABELS_I18N[lang][selected.data.disaster_type] ||
                          selected.data.disaster_type}
                      </span>
                      <span className="text-xs tabular-nums text-zinc-600 ml-auto">
                        {selected.data.risk_score}/100
                      </span>
                    </div>
                    {selected.data.disaster_type === "earthquake" && (
                      <InfoBadge label={ui.infoBadge} />
                    )}
                    {selected.data.reason && (
                      <p className="text-xs text-zinc-700 leading-relaxed">
                        {selected.data.reason}
                      </p>
                    )}
                    <p className="text-[11px] text-zinc-500">{ui.forecastHorizon}</p>
                    <Link
                      href={withLang(`/public/taluka/${selected.data.taluka_id}`, lang)}
                      className="inline-flex h-8 w-full items-center justify-center rounded-[6px] bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
                    >
                      {lang === "mr" ? "संपूर्ण तालुका माहिती पहा" : "View full taluka details"}
                    </Link>
                  </div>
                ) : selected.kind === "shelter" ? (
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-zinc-900">{selected.data.name}</h3>
                        <p className="text-xs text-zinc-500">
                          {lang === "mr"
                            ? selected.data.taluka_name_mr || selected.data.taluka_name
                            : selected.data.taluka_name}
                        </p>
                      </div>
                      <StatusBadge status={selected.data.status} />
                    </div>
                    <p className="text-xs text-zinc-600">{selected.data.address}</p>
                    <p className="text-xs tabular-nums text-zinc-700">
                      {lang === "mr"
                        ? `मोकळी जागा: ${Math.max(0, selected.data.capacity - selected.data.current_occupancy)} / ${selected.data.capacity}`
                        : `Available: ${Math.max(0, selected.data.capacity - selected.data.current_occupancy)} / ${selected.data.capacity}`}
                    </p>
                    <div className="flex flex-wrap gap-3 pt-1">
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${selected.data.lat},${selected.data.lon}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                      >
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        {ui.directionsLink}
                      </a>
                      {selected.data.contact_phone && (
                        <a
                          href={`tel:${selected.data.contact_phone}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-800 hover:underline"
                        >
                          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                          {selected.data.contact_phone}
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <SeverityBadge severity={selected.data.severity} />
                      <StatusBadge status={selected.data.status} />
                    </div>
                    <h3 className="font-semibold text-zinc-900">
                      {HAZARD_LABELS_I18N[lang][selected.data.type] || selected.data.type}
                    </h3>
                    <p className="text-xs text-zinc-600">
                      {lang === "mr"
                        ? selected.data.taluka_name_mr || selected.data.taluka_name
                        : selected.data.taluka_name}{" "}
                      ·{" "}
                      {lang === "mr"
                        ? selected.data.district_name_mr || selected.data.district_name
                        : selected.data.district_name}
                    </p>
                    <p className="text-xs text-zinc-500 tabular-nums">
                      {selected.data.lat !== null && selected.data.lon !== null
                        ? `${lang === "mr" ? "अंदाजे स्थान:" : "Coarse area:"} ~${selected.data.lat.toFixed(2)}, ${selected.data.lon.toFixed(2)}`
                        : ""}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {formatDateTimeIST(selected.data.created_at)}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        /* Accessible List View Fallback */
        <div className="rounded-[8px] border border-zinc-200 bg-white divide-y divide-zinc-200">
          {displayedRisks.map((r) => (
            <Link
              key={`${r.taluka_id}-${r.disaster_type}`}
              href={withLang(`/public/taluka/${r.taluka_id}`, lang)}
              className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-50 transition-colors"
            >
              <div>
                <p className="text-sm font-medium text-zinc-900">
                  {lang === "mr" ? r.taluka_name_mr || r.taluka_name : r.taluka_name}
                </p>
                <p className="text-xs text-zinc-500">
                  {lang === "mr" ? r.district_name_mr || r.district_name : r.district_name} ·{" "}
                  {HAZARD_LABELS_I18N[lang][r.disaster_type] || r.disaster_type}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium tabular-nums text-zinc-600">
                  {r.risk_score}
                </span>
                <RiskBadge level={r.risk_level} />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
