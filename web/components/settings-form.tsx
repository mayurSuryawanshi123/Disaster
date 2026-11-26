"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { RoleBadge } from "@/components/shared/badges";
import { settingsSchema } from "@/lib/validation";
import { UI_PHRASES_I18N, type AlertLang } from "@/lib/i18n-alerts";

export interface SettingsTalukaOption {
  id: string;
  name: string;
  name_mr?: string | null;
  district_name: string;
  district_name_mr?: string | null;
}

interface SettingsFormProps {
  initialTalukaId: string;
  initialLanguage: AlertLang;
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
  initialLanguage,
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
  const [preferredLanguage, setPreferredLanguage] = React.useState<AlertLang>(
    initialLanguage || "mr"
  );
  const [alertsEnabled, setAlertsEnabled] = React.useState(initialAlertsEnabled);
  const [smsAlertsEnabled, setSmsAlertsEnabled] = React.useState(initialSmsAlertsEnabled);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savedMsg, setSavedMsg] = React.useState<string | null>(null);

  const t = UI_PHRASES_I18N[preferredLanguage];

  const groupedByDistrict = React.useMemo(() => {
    const groups = new Map<
      string,
      { labelEn: string; labelMr: string; items: SettingsTalukaOption[] }
    >();
    for (const row of talukas) {
      const key = row.district_name;
      const existing = groups.get(key) || {
        labelEn: row.district_name,
        labelMr: row.district_name_mr || row.district_name,
        items: [],
      };
      existing.items.push(row);
      groups.set(key, existing);
    }
    return Array.from(groups.values());
  }, [talukas]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);

    const parsed = settingsSchema.safeParse({
      taluka_id: talukaId,
      preferred_language: preferredLanguage,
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
        setSavedMsg(t.settingsSaved);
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
          <CardTitle className="leading-relaxed">{t.settingsCardTitle}</CardTitle>
          <CardDescription className="leading-relaxed">{t.settingsCardDesc}</CardDescription>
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
              <Label>{t.preferredLanguageLabel}</Label>
              <div className="grid grid-cols-2 gap-2 max-w-xs">
                {(
                  [
                    { value: "mr", label: "मराठी (Marathi)" },
                    { value: "en", label: "English" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={saving}
                    onClick={() => setPreferredLanguage(opt.value)}
                    className={`h-9 rounded-[6px] border px-3 text-xs font-medium transition-colors ${
                      preferredLanguage === opt.value
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-taluka">{t.homeTalukaLabel}</Label>
              <select
                id="settings-taluka"
                required
                value={talukaId}
                onChange={(e) => setTalukaId(e.target.value)}
                disabled={saving}
                className="flex h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-50"
              >
                <option value="">{t.selectTalukaPlaceholder}</option>
                {groupedByDistrict.map((group) => (
                  <optgroup
                    key={group.labelEn}
                    label={preferredLanguage === "mr" ? group.labelMr : group.labelEn}
                  >
                    {group.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {preferredLanguage === "mr"
                          ? item.name_mr || item.name
                          : item.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <p className="text-xs text-zinc-500 leading-relaxed">{t.homeTalukaHelp}</p>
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
                  <span className="text-sm font-medium text-zinc-900 block leading-relaxed">
                    {t.inAppToggleTitle}
                  </span>
                  <span className="text-xs text-zinc-500 block leading-relaxed">
                    {t.inAppToggleDesc}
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
                  <span className="text-sm font-medium text-zinc-900 block leading-relaxed">
                    {t.smsToggleTitle}
                  </span>
                  <span className="text-xs text-zinc-500 block leading-relaxed">
                    {t.smsToggleDesc}
                  </span>
                </div>
              </label>
            </div>

            <Button type="submit" disabled={saving}>
              {saving ? t.savingSettings : t.saveSettings}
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
