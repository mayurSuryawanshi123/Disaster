"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { RoleBadge } from "@/components/shared/badges";
import { settingsSchema } from "@/lib/validation";

export interface SettingsTalukaOption {
  id: string;
  name: string;
  district_name: string;
}

interface SettingsFormProps {
  initialTalukaId: string;
  initialAlertsEnabled: boolean;
  initialSmsAlertsEnabled: boolean;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  talukas: SettingsTalukaOption[];
}

export function SettingsForm({
  initialTalukaId,
  initialAlertsEnabled,
  initialSmsAlertsEnabled,
  fullName,
  email,
  phone,
  role,
  talukas,
}: SettingsFormProps) {
  const router = useRouter();
  const [talukaId, setTalukaId] = React.useState(initialTalukaId);
  const [alertsEnabled, setAlertsEnabled] = React.useState(initialAlertsEnabled);
  const [smsAlertsEnabled, setSmsAlertsEnabled] = React.useState(initialSmsAlertsEnabled);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savedMsg, setSavedMsg] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);

    const parsed = settingsSchema.safeParse({
      taluka_id: talukaId,
      alerts_enabled: alertsEnabled,
      sms_alerts_enabled: smsAlertsEnabled,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Please check your settings.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to save settings.");
      } else {
        setSavedMsg("Settings saved.");
        router.refresh();
      }
    } catch {
      setError("Unable to save settings. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-3">
      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle>Alert Preferences &amp; Home Taluka</CardTitle>
          <CardDescription>
            Choose your home taluka for local hazard alerts and manage delivery channels
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {error}
              </p>
            )}
            {savedMsg && (
              <div
                role="status"
                className="rounded-[6px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700"
              >
                {savedMsg}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="settings-taluka">Home Taluka</Label>
              <select
                id="settings-taluka"
                required
                value={talukaId}
                onChange={(e) => setTalukaId(e.target.value)}
                disabled={saving}
                className="flex h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-50"
              >
                <option value="">Select your home taluka...</option>
                {talukas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.district_name})
                  </option>
                ))}
              </select>
              <p className="text-xs text-zinc-500">
                High and critical alerts issued for this taluka appear in your notifications and active banner.
              </p>
            </div>

            <div className="space-y-3 pt-1">
              <label className="flex items-start gap-3 rounded-[8px] border border-zinc-200 p-3.5 cursor-pointer hover:bg-zinc-50">
                <input
                  type="checkbox"
                  checked={alertsEnabled}
                  onChange={(e) => setAlertsEnabled(e.target.checked)}
                  disabled={saving}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                />
                <div className="space-y-0.5">
                  <span className="text-sm font-medium text-zinc-900 block">
                    In-app taluka alerts
                  </span>
                  <span className="text-xs text-zinc-500 block">
                    Receive notifications in the app whenever a High or Critical hazard alert affects your home taluka.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 rounded-[8px] border border-zinc-200 p-3.5 cursor-pointer hover:bg-zinc-50">
                <input
                  type="checkbox"
                  checked={smsAlertsEnabled}
                  onChange={(e) => setSmsAlertsEnabled(e.target.checked)}
                  disabled={saving}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                />
                <div className="space-y-0.5">
                  <span className="text-sm font-medium text-zinc-900 block">
                    Critical SMS alerts
                  </span>
                  <span className="text-xs text-zinc-500 block">
                    Receive SMS alerts to your registered mobile number strictly for Critical alerts. Moderate and High alerts do not send SMS.
                  </span>
                </div>
              </label>
            </div>

            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save settings"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account Summary</CardTitle>
          <CardDescription>Verified profile details</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            <p className="text-xs text-zinc-500">Full Name</p>
            <p className="font-medium text-zinc-900">{fullName}</p>
          </div>
          <div>
            <p className="text-xs text-zinc-500">Email</p>
            <p className="font-medium text-zinc-900 break-all">{email}</p>
          </div>
          <div>
            <p className="text-xs text-zinc-500">Mobile (SMS 2FA &amp; Alerts)</p>
            <p className="font-mono text-xs text-zinc-900">{phone || "Not set"}</p>
          </div>
          <div>
            <p className="text-xs text-zinc-500 mb-1">Role</p>
            <RoleBadge role={role} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
