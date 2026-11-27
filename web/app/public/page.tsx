import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Home,
  Map as MapIcon,
  PhoneCall,
  ShieldAlert,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RiskBadge } from "@/components/shared/badges";
import { StatCard } from "@/components/shared/stat-card";
import { FreshnessIndicator } from "@/components/shared/freshness-indicator";
import { ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import {
  formatHazardPhrase,
  LEVEL_LABELS_I18N,
  PUBLIC_UI_I18N,
  withLang,
} from "@/lib/i18n-alerts";
import {
  fetchPublicAlerts,
  fetchPublicRiskLatest,
  fetchPublicStatus,
  summarizeOverallTalukaRisks,
} from "@/lib/public-data";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";

export const revalidate = 60;

export default async function PublicHomePage({
  searchParams,
}: {
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);
  const ui = PUBLIC_UI_I18N[lang];

  const [statusRes, riskRes, alertRes] = await Promise.all([
    fetchPublicStatus(),
    fetchPublicRiskLatest(),
    fetchPublicAlerts(),
  ]);

  const latestTs =
    statusRes.data?.last_prediction_at ||
    statusRes.data?.last_ingestion_at ||
    null;

  const nowMs = Date.now();
  const activeAlerts = alertRes.data.filter(
    (a) => new Date(a.valid_until).getTime() > nowMs
  );

  const { counts, overallRows } = summarizeOverallTalukaRisks(riskRes.data);
  const top8 = overallRows.slice(0, 8);

  return (
    <PublicShell lang={lang} currentPath="/public">
      {/* Life-threatening emergency notice */}
      <div
        role="region"
        aria-label="Emergency notice"
        className="rounded-[8px] border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-900 flex items-start gap-2.5"
      >
        <PhoneCall className="h-4 w-4 text-red-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
        <p className="font-medium leading-relaxed">{ui.lifeNotice}</p>
      </div>

      {/* Header + freshness status strip */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-zinc-900">
            {ui.portalTitle}
          </h1>
          <p className="text-sm text-zinc-600 leading-relaxed">{ui.portalSubtitle}</p>
        </div>

        <div className="rounded-[6px] border border-zinc-200 bg-white px-3 py-1.5 self-start sm:self-auto">
          {statusRes.error ? (
            <span className="text-xs text-zinc-500">
              {lang === "mr" ? "स्थिती उपलब्ध नाही" : "Status unavailable"}
            </span>
          ) : (
            <FreshnessIndicator
              timestamp={latestTs}
              prefix={ui.dataUpdatedPrefix}
              showExactIST
            />
          )}
        </div>
      </div>

      {/* Active Alerts Section (gracefully hidden if alerts view not deployed yet) */}
      {!alertRes.unavailable && alertRes.error ? (
        <ErrorState
          message={
            lang === "mr"
              ? "सक्रिय सूचना लोड करताना त्रुटी आली."
              : "Could not load active alerts."
          }
        />
      ) : (
        activeAlerts.length > 0 && (
          <section aria-label={ui.activeAlertsHeading} className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900 leading-relaxed">
                {ui.activeAlertsHeading} ({activeAlerts.length})
              </h2>
              <Link
                href={withLang("/public/alerts", lang)}
                className="text-xs font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-4"
              >
                {lang === "mr" ? "सर्व पहा" : "View all"}
              </Link>
            </div>
            <div className="space-y-2">
              {activeAlerts.slice(0, 4).map((alert) => {
                const hazList =
                  alert.hazards && alert.hazards.length > 0
                    ? alert.hazards
                    : [alert.disaster_type];
                const hazText = formatHazardPhrase(hazList, lang);
                const areas =
                  lang === "mr"
                    ? alert.taluka_names_mr.join(", ") || alert.taluka_names.join(", ")
                    : alert.taluka_names.join(", ");
                const isCrit = alert.level === "critical";
                return (
                  <div
                    key={alert.id}
                    role="alert"
                    className={`rounded-[8px] border p-3.5 text-xs space-y-1 ${
                      isCrit
                        ? "border-red-200 bg-red-50 text-red-950"
                        : "border-amber-200 bg-amber-50 text-amber-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <RiskBadge level={alert.level} />
                        <span className="font-semibold text-sm leading-relaxed">
                          {LEVEL_LABELS_I18N[lang][alert.level]} · {hazText}
                        </span>
                      </div>
                      <span className="text-[11px] tabular-nums opacity-85">
                        {lang === "mr" ? "वैधता:" : "Valid until:"}{" "}
                        {formatDateTimeIST(alert.valid_until)} IST
                      </span>
                    </div>
                    <p className="leading-relaxed">
                      <strong className="font-medium">
                        {lang === "mr" ? "प्रभावित क्षेत्र:" : "Areas:"}
                      </strong>{" "}
                      {areas || (lang === "mr" ? "पुणे विभाग" : "Pune Division")}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )
      )}

      {/* 4 Summary Stat Cards (Overall Risk across 58 talukas) */}
      {riskRes.error ? (
        <ErrorState
          message={
            lang === "mr"
              ? "सध्या धोका आकडेवारी उपलब्ध नाही."
              : "Risk summary is temporarily unavailable."
          }
        />
      ) : (
        <section aria-label="Division risk summary" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard
            label={ui.criticalLabel}
            value={counts.critical}
            hint={ui.talukasLabel}
            dotLevel="critical"
            href={withLang("/public/risk", lang)}
          />
          <StatCard
            label={ui.highLabel}
            value={counts.high}
            hint={ui.talukasLabel}
            dotLevel="high"
            href={withLang("/public/risk", lang)}
          />
          <StatCard
            label={ui.moderateLabel}
            value={counts.moderate}
            hint={ui.talukasLabel}
            dotLevel="moderate"
            href={withLang("/public/risk", lang)}
          />
          <StatCard
            label={ui.lowLabel}
            value={counts.low}
            hint={ui.talukasLabel}
            dotLevel="low"
            href={withLang("/public/risk", lang)}
          />
        </section>
      )}

      {/* Quick Actions */}
      <section aria-label={ui.quickActionsHeading} className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-900 leading-relaxed">
          {ui.quickActionsHeading}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link
            href={withLang("/public/shelters", lang)}
            className="flex items-center justify-between gap-3 rounded-[8px] border border-zinc-200 bg-white p-4 hover:border-zinc-400 hover:bg-zinc-50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Home className="h-4 w-4 text-zinc-700 flex-shrink-0" aria-hidden="true" />
              <span className="text-sm font-medium text-zinc-900 leading-relaxed">
                {ui.actionFindShelter}
              </span>
            </div>
            <ArrowRight className="h-4 w-4 text-zinc-400 flex-shrink-0" aria-hidden="true" />
          </Link>

          <Link
            href={withLang("/public/map", lang)}
            className="flex items-center justify-between gap-3 rounded-[8px] border border-zinc-200 bg-white p-4 hover:border-zinc-400 hover:bg-zinc-50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <MapIcon className="h-4 w-4 text-zinc-700 flex-shrink-0" aria-hidden="true" />
              <span className="text-sm font-medium text-zinc-900 leading-relaxed">
                {ui.actionRiskMap}
              </span>
            </div>
            <ArrowRight className="h-4 w-4 text-zinc-400 flex-shrink-0" aria-hidden="true" />
          </Link>

          <Link
            href={withLang("/public/sos", lang)}
            className="flex items-center justify-between gap-3 rounded-[8px] border border-red-200 bg-red-50/70 p-4 hover:border-red-400 hover:bg-red-50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <ShieldAlert className="h-4 w-4 text-red-600 flex-shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-red-900 leading-relaxed">
                {ui.actionReportSos}
              </span>
            </div>
            <ArrowRight className="h-4 w-4 text-red-500 flex-shrink-0" aria-hidden="true" />
          </Link>

          <Link
            href={withLang("/public/safety", lang)}
            className="flex items-center justify-between gap-3 rounded-[8px] border border-zinc-200 bg-white p-4 hover:border-zinc-400 hover:bg-zinc-50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <PhoneCall className="h-4 w-4 text-zinc-700 flex-shrink-0" aria-hidden="true" />
              <span className="text-sm font-medium text-zinc-900 leading-relaxed">
                {ui.actionSafetyNumbers}
              </span>
            </div>
            <ArrowRight className="h-4 w-4 text-zinc-400 flex-shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Highest risk right now (top 8) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <div>
            <CardTitle className="leading-relaxed">{ui.highestRiskHeading}</CardTitle>
            <p className="text-xs text-zinc-500 mt-0.5">{ui.forecastHorizon}</p>
          </div>
          <Link
            href={withLang("/public/risk", lang)}
            className="text-xs font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-4"
          >
            {lang === "mr" ? "सर्व ५८ तालुके पहा" : "View all 58"}
          </Link>
        </CardHeader>
        <CardContent>
          {riskRes.error ? (
            <ErrorState
              message={
                lang === "mr"
                  ? "तालुका धोका यादी लोड करता आली नाही."
                  : "Unable to load top risk talukas."
              }
            />
          ) : top8.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4 text-center">
              {lang === "mr"
                ? "सध्या कोणताही अंदाज उपलब्ध नाही."
                : "No public risk predictions available yet."}
            </p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {top8.map((row) => (
                <Link
                  key={`${row.taluka_id}-${row.disaster_type}`}
                  href={withLang(`/public/taluka/${row.taluka_id}`, lang)}
                  className="flex items-center justify-between gap-3 py-3 hover:bg-zinc-50 -mx-2 px-2 rounded-[6px] transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-zinc-900 truncate leading-relaxed">
                      {lang === "mr" ? row.taluka_name_mr : row.taluka_name}{" "}
                      <span className="text-xs font-normal text-zinc-500">
                        ({lang === "mr" ? row.district_name_mr : row.district_name})
                      </span>
                    </p>
                    <p className="text-xs text-zinc-600 leading-relaxed">
                      {formatHazardPhrase([row.disaster_type], lang)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-xs font-semibold text-zinc-700 tabular-nums">
                      {row.risk_score}/100
                    </span>
                    <RiskBadge level={row.risk_level} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </PublicShell>
  );
}
