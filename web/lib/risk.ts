export type RiskLevel = "low" | "moderate" | "high" | "critical";
export type SeverityLevel = "low" | "moderate" | "high" | "critical";
export type UnifiedStatus =
  | "reported"
  | "verified"
  | "in_progress"
  | "resolved"
  | "rejected"
  | "success"
  | "partial"
  | "failed"
  | "skipped"
  | "open"
  | "near_full"
  | "full"
  | "closed"
  | "available"
  | "deployed"
  | "off_duty"
  | "requested"
  | "approved"
  | "dispatched"
  | "delivered"
  | "cancelled";

/**
 * Single source of truth for semantic risk and status colors across DisasterOps.
 * Maps markers, badges, bars, legends, and charts must import from here.
 */
export const RISK_COLORS: Record<RiskLevel, string> = {
  low: "#16a34a", // green-600
  moderate: "#f59e0b", // amber-500
  high: "#f97316", // orange-500
  critical: "#dc2626", // red-600
};

export const INFO_COLOR = "#2563eb"; // blue-600

export const CHART_SERIES_COLORS = {
  rainfall: "#2563eb", // blue-600
  temperature: "#18181b", // zinc-900
  flood: "#2563eb", // blue-600
  heavy_rain: "#0284c7", // sky-600
  landslide: "#71717a", // zinc-500
  fire: "#f97316", // orange-500
  earthquake: "#a1a1aa", // zinc-400
  cyclone: "#dc2626", // red-600
  other: "#18181b", // zinc-900
} as const;

export const RISK_LEVEL_STYLES: Record<
  RiskLevel,
  {
    label: string;
    hex: string;
    badgeClass: string;
    dotClass: string;
    barClass: string;
  }
> = {
  low: {
    label: "Low",
    hex: RISK_COLORS.low,
    badgeClass: "border-green-200 bg-green-50 text-green-700",
    dotClass: "bg-green-600",
    barClass: "bg-green-600",
  },
  moderate: {
    label: "Moderate",
    hex: RISK_COLORS.moderate,
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
    barClass: "bg-amber-500",
  },
  high: {
    label: "High",
    hex: RISK_COLORS.high,
    badgeClass: "border-orange-200 bg-orange-50 text-orange-700",
    dotClass: "bg-orange-500",
    barClass: "bg-orange-500",
  },
  critical: {
    label: "Critical",
    hex: RISK_COLORS.critical,
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-600",
    barClass: "bg-red-600",
  },
};

export const STATUS_STYLES: Record<
  UnifiedStatus,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  reported: {
    label: "Reported",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-400",
  },
  verified: {
    label: "Verified",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
  },
  in_progress: {
    label: "In Progress",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
    dotClass: "bg-blue-600",
  },
  resolved: {
    label: "Resolved",
    badgeClass: "border-green-200 bg-green-50 text-green-700",
    dotClass: "bg-green-600",
  },
  rejected: {
    label: "Rejected",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-600",
  },
  success: {
    label: "Success",
    badgeClass: "border-green-200 bg-green-50 text-green-700",
    dotClass: "bg-green-600",
  },
  partial: {
    label: "Partial",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
  },
  failed: {
    label: "Failed",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-600",
  },
  skipped: {
    label: "Skipped",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-400",
  },
  open: {
    label: "Open",
    badgeClass: "border-green-200 bg-green-50 text-green-700",
    dotClass: "bg-green-600",
  },
  near_full: {
    label: "Near Full",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
  },
  full: {
    label: "Full",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-600",
  },
  closed: {
    label: "Closed",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-400",
  },
  available: {
    label: "Available",
    badgeClass: "border-green-200 bg-green-50 text-green-700",
    dotClass: "bg-green-600",
  },
  deployed: {
    label: "Deployed",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
    dotClass: "bg-blue-600",
  },
  off_duty: {
    label: "Off Duty",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-400",
  },
  requested: {
    label: "Requested",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-400",
  },
  approved: {
    label: "Approved",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
  },
  dispatched: {
    label: "Dispatched",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
    dotClass: "bg-blue-600",
  },
  delivered: {
    label: "Delivered",
    badgeClass: "border-green-200 bg-green-50 text-green-700",
    dotClass: "bg-green-600",
  },
  cancelled: {
    label: "Cancelled",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-600",
  },
};
