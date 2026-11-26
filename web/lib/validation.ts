import { z } from "zod";
import { DISASTER_TYPES } from "@/lib/incidents";

const IN_MOBILE_REGEX = /^[6-9]\d{9}$/;

/**
 * Normalize an Indian mobile number (+91XXXXXXXXXX, 91XXXXXXXXXX, or XXXXXXXXXX)
 * into +91XXXXXXXXXX, or return null if invalid.
 */
export function normalizeIndianPhone(rawInput: string): string | null {
  const raw = (rawInput || "").trim();
  let digits = "";
  if (raw.startsWith("+91")) {
    digits = raw.slice(3);
  } else if (raw.length === 12 && raw.startsWith("91")) {
    digits = raw.slice(2);
  } else if (raw.length === 10) {
    digits = raw;
  } else {
    return null;
  }

  if (!IN_MOBILE_REGEX.test(digits)) {
    return null;
  }
  return `+91${digits}`;
}

export const ALERT_LEVELS = ["low", "moderate", "high", "critical"] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

export const PREFERRED_LANGUAGES = ["mr", "en"] as const;
export type PreferredLanguage = (typeof PREFERRED_LANGUAGES)[number];

export const registerSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(120, "Full name is too long."),
  phone: z
    .string()
    .trim()
    .refine(
      (val) => normalizeIndianPhone(val) !== null,
      "Enter a valid Indian mobile number (+91XXXXXXXXXX or 10 digits starting with 6-9)."
    )
    .transform((val) => normalizeIndianPhone(val) as string),
  taluka_id: z.string().uuid("Please select your home taluka."),
  preferred_language: z.enum(PREFERRED_LANGUAGES).default("mr"),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

export const settingsSchema = z.object({
  taluka_id: z.string().uuid("Please select a valid home taluka."),
  preferred_language: z.enum(PREFERRED_LANGUAGES).default("mr"),
  alerts_enabled: z.boolean(),
  sms_alerts_enabled: z.boolean(),
});

export const alertPreviewSchema = z.object({
  disaster_type: z.enum(DISASTER_TYPES),
  level: z.enum(ALERT_LEVELS),
  taluka_ids: z
    .array(z.string().uuid())
    .min(1, "Select at least one taluka."),
  valid_until: z.string().optional(),
});

export const manualAlertSchema = z.object({
  disaster_type: z.enum(DISASTER_TYPES),
  level: z.enum(ALERT_LEVELS),
  taluka_ids: z
    .array(z.string().uuid())
    .min(1, "Select at least one taluka."),
  custom_note: z
    .string()
    .trim()
    .max(200, "Custom note must be 200 characters or less.")
    .optional()
    .default(""),
  message: z
    .string()
    .trim()
    .max(300, "Alert message must be 300 characters or less.")
    .optional(),
  valid_until: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), "Invalid expiry timestamp."),
  title: z.string().trim().max(160).optional(),
});
