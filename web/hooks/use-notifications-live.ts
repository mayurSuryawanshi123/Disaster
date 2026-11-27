"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase";
import type { AlertLang, LocalizedTalukaInfo } from "@/lib/i18n-alerts";

export interface NotificationAlertSummary {
  id: string;
  disaster_type: string;
  hazards?: string[] | null;
  level: "low" | "moderate" | "high" | "critical";
  title: string;
  message: string;
  custom_note?: string | null;
  taluka_ids: string[];
  valid_until: string;
  status: "sent" | "cancelled";
  source: "auto" | "manual";
  is_simulated: boolean;
  created_at: string;
}

export interface InAppNotification {
  id: string;
  alert_id: string | null;
  kind?: "alert" | "role_change" | "task";
  title?: string | null;
  body?: string | null;
  link_href?: string | null;
  channel: "in_app" | "sms";
  language?: AlertLang;
  status: "sent" | "skipped" | "failed" | "read";
  created_at: string;
  read_at: string | null;
  alerts: NotificationAlertSummary | null;
}

export interface ActiveCriticalAlert {
  id: string;
  disaster_type: string;
  hazards?: string[] | null;
  level: string;
  title: string;
  message: string;
  custom_note?: string | null;
  taluka_ids?: string[];
  valid_until: string;
  is_simulated: boolean;
}

export function useNotificationsLive(userId: string) {
  const hookInstanceId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [preferredLanguage, setPreferredLanguage] = React.useState<AlertLang>("mr");
  const [talukaLookup, setTalukaLookup] = React.useState<
    Record<string, LocalizedTalukaInfo>
  >({});
  const [notifications, setNotifications] = React.useState<InAppNotification[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [activeCriticalAlerts, setActiveCriticalAlerts] = React.useState<
    ActiveCriticalAlert[]
  >([]);
  const [loading, setLoading] = React.useState(true);

  const refresh = React.useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setPreferredLanguage(data.preferred_language === "en" ? "en" : "mr");
      setTalukaLookup(
        data.taluka_lookup && typeof data.taluka_lookup === "object"
          ? data.taluka_lookup
          : {}
      );
      setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      setUnreadCount(typeof data.unread_count === "number" ? data.unread_count : 0);
      setActiveCriticalAlerts(
        Array.isArray(data.active_critical_alerts) ? data.active_critical_alerts : []
      );
    } catch {
      // Ignore transient network errors during background poll
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();

    const pollTimer = setInterval(() => {
      void refresh();
    }, 60_000);

    const onSyncEvent = () => {
      void refresh();
    };
    window.addEventListener("disasterops:notifications-sync", onSyncEvent);

    if (!userId) {
      return () => {
        clearInterval(pollTimer);
        window.removeEventListener("disasterops:notifications-sync", onSyncEvent);
      };
    }

    const supabase = createClient();
    // Unique channel name per hook mount prevents duplicate .on() calls on a shared browser client
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel(`notifications:${userId}:${hookInstanceId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${userId}`,
          },
          () => {
            void refresh();
          }
        )
        .subscribe();
    } catch {
      // Polling fallback remains active even if Realtime fails to attach
      channel = null;
    }

    return () => {
      clearInterval(pollTimer);
      window.removeEventListener("disasterops:notifications-sync", onSyncEvent);
      if (channel) {
        try {
          void supabase.removeChannel(channel);
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, [userId, hookInstanceId, refresh]);

  const markAsRead = React.useCallback(
    async (notificationId: string) => {
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === notificationId
            ? { ...n, status: "read", read_at: n.read_at || new Date().toISOString() }
            : n
        )
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      try {
        await fetch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
          method: "POST",
        });
      } finally {
        window.dispatchEvent(new Event("disasterops:notifications-sync"));
        void refresh();
      }
    },
    [refresh]
  );

  const markAllRead = React.useCallback(async () => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) =>
        n.status === "sent" ? { ...n, status: "read", read_at: n.read_at || nowIso } : n
      )
    );
    setUnreadCount(0);
    try {
      await fetch("/api/notifications/read-all", { method: "POST" });
    } finally {
      window.dispatchEvent(new Event("disasterops:notifications-sync"));
      void refresh();
    }
  }, [refresh]);

  return {
    preferredLanguage,
    talukaLookup,
    notifications,
    unreadCount,
    activeCriticalAlerts,
    loading,
    refresh,
    markAsRead,
    markAllRead,
  };
}
