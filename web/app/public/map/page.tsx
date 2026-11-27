import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { PublicMapView } from "@/components/public/public-map-view";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";
import { PUBLIC_UI_I18N } from "@/lib/i18n-alerts";
import {
  fetchPublicDistrictsAndTalukas,
  fetchPublicRiskLatest,
  fetchPublicShelters,
  fetchPublicVerifiedIncidents,
} from "@/lib/public-data";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Live Hazard Map — DisasterOps Public Portal",
  description:
    "Interactive no-login risk map showing taluka hazard status, open shelters, and verified incidents in Pune Division.",
};

export default async function PublicMapPage({
  searchParams,
}: {
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);
  const ui = PUBLIC_UI_I18N[lang];

  const [riskRes, shelterRes, incRes, geoRes] = await Promise.all([
    fetchPublicRiskLatest(),
    fetchPublicShelters(),
    fetchPublicVerifiedIncidents(),
    fetchPublicDistrictsAndTalukas(),
  ]);

  const geoPath = path.join(
    process.cwd(),
    "public",
    "geo",
    "pune-division-districts.geojson"
  );
  const hasDistrictGeoJson = fs.existsSync(geoPath);

  return (
    <PublicShell lang={lang} currentPath="/public/map">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[20px] font-semibold tracking-tight text-zinc-900">
            {lang === "mr"
              ? "पुणे विभाग थेट धोका नकाशा"
              : "Pune Division Public Risk Map"}
          </h1>
          <span className="inline-flex items-center rounded-[4px] border border-zinc-200 bg-white px-2 py-0.5 text-xs font-medium text-zinc-700">
            {ui.forecastHorizon}
          </span>
        </div>
        <p className="text-sm text-zinc-600 leading-relaxed">
          {lang === "mr"
            ? "तालुका धोका पातळी, खुली निवारा केंद्रे आणि पडताळलेल्या घटना (अंदाजे स्थान) पहा."
            : "Inspect taluka hazard levels, open shelters, and verified incidents (coarse coordinates only)."}
        </p>
      </div>

      <PublicMapView
        lang={lang}
        initialRisks={riskRes.data}
        initialShelters={shelterRes.data}
        initialIncidents={incRes.data}
        initialDistricts={geoRes.data.districts}
        hasDistrictGeoJson={hasDistrictGeoJson}
      />
    </PublicShell>
  );
}
