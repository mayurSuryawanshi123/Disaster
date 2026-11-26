"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { registerSchema } from "@/lib/validation";
import { UI_PHRASES_I18N, type AlertLang } from "@/lib/i18n-alerts";

export interface TalukaOption {
  id: string;
  name: string;
  name_mr?: string | null;
  district_name: string;
  district_name_mr?: string | null;
}

export function RegisterForm({ talukas }: { talukas: TalukaOption[] }) {
  const router = useRouter();
  const [preferredLanguage, setPreferredLanguage] = React.useState<AlertLang>("mr");
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [talukaId, setTalukaId] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const t = UI_PHRASES_I18N[preferredLanguage];

  const groupedByDistrict = React.useMemo(() => {
    const groups = new Map<
      string,
      { labelEn: string; labelMr: string; items: TalukaOption[] }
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
    setSuccess(null);

    const parsed = registerSchema.safeParse({
      full_name: fullName,
      phone,
      taluka_id: talukaId,
      preferred_language: preferredLanguage,
      email,
      password,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Please check your registration details.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName,
          phone,
          taluka_id: talukaId,
          preferred_language: preferredLanguage,
          email,
          password,
        }),
      });
      const result = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(result.error || "Registration failed.");
        setLoading(false);
        return;
      }

      setSuccess("Account registered successfully. Redirecting to sign in...");
      setTimeout(() => {
        router.push("/login?registered=1");
      }, 1200);
    } catch {
      setError("An unexpected error occurred. Please try again.");
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-8">
      <div className="w-full max-w-[420px] space-y-5">
        <div className="text-center space-y-1">
          <p className="text-sm font-semibold tracking-tight text-zinc-900">
            DisasterOps
          </p>
          <p className="text-xs text-zinc-500">
            Pune Division Emergency Operations
          </p>
        </div>

        <Card>
          <CardHeader className="space-y-1">
            <CardTitle className="text-[20px] leading-relaxed">{t.registerTitle}</CardTitle>
            <CardDescription className="leading-relaxed">{t.registerSubtitle}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {error}
                </p>
              )}
              {success && (
                <div
                  role="status"
                  className="rounded-[6px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700"
                >
                  {success}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="preferredLanguage">{t.preferredLanguageLabel}</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: "mr", label: "मराठी (Marathi)" },
                      { value: "en", label: "English" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={loading}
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
                <Label htmlFor="fullName">{t.fullNameLabel}</Label>
                <Input
                  id="fullName"
                  type="text"
                  placeholder="Aarav Deshmukh"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="phone">{t.mobileLabel}</Label>
                <Input
                  id="phone"
                  type="tel"
                  placeholder="9876543210 or +919876543210"
                  autoComplete="tel"
                  aria-describedby="phone-help"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={loading}
                />
                <p id="phone-help" className="text-xs text-zinc-500 leading-relaxed">
                  {t.mobileHelp}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="talukaId">{t.homeTalukaLabel}</Label>
                <select
                  id="talukaId"
                  required
                  value={talukaId}
                  onChange={(e) => setTalukaId(e.target.value)}
                  disabled={loading}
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
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">{t.emailLabel}</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="citizen@example.com"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">{t.passwordLabel}</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="Minimum 6 characters"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? t.creatingAccountBtn : t.createAccountBtn}
              </Button>
            </form>

            <div className="mt-4 text-center text-xs text-zinc-500">
              {t.alreadyHaveAccount}{" "}
              <Link
                href="/login"
                className="font-medium text-zinc-900 underline underline-offset-4"
              >
                {t.signInLink}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
