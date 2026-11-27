"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { RiskBadge } from "@/components/shared/badges";
import { formatDateTimeIST } from "@/lib/format";
import {
  renderLocalizedAlert,
  UI_PHRASES_I18N,
  type AlertLang,
  type LocalizedTalukaInfo,
} from "@/lib/i18n-alerts";
import type { InAppNotification } from "@/hooks/use-notifications-live";

interface NotificationsBellProps {
  notifications: InAppNotification[];
  unreadCount: number;
  preferredLanguage?: AlertLang;
  talukaLookup?: Record<string, LocalizedTalukaInfo>;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
}

export function NotificationsBell({
  notifications,
  unreadCount,
  preferredLanguage = "mr",
  talukaLookup,
  onMarkRead,
  onMarkAllRead,
}: NotificationsBellProps) {
  const [open, setOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const t = UI_PHRASES_I18N[preferredLanguage];

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const latestTen = notifications.slice(0, 10);

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.notificationsTitle}${unreadCount > 0 ? ` (${unreadCount})` : ""}`}
        className="relative inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-[6px] border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 transition-[color,background-color] duration-120 ease-out"
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {unreadCount > 0 && (
          <span
            data-testid="unread-count-badge"
            className="absolute -top-1.5 -right-1.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white tabular-nums"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Recent notifications"
          className="absolute right-0 mt-1.5 w-80 sm:w-96 rounded-[8px] border border-zinc-200 bg-white z-[1150]"
        >
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-zinc-200">
            <span className="text-xs font-semibold text-zinc-900 leading-relaxed">
              {t.notificationsTitle} {unreadCount > 0 ? `(${unreadCount})` : ""}
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900 leading-relaxed"
              >
                <Check className="h-3 w-3" strokeWidth={2} />
                {t.markAllRead}
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-zinc-100">
            {latestTen.length === 0 ? (
              <p className="px-3.5 py-6 text-center text-xs text-zinc-500 leading-relaxed">
                {t.noNotifications}
              </p>
            ) : (
              latestTen.map((n) => {
                const isUnread = n.status === "sent" && !n.read_at;
                const alert = n.alerts;
                const rendered = alert
                  ? renderLocalizedAlert(alert, preferredLanguage, talukaLookup)
                  : null;
                return (
                  <div
                    key={n.id}
                    className={cn(
                      "px-3.5 py-2.5 text-xs space-y-1 transition-colors",
                      isUnread ? "bg-zinc-50/90" : "bg-white"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isUnread && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-red-600 flex-shrink-0"
                            aria-label={t.unread}
                          />
                        )}
                        {alert && <RiskBadge level={alert.level} />}
                        {alert?.is_simulated && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                            {t.simulated}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-zinc-400 tabular-nums whitespace-nowrap">
                        {formatDateTimeIST(n.created_at)}
                      </span>
                    </div>

                    <p className="font-medium text-zinc-900 leading-relaxed">
                      {rendered?.title || alert?.title || n.title || "DisasterOps"}
                    </p>
                    <p className="text-zinc-600 line-clamp-2 leading-relaxed">
                      {rendered?.message || alert?.message || n.body || ""}
                    </p>
                    {rendered?.note && (
                      <p className="text-[11px] text-zinc-500 leading-relaxed">
                        {t.noteLabel}: {rendered.note}
                      </p>
                    )}

                    {isUnread && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => void onMarkRead(n.id)}
                          className="text-[11px] font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-2 leading-relaxed"
                        >
                          {t.markRead}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-zinc-200 px-3.5 py-2 text-center">
            <Link
              href="/dashboard/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-zinc-900 hover:underline underline-offset-4 leading-relaxed"
            >
              {t.viewAllNotifications}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
