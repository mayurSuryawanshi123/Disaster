"use client";

import * as React from "react";
import Link from "next/link";
import { Eye, Plus, Search, ShieldAlert, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { RoleBadge } from "@/components/shared/badges";
import {
  AddStaffModal,
  type CreatedStaffResult,
  type StaffScopeOptions,
} from "@/components/add-staff-modal";
import {
  DataTable,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
} from "@/components/shared/data-table";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import {
  ALL_ROLES,
  ROLE_LABELS,
  type UserRole,
} from "@/lib/permissions";

interface UserListItem {
  id: string;
  full_name: string;
  masked_phone: string;
  role: UserRole;
  home_taluka_name: string;
  is_active: boolean;
  suspended_reason: string | null;
  scope_summary: string;
  last_sign_in_at: string | null;
  created_at: string | null;
}

interface DistrictOption {
  id: string;
  name: string;
}

export function UsersTableView({
  districts,
  actorRole,
  canCreateStaff = false,
  scopeOptions,
}: {
  districts: DistrictOption[];
  actorRole: UserRole;
  canCreateStaff?: boolean;
  scopeOptions?: StaffScopeOptions;
}) {
  const [users, setUsers] = React.useState<UserListItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const pageSize = 15;
  const [roleFilter, setRoleFilter] = React.useState("all");
  const [districtFilter, setDistrictFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [revealedPhones, setRevealedPhones] = React.useState<Record<string, string>>({});
  const [revealingId, setRevealingId] = React.useState<string | null>(null);

  const [addOpen, setAddOpen] = React.useState(false);
  const [createdBanner, setCreatedBanner] = React.useState<CreatedStaffResult | null>(null);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(query.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const loadUsers = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
      });
      if (roleFilter !== "all") params.set("role", roleFilter);
      if (districtFilter !== "all") params.set("district_id", districtFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (debouncedQ) params.set("q", debouncedQ);

      const res = await fetch(`/api/users?${params.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to load users.");
        setUsers([]);
        return;
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setError("Network error while loading users.");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, roleFilter, districtFilter, statusFilter, debouncedQ]);

  React.useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function handleRevealPhone(userId: string) {
    setRevealingId(userId);
    try {
      const res = await fetch(`/api/users/${userId}/reveal-phone`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.phone) {
        setRevealedPhones((prev) => ({ ...prev, [userId]: data.phone }));
      }
    } finally {
      setRevealingId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const isReadOnly = actorRole === "officer";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff & User Directory"
        description={
          isReadOnly
            ? "Read-only view of users and staff within your district scope."
            : "Add officers/staff directly, search registered users to assign roles & district/shelter/team scopes, or manage account status."
        }
        actions={
          <div className="flex items-center gap-2">
            {canCreateStaff && (
              <Button
                type="button"
                size="sm"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Officer / Staff
              </Button>
            )}
            <RoleBadge role={actorRole} />
          </div>
        }
      />

      {createdBanner && (
        <div
          role="status"
          className="rounded-[8px] border border-green-200 bg-green-50 px-4 py-3 text-xs text-green-900 space-y-1"
        >
          <p className="font-semibold">
            Created {ROLE_LABELS[createdBanner.role as UserRole] || createdBanner.role} account:{" "}
            <span className="font-mono">{createdBanner.email}</span>
          </p>
          <p>
            They can sign in immediately at <span className="font-mono">/login</span> with email,
            password, and SMS OTP.
            {createdBanner.temporary_password && (
              <>
                {" "}
                Generated temporary password (save now — shown once):{" "}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold border border-green-300">
                  {createdBanner.temporary_password}
                </code>
              </>
            )}
          </p>
        </div>
      )}

      {/* Filter Bar */}
      <div className="rounded-[8px] border border-zinc-200 bg-white p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label
            htmlFor="users-search"
            className="block text-xs font-medium text-zinc-600 mb-1"
          >
            Search name or phone
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400"
              aria-hidden="true"
            />
            <Input
              id="users-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name or 10-digit phone..."
              className="pl-8"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="users-role-filter"
            className="block text-xs font-medium text-zinc-600 mb-1"
          >
            Role
          </label>
          <select
            id="users-role-filter"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
          >
            <option value="all">All roles</option>
            {ALL_ROLES.filter((r) => actorRole === "admin" || r !== "admin").map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="users-district-filter"
            className="block text-xs font-medium text-zinc-600 mb-1"
          >
            District / Scope
          </label>
          <select
            id="users-district-filter"
            value={districtFilter}
            onChange={(e) => {
              setDistrictFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
          >
            <option value="all">All districts</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="users-status-filter"
            className="block text-xs font-medium text-zinc-600 mb-1"
          >
            Account status
          </label>
          <select
            id="users-status-filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => void loadUsers()} />
      ) : loading ? (
        <div className="rounded-[8px] border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
          Loading directory...
        </div>
      ) : users.length === 0 ? (
        <EmptyState message="No users matched the selected filters inside your scope." />
      ) : (
        <DataTable
          footer={
            <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-200 text-xs text-zinc-600">
              <span className="tabular-nums">
                Showing {users.length} of {total} users (page {page} of {totalPages})
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          }
        >
          <DataTableHead>
            <tr>
              <DataTableHeaderCell stickyLeft>Name</DataTableHeaderCell>
              <DataTableHeaderCell>Phone</DataTableHeaderCell>
              <DataTableHeaderCell>Role</DataTableHeaderCell>
              <DataTableHeaderCell>Scope</DataTableHeaderCell>
              <DataTableHeaderCell>Status</DataTableHeaderCell>
              <DataTableHeaderCell>Last login</DataTableHeaderCell>
              <DataTableHeaderCell>Created</DataTableHeaderCell>
              <DataTableHeaderCell>Actions</DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {users.map((u) => {
              const revealed = revealedPhones[u.id];
              return (
                <DataTableRow key={u.id}>
                  <DataTableCell stickyLeft>
                    <Link
                      href={`/dashboard/users/${u.id}`}
                      className="font-medium text-zinc-900 hover:underline underline-offset-4"
                    >
                      {u.full_name}
                    </Link>
                    {u.home_taluka_name && (
                      <div className="text-[11px] text-zinc-500">{u.home_taluka_name}</div>
                    )}
                  </DataTableCell>
                  <DataTableCell>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-mono text-xs text-zinc-700">
                        {revealed || u.masked_phone}
                      </span>
                      {actorRole === "admin" && !revealed && u.masked_phone !== "—" && (
                        <button
                          type="button"
                          onClick={() => void handleRevealPhone(u.id)}
                          disabled={revealingId === u.id}
                          title="Reveal full phone number (audited)"
                          className="inline-flex items-center gap-1 rounded border border-zinc-200 px-1.5 py-0.5 text-[11px] text-zinc-700 hover:bg-zinc-100"
                        >
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          Reveal
                        </button>
                      )}
                    </div>
                  </DataTableCell>
                  <DataTableCell>
                    <RoleBadge role={u.role} />
                  </DataTableCell>
                  <DataTableCell truncateText={u.scope_summary} className="text-xs text-zinc-600">
                    {u.scope_summary}
                  </DataTableCell>
                  <DataTableCell>
                    {u.is_active ? (
                      <span className="inline-flex items-center gap-1 rounded-[4px] border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                        <UserCheck className="h-3 w-3" aria-hidden="true" />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-[4px] border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        Suspended
                      </span>
                    )}
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                    {u.last_sign_in_at ? formatDateTimeIST(u.last_sign_in_at) : "—"}
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                    {u.created_at ? formatDateTimeIST(u.created_at) : "—"}
                  </DataTableCell>
                  <DataTableCell>
                    <Link
                      href={`/dashboard/users/${u.id}`}
                      className="inline-flex items-center rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-800 hover:bg-zinc-50 whitespace-nowrap"
                    >
                      {actorRole === "admin" || actorRole === "authority"
                        ? "Manage / Password"
                        : "View"}
                    </Link>
                  </DataTableCell>
                </DataTableRow>
              );
            })}
          </tbody>
        </DataTable>
      )}

      <AddStaffModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        actorRole={actorRole}
        scopeOptions={scopeOptions}
        defaultRole="officer"
        onCreated={async (created) => {
          setCreatedBanner(created);
          await loadUsers();
        }}
      />
    </div>
  );
}
