export type UserRole = 'citizen' | 'volunteer' | 'authority' | 'admin';

export interface RoutePermission {
  prefix: string;
  allowedRoles: UserRole[];
}

/**
 * Central RBAC route permission configuration.
 * Checked in middleware to enforce strict role-based access.
 */
export const ROUTE_PERMISSIONS: RoutePermission[] = [
  {
    prefix: '/admin',
    allowedRoles: ['admin'],
  },
  {
    prefix: '/dashboard/admin',
    allowedRoles: ['admin'],
  },
  {
    prefix: '/dashboard/alerts',
    allowedRoles: ['authority', 'admin'],
  },
  {
    prefix: '/dashboard/authority',
    allowedRoles: ['authority', 'admin'],
  },
  {
    prefix: '/dashboard/rescue',
    allowedRoles: ['volunteer', 'authority', 'admin'],
  },
  {
    prefix: '/dashboard/resources',
    allowedRoles: ['volunteer', 'authority', 'admin'],
  },
  {
    prefix: '/dashboard/teams',
    allowedRoles: ['volunteer', 'authority', 'admin'],
  },
  {
    prefix: '/dashboard/allocations',
    allowedRoles: ['volunteer', 'authority', 'admin'],
  },
  {
    prefix: '/dashboard',
    allowedRoles: ['citizen', 'volunteer', 'authority', 'admin'],
  },
];

/**
 * Evaluate if a given role is authorized to access the requested pathname.
 * Returns true if permitted, false otherwise.
 */
export function isPathAuthorized(pathname: string, userRole: UserRole): boolean {
  for (const rule of ROUTE_PERMISSIONS) {
    if (pathname === rule.prefix || pathname.startsWith(rule.prefix + '/')) {
      return rule.allowedRoles.includes(userRole);
    }
  }
  // Public or unconfigured paths are allowed by default
  return true;
}
