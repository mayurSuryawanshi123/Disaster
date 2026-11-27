"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Map as MapIcon,
  Activity,
  CloudRain,
  History,
  AlertTriangle,
  LifeBuoy,
  Shield,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Plus,
  ChevronDown,
  LogOut,
  User as UserIcon,
  Home,
  Package,
  Users,
  ClipboardList,
  Bell,
  Megaphone,
  SlidersHorizontal,
  CheckSquare,
  ListTodo,
  Building2,
  UserCog,
  HelpCircle,
  type LucideProps,
} from "lucide-react";
import { ALL_ROLES, STAFF_ROLES, UserRole } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { RoleBadge } from "@/components/shared/badges";
import { NotificationsBell } from "@/components/notifications-bell";
import { CriticalAlertBanner } from "@/components/critical-alert-banner";
import { useNotificationsLive } from "@/hooks/use-notifications-live";

interface NavItem {
  name: string;
  href: string;
  allowedRoles: UserRole[];
  icon: React.ComponentType<LucideProps>;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: "Overview",
    items: [
      {
        name: "Dashboard",
        href: "/dashboard",
        allowedRoles: [...ALL_ROLES],
        icon: LayoutDashboard,
      },
      {
        name: "My Tasks",
        href: "/dashboard/my-tasks",
        allowedRoles: [...STAFF_ROLES],
        icon: CheckSquare,
      },
      {
        name: "Authority Command",
        href: "/dashboard/authority",
        allowedRoles: ["authority", "admin"],
        icon: Shield,
      },
    ],
  },
  {
    heading: "Monitor",
    items: [
      {
        name: "Map",
        href: "/dashboard/map",
        allowedRoles: [...ALL_ROLES],
        icon: MapIcon,
      },
      {
        name: "Predictions",
        href: "/dashboard/predictions",
        allowedRoles: [...ALL_ROLES],
        icon: Activity,
      },
      {
        name: "Weather",
        href: "/dashboard/weather",
        allowedRoles: [...ALL_ROLES],
        icon: CloudRain,
      },
      {
        name: "History",
        href: "/dashboard/history",
        allowedRoles: [...ALL_ROLES],
        icon: History,
      },
      {
        name: "Notifications",
        href: "/dashboard/notifications",
        allowedRoles: [...ALL_ROLES],
        icon: Bell,
      },
    ],
  },
  {
    heading: "Respond",
    items: [
      {
        name: "Incidents",
        href: "/dashboard/incidents",
        allowedRoles: [...ALL_ROLES],
        icon: AlertTriangle,
      },
      {
        name: "Tasks Board",
        href: "/dashboard/tasks",
        allowedRoles: ["officer", "authority", "admin"],
        icon: ListTodo,
      },
      {
        name: "Shelter Ops",
        href: "/dashboard/shelter-ops",
        allowedRoles: ["shelter_manager", "authority", "admin"],
        icon: Building2,
      },
      {
        name: "Rescue Ops",
        href: "/dashboard/rescue-ops",
        allowedRoles: ["rescue_manager", "authority", "admin"],
        icon: LifeBuoy,
      },
      {
        name: "Shelters",
        href: "/dashboard/shelters",
        allowedRoles: [...ALL_ROLES],
        icon: Home,
      },
      {
        name: "Resources",
        href: "/dashboard/resources",
        allowedRoles: [
          "volunteer",
          "shelter_manager",
          "rescue_manager",
          "officer",
          "authority",
          "admin",
        ],
        icon: Package,
      },
      {
        name: "Teams",
        href: "/dashboard/teams",
        allowedRoles: ["volunteer", "rescue_manager", "officer", "authority", "admin"],
        icon: Users,
      },
      {
        name: "Allocations",
        href: "/dashboard/allocations",
        allowedRoles: [
          "volunteer",
          "shelter_manager",
          "rescue_manager",
          "officer",
          "authority",
          "admin",
        ],
        icon: ClipboardList,
      },
      {
        name: "Rescue Queue",
        href: "/dashboard/rescue",
        allowedRoles: ["volunteer", "rescue_manager", "officer", "authority", "admin"],
        icon: LifeBuoy,
      },
    ],
  },
  {
    heading: "Manage",
    items: [
      {
        name: "Alerts",
        href: "/dashboard/alerts",
        allowedRoles: ["authority", "admin"],
        icon: Megaphone,
      },
      {
        name: "Users & Roles",
        href: "/dashboard/users",
        allowedRoles: ["admin", "authority", "officer"],
        icon: UserCog,
      },
      {
        name: "Admin Control",
        href: "/admin",
        allowedRoles: ["admin"],
        icon: Settings,
      },
      {
        name: "Roles & Permissions",
        href: "/dashboard/help/roles",
        allowedRoles: [...STAFF_ROLES],
        icon: HelpCircle,
      },
      {
        name: "Settings",
        href: "/dashboard/settings",
        allowedRoles: [...ALL_ROLES],
        icon: SlidersHorizontal,
      },
    ],
  },
];

function getPageBreadcrumb(pathname: string): string {
  if (pathname === "/dashboard") return "Overview";
  if (pathname === "/dashboard/my-tasks") return "My Tasks";
  if (pathname === "/dashboard/tasks") return "Tasks Board";
  if (pathname === "/dashboard/tasks/new") return "New Task";
  if (pathname.startsWith("/dashboard/tasks/")) return "Task Detail";
  if (pathname === "/dashboard/shelter-ops") return "Shelter Ops";
  if (pathname === "/dashboard/rescue-ops") return "Rescue Ops";
  if (pathname === "/dashboard/users") return "Users & Roles";
  if (pathname.startsWith("/dashboard/users/")) return "User Profile";
  if (pathname === "/dashboard/help/roles") return "Roles & Permissions";
  if (pathname === "/dashboard/map") return "Risk Map";
  if (pathname === "/dashboard/predictions") return "Predictions";
  if (pathname === "/dashboard/history") return "History";
  if (pathname === "/dashboard/notifications") return "Notifications";
  if (pathname === "/dashboard/settings") return "Settings";
  if (pathname === "/dashboard/alerts") return "Alerts Broadcast";
  if (pathname === "/dashboard/weather") return "Weather";
  if (pathname.startsWith("/dashboard/weather/")) return "Weather Detail";
  if (pathname === "/dashboard/incidents") return "Incidents";
  if (pathname === "/dashboard/incidents/new") return "Report Incident";
  if (pathname.startsWith("/dashboard/incidents/")) return "Incident Detail";
  if (pathname === "/dashboard/shelters") return "Shelters";
  if (pathname === "/dashboard/resources") return "Resources";
  if (pathname === "/dashboard/teams") return "Rescue Teams";
  if (pathname === "/dashboard/allocations") return "Allocations";
  if (pathname === "/dashboard/rescue") return "Rescue Operations";
  if (pathname === "/dashboard/authority") return "Authority Command";
  if (pathname.startsWith("/admin") || pathname.startsWith("/dashboard/admin")) {
    return "Admin Control";
  }
  return "Dashboard";
}

function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/dashboard/incidents") {
    return (
      pathname === "/dashboard/incidents" ||
      (pathname.startsWith("/dashboard/incidents/") &&
        pathname !== "/dashboard/incidents/new")
    );
  }
  if (href === "/dashboard/weather") {
    return pathname === "/dashboard/weather" || pathname.startsWith("/dashboard/weather/");
  }
  return pathname === href;
}

interface DashboardNavProps {
  userId?: string;
  userRole: UserRole;
  userEmail: string;
  userName: string;
  children?: React.ReactNode;
}

export function DashboardNav({
  userId = "",
  userRole,
  userEmail,
  userName,
  children,
}: DashboardNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const {
    preferredLanguage,
    talukaLookup,
    notifications,
    unreadCount,
    activeCriticalAlerts,
    markAsRead,
    markAllRead,
  } = useNotificationsLive(userId);

  const hamburgerRef = React.useRef<HTMLButtonElement | null>(null);
  const drawerRef = React.useRef<HTMLDivElement | null>(null);
  const userMenuRef = React.useRef<HTMLDivElement | null>(null);

  // Auto-collapse sidebar on tablet viewports (768px..1023px) after mount
  React.useEffect(() => {
    const syncTablet = () => {
      if (window.innerWidth >= 768 && window.innerWidth < 1024) {
        setCollapsed(true);
      } else if (window.innerWidth >= 1024) {
        setCollapsed(false);
      }
    };
    syncTablet();
    window.addEventListener("resize", syncTablet);
    return () => window.removeEventListener("resize", syncTablet);
  }, []);

  // Focus trapping & Escape handling for mobile drawer
  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const drawer = drawerRef.current;

    const getFocusable = () => {
      if (!drawer) return [] as HTMLElement[];
      return Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
    };

    const first = getFocusable()[0];
    first?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMobileMenuOpen(false);
        return;
      }
      if (e.key === "Tab") {
        const items = getFocusable();
        if (items.length === 0) return;
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (prevFocus && typeof prevFocus.focus === "function") {
        prevFocus.focus();
      } else {
        hamburgerRef.current?.focus();
      }
    };
  }, [mobileMenuOpen]);

  // Close user menu on Escape or outside click
  React.useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [userMenuOpen]);

  const handleLogout = async () => {
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.allowedRoles.includes(userRole)),
  })).filter((g) => g.items.length > 0);

  const renderNavGroups = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div className="space-y-5">
      {visibleGroups.map((group) => (
        <div key={group.heading} className="space-y-1">
          {!isCollapsed && (
            <p className="px-2.5 pb-1 text-xs font-medium text-zinc-400">
              {group.heading}
            </p>
          )}
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  title={isCollapsed ? item.name : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex items-center gap-2.5 rounded-[6px] px-2.5 min-h-[40px] md:min-h-[36px] text-sm font-medium transition-[color,background-color] duration-120 ease-out",
                    isCollapsed && "justify-center px-0",
                    active
                      ? "bg-zinc-100 text-zinc-900"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  )}
                >
                  {active && !isCollapsed && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-zinc-900"
                      aria-hidden="true"
                    />
                  )}
                  <Icon
                    className={cn(
                      "h-4 w-4 flex-shrink-0",
                      active ? "text-zinc-900" : "text-zinc-500"
                    )}
                    strokeWidth={1.75}
                  />
                  {!isCollapsed && <span className="truncate">{item.name}</span>}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  const isMapPage = pathname === "/dashboard/map";
  const pageTitle = getPageBreadcrumb(pathname);

  return (
    <div className="min-h-screen flex bg-zinc-50 overflow-x-hidden">
      {/* Desktop & Tablet Left Sidebar (232px expanded, 60px collapsed) */}
      <aside
        aria-label="Primary sidebar"
        className={cn(
          "hidden md:flex flex-col flex-shrink-0 border-r border-zinc-200 bg-white h-screen sticky top-0 transition-[width] duration-120 ease-out",
          collapsed ? "w-[60px]" : "w-[232px]"
        )}
      >
        <div
          className={cn(
            "h-[52px] border-b border-zinc-200 flex items-center",
            collapsed ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          {!collapsed && (
            <Link
              href="/dashboard"
              className="text-sm font-semibold tracking-tight text-zinc-900 rounded-[6px]"
            >
              DisasterOps
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-[color,background-color] duration-120 ease-out"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
        </div>

        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto p-3">
          {renderNavGroups(collapsed)}
        </nav>

        {!collapsed && (
          <div className="p-3 border-t border-zinc-200 text-xs text-zinc-500">
            Pune Division · 58 talukas
          </div>
        )}
      </aside>

      {/* Mobile Drawer with Overlay */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[1200] flex">
          <div
            className="fixed inset-0 bg-zinc-900/20"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 w-[264px] max-w-[85vw] bg-white border-r border-zinc-200 h-full flex flex-col justify-between"
          >
            <div className="flex flex-col flex-1 min-h-0">
              <div className="h-[52px] px-4 border-b border-zinc-200 flex items-center justify-between">
                <span className="text-sm font-semibold tracking-tight text-zinc-900">
                  DisasterOps
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-[6px] text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              <nav aria-label="Mobile navigation" className="flex-1 overflow-y-auto p-3">
                {renderNavGroups(false, () => setMobileMenuOpen(false))}
              </nav>
            </div>

            <div className="p-4 border-t border-zinc-200 space-y-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-zinc-900 truncate">
                    {userName || "User"}
                  </p>
                  <RoleBadge role={userRole} />
                </div>
                <p className="text-xs text-zinc-500 truncate">{userEmail}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-[6px] border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.75} />
                <span>Log out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right Content Column: Top Bar + Page Body */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="h-[52px] border-b border-zinc-200 bg-white px-4 md:px-6 flex items-center justify-between gap-3 sticky top-0 z-[1100]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              ref={hamburgerRef}
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              className="md:hidden inline-flex h-10 w-10 -ml-2 items-center justify-center rounded-[6px] text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <Menu className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <span className="hidden sm:inline text-zinc-400">DisasterOps</span>
              <span className="hidden sm:inline text-zinc-400">/</span>
              <span className="font-medium text-zinc-900 truncate">{pageTitle}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
            <NotificationsBell
              notifications={notifications}
              unreadCount={unreadCount}
              preferredLanguage={preferredLanguage}
              talukaLookup={talukaLookup}
              onMarkRead={markAsRead}
              onMarkAllRead={markAllRead}
            />

            <Link
              href="/dashboard/incidents/new"
              className="inline-flex items-center justify-center gap-1.5 h-10 sm:h-8 rounded-[6px] bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800 transition-[color,background-color] duration-120 ease-out whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Report incident</span>
            </Link>

            {/* User Name + Role Badge + Menu */}
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                aria-label="User menu"
                className="inline-flex items-center gap-2 h-10 sm:h-8 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 hover:bg-zinc-50 transition-[color,background-color] duration-120 ease-out"
              >
                <UserIcon className="h-3.5 w-3.5 text-zinc-500 hidden sm:inline" strokeWidth={1.75} />
                <span className="hidden md:inline font-medium max-w-[120px] truncate">
                  {userName || "User"}
                </span>
                <RoleBadge role={userRole} />
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
              </button>

              {userMenuOpen && (
                <div
                  role="menu"
                  aria-label="User profile and session"
                  className="absolute right-0 mt-1.5 w-60 rounded-[8px] border border-zinc-200 bg-white p-2 z-[1150]"
                >
                  <div className="px-2.5 py-2 border-b border-zinc-200 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-zinc-900 truncate">
                        {userName || "User"}
                      </span>
                      <RoleBadge role={userRole} />
                    </div>
                    <p className="text-xs text-zinc-500 truncate">{userEmail}</p>
                  </div>
                  <div className="pt-1.5 space-y-0.5">
                    <Link
                      href="/dashboard/settings"
                      role="menuitem"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full flex items-center gap-2 rounded-[6px] px-2.5 min-h-[40px] sm:min-h-[34px] text-sm text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      <SlidersHorizontal className="h-4 w-4 text-zinc-500" strokeWidth={1.75} />
                      <span>Settings</span>
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 rounded-[6px] px-2.5 min-h-[40px] sm:min-h-[34px] text-sm text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      <LogOut className="h-4 w-4 text-zinc-500" strokeWidth={1.75} />
                      <span>Log out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <CriticalAlertBanner
          alerts={activeCriticalAlerts}
          preferredLanguage={preferredLanguage}
          talukaLookup={talukaLookup}
        />

        {children ? (
          isMapPage ? (
            <main className="flex-1 min-w-0 p-0 overflow-hidden">{children}</main>
          ) : (
            <main className="flex-1 min-w-0 p-4 md:p-6 overflow-y-auto">
              <div className="mx-auto w-full max-w-[1280px]">{children}</div>
            </main>
          )
        ) : null}
      </div>
    </div>
  );
}
