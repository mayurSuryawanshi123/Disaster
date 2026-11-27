"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { InfoBadge, RiskBadge } from "@/components/shared/badges";
import {
  DataTable,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
} from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/state-views";
import {
  HAZARD_LABELS_I18N,
  LEVEL_LABELS_I18N,
  PUBLIC_UI_I18N,
  withLang,
  type AlertLang,
} from "@/lib/i18n-alerts";
import type { PublicDistrictRow, PublicRiskRow } from "@/lib/public-data";
import { formatDateTimeIST } from "@/lib/format";

const HAZARD_ORDER = [
  "flood",
  "heavy_rain",
  "landslide",
  "fire",
  "cyclone",
  "earthquake",
] as const;

interface PublicRiskTableProps {
  lang: AlertLang;
  rows: PublicRiskRow[];
  districts: PublicDistrictRow[];
}

export function PublicRiskTable({
  lang,
  rows,
  districts,
}: PublicRiskTableProps) {
  const ui = PUBLIC_UI_I18N[lang];
  const [districtFilter, setDistrictFilter] = React.useState<string>("all");
  const [hazardFilter, setHazardFilter] = React.useState<string>("all");
  const [query, setQuery] = React.useState<string>("");
  const [sortDir, setSortDir] = React.useState<"desc" | "asc">("desc");

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (districtFilter !== "all" && row.district_id !== districtFilter) {
        return false;
      }
      if (hazardFilter !== "all" && row.disaster_type !== hazardFilter) {
        return false;
      }
      if (q) {
        const match =
          row.taluka_name.toLowerCase().includes(q) ||
          (row.taluka_name_mr || "").toLowerCase().includes(q) ||
          row.district_name.toLowerCase().includes(q) ||
          (row.district_name_mr || "").toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const diff = a.risk_score - b.risk_score;
      if (diff !== 0) return sortDir === "desc" ? -diff : diff;
      return a.taluka_name.localeCompare(b.taluka_name);
    });
    return list;
  }, [rows, districtFilter, hazardFilter, query, sortDir]);

  return (
    <div className="space-y-4">
      <div className="rounded-[8px] border border-zinc-200 bg-white p-3 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="risk-district-filter"
              className="block text-xs font-medium text-zinc-600 mb-1"
            >
              {lang === "mr" ? "जिल्हा" : "District"}
            </label>
            <select
              id="risk-district-filter"
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
            >
              <option value="all">
                {lang === "mr" ? "सर्व जिल्हे (५)" : "All Districts (5)"}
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
              htmlFor="risk-hazard-filter"
              className="block text-xs font-medium text-zinc-600 mb-1"
            >
              {lang === "mr" ? "आपत्ती प्रकार" : "Hazard type"}
            </label>
            <select
              id="risk-hazard-filter"
              value={hazardFilter}
              onChange={(e) => setHazardFilter(e.target.value)}
              className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
            >
              <option value="all">
                {lang === "mr" ? "सर्व आपत्ती (६)" : "All Hazards (6)"}
              </option>
              {HAZARD_ORDER.map((h) => (
                <option key={h} value={h}>
                  {HAZARD_LABELS_I18N[lang][h] || h}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="risk-taluka-search"
              className="block text-xs font-medium text-zinc-600 mb-1"
            >
              {lang === "mr" ? "तालुका शोधा" : "Search taluka"}
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400"
                aria-hidden="true"
              />
              <input
                id="risk-taluka-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  lang === "mr" ? "उदा. मुळशी, बारामती..." : "e.g. Mulshi, Baramati..."
                }
                className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white pl-8 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <span>
            {lang === "mr"
              ? `दाखवत आहे: ${filtered.length} नोंदी (${ui.forecastHorizon})`
              : `Showing ${filtered.length} entries (${ui.forecastHorizon})`}
          </span>
          <button
            type="button"
            onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
            className="inline-flex items-center gap-1 rounded-[6px] border border-zinc-200 bg-zinc-50 px-2.5 py-1 font-medium text-zinc-700 hover:bg-zinc-100"
          >
            {lang === "mr" ? "गुणानुसार क्रमवारी" : "Sort by score"}
            {sortDir === "desc" ? (
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          message={
            lang === "mr"
              ? "निवडलेल्या निकषांसाठी कोणतीही नोंद आढळली नाही. फिल्टर बदलून पुन्हा प्रयत्न करा."
              : "No matching risk predictions found. Try clearing or adjusting your filter."
          }
        />
      ) : (
        <DataTable>
          <DataTableHead>
            <tr>
              <DataTableHeaderCell stickyLeft>
                {lang === "mr" ? "तालुका" : "Taluka"}
              </DataTableHeaderCell>
              <DataTableHeaderCell>
                {lang === "mr" ? "जिल्हा" : "District"}
              </DataTableHeaderCell>
              <DataTableHeaderCell>
                {lang === "mr" ? "आपत्ती" : "Hazard"}
              </DataTableHeaderCell>
              <DataTableHeaderCell>
                {lang === "mr" ? "धोका पातळी" : "Risk Level"}
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                {lang === "mr" ? "गुण" : "Score"}
              </DataTableHeaderCell>
              <DataTableHeaderCell>
                {lang === "mr" ? "कारण / टीप" : "Reason / Note"}
              </DataTableHeaderCell>
              <DataTableHeaderCell>
                {lang === "mr" ? "अंदाज कालावधी" : "Horizon"}
              </DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {filtered.map((row) => {
              const talukaName =
                lang === "mr" ? row.taluka_name_mr || row.taluka_name : row.taluka_name;
              const districtName =
                lang === "mr" ? row.district_name_mr || row.district_name : row.district_name;
              const hazardLabel =
                HAZARD_LABELS_I18N[lang][row.disaster_type] || row.disaster_type;
              const levelLabel =
                LEVEL_LABELS_I18N[lang][row.risk_level] || row.risk_level;
              const isQuake = row.disaster_type === "earthquake" || row.is_informational;
              const isCyclone = row.disaster_type === "cyclone";

              return (
                <DataTableRow key={`${row.taluka_id}-${row.disaster_type}`}>
                  <DataTableCell stickyLeft>
                    <Link
                      href={withLang(`/public/taluka/${row.taluka_id}`, lang)}
                      className="font-medium text-zinc-900 hover:underline underline-offset-4"
                    >
                      {talukaName}
                    </Link>
                  </DataTableCell>
                  <DataTableCell className="text-zinc-600">{districtName}</DataTableCell>
                  <DataTableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-zinc-800">{hazardLabel}</span>
                      {isQuake && <InfoBadge label={ui.infoBadge} />}
                      {isCyclone && (
                        <span className="inline-flex items-center rounded-[4px] border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[11px] text-zinc-600">
                          {ui.cycloneIndirectNote}
                        </span>
                      )}
                    </div>
                  </DataTableCell>
                  <DataTableCell>
                    <div className="flex items-center gap-1.5">
                      <RiskBadge level={row.risk_level} />
                      {lang === "mr" && (
                        <span className="text-xs text-zinc-700">{levelLabel}</span>
                      )}
                    </div>
                  </DataTableCell>
                  <DataTableCell numeric className="font-medium text-zinc-900">
                    {row.risk_score}
                  </DataTableCell>
                  <DataTableCell
                    truncateText={row.reason || undefined}
                    className="text-xs text-zinc-600 max-w-[280px] whitespace-normal"
                  >
                    {row.reason || "—"}
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-500">
                    <div>{ui.forecastHorizon}</div>
                    <div className="text-[11px] text-zinc-400">
                      {formatDateTimeIST(row.valid_until)}
                    </div>
                  </DataTableCell>
                </DataTableRow>
              );
            })}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
