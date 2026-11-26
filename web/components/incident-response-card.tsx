"use client";

import * as React from "react";
import { Package, Users, Home, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/badges";
import { ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST, formatInteger } from "@/lib/format";
import {
  ALLOCATION_KIND_LABELS,
  AllocationKind,
  AllocationStatus,
  createAllocationSchema,
} from "@/lib/resources";
import { AllocationRow, describeAllocation } from "@/components/allocations-view";

interface SuggestedTeam {
  id: string;
  name: string;
  speciality: string;
  member_count: number;
  status: string;
  taluka_name: string;
  district_name: string;
  is_same_district: boolean;
  distance_km: number;
}

interface SuggestedShelter {
  id: string;
  name: string;
  address: string;
  status: string;
  capacity: number;
  current_occupancy: number;
  available_beds: number;
  taluka_name: string;
  distance_km: number;
}

interface SuggestedStock {
  stock_id: string;
  resource_type_id: string;
  resource_name: string;
  unit: string;
  category: string;
  from_taluka_id: string;
  taluka_name: string;
  quantity_available: number;
  distance_km: number;
}

interface ResourceTypeOption {
  id: string;
  name: string;
  unit: string;
}

interface TalukaOption {
  id: string;
  name: string;
}

interface ShelterOption {
  id: string;
  name: string;
  capacity: number;
  current_occupancy: number;
  status: string;
}

interface TeamOption {
  id: string;
  name: string;
  speciality: string;
  status: string;
}

interface IncidentResponseCardProps {
  incidentId: string;
  canManage: boolean;
  initialAllocations: AllocationRow[];
  resourceTypes: ResourceTypeOption[];
  talukas: TalukaOption[];
  shelters: ShelterOption[];
  teams: TeamOption[];
}

export function IncidentResponseCard({
  incidentId,
  canManage,
  initialAllocations,
  resourceTypes,
  talukas,
  shelters,
  teams,
}: IncidentResponseCardProps) {
  const [allocations, setAllocations] = React.useState<AllocationRow[]>(initialAllocations);
  const [activeTab, setActiveTab] = React.useState<AllocationKind>("resource");

  const [suggestedTeams, setSuggestedTeams] = React.useState<SuggestedTeam[]>([]);
  const [suggestedShelters, setSuggestedShelters] = React.useState<SuggestedShelter[]>([]);
  const [suggestedStock, setSuggestedStock] = React.useState<SuggestedStock[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = React.useState(false);

  // Resource form
  const [resTypeId, setResTypeId] = React.useState(resourceTypes[0]?.id || "");
  const [resTalukaId, setResTalukaId] = React.useState(talukas[0]?.id || "");
  const [resQty, setResQty] = React.useState("20");
  // Shelter form
  const [shelterId, setShelterId] = React.useState(shelters[0]?.id || "");
  const [shelterBeds, setShelterBeds] = React.useState("");
  // Team form
  const [teamId, setTeamId] = React.useState(teams[0]?.id || "");
  const [note, setNote] = React.useState("");

  const [submitting, setSubmitting] = React.useState(false);
  const [busyAllocId, setBusyAllocId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const loadSuggestions = React.useCallback(async () => {
    if (!canManage) return;
    setLoadingSuggestions(true);
    try {
      const res = await fetch(`/api/incidents/${incidentId}/suggestions`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      setSuggestedTeams(data.teams || []);
      setSuggestedShelters(data.shelters || []);
      setSuggestedStock(data.stock || []);
      if (data.stock?.[0]) {
        setResTypeId(data.stock[0].resource_type_id);
        setResTalukaId(data.stock[0].from_taluka_id);
      }
      if (data.shelters?.[0]) {
        setShelterId(data.shelters[0].id);
      }
      if (data.teams?.[0]) {
        setTeamId(data.teams[0].id);
      }
    } finally {
      setLoadingSuggestions(false);
    }
  }, [canManage, incidentId]);

  const refreshAllocations = React.useCallback(async () => {
    if (!canManage) return;
    const res = await fetch(
      `/api/allocations?incident_id=${encodeURIComponent(incidentId)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const data = await res.json();
      setAllocations(data.allocations || []);
    }
    await loadSuggestions();
  }, [canManage, incidentId, loadSuggestions]);

  React.useEffect(() => {
    loadSuggestions();
  }, [loadSuggestions]);

  const handleRequestAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const payload =
      activeTab === "resource"
        ? {
            incident_id: incidentId,
            kind: "resource" as const,
            resource_type_id: resTypeId,
            from_taluka_id: resTalukaId,
            quantity: Number(resQty),
            note: note || undefined,
          }
        : activeTab === "shelter"
          ? {
              incident_id: incidentId,
              kind: "shelter" as const,
              shelter_id: shelterId,
              quantity: shelterBeds ? Number(shelterBeds) : null,
              note: note || undefined,
            }
          : {
              incident_id: incidentId,
              kind: "team" as const,
              team_id: teamId,
              note: note || undefined,
            };

    const parsed = createAllocationSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Invalid allocation input.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create allocation request.");
        return;
      }
      setNote("");
      setSuccess("Allocation request created. Approve below to reserve stock or deploy team.");
      await refreshAllocations();
    } catch {
      setError("Network error while creating allocation.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (
    allocationId: string,
    nextStatus: "approved" | "dispatched" | "delivered" | "cancelled"
  ) => {
    setError(null);
    setSuccess(null);
    setBusyAllocId(allocationId);
    try {
      const res = await fetch(`/api/allocations/${allocationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to transition allocation status.");
        return;
      }
      setSuccess(`Allocation marked as ${nextStatus}.`);
      await refreshAllocations();
    } catch {
      setError("Network error while updating allocation.");
    } finally {
      setBusyAllocId(null);
    }
  };

  if (!canManage && allocations.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Response &amp; Allocations</CardTitle>
        <CardDescription>
          {canManage
            ? "Allocate relief resources, assign rescue teams, or assign shelters with proximity suggestions"
            : "Read-only summary of relief allocations linked to this incident"}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {error && <ErrorState message={error} />}
        {success && (
          <div
            role="status"
            className="rounded-[8px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700"
          >
            {success}
          </div>
        )}

        {canManage && (
          <div className="space-y-4">
            {/* Action Mode Tabs */}
            <div
              role="tablist"
              aria-label="Response allocation actions"
              className="grid grid-cols-3 gap-1 rounded-[8px] border border-zinc-200 bg-zinc-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "resource"}
                onClick={() => setActiveTab("resource")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[6px] px-2.5 py-2 text-xs font-medium transition-[color,background-color] duration-120 ease-out ${
                  activeTab === "resource"
                    ? "bg-white text-zinc-900 border border-zinc-200"
                    : "text-zinc-600 hover:text-zinc-900 border border-transparent"
                }`}
              >
                <Package className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Allocate resources</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "team"}
                onClick={() => setActiveTab("team")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[6px] px-2.5 py-2 text-xs font-medium transition-[color,background-color] duration-120 ease-out ${
                  activeTab === "team"
                    ? "bg-white text-zinc-900 border border-zinc-200"
                    : "text-zinc-600 hover:text-zinc-900 border border-transparent"
                }`}
              >
                <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Assign team</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "shelter"}
                onClick={() => setActiveTab("shelter")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[6px] px-2.5 py-2 text-xs font-medium transition-[color,background-color] duration-120 ease-out ${
                  activeTab === "shelter"
                    ? "bg-white text-zinc-900 border border-zinc-200"
                    : "text-zinc-600 hover:text-zinc-900 border border-transparent"
                }`}
              >
                <Home className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Assign shelter</span>
              </button>
            </div>

            {/* Automatic Proximity & Availability Suggestions */}
            <div className="rounded-[8px] border border-zinc-200 bg-zinc-50 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-800">
                <Sparkles className="h-3.5 w-3.5 text-zinc-600" strokeWidth={1.75} />
                <span>
                  Suggested{" "}
                  {activeTab === "resource"
                    ? "District Stock"
                    : activeTab === "team"
                      ? "Nearest Available Teams"
                      : "District Shelters with Space"}
                </span>
              </div>

              {loadingSuggestions ? (
                <p className="text-xs text-zinc-500">Calculating distances...</p>
              ) : activeTab === "resource" ? (
                suggestedStock.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    No available stock in the same district. You can still request from another taluka below.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedStock.slice(0, 6).map((st) => (
                      <button
                        key={st.stock_id}
                        type="button"
                        onClick={() => {
                          setResTypeId(st.resource_type_id);
                          setResTalukaId(st.from_taluka_id);
                        }}
                        className="rounded-[6px] border border-zinc-200 bg-white px-2.5 py-1.5 text-left text-xs hover:border-zinc-400"
                      >
                        <div className="font-medium text-zinc-900">{st.resource_name}</div>
                        <div className="text-zinc-500 tabular-nums">
                          {formatInteger(st.quantity_available)} {st.unit} · {st.taluka_name} ·{" "}
                          {st.distance_km} km
                        </div>
                      </button>
                    ))}
                  </div>
                )
              ) : activeTab === "team" ? (
                suggestedTeams.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    No available teams in same or adjacent districts.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedTeams.slice(0, 5).map((tm) => (
                      <button
                        key={tm.id}
                        type="button"
                        onClick={() => setTeamId(tm.id)}
                        className="rounded-[6px] border border-zinc-200 bg-white px-2.5 py-1.5 text-left text-xs hover:border-zinc-400"
                      >
                        <div className="font-medium text-zinc-900">{tm.name}</div>
                        <div className="text-zinc-500 tabular-nums">
                          {tm.distance_km} km · {tm.taluka_name} ({tm.district_name}) ·{" "}
                          {tm.member_count} staff
                        </div>
                      </button>
                    ))}
                  </div>
                )
              ) : suggestedShelters.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No open shelters with free beds in this district.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {suggestedShelters.slice(0, 5).map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => setShelterId(sh.id)}
                      className="rounded-[6px] border border-zinc-200 bg-white px-2.5 py-1.5 text-left text-xs hover:border-zinc-400"
                    >
                      <div className="font-medium text-zinc-900">{sh.name}</div>
                      <div className="text-zinc-500 tabular-nums">
                        {sh.distance_km} km · {formatInteger(sh.available_beds)} free beds ·{" "}
                        {sh.taluka_name}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Request Allocation Form */}
            <form onSubmit={handleRequestAllocation} className="space-y-3">
              {activeTab === "resource" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="resp-res-type">Resource</Label>
                    <select
                      id="resp-res-type"
                      value={resTypeId}
                      onChange={(e) => setResTypeId(e.target.value)}
                      className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                    >
                      {resourceTypes.map((rt) => (
                        <option key={rt.id} value={rt.id}>
                          {rt.name} ({rt.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="resp-res-taluka">Source Taluka</Label>
                    <select
                      id="resp-res-taluka"
                      value={resTalukaId}
                      onChange={(e) => setResTalukaId(e.target.value)}
                      className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                    >
                      {talukas.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="resp-res-qty">Quantity</Label>
                    <Input
                      id="resp-res-qty"
                      type="number"
                      min={1}
                      value={resQty}
                      onChange={(e) => setResQty(e.target.value)}
                      required
                    />
                  </div>
                </div>
              )}

              {activeTab === "team" && (
                <div className="space-y-1.5">
                  <Label htmlFor="resp-team">Rescue Team</Label>
                  <select
                    id="resp-team"
                    value={teamId}
                    onChange={(e) => setTeamId(e.target.value)}
                    className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                  >
                    {teams.map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.name} ({tm.status}) — {tm.speciality}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeTab === "shelter" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label htmlFor="resp-shelter">Shelter</Label>
                    <select
                      id="resp-shelter"
                      value={shelterId}
                      onChange={(e) => setShelterId(e.target.value)}
                      className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                    >
                      {shelters.map((sh) => (
                        <option key={sh.id} value={sh.id}>
                          {sh.name} ({sh.capacity - sh.current_occupancy} free beds · {sh.status})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="resp-shelter-beds">Beds to Reserve (Opt.)</Label>
                    <Input
                      id="resp-shelter-beds"
                      type="number"
                      min={1}
                      placeholder="Optional"
                      value={shelterBeds}
                      onChange={(e) => setShelterBeds(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  type="text"
                  placeholder="Optional dispatch note..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="flex-1"
                />
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Requesting..." : "Request allocation"}
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Existing Allocations List */}
        <div className="space-y-2 pt-2 border-t border-zinc-200">
          <h3 className="text-xs font-semibold text-zinc-900 uppercase tracking-wide">
            Incident Allocations ({allocations.length})
          </h3>
          {allocations.length === 0 ? (
            <p className="text-xs text-zinc-500">No allocations requested for this incident yet.</p>
          ) : (
            <div className="divide-y divide-zinc-200 rounded-[8px] border border-zinc-200">
              {allocations.map((a) => (
                <div
                  key={a.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-[6px] border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-medium text-zinc-700">
                        {ALLOCATION_KIND_LABELS[a.kind]}
                      </span>
                      <span className="font-medium text-zinc-900">
                        {describeAllocation(a)}
                      </span>
                      <StatusBadge status={a.status as AllocationStatus} />
                    </div>
                    <p className="text-zinc-500 tabular-nums">
                      Requested {formatDateTimeIST(a.created_at)} IST
                      {a.note ? ` · ${a.note}` : ""}
                    </p>
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
                      {a.status === "requested" && (
                        <Button
                          size="sm"
                          disabled={busyAllocId === a.id}
                          onClick={() => handleTransition(a.id, "approved")}
                        >
                          Approve
                        </Button>
                      )}
                      {a.status === "approved" && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyAllocId === a.id}
                          onClick={() => handleTransition(a.id, "dispatched")}
                        >
                          Dispatch
                        </Button>
                      )}
                      {a.status === "dispatched" && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyAllocId === a.id}
                          onClick={() => handleTransition(a.id, "delivered")}
                        >
                          Mark delivered
                        </Button>
                      )}
                      {(a.status === "requested" ||
                        a.status === "approved" ||
                        a.status === "dispatched") && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyAllocId === a.id}
                          onClick={() => handleTransition(a.id, "cancelled")}
                          className="text-red-600 hover:text-red-700"
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
