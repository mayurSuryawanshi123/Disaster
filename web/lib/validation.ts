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
  send_to_all: z.boolean().optional().default(false),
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
  send_to_all: z.boolean().optional().default(false),
});

export const GUEST_SOS_TYPES = [
  "flood",
  "landslide",
  "fire",
  "medical",
  "trapped_person",
  "other",
] as const;
export type GuestSosType = (typeof GUEST_SOS_TYPES)[number];

const URL_IN_TEXT_REGEX =
  /(https?:\/\/|www\.|[a-z0-9-]+\.(com|in|org|net|io|co|me|info|biz|ly)(\/|\b))/i;

export function stripHtmlTags(raw: string): string {
  return (raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const guestSosSchema = z
  .object({
    type: z.enum(GUEST_SOS_TYPES, {
      message: "Please select an emergency type.",
    }),
    description: z
      .string()
      .transform((val) => stripHtmlTags(val))
      .refine((val) => val.length >= 5, "Please provide a short description (at least 5 characters).")
      .refine((val) => val.length <= 300, "Description must be 300 characters or less.")
      .refine(
        (val) => !URL_IN_TEXT_REGEX.test(val),
        "Links and URLs are not allowed in emergency descriptions."
      ),
    taluka_id: z
      .string()
      .uuid("Please select a valid taluka.")
      .optional()
      .or(z.literal("")),
    lat: z
      .number()
      .min(15.0, "Latitude must be within Pune Division (15.0 to 20.5).")
      .max(20.5, "Latitude must be within Pune Division (15.0 to 20.5).")
      .nullable()
      .optional(),
    lon: z
      .number()
      .min(72.5, "Longitude must be within Pune Division (72.5 to 77.5).")
      .max(77.5, "Longitude must be within Pune Division (72.5 to 77.5).")
      .nullable()
      .optional(),
    contact_phone: z
      .string()
      .trim()
      .optional()
      .or(z.literal(""))
      .refine(
        (val) => !val || normalizeIndianPhone(val) !== null,
        "Enter a valid 10-digit Indian mobile number or leave blank."
      )
      .transform((val) => (val ? (normalizeIndianPhone(val) as string) : null)),
    honeypot: z.string().max(200).optional().default(""),
    turnstile_token: z.string().max(4096).optional().default(""),
  })
  .refine(
    (d) =>
      Boolean(d.taluka_id) ||
      (typeof d.lat === "number" && typeof d.lon === "number"),
    {
      message: "Select a taluka or provide your GPS location.",
      path: ["taluka_id"],
    }
  );
