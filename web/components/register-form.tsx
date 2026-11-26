"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { registerSchema } from "@/lib/validation";

export interface TalukaOption {
  id: string;
  name: string;
  district_name: string;
}

export function RegisterForm({ talukas }: { talukas: TalukaOption[] }) {
  const router = useRouter();
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [talukaId, setTalukaId] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = registerSchema.safeParse({
      full_name: fullName,
      phone,
      taluka_id: talukaId,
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
      <div className="w-full max-w-[400px] space-y-5">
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
            <CardTitle className="text-[20px] leading-7">Create account</CardTitle>
            <CardDescription>
              Register to report incidents and receive Pune Division alerts
            </CardDescription>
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
                <Label htmlFor="fullName">Full Name</Label>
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
                <Label htmlFor="phone">Indian Mobile Number</Label>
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
                <p id="phone-help" className="text-xs text-zinc-500">
                  10-digit Indian mobile (stored as +91XXXXXXXXXX) for SMS 2FA and critical alerts.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="talukaId">Home Taluka</Label>
                <select
                  id="talukaId"
                  required
                  value={talukaId}
                  onChange={(e) => setTalukaId(e.target.value)}
                  disabled={loading}
                  className="flex h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-50"
                >
                  <option value="">Select your taluka...</option>
                  {talukas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.district_name})
                    </option>
                  ))}
                </select>
                <p className="text-xs text-zinc-500">
                  Used to deliver alerts relevant to your taluka.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="name@example.com"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  autoComplete="new-password"
                  aria-describedby="password-help"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                />
                <p id="password-help" className="text-xs text-zinc-500">
                  Minimum 6 characters.
                </p>
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Creating account..." : "Register"}
              </Button>

              <p className="text-center text-xs text-zinc-500 pt-1">
                Already have an account?{" "}
                <Link
                  href="/login"
                  className="font-medium text-zinc-900 underline underline-offset-4 rounded-[4px]"
                >
                  Sign in
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
