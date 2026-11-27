import type { Metadata } from "next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RiskBadge, StatusBadge } from "@/components/shared/badges";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import {
  formatHazardPhrase,
  LEVEL_LABELS_I18N,
  PUBLIC_UI_I18N,
} from "@/lib/i18n-alerts";
import { fetchPublicAlerts } from "@/lib/public-data";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Public Alerts",
};

export default async function PublicAlertsPage({
  searchParams,
}: {
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);
  const ui = PUBLIC_UI_I18N[lang];

  const alertRes = await fetchPublicAlerts();
  const nowMs = Date.now();
  const active = alertRes.data.filter(
    (a) => new Date(a.valid_until).getTime() > nowMs
  );
  const earlier = alertRes.data.filter(
    (a) => new Date(a.valid_until).getTime() <= nowMs
  );

  return (
    <PublicShell lang={lang} currentPath="/public/alerts">
      <PageHeader
        title={ui.navAlerts}
        description={
          lang === "mr"
            ? "पुणे विभागासाठी सक्रिय व मागील ७ दिवसांतील सार्वजनिक सूचना"
            : "Active public advisories and earlier alerts from the past 7 days"
        }
      />

      {alertRes.unavailable ? (
        <EmptyState message={ui.noActiveAlerts} />
      ) : alertRes.error ? (
        <ErrorState
          message={
            lang === "mr"
              ? "सूचना लोड करताना अडचण आली."
              : "Unable to load public alerts right now."
          }
        />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="leading-relaxed">
                {ui.activeAlertsHeading} ({active.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {active.length === 0 ? (
                <EmptyState message={ui.noActiveAlerts} />
              ) : (
                active.map((alert) => {
                  const hazText = formatHazardPhrase(
                    alert.hazards?.length ? alert.hazards : [alert.disaster_type],
                    lang
                  );
                  const areas =
                    lang === "mr"
                      ? alert.taluka_names_mr.join(", ") || alert.taluka_names.join(", ")
                      : alert.taluka_names.join(", ");
                  return (
                    <div
                      key={alert.id}
                      className={`rounded-[8px] border p-4 text-xs space-y-1.5 ${
                        alert.level === "critical"
                          ? "border-red-200 bg-red-50"
                          : "border-zinc-200 bg-zinc-50"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <RiskBadge level={alert.level} />
                          <span className="text-sm font-semibold text-zinc-900 leading-relaxed">
                            {LEVEL_LABELS_I18N[lang][alert.level]} · {hazText}
                          </span>
                        </div>
                        <span className="text-zinc-600 tabular-nums">
                          {lang === "mr" ? "वैधता:" : "Valid until:"}{" "}
                          {formatDateTimeIST(alert.valid_until)} IST
                        </span>
                      </div>
                      <p className="text-zinc-700 leading-relaxed">
                        <strong>{lang === "mr" ? "तालुके:" : "Talukas:"}</strong>{" "}
                        {areas || (lang === "mr" ? "पुणे विभाग" : "Pune Division")}
                      </p>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {lang === "mr" ? "प्रसिद्ध:" : "Issued:"}{" "}
                        {formatDateTimeIST(alert.created_at)} IST
                      </p>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="leading-relaxed">
                {ui.earlierAlertsHeading} ({earlier.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {earlier.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  {lang === "mr"
                    ? "मागील ७ दिवसांत कोणतीही जुनी सूचना नाही."
                    : "No expired alerts in the last 7 days."}
                </p>
              ) : (
                earlier.map((alert) => {
                  const hazText = formatHazardPhrase(
                    alert.hazards?.length ? alert.hazards : [alert.disaster_type],
                    lang
                  );
                  const areas =
                    lang === "mr"
                      ? alert.taluka_names_mr.join(", ") || alert.taluka_names.join(", ")
                      : alert.taluka_names.join(", ");
                  return (
                    <div
                      key={alert.id}
                      className="rounded-[8px] border border-zinc-200 bg-white p-3.5 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <RiskBadge level={alert.level} />
                          <StatusBadge status="resolved" />
                          <span className="font-medium text-zinc-900 leading-relaxed">
                            {LEVEL_LABELS_I18N[lang][alert.level]} · {hazText}
                          </span>
                        </div>
                        <span className="text-zinc-500 tabular-nums">
                          {formatDateTimeIST(alert.created_at)} IST
                        </span>
                      </div>
                      <p className="text-zinc-600 leading-relaxed">{areas || "—"}</p>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </PublicShell>
  );
}
