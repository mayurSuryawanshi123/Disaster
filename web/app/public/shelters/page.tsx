import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { PublicSheltersView } from "@/components/public/public-shelters-view";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";
import {
  fetchPublicDistrictsAndTalukas,
  fetchPublicShelters,
} from "@/lib/public-data";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Open Relief Shelters — DisasterOps Public Portal",
  description:
    "Find nearest active disaster relief shelters in Pune Division with live capacity, food/water/medical facilities, and Google Maps directions.",
};

export default async function PublicSheltersPage({
  searchParams,
}: {
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);

  const [shelterRes, geoRes] = await Promise.all([
    fetchPublicShelters(),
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
    <PublicShell lang={lang} currentPath="/public/shelters">
      <div className="space-y-1">
        <h1 className="text-[20px] font-semibold tracking-tight text-zinc-900">
          {lang === "mr"
            ? "पुणे विभाग खुली निवारा केंद्रे"
            : "Pune Division Open Relief Shelters"}
        </h1>
        <p className="text-sm text-zinc-600 leading-relaxed">
          {lang === "mr"
            ? "जिल्हा किंवा तालुका निवडा अथवा तुमच्या ब्राउझरमधील स्थानावरून जवळचे निवारा केंद्र शोधा."
            : "Browse active shelters by district/taluka or use your browser location to sort nearest-first."}
        </p>
      </div>

      {shelterRes.unavailable ? (
        <EmptyState
          message={
            lang === "mr"
              ? "निवारा केंद्रे विभाग सध्या उपलब्ध नाही"
              : "Shelter directory is not active yet"
          }
        />
      ) : shelterRes.error ? (
        <ErrorState
          message={
            lang === "mr"
              ? "निवारा केंद्रांची माहिती लोड करताना त्रुटी आली."
              : "Could not load shelters right now."
          }
        />
      ) : (
        <PublicSheltersView
          lang={lang}
          shelters={shelterRes.data}
          districts={geoRes.data.districts}
          talukas={geoRes.data.talukas}
          hasDistrictGeoJson={hasDistrictGeoJson}
        />
      )}
    </PublicShell>
  );
}
