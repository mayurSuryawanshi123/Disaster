import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

export interface AuditLogEntry {
  userId: string;
  action: string;
  entity: string;
  entityId: string;
  details?: Record<string, unknown>;
}

/**
 * Writes an immutable audit log entry via the FastAPI backend (which holds the Supabase service key).
 * Must ONLY be executed on the server (Next.js Route Handlers or Server Actions).
 */
export async function writeAuditLog(entry: AuditLogEntry): Promise<void> {
  if (typeof window !== "undefined") {
    throw new Error("writeAuditLog must only be called on the server.");
  }

  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    throw new Error(
      "NEXT_PUBLIC_API_URL is missing in Next.js server environment. Required to write audit_logs."
    );
  }

  const token = await signInternalServiceToken(entry.userId);
  const res = await fetch(`${apiUrl}/internal/audit`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Token": token,
    },
    body: JSON.stringify({
      user_id: entry.userId,
      action: entry.action,
      entity: entry.entity,
      entity_id: entry.entityId,
      details: entry.details ?? {},
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      `Failed to write audit log: ${err.detail || `HTTP ${res.status}`}`
    );
  }
}
