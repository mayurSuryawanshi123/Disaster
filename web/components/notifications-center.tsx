"use client";

import * as React from "react";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { RiskBadge, StatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useNotificationsLive } from "@/hooks/use-notifications-live";

type FilterMode = "all" | "unread" | "read";

export function NotificationsCenter({ userId }: { userId: string }) {
  const {
    notifications,
    unreadCount,
    loading,
    markAsRead,
    markAllRead,
  } = useNotificationsLive(userId);
  const [filter, setFilter] = React.useState<FilterMode>("all");

  const filtered = React.useMemo(() => {
    if (filter === "unread") {
      return notifications.filter((n) => n.status === "sent" && !n.read_at);
    }
    if (filter === "read") {
      return notifications.filter((n) => n.status === "read" || Boolean(n.read_at));
    }
    return notifications;
  }, [notifications, filter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="In-app hazard alerts for your home taluka and division updates"
        actions={
          unreadCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void markAllRead()}
            >
              <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
              Mark all read ({unreadCount})
            </Button>
          ) : undefined
        }
      />

      <div className="flex items-center gap-2">
        {(
          [
            { key: "all", label: `All (${notifications.length})` },
            { key: "unread", label: `Unread (${unreadCount})` },
            {
              key: "read",
              label: `Read (${Math.max(0, notifications.length - unreadCount)})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={cn(
              "rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-colors",
              filter === tab.key
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Card>
          <CardContent className="py-8 text-center text-xs text-zinc-500">
            Loading notifications...
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          message={
            filter === "unread"
              ? "No unread notifications."
              : filter === "read"
                ? "No read notifications yet."
                : "No notifications received yet."
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const isUnread = item.status === "sent" && !item.read_at;
            const alert = item.alerts;
            return (
              <Card
                key={item.id}
                className={cn(
                  isUnread ? "border-zinc-300 bg-white" : "border-zinc-200 bg-zinc-50/50"
                )}
              >
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {isUnread && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-medium text-red-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
                          Unread
                        </span>
                      )}
                      {alert && <RiskBadge level={alert.level} />}
                      {alert?.status === "cancelled" && (
                        <StatusBadge status="cancelled" />
                      )}
                      {alert?.is_simulated && (
                        <span className="rounded-[6px] border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          Simulated
                        </span>
                      )}
                      <span className="text-xs text-zinc-500 tabular-nums">
                        {formatDateTimeIST(item.created_at)}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-zinc-900">
                      {alert?.title || "DisasterOps Alert"}
                    </p>
                    <p className="text-sm text-zinc-700">{alert?.message}</p>
                    {alert?.valid_until && (
                      <p className="text-xs text-zinc-500">
                        Valid until {formatDateTimeIST(alert.valid_until)}
                        {item.read_at
                          ? ` · Read ${formatDateTimeIST(item.read_at)}`
                          : ""}
                      </p>
                    )}
                  </div>

                  {isUnread && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void markAsRead(item.id)}
                      className="flex-shrink-0"
                    >
                      Mark as read
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
