import type { Metadata } from "next";
import { AlertTriangle } from "lucide-react";
import { ErrorState } from "@/components/shared/state-views";
import { PublicRiskTable } from "@/components/public/public-risk-table";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";
import { PUBLIC_UI_I18N } from "@/lib/i18n-alerts";
import {
  fetchPublicDistrictsAndTalukas,
  fetchPublicRiskLatest,
} from "@/lib/public-data";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Taluka Hazard Risk Table — DisasterOps Public Portal",
  description:
    "Next 24-72 hours indicative disaster hazard risk levels across all 58 talukas of Pune Division.",
};

export default async function PublicRiskPage({
  searchParams,
}: {
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);
  const ui = PUBLIC_UI_I18N[lang];

  const [riskRes, geoRes] = await Promise.all([
    fetchPublicRiskLatest(),
    fetchPublicDistrictsAndTalukas(),
  ]);

  return (
    <PublicShell lang={lang} currentPath="/public/risk">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[20px] font-semibold tracking-tight text-zinc-900">
            {lang === "mr"
              ? "सर्व ५८ तालुक्यांची धोका पातळी"
              : "All 58 Talukas — Hazard Risk Table"}
          </h1>
          <span className="inline-flex items-center rounded-[4px] border border-zinc-200 bg-white px-2 py-0.5 text-xs font-medium text-zinc-700">
            {ui.forecastHorizon}
          </span>
        </div>
        <p className="text-sm text-zinc-600 leading-relaxed">
          {lang === "mr"
            ? "कोणत्याही तालुक्याच्या नावावर क्लिक करून सविस्तर हवामान अंदाज, खुली निवारा केंद्रे आणि सुरक्षा माहिती पहा."
            : "Click any taluka to view all 6 hazard scores, 24-72h weather forecast, nearby open shelters, and safety tips."}
        </p>
      </div>

      <div className="rounded-[6px] border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          {lang === "mr"
            ? `टीप: भूकंप जोखीम ही स्थिर माहिती आहे (${ui.infoBadge}). चक्रीवादळाचा पुणे विभागावर केवळ अप्रत्यक्ष प्रभाव दर्शवला जातो. अंदाज कालावधी: ${ui.forecastHorizon}.`
            : `Note: Earthquake risk is static baseline information (${ui.infoBadge}). Cyclone reflects indirect inland rainfall/wind influence only. Horizon: ${ui.forecastHorizon}.`}
        </span>
      </div>

      {riskRes.unavailable ? null : riskRes.error ? (
        <ErrorState
          message={
            lang === "mr"
              ? "धोका पातळी माहिती सध्या उपलब्ध नाही."
              : "Hazard risk data could not be loaded right now."
          }
        />
      ) : (
        <PublicRiskTable
          lang={lang}
          rows={riskRes.data}
          districts={geoRes.data.districts}
        />
      )}
    </PublicShell>
  );
}
