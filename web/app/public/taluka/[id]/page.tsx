import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CloudRain,
  Droplets,
  Home,
  MapPin,
  Phone,
  ShieldCheck,
  Thermometer,
  Wind,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  InfoBadge,
  RiskBadge,
  SeverityBadge,
  StatusBadge,
} from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/state-views";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";
import { formatDateTimeIST } from "@/lib/format";
import {
  formatHazardPhrase,
  HAZARD_LABELS_I18N,
  LEVEL_LABELS_I18N,
  PUBLIC_UI_I18N,
  SAFETY_TIPS_I18N,
  withLang,
} from "@/lib/i18n-alerts";
import {
  fetchPublicAlerts,
  fetchPublicDistrictsAndTalukas,
  fetchPublicRiskLatest,
  fetchPublicShelters,
  fetchPublicVerifiedIncidents,
  fetchPublicWeatherLatest,
} from "@/lib/public-data";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Taluka Hazard Detail — DisasterOps Public Portal",
  description:
    "All 6 hazards, 24-72h weather forecast, open shelters, verified incidents, and safety tips for a Pune Division taluka.",
};

const HAZARD_ORDER = [
  "flood",
  "heavy_rain",
  "landslide",
  "fire",
  "cyclone",
  "earthquake",
] as const;

export default async function PublicTalukaDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);
  const ui = PUBLIC_UI_I18N[lang];
  const talukaId = params.id;

  const [geoRes, riskRes, weatherRes, alertRes, shelterRes, incRes] =
    await Promise.all([
      fetchPublicDistrictsAndTalukas(),
      fetchPublicRiskLatest(),
      fetchPublicWeatherLatest(),
      fetchPublicAlerts(),
      fetchPublicShelters(),
      fetchPublicVerifiedIncidents(),
    ]);

  const taluka = geoRes.data.talukas.find((t) => t.id === talukaId);
  if (!taluka && geoRes.data.talukas.length > 0) {
    notFound();
  }

  const district = taluka
    ? geoRes.data.districts.find((d) => d.id === taluka.district_id)
    : undefined;

  const talukaRisks = riskRes.data
    .filter((r) => r.taluka_id === talukaId)
    .sort((a, b) => {
      const ia = HAZARD_ORDER.indexOf(a.disaster_type as (typeof HAZARD_ORDER)[number]);
      const ib = HAZARD_ORDER.indexOf(b.disaster_type as (typeof HAZARD_ORDER)[number]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  const sampleRisk = talukaRisks[0];
  const talukaName =
    lang === "mr"
      ? taluka?.name_mr || sampleRisk?.taluka_name_mr || taluka?.name || sampleRisk?.taluka_name || "Taluka"
      : taluka?.name || sampleRisk?.taluka_name || "Taluka";
  const districtName =
    lang === "mr"
      ? district?.name_mr || sampleRisk?.district_name_mr || district?.name || sampleRisk?.district_name || ""
      : district?.name || sampleRisk?.district_name || "";
  const resolvedDistrictId = taluka?.district_id || sampleRisk?.district_id || "";

  if (!taluka && !sampleRisk) {
    notFound();
  }

  const weather = weatherRes.data.find((w) => w.taluka_id === talukaId) || null;
  const nowMs = Date.now();
  const activeAlerts = alertRes.data.filter(
    (a) =>
      new Date(a.valid_until).getTime() > nowMs &&
      (a.taluka_ids || []).includes(talukaId)
  );

  const openShelters = shelterRes.data.filter(
    (s) =>
      s.status !== "closed" &&
      (resolvedDistrictId ? s.district_id === resolvedDistrictId : s.taluka_id === talukaId)
  );

  const verifiedIncidents = incRes.data
    .filter((i) => i.taluka_id === talukaId)
    .slice(0, 10);

  const elevatedHazards = talukaRisks
    .filter(
      (r) =>
        (r.risk_level === "high" || r.risk_level === "critical") &&
        Boolean(SAFETY_TIPS_I18N[lang][r.disaster_type])
    )
    .map((r) => r.disaster_type);

  const tipKeys =
    elevatedHazards.length > 0 ? elevatedHazards : ["flood", "heavy_rain"];

  return (
    <PublicShell lang={lang} currentPath={`/public/taluka/${talukaId}`}>
      <div className="flex flex-col gap-2">
        <Link
          href={withLang("/public/risk", lang)}
          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900 self-start"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {lang === "mr" ? "सर्व तालुक्यांची यादी" : "Back to risk table"}
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-zinc-900">
              {talukaName}
            </h1>
            {districtName && (
              <p className="text-sm text-zinc-600">
                {lang === "mr" ? `${districtName} जिल्हा` : `${districtName} District`}
              </p>
            )}
          </div>
          <span className="inline-flex items-center rounded-[4px] border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700">
            {ui.forecastHorizon}
          </span>
        </div>
      </div>

      {/* Active alerts for this taluka */}
      {!alertRes.unavailable && activeAlerts.length > 0 && (
        <section aria-label={ui.activeAlertsHeading} className="space-y-2">
          <h2 className="text-sm font-semibold text-red-900">{ui.activeAlertsHeading}</h2>
          <div className="space-y-2">
            {activeAlerts.map((alert) => {
              const hazards =
                alert.hazards && alert.hazards.length > 0
                  ? alert.hazards
                  : [alert.disaster_type];
              return (
                <div
                  key={alert.id}
                  className="rounded-[8px] border border-red-300 bg-red-50 p-3.5 text-sm text-red-950"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <RiskBadge level={alert.level} />
                    {lang === "mr" && (
                      <span className="text-xs font-medium">
                        {LEVEL_LABELS_I18N[lang][alert.level]}
                      </span>
                    )}
                    <span className="font-semibold">
                      {formatHazardPhrase(hazards, lang)}
                    </span>
                    <span className="text-xs text-red-800 ml-auto">
                      {lang === "mr" ? "वैध:" : "Valid until:"}{" "}
                      {formatDateTimeIST(alert.valid_until)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* All 6 Hazard Predictions */}
      <section aria-label="Hazard breakdown" className="space-y-3">
        <h2 className="text-base font-semibold text-zinc-900">
          {lang === "mr"
            ? `सर्व ६ आपत्ती धोका पातळी (${ui.forecastHorizon})`
            : `All 6 Hazard Assessments (${ui.forecastHorizon})`}
        </h2>

        {talukaRisks.length === 0 ? (
          <EmptyState
            message={
              lang === "mr"
                ? "या तालुक्यासाठी सध्या धोका डेटा उपलब्ध नाही"
                : "No hazard predictions available yet for this taluka"
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {talukaRisks.map((row) => {
              const isQuake = row.disaster_type === "earthquake" || row.is_informational;
              const isCyclone = row.disaster_type === "cyclone";
              return (
                <Card key={row.disaster_type} className="border-zinc-200 bg-white">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-sm font-semibold text-zinc-900">
                        {HAZARD_LABELS_I18N[lang][row.disaster_type] || row.disaster_type}
                      </CardTitle>
                      <RiskBadge level={row.risk_level} />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs text-zinc-600">
                    <div className="flex items-center justify-between">
                      <span>{lang === "mr" ? "धोका गुण" : "Risk score"}</span>
                      <span className="font-semibold tabular-nums text-zinc-900">
                        {row.risk_score} / 100
                      </span>
                    </div>
                    {isQuake && <InfoBadge label={ui.infoBadge} />}
                    {isCyclone && (
                      <p className="text-[11px] text-zinc-500">{ui.cycloneIndirectNote}</p>
                    )}
                    {row.reason && (
                      <p className="text-xs text-zinc-700 leading-relaxed pt-1 border-t border-zinc-100">
                        {row.reason}
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Weather & 24-72h Forecast */}
      {!weatherRes.unavailable && (
        <section aria-label={ui.weatherHeading} className="space-y-3">
          <h2 className="text-base font-semibold text-zinc-900">{ui.weatherHeading}</h2>
          {!weather ? (
            <EmptyState
              message={
                lang === "mr"
                  ? "हवामान माहिती उपलब्ध नाही"
                  : "Weather snapshot unavailable for this taluka"
              }
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-[8px] border border-zinc-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <Thermometer className="h-3.5 w-3.5" aria-hidden="true" />
                  {lang === "mr" ? "तापमान" : "Temp"}
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
                  {weather.temp_c !== null ? `${weather.temp_c.toFixed(1)} °C` : "—"}
                </p>
              </div>
              <div className="rounded-[8px] border border-zinc-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                  {lang === "mr" ? "आर्द्रता" : "Humidity"}
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
                  {weather.humidity !== null ? `${Math.round(weather.humidity)}%` : "—"}
                </p>
              </div>
              <div className="rounded-[8px] border border-zinc-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                  {lang === "mr" ? "वारा" : "Wind"}
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
                  {weather.wind_kmh !== null ? `${weather.wind_kmh.toFixed(1)} km/h` : "—"}
                </p>
              </div>
              <div className="rounded-[8px] border border-zinc-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
                  {lang === "mr" ? "मागील २४ तास पाऊस" : "Rain (24h obs)"}
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
                  {weather.rain_24h_mm.toFixed(1)} mm
                </p>
              </div>
              <div className="rounded-[8px] border border-zinc-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <CloudRain className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  {lang === "mr" ? "पुढील २४ तास अंदाज" : "Forecast 24h"}
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
                  {weather.forecast_rain_24h_mm.toFixed(1)} mm
                </p>
              </div>
              <div className="rounded-[8px] border border-zinc-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <CloudRain className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  {lang === "mr" ? "पुढील ७२ तास अंदाज" : "Forecast 72h"}
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
                  {weather.forecast_rain_72h_mm.toFixed(1)} mm
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Nearby Open Shelters in District */}
      {!shelterRes.unavailable && (
        <section aria-label={ui.nearbySheltersHeading} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-zinc-900">
              {ui.nearbySheltersHeading}
            </h2>
            <Link
              href={withLang("/public/shelters", lang)}
              className="text-xs font-medium text-zinc-700 hover:underline underline-offset-4"
            >
              {ui.actionFindShelter} →
            </Link>
          </div>
          {openShelters.length === 0 ? (
            <EmptyState
              message={
                lang === "mr"
                  ? "या जिल्ह्यात सध्या खुली निवारा केंद्रे नोंदवलेली नाहीत"
                  : "No open shelters currently listed in this district"
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {openShelters.slice(0, 6).map((shelter) => {
                const freeSpots = Math.max(0, shelter.capacity - shelter.current_occupancy);
                return (
                  <Card key={shelter.id} className="border-zinc-200 bg-white">
                    <CardContent className="pt-4 space-y-2 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5">
                            <Home className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                            {shelter.name}
                          </h3>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            {lang === "mr"
                              ? shelter.taluka_name_mr || shelter.taluka_name
                              : shelter.taluka_name}{" "}
                            · {shelter.address}
                          </p>
                        </div>
                        <StatusBadge status={shelter.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-600">
                        <span className="tabular-nums">
                          {lang === "mr"
                            ? `मोकळी जागा: ${freeSpots} / ${shelter.capacity}`
                            : `Available: ${freeSpots} / ${shelter.capacity}`}
                        </span>
                        {shelter.has_food && <span>• {lang === "mr" ? "अन्न" : "Food"}</span>}
                        {shelter.has_water && <span>• {lang === "mr" ? "पाणी" : "Water"}</span>}
                        {shelter.has_medical && (
                          <span>• {lang === "mr" ? "वैद्यकीय मदत" : "Medical"}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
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
                            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-800 hover:underline"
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
        </section>
      )}

      {/* Coarse Verified Incidents */}
      {!incRes.unavailable && verifiedIncidents.length > 0 && (
        <section aria-label={ui.verifiedIncidentsHeading} className="space-y-3">
          <h2 className="text-base font-semibold text-zinc-900">
            {ui.verifiedIncidentsHeading}
          </h2>
          <div className="rounded-[8px] border border-zinc-200 bg-white divide-y divide-zinc-200">
            {verifiedIncidents.map((inc) => (
              <div
                key={inc.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={inc.severity} />
                  <span className="font-medium text-zinc-900">
                    {HAZARD_LABELS_I18N[lang][inc.type] || inc.type}
                  </span>
                  <StatusBadge status={inc.status} />
                </div>
                <div className="text-xs text-zinc-500 tabular-nums">
                  {inc.lat !== null && inc.lon !== null
                    ? `~${inc.lat.toFixed(2)}, ${inc.lon.toFixed(2)} · `
                    : ""}
                  {formatDateTimeIST(inc.created_at)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Safety Tips */}
      <section aria-label={ui.safetyTipsHeading} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-zinc-900 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-zinc-700" aria-hidden="true" />
            {ui.safetyTipsHeading}
          </h2>
          <Link
            href={withLang("/public/safety", lang)}
            className="text-xs font-medium text-zinc-700 hover:underline underline-offset-4"
          >
            {ui.actionSafetyNumbers} →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {tipKeys.map((key) => {
            const guide = SAFETY_TIPS_I18N[lang][key];
            if (!guide) return null;
            return (
              <Card key={key} className="border-zinc-200 bg-white">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-zinc-900">
                    {HAZARD_LABELS_I18N[lang][key] || key}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs text-zinc-700 leading-relaxed">
                  <div>
                    <p className="font-semibold text-green-800 mb-1">
                      {lang === "mr" ? "काय करावे" : "Do"}
                    </p>
                    <ul className="list-disc pl-4 space-y-1">
                      {guide.doList.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-red-800 mb-1">
                      {lang === "mr" ? "काय टाळावे" : "Avoid"}
                    </p>
                    <ul className="list-disc pl-4 space-y-1">
                      {guide.avoidList.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </PublicShell>
  );
}
