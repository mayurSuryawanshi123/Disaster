import {
  ALL_ROLES,
  STAFF_ROLES,
  type UserRole,
} from "@/lib/permissions";

export type { UserRole };
export { ALL_ROLES, STAFF_ROLES };

export interface RoutePermission {
  prefix: string;
  exactOnly?: boolean;
  allowedRoles: readonly UserRole[];
}

/**
 * Central RBAC route permission configuration.
 * Checked in middleware to enforce strict role-based access.
 */
export const ROUTE_PERMISSIONS: RoutePermission[] = [
  {
    prefix: "/admin",
    allowedRoles: ["admin"],
  },
  {
    prefix: "/dashboard/admin",
    allowedRoles: ["admin"],
  },
  {
    prefix: "/dashboard/users",
    allowedRoles: ["admin", "authority", "officer"],
  },
  {
    prefix: "/dashboard/alerts",
    allowedRoles: ["authority", "admin"],
  },
  {
    prefix: "/dashboard/authority",
    allowedRoles: ["authority", "admin"],
  },
  {
    prefix: "/dashboard/shelter-ops",
    allowedRoles: ["shelter_manager", "authority", "admin"],
  },
  {
    prefix: "/dashboard/rescue-ops",
    allowedRoles: ["rescue_manager", "authority", "admin"],
  },
  {
    prefix: "/dashboard/tasks/new",
    allowedRoles: [
      "admin",
      "authority",
      "officer",
      "shelter_manager",
      "rescue_manager",
    ],
  },
  {
    prefix: "/dashboard/tasks",
    exactOnly: true,
    allowedRoles: ["admin", "authority", "officer"],
  },
  {
    prefix: "/dashboard/tasks",
    allowedRoles: STAFF_ROLES,
  },
  {
    prefix: "/dashboard/my-tasks",
    allowedRoles: STAFF_ROLES,
  },
  {
    prefix: "/dashboard/help",
    allowedRoles: STAFF_ROLES,
  },
  {
    prefix: "/dashboard/rescue",
    allowedRoles: ["volunteer", "rescue_manager", "officer", "authority", "admin"],
  },
  {
    prefix: "/dashboard/resources",
    allowedRoles: [
      "volunteer",
      "shelter_manager",
      "rescue_manager",
      "officer",
      "authority",
      "admin",
    ],
  },
  {
    prefix: "/dashboard/teams",
    allowedRoles: ["volunteer", "rescue_manager", "officer", "authority", "admin"],
  },
  {
    prefix: "/dashboard/allocations",
    allowedRoles: [
      "volunteer",
      "shelter_manager",
      "rescue_manager",
      "officer",
      "authority",
      "admin",
    ],
  },
  {
    prefix: "/dashboard",
    allowedRoles: ALL_ROLES,
  },
];

/**
 * Evaluate if a given role is authorized to access the requested pathname.
 * Returns true if permitted, false otherwise.
 */
export function isPathAuthorized(pathname: string, userRole: UserRole): boolean {
  for (const rule of ROUTE_PERMISSIONS) {
    if (rule.exactOnly) {
      if (pathname === rule.prefix) {
        return rule.allowedRoles.includes(userRole);
      }
      continue;
    }
    if (pathname === rule.prefix || pathname.startsWith(rule.prefix + "/")) {
      return rule.allowedRoles.includes(userRole);
    }
  }
  return true;
}
