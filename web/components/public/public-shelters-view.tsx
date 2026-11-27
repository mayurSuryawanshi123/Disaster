"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Compass, Droplets, HeartPulse, Home, MapPin, Phone, Utensils } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/state-views";
import { haversineKm } from "@/lib/resources";
import { PUBLIC_UI_I18N, type AlertLang } from "@/lib/i18n-alerts";
import type { PublicDistrictRow, PublicShelterRow, PublicTalukaRow } from "@/lib/public-data";

const PublicLeafletMap = dynamic(
  () => import("@/components/public/public-leaflet-map"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[340px] w-full rounded-[8px] border border-zinc-200 bg-zinc-100 animate-pulse flex items-center justify-center text-sm text-zinc-500">
        Loading shelter map...
      </div>
    ),
  }
);

interface PublicSheltersViewProps {
  lang: AlertLang;
  shelters: PublicShelterRow[];
  districts: PublicDistrictRow[];
  talukas: PublicTalukaRow[];
  hasDistrictGeoJson: boolean;
}

export function PublicSheltersView({
  lang,
  shelters,
  districts,
  talukas,
  hasDistrictGeoJson,
}: PublicSheltersViewProps) {
  const ui = PUBLIC_UI_I18N[lang];
  const [districtFilter, setDistrictFilter] = React.useState("all");
  const [talukaFilter, setTalukaFilter] = React.useState("all");
  const [openOnly, setOpenOnly] = React.useState(true);
  const [userCoords, setUserCoords] = React.useState<{ lat: number; lon: number } | null>(
    null
  );
  const [geoStatus, setGeoStatus] = React.useState<string | null>(null);
  const [selectedShelterId, setSelectedShelterId] = React.useState<string | null>(null);
  const [showMap, setShowMap] = React.useState(false);

  const visibleTalukas = React.useMemo(() => {
    if (districtFilter === "all") return talukas;
    return talukas.filter((t) => t.district_id === districtFilter);
  }, [talukas, districtFilter]);

  function handleFindNearest() {
    if (!navigator.geolocation) {
      setGeoStatus(
        lang === "mr"
          ? "तुमच्या ब्राउझरमध्ये स्थान सेवा उपलब्ध नाही. कृपया खालील जिल्हा/तालुका निवडा."
          : "Geolocation is not supported in this browser. Please filter by district or taluka below."
      );
      return;
    }

    setGeoStatus(
      lang === "mr" ? "तुमचे स्थान शोधत आहे..." : "Checking device location..."
    );

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Strictly kept in React state in browser memory — never sent to server
        setUserCoords({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        });
        setGeoStatus(
          lang === "mr"
            ? "तुमच्या स्थानापासून अंतरानुसार निवारा केंद्रे क्रमवारीत लावली आहेत."
            : "Sorted shelters closest to your browser location."
        );
      },
      () => {
        setGeoStatus(
          lang === "mr"
            ? "स्थान परवानगी नाकारली. कृपया खालील जिल्हा किंवा तालुका निवडा."
            : "Location access declined. Use the district and taluka dropdowns below."
        );
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  }

  const enriched = React.useMemo(() => {
    const filtered = shelters.filter((s) => {
      if (s.status === "closed") return false;
      if (openOnly && s.status === "full") return false;
      if (districtFilter !== "all" && s.district_id !== districtFilter) return false;
      if (talukaFilter !== "all" && s.taluka_id !== talukaFilter) return false;
      return true;
    });

    const withDistance = filtered.map((s) => ({
      shelter: s,
      distanceKm:
        userCoords && Number.isFinite(s.lat) && Number.isFinite(s.lon)
          ? haversineKm(userCoords.lat, userCoords.lon, s.lat, s.lon)
          : null,
    }));

    if (userCoords) {
      withDistance.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
    } else {
      withDistance.sort((a, b) => {
        const freeA = a.shelter.capacity - a.shelter.current_occupancy;
        const freeB = b.shelter.capacity - b.shelter.current_occupancy;
        return freeB - freeA;
      });
    }

    return withDistance;
  }, [shelters, openOnly, districtFilter, talukaFilter, userCoords]);

  return (
    <div className="space-y-4">
      {/* Find nearest + Privacy note */}
      <div className="rounded-[8px] border border-zinc-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleFindNearest}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-zinc-900 px-3.5 text-xs font-medium text-white hover:bg-zinc-800"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              {ui.findNearestBtn}
            </button>

            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {showMap
                ? lang === "mr"
                  ? "नकाशा लपवा"
                  : "Hide map"
                : lang === "mr"
                  ? "नकाशा पहा"
                  : "Show on map"}
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="rounded border-zinc-300"
            />
            <span>
              {lang === "mr"
                ? "फक्त जागा उपलब्ध केंद्रे दाखवा"
                : "Only shelters with available space"}
            </span>
          </label>
        </div>

        <p className="text-xs text-zinc-500 leading-relaxed">{ui.privacyNoteGeolocation}</p>
        {geoStatus && (
          <p className="text-xs font-medium text-zinc-800" role="status">
            {geoStatus}
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-zinc-100">
          <div>
            <label
              htmlFor="shelter-district-filter"
              className="block text-xs font-medium text-zinc-600 mb-1"
            >
              {lang === "mr" ? "जिल्हा निवडा" : "Filter by district"}
            </label>
            <select
              id="shelter-district-filter"
              value={districtFilter}
              onChange={(e) => {
                setDistrictFilter(e.target.value);
                setTalukaFilter("all");
              }}
              className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
            >
              <option value="all">
                {lang === "mr" ? "सर्व जिल्हे" : "All Districts"}
              </option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>
                  {lang === "mr" ? d.name_mr || d.name : d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="shelter-taluka-filter"
              className="block text-xs font-medium text-zinc-600 mb-1"
            >
              {lang === "mr" ? "तालुका निवडा" : "Filter by taluka"}
            </label>
            <select
              id="shelter-taluka-filter"
              value={talukaFilter}
              onChange={(e) => setTalukaFilter(e.target.value)}
              className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
            >
              <option value="all">
                {lang === "mr" ? "सर्व तालुके" : "All Talukas"}
              </option>
              {visibleTalukas.map((t) => (
                <option key={t.id} value={t.id}>
                  {lang === "mr" ? t.name_mr || t.name : t.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {showMap && (
        <PublicLeafletMap
          lang={lang}
          basemap="street"
          risks={[]}
          shelters={enriched.map((e) => e.shelter)}
          incidents={[]}
          districts={districts}
          hasDistrictGeoJson={hasDistrictGeoJson}
          showRisks={false}
          showShelters
          showIncidents={false}
          selectedKey={selectedShelterId ? `shelter-${selectedShelterId}` : null}
          onSelect={(sel) => {
            if (sel.kind === "shelter") {
              setSelectedShelterId(sel.data.id);
            }
          }}
          heightClass="h-[340px]"
        />
      )}

      {enriched.length === 0 ? (
        <EmptyState
          message={
            lang === "mr"
              ? "निवडलेल्या भागात सध्या कोणतेही निवारा केंद्र उपलब्ध नाही. जिल्हा किंवा तालुका फिल्टर बदलून पहा."
              : "No shelters match the selected filters. Try widening your filter."
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {enriched.map(({ shelter, distanceKm }) => {
            const occPct =
              shelter.capacity > 0
                ? Math.min(100, Math.round((shelter.current_occupancy / shelter.capacity) * 100))
                : 0;
            const freeSpots = Math.max(0, shelter.capacity - shelter.current_occupancy);
            const selected = selectedShelterId === shelter.id;

            return (
              <Card
                key={shelter.id}
                className={`border-zinc-200 bg-white ${selected ? "ring-2 ring-zinc-900" : ""}`}
              >
                <CardContent className="pt-4 space-y-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-zinc-900 flex items-center gap-1.5">
                        <Home className="h-4 w-4 text-zinc-500 flex-shrink-0" aria-hidden="true" />
                        <span>{shelter.name}</span>
                      </h2>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        {lang === "mr"
                          ? shelter.taluka_name_mr || shelter.taluka_name
                          : shelter.taluka_name}
                        {" · "}
                        {lang === "mr"
                          ? shelter.district_name_mr || shelter.district_name
                          : shelter.district_name}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge status={shelter.status} />
                      {distanceKm !== null && (
                        <span className="text-xs font-medium tabular-nums text-zinc-700">
                          {distanceKm.toFixed(1)} km
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-zinc-600">{shelter.address}</p>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-zinc-600 tabular-nums">
                      <span>
                        {lang === "mr"
                          ? `मोकळी जागा: ${freeSpots} (एकूण ${shelter.capacity})`
                          : `Free spots: ${freeSpots} of ${shelter.capacity}`}
                      </span>
                      <span>{occPct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          occPct >= 95
                            ? "bg-red-600"
                            : occPct >= 75
                              ? "bg-amber-500"
                              : "bg-teal-700"
                        }`}
                        style={{ width: `${occPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-700">
                    {shelter.has_food && (
                      <span className="inline-flex items-center gap-1">
                        <Utensils className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                        {lang === "mr" ? "अन्न" : "Food"}
                      </span>
                    )}
                    {shelter.has_water && (
                      <span className="inline-flex items-center gap-1">
                        <Droplets className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                        {lang === "mr" ? "पिण्याचे पाणी" : "Water"}
                      </span>
                    )}
                    {shelter.has_medical && (
                      <span className="inline-flex items-center gap-1">
                        <HeartPulse className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                        {lang === "mr" ? "वैद्यकीय मदत" : "Medical"}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-zinc-100">
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${shelter.lat},${shelter.lon}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                    >
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {ui.directionsLink}
                    </a>

                    {shelter.contact_phone && (
                      <a
                        href={`tel:${shelter.contact_phone}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:underline"
                      >
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                        {shelter.contact_phone}
                      </a>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
