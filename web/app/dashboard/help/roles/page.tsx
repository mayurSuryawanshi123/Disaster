import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { PageHeader } from "@/components/shared/page-header";
import { RoleBadge } from "@/components/shared/badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ALL_PERMISSIONS,
  ALL_ROLES,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  roleHasPermission,
} from "@/lib/permissions";

export const metadata: Metadata = {
  title: "Roles & Permissions — DisasterOps",
};

const PERMISSION_DESCRIPTIONS: Record<(typeof ALL_PERMISSIONS)[number], string> = {
  "users.view": "View staff & citizen directory inside scope",
  "users.manage_roles": "Promote/demote lower roles and assign scopes",
  "users.suspend": "Suspend or reactivate lower-ranked accounts",
  "alerts.create": "View and preview division/district alerts",
  "alerts.send": "Broadcast or cancel public & SMS alerts",
  "incidents.view_all": "View all incidents including Guest SOS in scope",
  "incidents.verify": "Verify, reject, and update incident statuses",
  "tasks.create": "Create operational tasks (managers limited to domain)",
  "tasks.assign": "Assign or reassign tasks to staff/volunteers in district",
  "tasks.view_all": "View the division/district Tasks Board",
  "tasks.update_own": "Accept, start, block, or complete assigned tasks",
  "shelters.manage": "Update shelter status and amenities in scope",
  "shelters.update_occupancy": "Adjust shelter occupancy counts with audit log",
  "resources.manage": "Adjust relief depot stock quantities",
  "resources.request": "Submit supply or team allocation requests",
  "resources.approve": "Approve or cancel pending allocation requests",
  "teams.manage": "Manage rescue teams, coordinates, and volunteer members",
  "teams.assign": "Assign rescue teams to incidents and tasks",
  "audit.view": "Inspect division-wide audit logs & reveal masked phones",
  "predictions.run": "Trigger prediction runs & simulations",
};

export default async function RolesHelpPage() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }
  if (ctx.role === "citizen") {
    redirect("/dashboard");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles & Permissions Reference"
        description="Plain-language guide to the DisasterOps role hierarchy, operational scopes, and permission matrix."
        actions={<RoleBadge role={ctx.role} />}
      />

      <Card>
        <CardHeader>
          <CardTitle>Role Hierarchy & Scope Rules</CardTitle>
          <CardDescription>
            Every non-admin staff permission is bounded by assigned district, taluka, shelter, or team scopes.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs text-zinc-700">
          <div className="rounded-[6px] border border-zinc-200 p-3 space-y-1">
            <RoleBadge role="admin" />
            <p>Global division access, all permissions, phone reveal (audited), and admin management.</p>
          </div>
          <div className="rounded-[6px] border border-zinc-200 p-3 space-y-1">
            <RoleBadge role="authority" />
            <p>District commander: manages incidents, alerts, approvals, and staff below authority.</p>
          </div>
          <div className="rounded-[6px] border border-zinc-200 p-3 space-y-1">
            <RoleBadge role="officer" />
            <p>Field verification queue, task creation/assignment, team dispatch, read-only user lookup.</p>
          </div>
          <div className="rounded-[6px] border border-zinc-200 p-3 space-y-1">
            <RoleBadge role="shelter_manager" />
            <p>Manages assigned shelters, occupancy counts, supply requests, and shelter tasks.</p>
          </div>
          <div className="rounded-[6px] border border-zinc-200 p-3 space-y-1">
            <RoleBadge role="rescue_manager" />
            <p>Manages assigned rescue teams, rosters, coordinates, and rescue/medical tasks.</p>
          </div>
          <div className="rounded-[6px] border border-zinc-200 p-3 space-y-1">
            <RoleBadge role="volunteer" />
            <p>Accepts, starts, blocks (with reason), and completes assigned tasks in My Tasks.</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Permission Matrix</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-zinc-600">
                <th className="py-2 pr-4 font-semibold">Permission</th>
                {ALL_ROLES.map((r) => (
                  <th key={r} className="py-2 px-2 text-center font-semibold whitespace-nowrap">
                    {ROLE_LABELS[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {ALL_PERMISSIONS.map((perm) => (
                <tr key={perm}>
                  <td className="py-2 pr-4">
                    <div className="font-mono font-medium text-zinc-900">{perm}</div>
                    <div className="text-[11px] text-zinc-500">{PERMISSION_DESCRIPTIONS[perm]}</div>
                  </td>
                  {ALL_ROLES.map((r) => {
                    const has = ROLE_PERMISSIONS[r] && roleHasPermission(r, perm);
                    return (
                      <td key={r} className="py-2 px-2 text-center">
                        {has ? (
                          <span className="inline-block rounded bg-green-100 px-1.5 py-0.5 font-semibold text-green-800">
                            Yes
                          </span>
                        ) : (
                          <span className="text-zinc-300">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
