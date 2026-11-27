"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/shared/modal";
import { ALL_ROLES, ROLE_LABELS, canManageRole, type UserRole } from "@/lib/permissions";

export interface StaffScopeOptions {
  districts: Array<{ id: string; name: string }>;
  talukas: Array<{ id: string; name: string; district_id: string }>;
  shelters: Array<{ id: string; name: string; taluka_id: string }>;
  teams: Array<{ id: string; name: string; taluka_id: string }>;
}

export interface CreatedStaffResult {
  email: string;
  role: string;
  temporary_password: string | null;
  user_id: string;
}

export function AddStaffModal({
  open,
  onClose,
  actorRole,
  scopeOptions,
  defaultRole = "officer",
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  actorRole: UserRole;
  scopeOptions?: StaffScopeOptions;
  defaultRole?: UserRole;
  onCreated: (result: CreatedStaffResult) => void | Promise<void>;
}) {
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<UserRole>(defaultRole);
  const [lang, setLang] = React.useState<"mr" | "en">("mr");
  const [homeTalukaId, setHomeTalukaId] = React.useState("");
  const [scopeDistrictId, setScopeDistrictId] = React.useState("");
  const [scopeTalukaId, setScopeTalukaId] = React.useState("");
  const [scopeShelterId, setScopeShelterId] = React.useState("");
  const [scopeTeamId, setScopeTeamId] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [confirmAdmin, setConfirmAdmin] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  const grantableRoles = React.useMemo(
    () => ALL_ROLES.filter((r) => canManageRole(actorRole, r)),
    [actorRole]
  );

  React.useEffect(() => {
    if (open) {
      setCreateError(null);
      if (grantableRoles.includes(defaultRole)) {
        setRole(defaultRole);
      } else if (grantableRoles[0]) {
        setRole(grantableRoles[0]);
      }
    }
  }, [open, defaultRole, grantableRoles]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const scopesPayload: Array<{
        district_id?: string | null;
        taluka_id?: string | null;
        shelter_id?: string | null;
        team_id?: string | null;
      }> = [];
      if (scopeDistrictId) scopesPayload.push({ district_id: scopeDistrictId });
      if (scopeTalukaId) scopesPayload.push({ taluka_id: scopeTalukaId });
      if (scopeShelterId) scopesPayload.push({ shelter_id: scopeShelterId });
      if (scopeTeamId) scopesPayload.push({ team_id: scopeTeamId });

      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName,
          email,
          phone,
          password: password.trim() || null,
          role,
          preferred_language: lang,
          taluka_id: homeTalukaId || null,
          scopes: scopesPayload,
          reason: reason.trim() || undefined,
          confirm_text: role === "admin" ? confirmAdmin : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(data.error || "Failed to add staff account.");
        return;
      }

      const createdEmail = data.email || email;
      const createdRole = data.role || role;
      setFullName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setHomeTalukaId("");
      setScopeDistrictId("");
      setScopeTalukaId("");
      setScopeShelterId("");
      setScopeTeamId("");
      setReason("");
      setConfirmAdmin("");
      onClose();
      await onCreated({
        email: createdEmail,
        role: createdRole,
        temporary_password: data.temporary_password || null,
        user_id: data.user_id,
      });
    } catch {
      setCreateError("Network error while creating staff account.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register Officer / Staff Account"
      description="Complete officer or staff registration with email-confirmed credentials, role, and operational scope. Only Admin and Authority can create staff accounts."
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {createError && (
          <div
            role="alert"
            className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
          >
            {createError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="staff-name">Full Name *</Label>
            <Input
              id="staff-name"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Rajesh Patil"
            />
          </div>

          <div>
            <Label htmlFor="staff-email">Email *</Label>
            <Input
              id="staff-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="officer@example.com"
            />
          </div>

          <div>
            <Label htmlFor="staff-phone">Mobile Phone (+91) *</Label>
            <Input
              id="staff-phone"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+9198XXXXXXXX"
            />
          </div>

          <div>
            <Label htmlFor="staff-password">Initial Password (optional)</Label>
            <Input
              id="staff-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Leave blank to auto-generate"
            />
          </div>

          <div>
            <Label htmlFor="staff-role">Role *</Label>
            <select
              id="staff-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm"
            >
              {grantableRoles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <Label htmlFor="staff-lang">Preferred Language</Label>
            <select
              id="staff-lang"
              value={lang}
              onChange={(e) => setLang(e.target.value as "mr" | "en")}
              className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm"
            >
              <option value="mr">Marathi (मराठी)</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>

        {role === "admin" && actorRole === "admin" && (
          <div>
            <Label htmlFor="staff-confirm-admin">
              Type <code className="font-mono">MAKE ADMIN</code> to confirm *
            </Label>
            <Input
              id="staff-confirm-admin"
              required
              value={confirmAdmin}
              onChange={(e) => setConfirmAdmin(e.target.value)}
              placeholder="MAKE ADMIN"
            />
          </div>
        )}

        {scopeOptions && (
          <div className="rounded-[6px] border border-zinc-200 bg-zinc-50/70 p-3 space-y-3">
            <p className="text-xs font-semibold text-zinc-800">
              Home Taluka & Initial Operational Scope
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <Label htmlFor="staff-home-taluka" className="text-xs">
                  Home Taluka (for alerts)
                </Label>
                <select
                  id="staff-home-taluka"
                  value={homeTalukaId}
                  onChange={(e) => setHomeTalukaId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                >
                  <option value="">None / Unset</option>
                  {scopeOptions.talukas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="staff-scope-dist" className="text-xs">
                  Scope District (e.g. Officer)
                </Label>
                <select
                  id="staff-scope-dist"
                  value={scopeDistrictId}
                  onChange={(e) => setScopeDistrictId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                >
                  <option value="">None</option>
                  {scopeOptions.districts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="staff-scope-taluka" className="text-xs">
                  Scope Taluka
                </Label>
                <select
                  id="staff-scope-taluka"
                  value={scopeTalukaId}
                  onChange={(e) => setScopeTalukaId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                >
                  <option value="">None</option>
                  {scopeOptions.talukas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="staff-scope-shelter" className="text-xs">
                  Scope Shelter (Shelter Manager)
                </Label>
                <select
                  id="staff-scope-shelter"
                  value={scopeShelterId}
                  onChange={(e) => setScopeShelterId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                >
                  <option value="">None</option>
                  {scopeOptions.shelters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <Label htmlFor="staff-scope-team" className="text-xs">
                  Scope Rescue Team (Rescue Manager)
                </Label>
                <select
                  id="staff-scope-team"
                  value={scopeTeamId}
                  onChange={(e) => setScopeTeamId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                >
                  <option value="">None</option>
                  {scopeOptions.teams.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        <div>
          <Label htmlFor="staff-reason">Audit Note (optional)</Label>
          <Input
            id="staff-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Appointed Kolhapur district verification officer"
            maxLength={300}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={creating}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={creating}>
            {creating ? "Creating..." : "Create Account"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
