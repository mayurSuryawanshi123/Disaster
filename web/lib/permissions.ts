export const ALL_ROLES = [
  "admin",
  "authority",
  "officer",
  "shelter_manager",
  "rescue_manager",
  "volunteer",
  "citizen",
] as const;

export type UserRole = (typeof ALL_ROLES)[number];

export const STAFF_ROLES: readonly UserRole[] = [
  "admin",
  "authority",
  "officer",
  "shelter_manager",
  "rescue_manager",
  "volunteer",
] as const;

export const LEGACY_ROLES = [
  "citizen",
  "volunteer",
  "authority",
  "admin",
] as const;

export const ALL_PERMISSIONS = [
  "users.view",
  "users.manage_roles",
  "users.suspend",
  "alerts.create",
  "alerts.send",
  "incidents.view_all",
  "incidents.verify",
  "tasks.create",
  "tasks.assign",
  "tasks.view_all",
  "tasks.update_own",
  "shelters.manage",
  "shelters.update_occupancy",
  "resources.manage",
  "resources.request",
  "resources.approve",
  "teams.manage",
  "teams.assign",
  "audit.view",
  "predictions.run",
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

/**
 * Single source of truth mirrored verbatim in:
 * - supabase/migrations/010_roles_permissions.sql
 * - api/permissions.py
 */
export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  admin: [
    "users.view",
    "users.manage_roles",
    "users.suspend",
    "alerts.create",
    "alerts.send",
    "incidents.view_all",
    "incidents.verify",
    "tasks.create",
    "tasks.assign",
    "tasks.view_all",
    "tasks.update_own",
    "shelters.manage",
    "shelters.update_occupancy",
    "resources.manage",
    "resources.request",
    "resources.approve",
    "teams.manage",
    "teams.assign",
    "audit.view",
    "predictions.run",
  ],
  authority: [
    "users.view",
    "users.manage_roles",
    "users.suspend",
    "alerts.create",
    "alerts.send",
    "incidents.view_all",
    "incidents.verify",
    "tasks.create",
    "tasks.assign",
    "tasks.view_all",
    "tasks.update_own",
    "shelters.manage",
    "shelters.update_occupancy",
    "resources.manage",
    "resources.request",
    "resources.approve",
    "teams.manage",
    "teams.assign",
    "audit.view",
    "predictions.run",
  ],
  officer: [
    "incidents.view_all",
    "incidents.verify",
    "tasks.create",
    "tasks.assign",
    "tasks.view_all",
    "resources.request",
    "teams.assign",
  ],
  shelter_manager: [
    "shelters.manage",
    "shelters.update_occupancy",
    "resources.request",
    "tasks.update_own",
    "tasks.create",
  ],
  rescue_manager: [
    "teams.manage",
    "teams.assign",
    "resources.request",
    "tasks.update_own",
    "tasks.create",
  ],
  volunteer: ["tasks.update_own"],
  citizen: [],
};

export const ROLE_RANK: Record<UserRole, number> = {
  citizen: 0,
  volunteer: 1,
  shelter_manager: 2,
  rescue_manager: 2,
  officer: 3,
  authority: 4,
  admin: 5,
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  authority: "Authority",
  officer: "Field Officer",
  shelter_manager: "Shelter Manager",
  rescue_manager: "Rescue Manager",
  volunteer: "Volunteer",
  citizen: "Citizen",
};

export function roleHasPermission(role: UserRole, permission: Permission): boolean {
  const perms = ROLE_PERMISSIONS[role];
  return Array.isArray(perms) && perms.includes(permission);
}

/**
 * Mirrors SQL `can_manage_role(target_role)`:
 * - Nobody can grant a role equal to or above their own (except admin creating admin with confirmation).
 * - Authority can grant officer, shelter_manager, rescue_manager, volunteer, citizen.
 */
export function canManageRole(actorRole: UserRole, targetRole: UserRole): boolean {
  if (!roleHasPermission(actorRole, "users.manage_roles")) return false;
  if (actorRole === "admin") return true;
  if (actorRole === "authority") {
    return (
      targetRole === "officer" ||
      targetRole === "shelter_manager" ||
      targetRole === "rescue_manager" ||
      targetRole === "volunteer" ||
      targetRole === "citizen"
    );
  }
  return false;
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  const clean = (phone || "").trim();
  if (!clean) return "—";
  const digits = clean.replace(/\D/g, "");
  const last4 = digits.slice(-4);
  if (!last4) return "—";
  return `******${last4}`;
}
