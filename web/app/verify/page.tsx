"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;
const DEMO_OTP_STORAGE_KEY = "disasterops_demo_otp";
const OTP_CHANNEL_STORAGE_KEY = "disasterops_otp_channel";

export default function VerifyPage() {
  const router = useRouter();
  const [digits, setDigits] = React.useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [loading, setLoading] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [cooldown, setCooldown] = React.useState(0);
  const [demoCode, setDemoCode] = React.useState<string | null>(null);
  const [otpChannel, setOtpChannel] = React.useState<string>("sms");
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);
  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);

  const code = digits.join("");

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.sessionStorage.getItem(DEMO_OTP_STORAGE_KEY);
    if (saved) {
      setDemoCode(saved);
    }
    const ch = window.sessionStorage.getItem(OTP_CHANNEL_STORAGE_KEY);
    if (ch) {
      setOtpChannel(ch);
    }
    const reason = new URLSearchParams(window.location.search).get("reason");
    if (reason === "mfa_invalid") {
      setError(
        "Session verification could not be validated. Check that MFA_SECRET matches between Vercel and Render, then sign in again."
      );
    }
  }, []);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }

    // Handle multi-digit paste/autofill into any cell
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, OTP_LENGTH).split("");
      setDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < chars.length && index + i < OTP_LENGTH; i++) {
          next[index + i] = chars[i];
        }
        return next;
      });
      const focusIdx = Math.min(OTP_LENGTH - 1, index + chars.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(OTP_LENGTH).fill("");
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    const focusIdx = Math.min(OTP_LENGTH - 1, pasted.length - 1);
    inputRefs.current[Math.max(0, focusIdx)]?.focus();
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const cleanCode = code.trim();
    if (cleanCode.length !== 6) {
      setError("Please enter all 6 digits of your verification code.");
      return;
    }

    setLoading(true);

    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setError("Your session expired. Please log in again.");
        setLoading(false);
        setTimeout(() => router.push("/login"), 1500);
        return;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25000);
      let response: Response;
      try {
        response = await fetch("/api/otp/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            code: cleanCode,
            access_token: session.access_token,
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(result.error || `Verification failed (${response.status}).`);
        setLoading(false);
        return;
      }

      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(DEMO_OTP_STORAGE_KEY);
        window.location.assign(result.redirect || "/dashboard");
        return;
      }
      router.push(result.redirect || "/dashboard");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Verification request timed out. Please try again.");
      } else {
        setError("An unexpected error occurred during verification.");
      }
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    setError(null);
    setInfo(null);
    setResending(true);

    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setError("Session expired. Please log in again.");
        setResending(false);
        return;
      }

      const response = await fetch("/api/otp/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ access_token: session.access_token }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.detail || "Could not send SMS. Please try again.");
      } else {
        if (typeof window !== "undefined") {
          if (typeof data.demo_code === "string" && data.demo_code) {
            window.sessionStorage.setItem(DEMO_OTP_STORAGE_KEY, data.demo_code);
            setDemoCode(data.demo_code);
          } else {
            window.sessionStorage.removeItem(DEMO_OTP_STORAGE_KEY);
            setDemoCode(null);
          }
          if (typeof data.channel === "string" && data.channel) {
            window.sessionStorage.setItem(OTP_CHANNEL_STORAGE_KEY, data.channel);
            setOtpChannel(data.channel);
          }
        }
        setInfo(data.message || "A new verification code has been dispatched.");
        setDigits(Array(OTP_LENGTH).fill(""));
        setCooldown(RESEND_COOLDOWN_SECONDS);
        inputRefs.current[0]?.focus();
      }
    } catch {
      setError("Unable to contact verification service.");
    } finally {
      setResending(false);
    }
  };

  const handleLogout = async () => {
    try {
      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(DEMO_OTP_STORAGE_KEY);
      }
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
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
            <CardTitle className="text-[20px] leading-7">
              {otpChannel === "whatsapp" ? "WhatsApp verification" : "SMS verification"}
            </CardTitle>
            <CardDescription>
              {otpChannel === "whatsapp"
                ? "Enter the 6-digit security code sent to your WhatsApp"
                : "Enter the 6-digit security code sent to your phone"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleVerify} className="space-y-4">
              {demoCode && (
                <div
                  role="status"
                  data-testid="demo-otp-box"
                  className="rounded-[6px] border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 space-y-0.5"
                >
                  <p className="font-semibold">Demo Mode — Verification Code</p>
                  <p className="font-mono text-base font-bold tracking-widest tabular-nums">
                    {demoCode}
                  </p>
                </div>
              )}
              {error && (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {error}
                </p>
              )}
              {info && (
                <div
                  role="status"
                  className="rounded-[6px] border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700"
                >
                  {info}
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="otp-0">6-Digit Code</Label>
                <div
                  role="group"
                  aria-label="6-digit verification code"
                  className="grid grid-cols-6 gap-2"
                >
                  {digits.map((digit, idx) => (
                    <input
                      key={idx}
                      id={`otp-${idx}`}
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={idx === 0 ? 6 : 1}
                      autoComplete={idx === 0 ? "one-time-code" : "off"}
                      autoFocus={idx === 0}
                      aria-label={`Verification digit ${idx + 1} of 6`}
                      value={digit}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(idx, e)}
                      onPaste={handlePaste}
                      disabled={loading}
                      className="h-11 w-full rounded-[8px] border border-zinc-200 bg-white text-center text-sm font-semibold text-zinc-900 tabular-nums transition-[color,background-color,border-color] duration-120 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-50"
                    />
                  ))}
                </div>
                <p className="text-xs text-zinc-500">
                  You can paste the full 6-digit code into any box.
                </p>
              </div>

              <Button type="submit" className="w-full" disabled={loading || code.length !== 6}>
                {loading ? "Verifying..." : "Verify & continue"}
              </Button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resending || loading || cooldown > 0}
                  className="text-zinc-600 hover:text-zinc-900 underline underline-offset-4 disabled:opacity-50 disabled:no-underline rounded-[4px] min-h-[40px] sm:min-h-0 px-1 tabular-nums"
                >
                  {resending
                    ? "Sending..."
                    : cooldown > 0
                      ? `Resend in ${cooldown}s`
                      : "Resend code"}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-zinc-500 hover:text-zinc-900 rounded-[4px] min-h-[40px] sm:min-h-0 px-1"
                >
                  Log out
                </button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
