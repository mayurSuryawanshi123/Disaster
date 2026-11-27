"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRegistered = searchParams.get("registered");
  const isSuspended = searchParams.get("error") === "suspended";

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(
    isSuspended ? "Account suspended. Contact your administrator." : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setLoading(true);

    try {
      const supabase = createClient();

      // Step 1: Email + Password authentication via Supabase
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      // Wrong password shows an error and sends NO OTP
      if (authError || !data.session) {
        setError(authError?.message || "Invalid email or password");
        setLoading(false);
        return;
      }

      const accessToken = data.session.access_token;
      setStatusMessage("Password verified. Sending SMS verification code...");

      // Step 2: Login Step 2 (SMS 2FA) -> Call Next.js same-origin proxy POST /api/otp/send
      let otpResponse: Response;

      try {
        otpResponse = await fetch("/api/otp/send", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ access_token: accessToken }),
        });
      } catch {
        setStatusMessage(null);
        setError("Unable to connect to OTP SMS service. Please verify the backend is running.");
        setLoading(false);
        return;
      }

      const otpResult = await otpResponse.json().catch(() => ({}));

      if (!otpResponse.ok) {
        if (otpResponse.status === 403) {
          await supabase.auth.signOut();
        }
        setStatusMessage(null);
        setError(otpResult.detail || "Could not send SMS. Please try again.");
        setLoading(false);
        return;
      }

      if (typeof window !== "undefined") {
        if (typeof otpResult.demo_code === "string" && otpResult.demo_code) {
          window.sessionStorage.setItem("disasterops_demo_otp", otpResult.demo_code);
        } else {
          window.sessionStorage.removeItem("disasterops_demo_otp");
        }
      }

      router.push("/verify");
    } catch {
      setStatusMessage(null);
      setError("An unexpected error occurred during authentication.");
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-8">
      <div className="w-full max-w-[384px] space-y-5">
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
            <CardTitle className="text-[20px] leading-7">Sign in</CardTitle>
            <CardDescription>
              Enter your credentials to receive an SMS verification code
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {isRegistered && (
                <div
                  role="status"
                  className="rounded-[6px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700"
                >
                  Registration successful. Sign in with your credentials.
                </div>
              )}
              {error && (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {error}
                </p>
              )}
              {statusMessage && (
                <p role="status" className="text-xs text-zinc-500">
                  {statusMessage}
                </p>
              )}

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
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Authenticating..." : "Continue"}
              </Button>

              <p className="text-center text-xs text-zinc-500 pt-1">
                Don&apos;t have an account?{" "}
                <Link
                  href="/register"
                  className="font-medium text-zinc-900 underline underline-offset-4 rounded-[4px]"
                >
                  Register
                </Link>
                {" · "}
                <Link
                  href="/public"
                  className="font-medium text-zinc-900 underline underline-offset-4 rounded-[4px]"
                >
                  Public portal
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 text-xs text-zinc-500">
          Loading...
        </div>
      }
    >
      <LoginForm />
    </React.Suspense>
  );
}
