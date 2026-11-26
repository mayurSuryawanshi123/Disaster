import { SignJWT } from "jose";

/**
 * Returns the configured FastAPI backend base URL (no trailing slash).
 * Reads NEXT_PUBLIC_API_URL (primary) or legacy FASTAPI_BASE_URL / NEXT_PUBLIC_FASTAPI_BASE_URL.
 */
export function getApiBaseUrl(): string | null {
  const raw =
    process.env.NEXT_PUBLIC_API_URL ||
    process.env.FASTAPI_BASE_URL ||
    process.env.NEXT_PUBLIC_FASTAPI_BASE_URL ||
    "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed || null;
}

/**
 * Returns the shared HS256 MFA secret from MFA_SECRET (or legacy MFA_JWT_SECRET).
 */
export function getMfaSecret(): string | null {
  const raw = process.env.MFA_SECRET || process.env.MFA_JWT_SECRET || "";
  const trimmed = raw.trim();
  return trimmed || null;
}

/**
 * Signs a short-lived server-to-server token with MFA_SECRET for internal FastAPI endpoints.
 */
export async function signInternalServiceToken(userId: string): Promise<string> {
  const secret = getMfaSecret();
  if (!secret) {
    throw new Error("MFA_SECRET is not configured.");
  }
  const key = new TextEncoder().encode(secret);
  return new SignJWT({ type: "internal_service" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(key);
}
