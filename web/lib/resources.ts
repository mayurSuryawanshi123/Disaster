import { z } from "zod";

export const LOW_STOCK_THRESHOLD = 20;

export const PUNE_DIVISION_BOUNDS = {
  minLat: 15.5,
  maxLat: 19.6,
  minLon: 73.0,
  maxLon: 76.6,
} as const;

export const ADJACENT_DISTRICTS: Record<string, string[]> = {
  Pune: ["Pune", "Satara", "Solapur"],
  Satara: ["Satara", "Pune", "Solapur", "Sangli", "Kolhapur"],
  Sangli: ["Sangli", "Satara", "Solapur", "Kolhapur"],
  Solapur: ["Solapur", "Pune", "Satara", "Sangli"],
  Kolhapur: ["Kolhapur", "Satara", "Sangli"],
};

export const SHELTER_STATUSES = ["open", "near_full", "full", "closed"] as const;
export type ShelterStatus = (typeof SHELTER_STATUSES)[number];

export const RESOURCE_CATEGORIES = [
  "food",
  "water",
  "medical",
  "shelter_kit",
  "rescue_equipment",
  "transport",
  "other",
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export const RESOURCE_CATEGORY_LABELS: Record<ResourceCategory, string> = {
  food: "Food",
  water: "Water",
  medical: "Medical",
  shelter_kit: "Shelter Kit",
  rescue_equipment: "Rescue Equipment",
  transport: "Transport",
  other: "Other",
};

export const TEAM_STATUSES = ["available", "deployed", "off_duty"] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export const ALLOCATION_KINDS = ["resource", "shelter", "team"] as const;
export type AllocationKind = (typeof ALLOCATION_KINDS)[number];

export const ALLOCATION_KIND_LABELS: Record<AllocationKind, string> = {
  resource: "Resource",
  shelter: "Shelter",
  team: "Rescue Team",
};

export const ALLOCATION_STATUSES = [
  "requested",
  "approved",
  "dispatched",
  "delivered",
  "cancelled",
] as const;
export type AllocationStatus = (typeof ALLOCATION_STATUSES)[number];

export const ALLOCATION_STATUS_LABELS: Record<AllocationStatus, string> = {
  requested: "Requested",
  approved: "Approved",
  dispatched: "Dispatched",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

const E164_OR_INDIAN_PHONE_REGEX = /^(?:\+[1-9]\d{6,14}|[6-9]\d{9})$/;

export const phoneSchema = z
  .string()
  .trim()
  .regex(
    E164_OR_INDIAN_PHONE_REGEX,
    "Phone must be in E.164 (+919876543210) or 10-digit Indian format (9876543210)."
  );

export const puneLatSchema = z
  .number({ message: "Latitude must be a number." })
  .min(
    PUNE_DIVISION_BOUNDS.minLat,
    `Latitude must be inside Pune Division (${PUNE_DIVISION_BOUNDS.minLat} to ${PUNE_DIVISION_BOUNDS.maxLat}).`
  )
  .max(
    PUNE_DIVISION_BOUNDS.maxLat,
    `Latitude must be inside Pune Division (${PUNE_DIVISION_BOUNDS.minLat} to ${PUNE_DIVISION_BOUNDS.maxLat}).`
  );

export const puneLonSchema = z
  .number({ message: "Longitude must be a number." })
  .min(
    PUNE_DIVISION_BOUNDS.minLon,
    `Longitude must be inside Pune Division (${PUNE_DIVISION_BOUNDS.minLon} to ${PUNE_DIVISION_BOUNDS.maxLon}).`
  )
  .max(
    PUNE_DIVISION_BOUNDS.maxLon,
    `Longitude must be inside Pune Division (${PUNE_DIVISION_BOUNDS.minLon} to ${PUNE_DIVISION_BOUNDS.maxLon}).`
  );

export const createShelterSchema = z.object({
  name: z.string().trim().min(3, "Name must be at least 3 characters.").max(120),
  taluka_id: z.string().uuid("Please select a valid taluka."),
  address: z.string().trim().min(5, "Address must be at least 5 characters.").max(300),
  lat: puneLatSchema,
  lon: puneLonSchema,
  capacity: z
    .number({ message: "Capacity must be a number." })
    .int("Capacity must be a whole number.")
    .positive("Capacity must be greater than 0.")
    .max(50000),
  current_occupancy: z
    .number({ message: "Occupancy must be a number." })
    .int("Occupancy must be a whole number.")
    .min(0, "Occupancy cannot be negative.")
    .optional()
    .default(0),
  contact_name: z.string().trim().min(2, "Contact name is required.").max(100),
  contact_phone: phoneSchema,
  has_food: z.boolean().default(false),
  has_water: z.boolean().default(false),
  has_medical: z.boolean().default(false),
  status: z.enum(SHELTER_STATUSES).optional(),
}).refine((val) => val.current_occupancy <= val.capacity, {
  message: "Occupancy cannot exceed capacity.",
  path: ["current_occupancy"],
});

export const updateShelterSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  taluka_id: z.string().uuid().optional(),
  address: z.string().trim().min(5).max(300).optional(),
  lat: puneLatSchema.optional(),
  lon: puneLonSchema.optional(),
  capacity: z.number().int().positive().max(50000).optional(),
  contact_name: z.string().trim().min(2).max(100).optional(),
  contact_phone: phoneSchema.optional(),
  has_food: z.boolean().optional(),
  has_water: z.boolean().optional(),
  has_medical: z.boolean().optional(),
  status: z.enum(SHELTER_STATUSES).optional(),
});

export const adjustOccupancySchema = z.object({
  delta: z
    .number({ message: "Delta must be a number." })
    .int("Delta must be a whole number.")
    .refine((n) => n !== 0, "Occupancy change cannot be 0."),
  note: z.string().trim().max(300).optional(),
});

export const adjustStockSchema = z.object({
  resource_type_id: z.string().uuid("Please select a valid resource type."),
  taluka_id: z.string().uuid("Please select a valid taluka."),
  mode: z.enum(["add", "remove", "set"]),
  quantity: z
    .number({ message: "Quantity must be a number." })
    .int("Quantity must be a whole number.")
    .refine((n) => n >= 0, "Quantity must be non-negative."),
  reason: z
    .string()
    .trim()
    .min(3, "A reason of at least 3 characters is required for every stock adjustment.")
    .max(500),
}).refine((val) => (val.mode === "set" ? val.quantity >= 0 : val.quantity > 0), {
  message: "Quantity must be greater than 0 when adding or removing stock.",
  path: ["quantity"],
});

export const createTeamSchema = z.object({
  name: z.string().trim().min(3, "Team name must be at least 3 characters.").max(120),
  taluka_id: z.string().uuid("Please select a valid base taluka."),
  lead_user_id: z.string().uuid().nullable().optional(),
  member_count: z.number().int().positive("Member count must be at least 1.").max(500),
  speciality: z.string().trim().min(3, "Speciality is required.").max(200),
  status: z.enum(TEAM_STATUSES).optional().default("available"),
  lat: puneLatSchema.nullable().optional(),
  lon: puneLonSchema.nullable().optional(),
});

export const updateTeamSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  taluka_id: z.string().uuid().optional(),
  lead_user_id: z.string().uuid().nullable().optional(),
  member_count: z.number().int().min(0).max(500).optional(),
  speciality: z.string().trim().min(3).max(200).optional(),
  status: z.enum(TEAM_STATUSES).optional(),
  lat: puneLatSchema.nullable().optional(),
  lon: puneLonSchema.nullable().optional(),
});

export const teamMemberSchema = z.object({
  user_id: z.string().uuid("Please select a valid volunteer user."),
});

export const createAllocationSchema = z
  .object({
    incident_id: z.string().uuid("Valid incident ID is required."),
    kind: z.enum(ALLOCATION_KINDS),
    resource_type_id: z.string().uuid().nullable().optional(),
    quantity: z.number().int().positive("Quantity must be greater than 0.").nullable().optional(),
    from_taluka_id: z.string().uuid().nullable().optional(),
    shelter_id: z.string().uuid().nullable().optional(),
    team_id: z.string().uuid().nullable().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.kind === "resource") {
      if (!data.resource_type_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Resource type is required.",
          path: ["resource_type_id"],
        });
      }
      if (!data.from_taluka_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Source taluka is required.",
          path: ["from_taluka_id"],
        });
      }
      if (!data.quantity || data.quantity <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Positive quantity is required for resource allocations.",
          path: ["quantity"],
        });
      }
    } else if (data.kind === "shelter") {
      if (!data.shelter_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Shelter selection is required.",
          path: ["shelter_id"],
        });
      }
    } else if (data.kind === "team") {
      if (!data.team_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Rescue team selection is required.",
          path: ["team_id"],
        });
      }
    }
  });

export const updateAllocationStatusSchema = z.object({
  status: z.enum(["approved", "dispatched", "delivered", "cancelled"]),
  note: z.string().trim().max(500).optional(),
});
