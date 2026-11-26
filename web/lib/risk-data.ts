import { DisasterType } from "@/lib/incidents";
import { RISK_COLORS, RISK_LEVEL_STYLES, type RiskLevel } from "@/lib/risk";
import { formatDateTimeIST, formatRelativeFreshness } from "@/lib/format";

export type { RiskLevel };
export { RISK_COLORS };

export type HazardSelection = "overall" | DisasterType;

export const HAZARD_CATEGORIES: DisasterType[] = [
  "flood",
  "heavy_rain",
  "landslide",
  "fire",
  "earthquake",
  "cyclone",
];

export const HAZARD_OPTIONS: { value: HazardSelection; label: string }[] = [
  { value: "overall", label: "Overall" },
  { value: "flood", label: "Flood" },
  { value: "heavy_rain", label: "Heavy Rainfall" },
  { value: "landslide", label: "Landslide" },
  { value: "fire", label: "Fire" },
  { value: "earthquake", label: "Earthquake (info)" },
  { value: "cyclone", label: "Cyclone (indirect)" },
];

export const RISK_LEVEL_ORDER: Record<RiskLevel, number> = {
  low: 0,
  moderate: 1,
  high: 2,
  critical: 3,
};

export const RISK_LABELS: Record<RiskLevel, string> = {
  low: RISK_LEVEL_STYLES.low.label,
  moderate: RISK_LEVEL_STYLES.moderate.label,
  high: RISK_LEVEL_STYLES.high.label,
  critical: RISK_LEVEL_STYLES.critical.label,
};

export function formatIST(iso: string | null | undefined): string {
  return formatDateTimeIST(iso);
}

export function formatRelativeTime(
  iso: string | null | undefined,
  referenceMs?: number
): string {
  return formatRelativeFreshness(iso, referenceMs);
}

export interface LatestPredictionItem {
  id: string;
  taluka_id: string;
  taluka_name: string;
  district_id: string;
  district_name: string;
  lat: number;
  lon: number;
  is_ghat: boolean;
  river_basin: string;
  seismic_zone: string;
  disaster_type: DisasterType;
  risk_score: number;
  risk_level: RiskLevel;
  reason: string | null;
  is_informational: boolean;
  valid_from: string;
  valid_until: string;
  created_at: string;
}
