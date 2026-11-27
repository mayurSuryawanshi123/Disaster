import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";
import { fetchPublicDistrictsAndTalukas } from "@/lib/public-data";
import { guestSosSchema } from "@/lib/validation";

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function hashClientIp(ip: string): string {
  const salt = (process.env.SOS_IP_SALT || "disasterops-dev-sos-salt").trim();
  return crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

function nearestTalukaId(
  lat: number,
  lon: number,
  talukas: Array<{ id: string; lat: number; lon: number }>
): string | null {
  let bestId: string | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const t of talukas) {
    const dLat = t.lat - lat;
    const dLon = t.lon - lon;
    const distSq = dLat * dLat + dLon * dLon;
    if (distSq < bestDist) {
      bestDist = distSq;
      bestId = t.id;
    }
  }
  return bestId;
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  // Honeypot silent drop before strict validation so bots receive a generic OK
  if (
    rawBody &&
    typeof rawBody === "object" &&
    typeof (rawBody as Record<string, unknown>).honeypot === "string" &&
    ((rawBody as Record<string, unknown>).honeypot as string).trim().length > 0
  ) {
    return NextResponse.json({
      received: true,
      message: "Received. This is not a guarantee of response. For immediate danger call 112.",
    });
  }

  const parsed = guestSosSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid emergency report details." },
      { status: 400 }
    );
  }

  const input = parsed.data;

  // Optional Cloudflare Turnstile verification (active strictly when BOTH keys are set)
  const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  const turnstileSiteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
  if (turnstileSecret && turnstileSiteKey) {
    if (!input.turnstile_token) {
      return NextResponse.json(
        { error: "Verification check is required. Please complete the challenge." },
        { status: 400 }
      );
    }
    try {
      const formData = new URLSearchParams();
      formData.set("secret", turnstileSecret);
      formData.set("response", input.turnstile_token);
      const cfRes = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: formData.toString(),
          cache: "no-store",
        }
      );
      const cfJson = (await cfRes.json().catch(() => ({}))) as { success?: boolean };
      if (!cfRes.ok || cfJson.success !== true) {
        return NextResponse.json(
          { error: "Verification challenge failed. Please try again." },
          { status: 400 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Unable to verify anti-spam challenge right now. Call 112 for urgent help." },
        { status: 503 }
      );
    }
  }

  // Resolve taluka ID from GPS coordinates if user omitted dropdown and allowed location
  let resolvedTalukaId = input.taluka_id || "";
  if (!resolvedTalukaId && typeof input.lat === "number" && typeof input.lon === "number") {
    const geoRes = await fetchPublicDistrictsAndTalukas();
    const nearest = nearestTalukaId(input.lat, input.lon, geoRes.data.talukas);
    if (nearest) {
      resolvedTalukaId = nearest;
    }
  }
  if (!resolvedTalukaId) {
    return NextResponse.json(
      { error: "Please select your taluka." },
      { status: 400 }
    );
  }

  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return NextResponse.json(
      { error: "Emergency intake service is not configured. Call 112 immediately." },
      { status: 503 }
    );
  }

  const ipHash = hashClientIp(extractClientIp(request));

  try {
    const internalToken = await signInternalServiceToken("public-sos");
    const backendRes = await fetch(`${apiUrl}/internal/public/sos`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Token": internalToken,
      },
      body: JSON.stringify({
        ip_hash: ipHash,
        guest_category: input.type,
        description: input.description,
        taluka_id: resolvedTalukaId,
        lat: input.lat ?? null,
        lon: input.lon ?? null,
        guest_contact_phone: input.contact_phone ?? null,
      }),
      cache: "no-store",
    });
    const data = await backendRes.json().catch(() => ({}));
    if (!backendRes.ok) {
      return NextResponse.json(
        { error: data.detail || "Unable to submit emergency report. Call 112." },
        { status: backendRes.status }
      );
    }
    return NextResponse.json(
      {
        received: true,
        message: "Received. This is not a guarantee of response. For immediate danger call 112.",
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Emergency intake service is unreachable. Call 112 immediately." },
      { status: 503 }
    );
  }
}
