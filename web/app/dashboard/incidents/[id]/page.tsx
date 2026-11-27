import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { IncidentStatusForm } from "@/components/incident-status-form";
import { IncidentResponseCard } from "@/components/incident-response-card";
import type { AllocationRow } from "@/components/allocations-view";
import { RoleBadge, SeverityBadge, StatusBadge } from "@/components/shared/badges";
import { SendableLocation } from "@/components/shared/sendable-location";
import { roleHasPermission } from "@/lib/permissions";
import { PageHeader } from "@/components/shared/page-header";
import { formatDateTimeIST } from "@/lib/format";
import {
  DISASTER_TYPE_LABELS,
  STATUS_LABELS,
  DisasterType,
  SeverityLevel,
  IncidentStatus,
} from "@/lib/incidents";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Incident Detail",
};

export default async function IncidentDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userRole: UserRole = "citizen";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile?.role) {
      userRole = profile.role as UserRole;
    }
  }

  const { data: incident, error } = await supabase
    .from("incidents")
    .select(
      `
      *,
      talukas (
        id,
        name,
        lat,
        lon,
        is_ghat,
        river_basin,
        seismic_zone,
        elevation_m,
        districts (
          id,
          name
        )
      )
    `
    )
    .eq("id", params.id)
    .single();

  if (error || !incident) {
    notFound();
  }

  const { data: updates } = await supabase
    .from("incident_updates")
    .select("*")
    .eq("incident_id", params.id)
    .order("created_at", { ascending: true });

  const canManageStatus = roleHasPermission(userRole, "incidents.verify");
  const canCreateTask = roleHasPermission(userRole, "tasks.create");

  const [
    { data: incidentAllocations },
    { data: resourceTypes },
    { data: allTalukas },
    { data: activeShelters },
    { data: activeTeams },
  ] = await Promise.all([
    supabase
      .from("allocations")
      .select(
        `
        id,
        incident_id,
        kind,
        resource_type_id,
        quantity,
        shelter_id,
        team_id,
        from_taluka_id,
        status,
        note,
        created_at,
        updated_at,
        incidents (
          id,
          title,
          type,
          severity,
          status,
          talukas (id, name, district_id, districts (id, name))
        ),
        resource_types (id, name, unit),
        shelters (id, name, address, status),
        rescue_teams (id, name, speciality, status),
        from_taluka:talukas!allocations_from_taluka_id_fkey (id, name, districts (id, name))
      `
      )
      .eq("incident_id", params.id)
      .order("created_at", { ascending: false }),
    canManageStatus
      ? supabase.from("resource_types").select("id, name, unit").order("name")
      : Promise.resolve({ data: [] }),
    canManageStatus
      ? supabase.from("talukas").select("id, name").order("name")
      : Promise.resolve({ data: [] }),
    canManageStatus
      ? supabase
          .from("shelters")
          .select("id, name, capacity, current_occupancy, status")
          .eq("is_active", true)
          .neq("status", "closed")
          .order("name")
      : Promise.resolve({ data: [] }),
    canManageStatus
      ? supabase
          .from("rescue_teams")
          .select("id, name, speciality, status")
          .eq("is_active", true)
          .order("name")
      : Promise.resolve({ data: [] }),
  ]);
  const taluka = incident.talukas as {
    name: string;
    lat?: number | null;
    lon?: number | null;
    is_ghat: boolean;
    river_basin: string;
    seismic_zone: string;
    elevation_m: number;
    districts: { name: string } | null;
  } | null;

  const taskPriority =
    incident.severity === "critical"
      ? "urgent"
      : incident.severity === "high"
        ? "high"
        : incident.severity === "moderate"
          ? "normal"
          : "low";
  const taskType =
    incident.status === "reported"
      ? "verification"
      : incident.type === "flood" ||
          incident.type === "landslide" ||
          incident.type === "fire" ||
          incident.type === "earthquake"
        ? "rescue"
        : "other";

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          href="/dashboard/incidents"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 rounded-[4px]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Back to incidents</span>
        </Link>

        <PageHeader
          title={incident.title}
          description={`${DISASTER_TYPE_LABELS[incident.type as DisasterType]} · ${
            taluka?.name || "Unknown Taluka"
          }${taluka?.districts?.name ? `, ${taluka.districts.name}` : ""} · Reported ${formatDateTimeIST(
            incident.created_at
          )} IST`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canCreateTask && (
                <Link
                  href={`/dashboard/tasks/new?incident_id=${encodeURIComponent(incident.id)}&taluka_id=${encodeURIComponent(incident.taluka_id)}&type=${encodeURIComponent(taskType)}&priority=${encodeURIComponent(taskPriority)}&title=${encodeURIComponent(`Respond: ${incident.title}`)}`}
                  className="inline-flex h-8 items-center rounded-[6px] bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  Create task
                </Link>
              )}
              {incident.is_guest && (
                <span className="inline-flex items-center rounded-[4px] border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                  Guest SOS (unverified)
                </span>
              )}
              <SeverityBadge severity={incident.severity as SeverityLevel} />
              <StatusBadge status={incident.status as IncidentStatus} />
            </div>
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Main Column: Description, Photo, Vertical Timeline */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Report Description</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <p className="text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
                {incident.description}
              </p>

              {canManageStatus && incident.is_guest && (
                <div className="rounded-[6px] border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-950 space-y-1">
                  <div className="font-semibold">Guest SOS Details (Authorities Only)</div>
                  {incident.guest_category && (
                    <div>Category: {incident.guest_category}</div>
                  )}
                  <div>
                    Callback Phone:{" "}
                    {incident.guest_contact_phone ? (
                      <a
                        href={`tel:${incident.guest_contact_phone}`}
                        className="font-medium underline underline-offset-2"
                      >
                        {incident.guest_contact_phone}
                      </a>
                    ) : (
                      "Not provided"
                    )}
                  </div>
                </div>
              )}

              {incident.photo_url && (
                <div className="pt-4 border-t border-zinc-200 space-y-2">
                  <span className="text-xs font-medium text-zinc-700 block">
                    Attached Photo
                  </span>
                  <div className="rounded-[8px] border border-zinc-200 overflow-hidden bg-zinc-50">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={incident.photo_url}
                      alt={`Evidence for ${incident.title}`}
                      className="max-h-96 w-full object-contain"
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <IncidentResponseCard
            incidentId={incident.id}
            canManage={canManageStatus}
            initialAllocations={(incidentAllocations as unknown as AllocationRow[]) || []}
            resourceTypes={resourceTypes || []}
            talukas={allTalukas || []}
            shelters={activeShelters || []}
            teams={activeTeams || []}
          />

          <Card>
            <CardHeader>
              <CardTitle>Status Timeline</CardTitle>
              <CardDescription>
                Verified status transitions and responder notes
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!updates || updates.length === 0 ? (
                <p className="text-sm text-zinc-600">
                  No status updates yet. Current status is{" "}
                  <strong className="font-medium text-zinc-900">
                    {STATUS_LABELS[incident.status as IncidentStatus]}
                  </strong>
                  .
                </p>
              ) : (
                <ol className="relative ml-2 border-l border-zinc-200 space-y-5 pl-5">
                  {updates.map((upd) => (
                    <li key={upd.id} className="relative space-y-1.5">
                      <span
                        className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border border-white bg-zinc-900"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {upd.old_status && (
                          <>
                            <span className="text-zinc-500">
                              {STATUS_LABELS[upd.old_status as IncidentStatus]}
                            </span>
                            <span className="text-zinc-400">&rarr;</span>
                          </>
                        )}
                        <StatusBadge status={upd.new_status as IncidentStatus} />
                        <span className="text-zinc-500 ml-auto tabular-nums">
                          {formatDateTimeIST(upd.created_at)} IST
                        </span>
                      </div>
                      {upd.note && (
                        <p className="text-sm text-zinc-700 leading-snug">{upd.note}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Metadata Card + Status Control */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Location &amp; Metadata</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-500">District</span>
                <span className="font-medium text-zinc-900">
                  {taluka?.districts?.name || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-500">Taluka</span>
                <span className="font-medium text-zinc-900">{taluka?.name || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-500">River Basin</span>
                <span className="font-medium text-zinc-900">
                  {taluka?.river_basin || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-500">Seismic Zone</span>
                <span className="font-medium text-zinc-900">
                  Zone {taluka?.seismic_zone || "—"}
                </span>
              </div>
              {(incident.lat !== null || incident.lon !== null) && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200">
                  <span className="text-xs text-zinc-500">Coordinates</span>
                  <span className="text-xs font-medium text-zinc-900 tabular-nums">
                    {incident.lat ?? "—"}, {incident.lon ?? "—"}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-zinc-200">
                <SendableLocation
                  variant="card"
                  location={{
                    title: incident.title,
                    type: incident.type,
                    severity: incident.severity,
                    talukaName: taluka?.name,
                    districtName: taluka?.districts?.name,
                    lat: incident.lat,
                    lon: incident.lon,
                    fallbackLat: taluka?.lat,
                    fallbackLon: taluka?.lon,
                    incidentId: incident.id,
                  }}
                />
              </div>
            </CardContent>
          </Card>

          {canManageStatus ? (
            <Card>
              <CardHeader>
                <CardTitle>Manage Status</CardTitle>
                <CardDescription>
                  Update verification or response status
                </CardDescription>
              </CardHeader>
              <CardContent>
                <IncidentStatusForm
                  incidentId={incident.id}
                  currentStatus={incident.status as IncidentStatus}
                />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Status Access</CardTitle>
                <CardDescription>Read-only view</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-zinc-600">
                  Only authority and admin personnel can verify or change incident status.
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
