"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { RoleBadge } from "@/components/shared/badges";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import {
  ALL_ROLES,
  ROLE_LABELS,
  canManageRole,
  type UserRole,
} from "@/lib/permissions";

interface ScopeRowInput {
  district_id: string | null;
  taluka_id: string | null;
  shelter_id: string | null;
  team_id: string | null;
}

interface UserDetailPayload {
  user: {
    id: string;
    full_name: string;
    masked_phone: string;
    role: UserRole;
    taluka_id: string | null;
    home_taluka_name: string;
    preferred_language: string;
    is_active: boolean;
    suspended_reason: string | null;
    role_changed_at: string | null;
    created_at: string | null;
    last_sign_in_at: string | null;
    scope_summary: string;
  };
  scopes: Array<{
    id: string;
    district_id: string | null;
    taluka_id: string | null;
    shelter_id: string | null;
    team_id: string | null;
  }>;
  audit: Array<{
    id: string;
    action: string;
    entity: string;
    entity_id: string;
    details: Record<string, unknown>;
    created_at: string;
  }>;
  assigned_tasks_count: number;
  scope_options: {
    districts: Array<{ id: string; name: string }>;
    talukas: Array<{ id: string; name: string; district_id: string }>;
    shelters: Array<{ id: string; name: string; taluka_id: string }>;
    teams: Array<{ id: string; name: string; taluka_id: string }>;
  };
  permissions: {
    can_manage_roles: boolean;
    can_suspend: boolean;
    can_change_password?: boolean;
    can_reveal_phone: boolean;
    actor_role: UserRole;
  };
}

export function UserDetailView({ userId }: { userId: string }) {
  const [data, setData] = React.useState<UserDetailPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [revealedPhone, setRevealedPhone] = React.useState<string | null>(null);

  // Role form
  const [newRole, setNewRole] = React.useState<UserRole>("citizen");
  const [roleReason, setRoleReason] = React.useState("");
  const [confirmAdminText, setConfirmAdminText] = React.useState("");
  const [roleSaving, setRoleSaving] = React.useState(false);

  // Scopes form
  const [scopeDraft, setScopeDraft] = React.useState<ScopeRowInput[]>([]);
  const [scopeReason, setScopeReason] = React.useState("");
  const [scopeSaving, setScopeSaving] = React.useState(false);

  // Status form
  const [statusReason, setStatusReason] = React.useState("");
  const [statusSaving, setStatusSaving] = React.useState(false);

  // Password reset form (Admin & Authority)
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [passwordReason, setPasswordReason] = React.useState("");
  const [passwordSaving, setPasswordSaving] = React.useState(false);
  const [copiedPassword, setCopiedPassword] = React.useState(false);

  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const loadDetail = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to load user details.");
        return;
      }
      setData(json as UserDetailPayload);
      setNewRole(json.user.role);
      setScopeDraft(
        (json.scopes || []).map(
          (s: {
            district_id: string | null;
            taluka_id: string | null;
            shelter_id: string | null;
            team_id: string | null;
          }) => ({
            district_id: s.district_id || null,
            taluka_id: s.taluka_id || null,
            shelter_id: s.shelter_id || null,
            team_id: s.team_id || null,
          })
        )
      );
    } catch {
      setError("Network error loading user details.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleRevealPhone() {
    setActionError(null);
    const res = await fetch(`/api/users/${encodeURIComponent(userId)}/reveal-phone`, {
      method: "POST",
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.phone) {
      setRevealedPhone(json.phone);
      await loadDetail();
    } else {
      setActionError(json.error || "Could not reveal phone number.");
    }
  }

  async function handleRoleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setActionMessage(null);
    setActionError(null);
    setRoleSaving(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_role: newRole,
          reason: roleReason,
          confirm_text: newRole === "admin" ? confirmAdminText : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Role update failed.");
        return;
      }
      setRoleReason("");
      setConfirmAdminText("");
      setActionMessage(`Role changed to ${ROLE_LABELS[newRole]}.`);
      await loadDetail();
    } finally {
      setRoleSaving(false);
    }
  }

  async function handleScopeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setActionMessage(null);
    setActionError(null);
    setScopeSaving(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/scopes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scopes: scopeDraft,
          reason: scopeReason,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Scope update failed.");
        return;
      }
      setScopeReason("");
      setActionMessage("Staff scopes updated.");
      await loadDetail();
    } finally {
      setScopeSaving(false);
    }
  }

  async function handleToggleStatus(targetActive: boolean) {
    setActionMessage(null);
    setActionError(null);
    setStatusSaving(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          is_active: targetActive,
          reason: statusReason,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Status update failed.");
        return;
      }
      setStatusReason("");
      setActionMessage(
        targetActive ? "Account reactivated." : "Account suspended and active sessions revoked."
      );
      await loadDetail();
    } finally {
      setStatusSaving(false);
    }
  }

  function generateStrongPassword() {
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lower = "abcdefghijkmnopqrstuvwxyz";
    const digits = "23456789";
    const symbols = "@#$%&*!";
    const all = upper + lower + digits + symbols;
    const arr = new Uint32Array(12);
    crypto.getRandomValues(arr);
    const chars = [
      upper[arr[0] % upper.length],
      lower[arr[1] % lower.length],
      digits[arr[2] % digits.length],
      symbols[arr[3] % symbols.length],
    ];
    for (let i = 4; i < 12; i++) {
      chars.push(all[arr[i] % all.length]);
    }
    const pwd = chars.join("");
    setNewPassword(pwd);
    setConfirmPassword(pwd);
    setShowPassword(true);
  }

  async function handleCopyPassword() {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopiedPassword(true);
      window.setTimeout(() => setCopiedPassword(false), 2000);
    } catch {
      // Ignore clipboard failures on non-HTTPS origins
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setActionMessage(null);
    setActionError(null);
    const trimmed = newPassword.trim();
    if (trimmed.length < 8) {
      setActionError("New password must be at least 8 characters.");
      return;
    }
    if (trimmed !== confirmPassword.trim()) {
      setActionError("New password and confirmation do not match.");
      return;
    }
    setPasswordSaving(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_password: trimmed,
          reason: passwordReason.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Password update failed.");
        return;
      }
      setNewPassword("");
      setConfirmPassword("");
      setPasswordReason("");
      setShowPassword(false);
      setActionMessage("Password updated in Supabase Auth. Share the new password securely with the user.");
      await loadDetail();
    } finally {
      setPasswordSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-[8px] border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
        Loading user profile...
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={error || "User not found."} onRetry={() => void loadDetail()} />;
  }

  const { user, scope_options, permissions, audit, assigned_tasks_count } = data;
  const grantableRoles = ALL_ROLES.filter((r) => canManageRole(permissions.actor_role, r));

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          href="/dashboard/users"
          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to user directory
        </Link>

        <PageHeader
          title={user.full_name}
          description={`Home taluka: ${user.home_taluka_name || "Unset"} · Scope: ${user.scope_summary}`}
          actions={
            <div className="flex items-center gap-2">
              <RoleBadge role={user.role} />
              {user.is_active ? (
                <span className="inline-flex items-center gap-1 rounded-[4px] border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-[4px] border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  Suspended
                </span>
              )}
            </div>
          }
        />
      </div>

      {actionMessage && (
        <div
          role="status"
          className="rounded-[6px] border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs font-medium text-green-800"
        >
          {actionMessage}
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="rounded-[6px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
        >
          {actionError}
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-4 space-y-1">
            <p className="text-xs text-zinc-500">Phone number</p>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-medium text-zinc-900">
                {revealedPhone || user.masked_phone}
              </span>
              {permissions.can_reveal_phone && !revealedPhone && user.masked_phone !== "—" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleRevealPhone()}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Reveal
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 space-y-1">
            <p className="text-xs text-zinc-500">Assigned active tasks</p>
            <p className="text-xl font-semibold tabular-nums text-zinc-900">
              {assigned_tasks_count}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 space-y-1">
            <p className="text-xs text-zinc-500">Last sign-in</p>
            <p className="text-xs font-medium text-zinc-800 tabular-nums">
              {user.last_sign_in_at ? formatDateTimeIST(user.last_sign_in_at) : "Never"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 space-y-1">
            <p className="text-xs text-zinc-500">Registered at</p>
            <p className="text-xs font-medium text-zinc-800 tabular-nums">
              {user.created_at ? formatDateTimeIST(user.created_at) : "—"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Management forms (hidden or disabled for read-only/unprivileged) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {permissions.can_manage_roles && (
          <Card>
            <CardHeader>
              <CardTitle>Change Role</CardTitle>
              <CardDescription>
                Requires an audit reason. Authority cannot grant authority/admin.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRoleSubmit} className="space-y-3">
                <div>
                  <Label htmlFor="role-select">Target role</Label>
                  <select
                    id="role-select"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900"
                  >
                    {grantableRoles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>

                {newRole === "admin" && permissions.actor_role === "admin" && (
                  <div>
                    <Label htmlFor="confirm-admin">
                      Type <code className="font-mono">MAKE ADMIN</code> to confirm
                    </Label>
                    <Input
                      id="confirm-admin"
                      value={confirmAdminText}
                      onChange={(e) => setConfirmAdminText(e.target.value)}
                      placeholder="MAKE ADMIN"
                      required
                    />
                  </div>
                )}

                <div>
                  <Label htmlFor="role-reason">Reason *</Label>
                  <Input
                    id="role-reason"
                    value={roleReason}
                    onChange={(e) => setRoleReason(e.target.value)}
                    placeholder="e.g. Appointed district flood response officer"
                    required
                    minLength={3}
                    maxLength={300}
                  />
                </div>

                <Button type="submit" disabled={roleSaving}>
                  {roleSaving ? "Saving role..." : "Update role"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {permissions.can_suspend && (
          <Card>
            <CardHeader>
              <CardTitle>
                {user.is_active ? "Suspend Account" : "Reactivate Account"}
              </CardTitle>
              <CardDescription>
                {user.is_active
                  ? "Immediately revokes active sessions and blocks sign-in."
                  : `Suspended reason: ${user.suspended_reason || "Not specified"}`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label htmlFor="status-reason">Audit reason *</Label>
                <Input
                  id="status-reason"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder={
                    user.is_active
                      ? "e.g. Left district disaster duty"
                      : "e.g. Reinstated for monsoon shift"
                  }
                  minLength={3}
                  maxLength={300}
                />
              </div>

              <Button
                type="button"
                variant={user.is_active ? "destructive" : "default"}
                disabled={statusSaving || statusReason.trim().length < 3}
                onClick={() => void handleToggleStatus(!user.is_active)}
              >
                {statusSaving
                  ? "Updating..."
                  : user.is_active
                    ? "Suspend & sign out user"
                    : "Reactivate account"}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Change / Reset Password (Admin & Authority) */}
      {(permissions.can_change_password ??
        (permissions.actor_role === "admin" ||
          (permissions.actor_role === "authority" && permissions.can_manage_roles))) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-zinc-700" aria-hidden="true" />
              Change / Reset Password
            </CardTitle>
            <CardDescription>
              Set a new login password for this account. All changes are recorded in audit_logs (password is never logged).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSubmit} className="space-y-3 max-w-xl">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="new-user-password">New password *</Label>
                    <button
                      type="button"
                      onClick={generateStrongPassword}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-2"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Generate
                    </button>
                  </div>
                  <div className="relative mt-1 flex items-center gap-1">
                    <Input
                      id="new-user-password"
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      minLength={8}
                      maxLength={128}
                      required
                      className="pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 text-zinc-500 hover:text-zinc-900"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <Label htmlFor="confirm-user-password">Confirm password *</Label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <Input
                      id="confirm-user-password"
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      minLength={8}
                      maxLength={128}
                      required
                    />
                    {newPassword && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => void handleCopyPassword()}
                        title="Copy password"
                        aria-label="Copy password"
                      >
                        {copiedPassword ? (
                          <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <Label htmlFor="password-reason">Audit reason *</Label>
                <Input
                  id="password-reason"
                  value={passwordReason}
                  onChange={(e) => setPasswordReason(e.target.value)}
                  placeholder="e.g. Officer requested password reset before monsoon shift"
                  required
                  minLength={3}
                  maxLength={300}
                />
              </div>

              <Button type="submit" disabled={passwordSaving}>
                {passwordSaving ? "Updating password..." : "Update password"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Scope assignments */}
      {permissions.can_manage_roles && (
        <Card>
          <CardHeader>
            <CardTitle>Assigned Operational Scopes</CardTitle>
            <CardDescription>
              Grant access to specific districts, talukas, shelters, or rescue teams within your own scope.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleScopeSubmit} className="space-y-4">
              {scopeDraft.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-5 items-end rounded-[6px] border border-zinc-200 p-3 bg-zinc-50/50"
                >
                  <div>
                    <Label className="text-xs">District</Label>
                    <select
                      value={row.district_id || ""}
                      onChange={(e) => {
                        const val = e.target.value || null;
                        setScopeDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, district_id: val } : item
                          )
                        );
                      }}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      <option value="">None</option>
                      {scope_options.districts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label className="text-xs">Taluka</Label>
                    <select
                      value={row.taluka_id || ""}
                      onChange={(e) => {
                        const val = e.target.value || null;
                        setScopeDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, taluka_id: val } : item
                          )
                        );
                      }}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      <option value="">None</option>
                      {scope_options.talukas.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label className="text-xs">Shelter</Label>
                    <select
                      value={row.shelter_id || ""}
                      onChange={(e) => {
                        const val = e.target.value || null;
                        setScopeDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, shelter_id: val } : item
                          )
                        );
                      }}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      <option value="">None</option>
                      {scope_options.shelters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label className="text-xs">Rescue Team</Label>
                    <select
                      value={row.team_id || ""}
                      onChange={(e) => {
                        const val = e.target.value || null;
                        setScopeDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, team_id: val } : item
                          )
                        );
                      }}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      <option value="">None</option>
                      {scope_options.teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setScopeDraft((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </Button>
                </div>
              ))}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setScopeDraft((prev) => [
                    ...prev,
                    { district_id: null, taluka_id: null, shelter_id: null, team_id: null },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add scope row
              </Button>

              <div className="max-w-md space-y-1.5">
                <Label htmlFor="scope-reason">Audit reason *</Label>
                <Input
                  id="scope-reason"
                  value={scopeReason}
                  onChange={(e) => setScopeReason(e.target.value)}
                  placeholder="e.g. Assigned to Pune district relief cell"
                  required
                  minLength={3}
                  maxLength={300}
                />
              </div>

              <Button type="submit" disabled={scopeSaving}>
                {scopeSaving ? "Saving scopes..." : "Save scopes"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Recent Audit Activity */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Activity (Audit Logs)</CardTitle>
        </CardHeader>
        <CardContent>
          {audit.length === 0 ? (
            <EmptyState message="No audit entries recorded for this user yet." />
          ) : (
            <div className="divide-y divide-zinc-200 text-xs">
              {audit.map((entry) => (
                <div key={entry.id} className="py-2.5 flex flex-col gap-1 sm:flex-row sm:justify-between">
                  <div>
                    <span className="font-mono font-semibold text-zinc-900">
                      {entry.action}
                    </span>{" "}
                    <span className="text-zinc-500">({entry.entity})</span>
                    {entry.details && Object.keys(entry.details).length > 0 && (
                      <pre className="mt-1 whitespace-pre-wrap text-[11px] text-zinc-600 bg-zinc-50 rounded p-2 border border-zinc-100">
                        {JSON.stringify(entry.details, null, 2)}
                      </pre>
                    )}
                  </div>
                  <span className="text-zinc-400 tabular-nums whitespace-nowrap">
                    {formatDateTimeIST(entry.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
