"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Eye, Send, XCircle } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { RiskBadge, StatusBadge } from "@/components/shared/badges";
import { Modal } from "@/components/shared/modal";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/state-views";
import { DISASTER_TYPES, DISASTER_TYPE_LABELS, type DisasterType } from "@/lib/incidents";
import { ALERT_LEVELS, manualAlertSchema, type AlertLevel } from "@/lib/validation";
import { formatDateTimeIST } from "@/lib/format";

export interface AlertTalukaOption {
  id: string;
  name: string;
  district_name: string;
}

export interface AlertListItem {
  id: string;
  disaster_type: DisasterType;
  level: AlertLevel;
  title: string;
  message: string;
  taluka_ids: string[];
  valid_until: string;
  status: "sent" | "cancelled";
  source: "auto" | "manual";
  is_simulated: boolean;
  created_at: string;
}

interface PreviewResponse {
  per_taluka: Array<{
    taluka_id: string;
    taluka_name: string;
    in_app_count: number;
    sms_count: number;
  }>;
  authority_admin_in_app: number;
  authority_admin_sms: number;
  total_in_app: number;
  total_sms: number;
  sms_provider: string;
  allowlist_active: boolean;
}

function defaultValidUntilInput(): string {
  const dt = new Date(Date.now() + 6 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function AlertsManagementView({
  talukas,
  initialAlerts,
}: {
  talukas: AlertTalukaOption[];
  initialAlerts: AlertListItem[];
}) {
  const router = useRouter();
  const [alerts, setAlerts] = React.useState<AlertListItem[]>(initialAlerts);
  const [disasterType, setDisasterType] = React.useState<DisasterType>("flood");
  const [level, setLevel] = React.useState<AlertLevel>("high");
  const [selectedTalukas, setSelectedTalukas] = React.useState<string[]>([]);
  const [message, setMessage] = React.useState("");
  const [validUntil, setValidUntil] = React.useState(defaultValidUntilInput);
  const [talukaSearch, setTalukaSearch] = React.useState("");

  const [preview, setPreview] = React.useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const [cancelTarget, setCancelTarget] = React.useState<AlertListItem | null>(null);
  const [cancelling, setCancelling] = React.useState(false);

  const talukaMap = React.useMemo(
    () => new Map(talukas.map((t) => [t.id, t])),
    [talukas]
  );

  const filteredTalukas = React.useMemo(() => {
    const q = talukaSearch.trim().toLowerCase();
    if (!q) return talukas;
    return talukas.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.district_name.toLowerCase().includes(q)
    );
  }, [talukas, talukaSearch]);

  const toggleTaluka = (id: string) => {
    setPreview(null);
    setSelectedTalukas((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePreview = async () => {
    setError(null);
    setSuccessMsg(null);
    if (selectedTalukas.length === 0) {
      setError("Select at least one taluka to preview recipients.");
      return;
    }

    setPreviewLoading(true);
    try {
      const res = await fetch("/api/alerts/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          disaster_type: disasterType,
          level,
          taluka_ids: selectedTalukas,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to generate preview.");
      } else {
        setPreview(data as PreviewResponse);
      }
    } catch {
      setError("Unable to reach preview endpoint.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSendAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const parsedDate = new Date(validUntil);
    const validUntilIso = Number.isNaN(parsedDate.getTime())
      ? ""
      : parsedDate.toISOString();

    const parsed = manualAlertSchema.safeParse({
      disaster_type: disasterType,
      level,
      taluka_ids: selectedTalukas,
      message,
      valid_until: validUntilIso,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Invalid alert form values.");
      return;
    }
    if (!preview) {
      setError("Please preview recipients before confirming alert broadcast.");
      return;
    }

    setSending(true);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to broadcast alert.");
      } else {
        if (data.alert) {
          setAlerts((prev) => [data.alert as AlertListItem, ...prev]);
        }
        const stats = data.stats || {};
        setSuccessMsg(
          `Alert sent: ${stats.in_app_sent ?? 0} in-app, ${stats.sms_sent ?? 0} SMS sent, ${stats.sms_skipped ?? 0} SMS skipped.`
        );
        setMessage("");
        setSelectedTalukas([]);
        setPreview(null);
        router.refresh();
      }
    } catch {
      setError("Unable to broadcast alert.");
    } finally {
      setSending(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/alerts/${encodeURIComponent(cancelTarget.id)}/cancel`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to cancel alert.");
      } else {
        setAlerts((prev) =>
          prev.map((a) =>
            a.id === cancelTarget.id ? { ...a, status: "cancelled" } : a
          )
        );
        setCancelTarget(null);
        router.refresh();
      }
    } catch {
      setError("Unable to cancel alert.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alerts Broadcast"
        description="Issue manual hazard alerts with recipient preview and manage active alerts"
      />

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Create Manual Alert</CardTitle>
            <CardDescription>
              SMS is dispatched strictly for Critical alerts to users with SMS alerts enabled
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSendAlert} className="space-y-4">
              {error && (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {error}
                </p>
              )}
              {successMsg && (
                <div
                  role="status"
                  className="rounded-[6px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700"
                >
                  {successMsg}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="alert-hazard">Hazard</Label>
                  <select
                    id="alert-hazard"
                    value={disasterType}
                    onChange={(e) => {
                      setDisasterType(e.target.value as DisasterType);
                      setPreview(null);
                    }}
                    className="flex h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900"
                  >
                    {DISASTER_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {DISASTER_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="alert-level">Risk Level</Label>
                  <select
                    id="alert-level"
                    value={level}
                    onChange={(e) => {
                      setLevel(e.target.value as AlertLevel);
                      setPreview(null);
                    }}
                    className="flex h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 capitalize"
                  >
                    {ALERT_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label>Target Talukas ({selectedTalukas.length} selected)</Label>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTalukas(talukas.map((t) => t.id));
                        setPreview(null);
                      }}
                      className="text-zinc-600 hover:text-zinc-900 underline underline-offset-2"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTalukas([]);
                        setPreview(null);
                      }}
                      className="text-zinc-600 hover:text-zinc-900 underline underline-offset-2"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  placeholder="Filter talukas or districts..."
                  value={talukaSearch}
                  onChange={(e) => setTalukaSearch(e.target.value)}
                  className="flex h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-1 text-xs text-zinc-900"
                />
                <div className="max-h-44 overflow-y-auto rounded-[6px] border border-zinc-200 p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {filteredTalukas.map((t) => {
                    const checked = selectedTalukas.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className="flex items-center gap-2 rounded px-2 py-1 text-xs cursor-pointer hover:bg-zinc-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTaluka(t.id)}
                          className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900"
                        />
                        <span className="text-zinc-900 truncate">
                          {t.name}{" "}
                          <span className="text-zinc-400">({t.district_name})</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="alert-message">Message</Label>
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {message.length}/300
                  </span>
                </div>
                <textarea
                  id="alert-message"
                  rows={3}
                  maxLength={300}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="DisasterOps CRITICAL flood risk in Karvir till 26 Nov 22:00. Move to safety."
                  className="flex w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                />
                {level === "critical" && message.length > 160 && (
                  <p className="text-xs text-amber-700">
                    SMS messages are truncated to 160 characters (plain GSM).
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="alert-valid-until">Valid Until</Label>
                <input
                  id="alert-valid-until"
                  type="datetime-local"
                  required
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="flex h-10 w-full sm:w-auto rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handlePreview()}
                  disabled={previewLoading || selectedTalukas.length === 0}
                >
                  <Eye className="h-4 w-4" strokeWidth={1.75} />
                  {previewLoading ? "Calculating..." : "Preview recipients"}
                </Button>

                <Button
                  type="submit"
                  variant={level === "critical" ? "destructive" : "default"}
                  disabled={sending || !preview}
                >
                  <Send className="h-4 w-4" strokeWidth={1.75} />
                  {sending ? "Sending..." : "Confirm & send alert"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Recipient Preview</CardTitle>
            <CardDescription>
              Estimated delivery counts before broadcasting
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!preview ? (
              <p className="text-xs text-zinc-500">
                Select talukas and click <strong>Preview recipients</strong> to inspect
                per-taluka counts and SMS eligibility.
              </p>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-[8px] border border-zinc-200 bg-zinc-50 p-3">
                    <p className="text-zinc-500">Total In-App</p>
                    <p className="text-lg font-semibold text-zinc-900 tabular-nums">
                      {preview.total_in_app}
                    </p>
                  </div>
                  <div className="rounded-[8px] border border-zinc-200 bg-zinc-50 p-3">
                    <p className="text-zinc-500">SMS to Send</p>
                    <p className="text-lg font-semibold text-zinc-900 tabular-nums">
                      {preview.total_sms}
                    </p>
                  </div>
                </div>

                <div className="rounded-[6px] border border-zinc-200 px-3 py-2 text-zinc-600 space-y-1">
                  <p>
                    SMS Provider: <strong className="text-zinc-900">{preview.sms_provider}</strong>
                    {preview.allowlist_active ? " (allowlist active)" : ""}
                  </p>
                  {level !== "critical" && (
                    <p className="text-zinc-500">
                      Level is <strong>{level}</strong> — 0 SMS will be sent (SMS only for Critical).
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <p className="font-medium text-zinc-900">Per-Taluka Breakdown</p>
                  <div className="max-h-56 overflow-y-auto divide-y divide-zinc-100 rounded-[6px] border border-zinc-200">
                    {preview.per_taluka.map((row) => (
                      <div
                        key={row.taluka_id}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <span className="font-medium text-zinc-900">
                          {row.taluka_name}
                        </span>
                        <span className="text-zinc-600 tabular-nums">
                          {row.in_app_count} in-app · {row.sms_count} SMS
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between px-3 py-2 bg-zinc-50">
                      <span className="font-medium text-zinc-700">
                        Authority &amp; Admin
                      </span>
                      <span className="text-zinc-600 tabular-nums">
                        {preview.authority_admin_in_app} in-app ·{" "}
                        {preview.authority_admin_sms} SMS
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-900">Sent Alerts</h2>
        {alerts.length === 0 ? (
          <EmptyState message="No alerts have been sent yet." />
        ) : (
          <DataTable>
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Created (IST)</DataTableHeaderCell>
                <DataTableHeaderCell>Level</DataTableHeaderCell>
                <DataTableHeaderCell>Source</DataTableHeaderCell>
                <DataTableHeaderCell>Alert</DataTableHeaderCell>
                <DataTableHeaderCell>Talukas</DataTableHeaderCell>
                <DataTableHeaderCell>Status</DataTableHeaderCell>
                <DataTableHeaderCell>Action</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <tbody>
              {alerts.map((a) => {
                const areaNames = (a.taluka_ids || [])
                  .map((id) => talukaMap.get(id)?.name || id)
                  .join(", ");
                return (
                  <DataTableRow key={a.id}>
                    <DataTableCell className="text-xs text-zinc-600 tabular-nums whitespace-nowrap">
                      {formatDateTimeIST(a.created_at)}
                    </DataTableCell>
                    <DataTableCell>
                      <RiskBadge level={a.level} />
                    </DataTableCell>
                    <DataTableCell className="text-xs uppercase text-zinc-600">
                      {a.source}
                      {a.is_simulated ? " (SIM)" : ""}
                    </DataTableCell>
                    <DataTableCell className="max-w-[320px]">
                      <p className="text-xs font-medium text-zinc-900 truncate">
                        {a.title}
                      </p>
                      <p className="text-xs text-zinc-600 line-clamp-2">
                        {a.message}
                      </p>
                    </DataTableCell>
                    <DataTableCell className="text-xs text-zinc-700 max-w-[180px]" truncateText={areaNames}>
                      {areaNames || "—"}
                    </DataTableCell>
                    <DataTableCell>
                      <StatusBadge status={a.status === "cancelled" ? "cancelled" : "success"} />
                    </DataTableCell>
                    <DataTableCell>
                      {a.status === "sent" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setCancelTarget(a)}
                        >
                          <XCircle className="h-3.5 w-3.5 text-red-600" />
                          Cancel
                        </Button>
                      ) : (
                        <span className="text-xs text-zinc-400">Cancelled</span>
                      )}
                    </DataTableCell>
                  </DataTableRow>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </div>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => !cancelling && setCancelTarget(null)}
        title="Cancel Alert"
        description={cancelTarget?.title}
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-2 rounded-[6px] border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
            <p>
              Sent SMS messages cannot be recalled. Cancelling will mark this alert as{" "}
              <strong>cancelled</strong> and hide any active in-app emergency banner.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCancelTarget(null)}
              disabled={cancelling}
            >
              Keep alert
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmCancel()}
              disabled={cancelling}
            >
              {cancelling ? "Cancelling..." : "Confirm cancel"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
