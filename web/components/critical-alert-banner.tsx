"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, X } from "lucide-react";
import { formatDateTimeIST } from "@/lib/format";
import {
  renderLocalizedAlert,
  UI_PHRASES_I18N,
  type AlertLang,
  type LocalizedTalukaInfo,
} from "@/lib/i18n-alerts";
import type { ActiveCriticalAlert } from "@/hooks/use-notifications-live";

export function CriticalAlertBanner({
  alerts,
  preferredLanguage = "mr",
  talukaLookup,
}: {
  alerts: ActiveCriticalAlert[];
  preferredLanguage?: AlertLang;
  talukaLookup?: Record<string, LocalizedTalukaInfo>;
}) {
  const [dismissedIds, setDismissedIds] = React.useState<string[]>([]);
  const t = UI_PHRASES_I18N[preferredLanguage];

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem("disasterops_dismissed_alerts");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setDismissedIds(parsed);
      }
    } catch {
      // Ignore malformed storage
    }
  }, []);

  const visible = alerts.filter((a) => !dismissedIds.includes(a.id));
  if (visible.length === 0) return null;

  const dismiss = (id: string) => {
    setDismissedIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(
          "disasterops_dismissed_alerts",
          JSON.stringify(next)
        );
      }
      return next;
    });
  };

  return (
    <div
      data-testid="critical-alert-banner"
      className="border-b border-red-200 bg-red-50 px-4 py-2.5 md:px-6 space-y-2"
    >
      {visible.map((alert) => {
        const rendered = renderLocalizedAlert(
          alert,
          preferredLanguage,
          talukaLookup
        );
        return (
          <div
            key={alert.id}
            role="alert"
            className="mx-auto flex w-full max-w-[1280px] items-start justify-between gap-3 text-xs text-red-900"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle
                className="h-4 w-4 text-red-600 flex-shrink-0 mt-0.5"
                strokeWidth={2}
              />
              <div className="space-y-0.5 min-w-0">
                <p className="font-semibold leading-relaxed">
                  {rendered.title}
                  {alert.is_simulated ? ` (${t.simulated})` : ""}
                </p>
                <p className="text-red-800 leading-relaxed">{rendered.message}</p>
                {rendered.note && (
                  <p className="text-red-800 font-medium leading-relaxed">
                    {t.noteLabel}: {rendered.note}
                  </p>
                )}
                <p className="text-[11px] text-red-700 leading-relaxed">
                  {t.validUntil}: {formatDateTimeIST(alert.valid_until)} ·{" "}
                  <Link
                    href="/dashboard/notifications"
                    className="font-medium underline underline-offset-2"
                  >
                    {t.openNotifications}
                  </Link>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => dismiss(alert.id)}
              aria-label={`Dismiss ${rendered.title}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-red-700 hover:bg-red-100 flex-shrink-0"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
