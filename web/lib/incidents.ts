import { z } from "zod";

export const DISASTER_TYPES = [
  "flood",
  "landslide",
  "fire",
  "earthquake",
  "cyclone",
  "heavy_rain",
  "other",
] as const;

export const SEVERITY_LEVELS = ["low", "moderate", "high", "critical"] as const;

export const INCIDENT_STATUSES = [
  "reported",
  "verified",
  "in_progress",
  "resolved",
  "rejected",
] as const;

export type DisasterType = (typeof DISASTER_TYPES)[number];
export type SeverityLevel = (typeof SEVERITY_LEVELS)[number];
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const DISASTER_TYPE_LABELS: Record<DisasterType, string> = {
  flood: "Flood",
  landslide: "Landslide",
  fire: "Fire",
  earthquake: "Earthquake",
  cyclone: "Cyclone",
  heavy_rain: "Heavy Rain",
  other: "Other",
};

export const SEVERITY_LABELS: Record<SeverityLevel, string> = {
  low: "Low",
  moderate: "Moderate",
  high: "High",
  critical: "Critical",
};

export const STATUS_LABELS: Record<IncidentStatus, string> = {
  reported: "Reported",
  verified: "Verified",
  in_progress: "In Progress",
  resolved: "Resolved",
  rejected: "Rejected",
};

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export const createIncidentSchema = z.object({
  taluka_id: z.string().uuid("Please select a valid taluka."),
  type: z.enum(DISASTER_TYPES, {
    message: "Please select a valid incident type.",
  }),
  severity: z.enum(SEVERITY_LEVELS, {
    message: "Please select a valid severity level.",
  }),
  title: z
    .string()
    .trim()
    .min(5, "Title must be at least 5 characters.")
    .max(150, "Title must be 150 characters or less."),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(2000, "Description must be 2000 characters or less."),
  lat: z
    .number({ message: "Latitude must be a number." })
    .min(15.0, "Latitude must be within Maharashtra / Pune Division (15.0 to 20.5).")
    .max(20.5, "Latitude must be within Maharashtra / Pune Division (15.0 to 20.5).")
    .nullable()
    .optional(),
  lon: z
    .number({ message: "Longitude must be a number." })
    .min(72.5, "Longitude must be within Maharashtra / Pune Division (72.5 to 77.5).")
    .max(77.5, "Longitude must be within Maharashtra / Pune Division (72.5 to 77.5).")
    .nullable()
    .optional(),
  photo_url: z.string().url("Invalid photo URL.").nullable().optional(),
});

export const updateIncidentStatusSchema = z.object({
  status: z.enum(INCIDENT_STATUSES, {
    message: "Please select a valid status.",
  }),
  note: z
    .string()
    .trim()
    .max(1000, "Note must be 1000 characters or less.")
    .optional()
    .default(""),
});

export type CreateIncidentInput = z.infer<typeof createIncidentSchema>;
export type UpdateIncidentStatusInput = z.infer<typeof updateIncidentStatusSchema>;
