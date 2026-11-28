"use client";

import * as React from "react";
import Link from "next/link";
import {
  Utensils,
  Droplets,
  HeartPulse,
  Plus,
  Pencil,
  Users,
  Trash2,
  Phone,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/badges";
import { FilterBar, FILTER_SELECT_CLASS } from "@/components/shared/filter-bar";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { Modal } from "@/components/shared/modal";
import { formatInteger } from "@/lib/format";
import {
  SHELTER_STATUSES,
  ShelterStatus,
  createShelterSchema,
  updateShelterSchema,
  adjustOccupancySchema,
} from "@/lib/resources";
import { roleHasPermission } from "@/lib/permissions";
import { UserRole } from "@/lib/rbac";

export interface DistrictOption {
  id: string;
  name: string;
}

export interface TalukaOption {
  id: string;
  name: string;
  district_id: string;
  lat: number;
  lon: number;
}

export interface ShelterRow {
  id: string;
  name: string;
  taluka_id: string;
  address: string;
  lat: number;
  lon: number;
  capacity: number;
  current_occupancy: number;
  contact_name: string;
  contact_phone: string;
  has_food: boolean;
  has_water: boolean;
  has_medical: boolean;
  status: ShelterStatus;
  is_active: boolean;
  updated_at: string;
  talukas: {
    id: string;
    name: string;
    district_id: string;
    districts: { id: string; name: string } | null;
  } | null;
}

interface SheltersViewProps {
  initialShelters: ShelterRow[];
  districts: DistrictOption[];
  talukas: TalukaOption[];
  userRole: UserRole;
  scopedShelterIds?: string[] | null;
}

export function SheltersView({
  initialShelters,
  districts,
  talukas,
  userRole,
  scopedShelterIds = null,
}: SheltersViewProps) {
  const canManage = roleHasPermission(userRole, "shelters.manage");
  const canCreateTask = roleHasPermission(userRole, "tasks.create");
  const scopedSet = React.useMemo(
    () => (scopedShelterIds ? new Set(scopedShelterIds) : null),
    [scopedShelterIds]
  );
  const [shelters, setShelters] = React.useState<ShelterRow[]>(initialShelters);
  const [districtId, setDistrictId] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Add / Edit Dialog state
  const [formOpen, setFormOpen] = React.useState(false);
  const [editingShelter, setEditingShelter] = React.useState<ShelterRow | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [fName, setFName] = React.useState("");
  const [fTalukaId, setFTalukaId] = React.useState(talukas[0]?.id || "");
  const [fAddress, setFAddress] = React.useState("");
  const [fLat, setFLat] = React.useState("");
  const [fLon, setFLon] = React.useState("");
  const [fCapacity, setFCapacity] = React.useState("100");
  const [fOccupancy, setFOccupancy] = React.useState("0");
  const [fContactName, setFContactName] = React.useState("");
  const [fContactPhone, setFContactPhone] = React.useState("");
  const [fHasFood, setFHasFood] = React.useState(true);
  const [fHasWater, setFHasWater] = React.useState(true);
  const [fHasMedical, setFHasMedical] = React.useState(false);
  const [fClosed, setFClosed] = React.useState(false);

  // Occupancy Dialog state
  const [occShelter, setOccShelter] = React.useState<ShelterRow | null>(null);
  const [occDelta, setOccDelta] = React.useState("10");
  const [occNote, setOccNote] = React.useState("");
  const [occError, setOccError] = React.useState<string | null>(null);
  const [occSaving, setOccSaving] = React.useState(false);

  const fetchShelters = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/shelters", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load shelters.");
      } else {
        setShelters(data.shelters || []);
      }
    } catch {
      setError("Network error while loading shelters.");
    } finally {
      setLoading(false);
    }
  }, []);

  const filteredShelters = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return shelters.filter((s) => {
      if (districtId && s.talukas?.district_id !== districtId) return false;
      if (statusFilter && s.status !== statusFilter) return false;
      if (q) {
        const hay = `${s.name} ${s.address} ${s.talukas?.name || ""} ${s.talukas?.districts?.name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shelters, districtId, statusFilter, search]);

  const stats = React.useMemo(() => {
    let totalCapacity = 0;
    let totalOccupied = 0;
    let availableBeds = 0;
    let nearFullCount = 0;

    for (const s of filteredShelters) {
      totalCapacity += s.capacity;
      totalOccupied += s.current_occupancy;
      if (s.status !== "closed") {
        availableBeds += Math.max(0, s.capacity - s.current_occupancy);
      }
      if (s.status === "near_full" || s.status === "full") {
        nearFullCount += 1;
      }
    }

    return { totalCapacity, totalOccupied, availableBeds, nearFullCount };
  }, [filteredShelters]);

  const openAddDialog = () => {
    const defaultTaluka = talukas[0];
    setEditingShelter(null);
    setFName("");
    setFTalukaId(defaultTaluka?.id || "");
    setFAddress("");
    setFLat(defaultTaluka ? String(defaultTaluka.lat) : "18.5204");
    setFLon(defaultTaluka ? String(defaultTaluka.lon) : "73.8567");
    setFCapacity("150");
    setFOccupancy("0");
    setFContactName("");
    setFContactPhone("");
    setFHasFood(true);
    setFHasWater(true);
    setFHasMedical(false);
    setFClosed(false);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditDialog = (s: ShelterRow) => {
    setEditingShelter(s);
    setFName(s.name);
    setFTalukaId(s.taluka_id);
    setFAddress(s.address);
    setFLat(String(s.lat));
    setFLon(String(s.lon));
    setFCapacity(String(s.capacity));
    setFOccupancy(String(s.current_occupancy));
    setFContactName(s.contact_name);
    setFContactPhone(s.contact_phone);
    setFHasFood(s.has_food);
    setFHasWater(s.has_water);
    setFHasMedical(s.has_medical);
    setFClosed(s.status === "closed");
    setFormError(null);
    setFormOpen(true);
  };

  const handleTalukaChange = (nextId: string) => {
    setFTalukaId(nextId);
    if (!editingShelter) {
      const t = talukas.find((item) => item.id === nextId);
      if (t) {
        setFLat(String(t.lat));
        setFLon(String(t.lon));
      }
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payloadBase = {
      name: fName,
      taluka_id: fTalukaId,
      address: fAddress,
      lat: Number(fLat),
      lon: Number(fLon),
      capacity: Number(fCapacity),
      contact_name: fContactName,
      contact_phone: fContactPhone,
      has_food: fHasFood,
      has_water: fHasWater,
      has_medical: fHasMedical,
      status: fClosed ? ("closed" as const) : ("open" as const),
    };

    if (editingShelter) {
      const parsed = updateShelterSchema.safeParse(payloadBase);
      if (!parsed.success) {
        setFormError(parsed.error.issues[0]?.message || "Invalid shelter input.");
        return;
      }

      setSaving(true);
      try {
        const res = await fetch(`/api/shelters/${editingShelter.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        });
        const data = await res.json();
        if (!res.ok) {
          setFormError(data.error || "Failed to update shelter.");
          return;
        }
        await fetchShelters();
        setFormOpen(false);
      } catch {
        setFormError("Network error while saving shelter.");
      } finally {
        setSaving(false);
      }
    } else {
      const parsed = createShelterSchema.safeParse({
        ...payloadBase,
        current_occupancy: Number(fOccupancy || 0),
        status: fClosed ? "closed" : undefined,
      });
      if (!parsed.success) {
        setFormError(parsed.error.issues[0]?.message || "Invalid shelter input.");
        return;
      }

      setSaving(true);
      try {
        const res = await fetch("/api/shelters", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        });
        const data = await res.json();
        if (!res.ok) {
          setFormError(data.error || "Failed to create shelter.");
          return;
        }
        await fetchShelters();
        setFormOpen(false);
      } catch {
        setFormError("Network error while creating shelter.");
      } finally {
        setSaving(false);
      }
    }
  };

  const handleAdjustOccupancy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!occShelter) return;
    setOccError(null);

    const parsed = adjustOccupancySchema.safeParse({
      delta: Number(occDelta),
      note: occNote || undefined,
    });
    if (!parsed.success) {
      setOccError(parsed.error.issues[0]?.message || "Invalid occupancy delta.");
      return;
    }

    setOccSaving(true);
    try {
      const res = await fetch(`/api/shelters/${occShelter.id}/occupancy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json();
      if (!res.ok) {
        setOccError(data.error || "Failed to update occupancy.");
        return;
      }
      await fetchShelters();
      setOccShelter(null);
      setOccNote("");
    } catch {
      setOccError("Network error while adjusting occupancy.");
    } finally {
      setOccSaving(false);
    }
  };

  const handleDeactivate = async (s: ShelterRow) => {
    if (!confirm(`Deactivate shelter "${s.name}"? Historical allocations will remain intact.`)) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/shelters/${s.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to deactivate shelter.");
        return;
      }
      await fetchShelters();
    } catch {
      setError("Network error while deactivating shelter.");
    }
  };

  const activeFilters = (districtId ? 1 : 0) + (statusFilter ? 1 : 0) + (search ? 1 : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relief Shelters"
        description="Emergency shelter locations, live capacity, and amenities across Pune Division"
        actions={
          canManage && (
            <Button size="sm" onClick={openAddDialog}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Add shelter</span>
            </Button>
          )
        }
      />

      {error && <ErrorState message={error} onRetry={fetchShelters} />}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Capacity"
          value={formatInteger(stats.totalCapacity)}
          hint={`${filteredShelters.length} active shelter(s)`}
        />
        <StatCard
          label="Occupied Beds"
          value={formatInteger(stats.totalOccupied)}
          hint={
            stats.totalCapacity > 0
              ? `${Math.round((stats.totalOccupied / stats.totalCapacity) * 100)}% utilized`
              : "No capacity"
          }
        />
        <StatCard
          label="Available Beds"
          value={formatInteger(stats.availableBeds)}
          dotLevel="low"
          hint="Open and near-full shelters"
        />
        <StatCard
          label="Near Full / Full"
          value={formatInteger(stats.nearFullCount)}
          dotLevel={stats.nearFullCount > 0 ? "moderate" : "low"}
          hint="85%+ occupancy"
        />
      </div>

      {/* Filters */}
      <FilterBar
        activeCount={activeFilters}
        onClear={() => {
          setDistrictId("");
          setStatusFilter("");
          setSearch("");
        }}
        meta={`${filteredShelters.length} shelter(s)`}
      >
        <Input
          type="text"
          placeholder="Search shelter, taluka, address..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-10 sm:h-9 w-full sm:w-60"
        />
        <select
          aria-label="Filter by district"
          value={districtId}
          onChange={(e) => setDistrictId(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All districts</option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All statuses</option>
          {SHELTER_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st === "near_full" ? "Near Full" : st.charAt(0).toUpperCase() + st.slice(1)}
            </option>
          ))}
        </select>
      </FilterBar>

      {/* Shelters Table */}
      {filteredShelters.length === 0 ? (
        <EmptyState
          message={
            loading
              ? "Loading shelters..."
              : "No shelters match your current filters."
          }
        />
      ) : (
        <DataTable>
          <DataTableHead>
            <tr>
              <DataTableHeaderCell stickyLeft>Shelter</DataTableHeaderCell>
              <DataTableHeaderCell>Taluka / District</DataTableHeaderCell>
              <DataTableHeaderCell>Occupancy</DataTableHeaderCell>
              <DataTableHeaderCell>Status</DataTableHeaderCell>
              <DataTableHeaderCell>Amenities</DataTableHeaderCell>
              <DataTableHeaderCell>Contact</DataTableHeaderCell>
              {canManage && <DataTableHeaderCell>Actions</DataTableHeaderCell>}
            </tr>
          </DataTableHead>
          <tbody>
            {filteredShelters.map((s) => {
              const pct = Math.min(100, Math.round((s.current_occupancy / s.capacity) * 100));
              const barColor =
                s.status === "full"
                  ? "bg-red-600"
                  : s.status === "near_full"
                    ? "bg-amber-500"
                    : s.status === "closed"
                      ? "bg-zinc-400"
                      : "bg-green-600";

              return (
                <DataTableRow key={s.id}>
                  <DataTableCell stickyLeft className="max-w-[260px]">
                    <div className="font-medium text-zinc-900 truncate" title={s.name}>
                      {s.name}
                    </div>
                    <div className="text-xs text-zinc-500 truncate" title={s.address}>
                      {s.address}
                    </div>
                  </DataTableCell>
                  <DataTableCell>
                    <div className="text-zinc-900">{s.talukas?.name || "—"}</div>
                    <div className="text-xs text-zinc-500">
                      {s.talukas?.districts?.name || "—"}
                    </div>
                  </DataTableCell>
                  <DataTableCell className="min-w-[160px]">
                    <div className="flex items-center justify-between text-xs tabular-nums mb-1">
                      <span className="font-medium text-zinc-900">
                        {s.current_occupancy} / {s.capacity}
                      </span>
                      <span className="text-zinc-500">{pct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className={`h-full ${barColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </DataTableCell>
                  <DataTableCell>
                    <StatusBadge status={s.status} />
                  </DataTableCell>
                  <DataTableCell>
                    <div className="flex items-center gap-2 text-zinc-500">
                      <span
                        title={s.has_food ? "Food available" : "No food"}
                        className={s.has_food ? "text-zinc-900" : "text-zinc-300"}
                      >
                        <Utensils className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                      <span
                        title={s.has_water ? "Drinking water available" : "No water"}
                        className={s.has_water ? "text-zinc-900" : "text-zinc-300"}
                      >
                        <Droplets className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                      <span
                        title={s.has_medical ? "Medical aid available" : "No medical aid"}
                        className={s.has_medical ? "text-zinc-900" : "text-zinc-300"}
                      >
                        <HeartPulse className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                    </div>
                  </DataTableCell>
                  <DataTableCell>
                    <div className="text-zinc-900 text-xs font-medium">{s.contact_name}</div>
                    <div className="text-zinc-500 text-xs inline-flex items-center gap-1 tabular-nums">
                      <Phone className="h-3 w-3" strokeWidth={1.75} />
                      <span>{s.contact_phone}</span>
                    </div>
                  </DataTableCell>
                  {canManage && (
                    <DataTableCell>
                      {!scopedSet || scopedSet.has(s.id) ? (
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setOccShelter(s);
                              setOccDelta("10");
                              setOccNote("");
                              setOccError(null);
                            }}
                          >
                            <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span>Occupancy</span>
                          </Button>
                          {canCreateTask && (
                            <Link
                              href={`/dashboard/tasks/new?shelter_id=${encodeURIComponent(s.id)}&taluka_id=${encodeURIComponent(s.taluka_id)}&type=shelter_ops`}
                              className="inline-flex h-7 items-center rounded-[6px] border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                              title="Create task for this shelter"
                            >
                              Task
                            </Link>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${s.name}`}
                            onClick={() => openEditDialog(s)}
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Deactivate ${s.name}`}
                            onClick={() => handleDeactivate(s)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-600" strokeWidth={1.75} />
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-400">Outside scope</span>
                      )}
                    </DataTableCell>
                  )}
                </DataTableRow>
              );
            })}
          </tbody>
        </DataTable>
      )}

      {/* Add / Edit Shelter Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingShelter ? "Edit Shelter" : "Add Relief Shelter"}
        description="Coordinates must lie inside Pune Division bounds (Lat 15.5–19.6, Lon 73.0–76.6)"
      >
        <form onSubmit={handleSubmitForm} className="space-y-4">
          {formError && <ErrorState message={formError} />}

          <div className="space-y-1.5">
            <Label htmlFor="shelter-name">Shelter Name</Label>
            <Input
              id="shelter-name"
              value={fName}
              onChange={(e) => setFName(e.target.value)}
              placeholder="e.g., Zilla Parishad School Camp"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="shelter-taluka">Taluka</Label>
              <select
                id="shelter-taluka"
                value={fTalukaId}
                onChange={(e) => handleTalukaChange(e.target.value)}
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
              <Label htmlFor="shelter-capacity">Capacity (beds)</Label>
              <Input
                id="shelter-capacity"
                type="number"
                min={1}
                value={fCapacity}
                onChange={(e) => setFCapacity(e.target.value)}
                required
              />
            </div>
          </div>

          {!editingShelter && (
            <div className="space-y-1.5">
              <Label htmlFor="shelter-occ">Initial Occupancy</Label>
              <Input
                id="shelter-occ"
                type="number"
                min={0}
                value={fOccupancy}
                onChange={(e) => setFOccupancy(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="shelter-address">Address</Label>
            <Input
              id="shelter-address"
              value={fAddress}
              onChange={(e) => setFAddress(e.target.value)}
              placeholder="Street / landmark / taluka"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="shelter-lat">Latitude</Label>
              <Input
                id="shelter-lat"
                type="number"
                step="0.0001"
                value={fLat}
                onChange={(e) => setFLat(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shelter-lon">Longitude</Label>
              <Input
                id="shelter-lon"
                type="number"
                step="0.0001"
                value={fLon}
                onChange={(e) => setFLon(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="shelter-contact-name">Contact Name</Label>
              <Input
                id="shelter-contact-name"
                value={fContactName}
                onChange={(e) => setFContactName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shelter-contact-phone">Contact Phone</Label>
              <Input
                id="shelter-contact-phone"
                value={fContactPhone}
                onChange={(e) => setFContactPhone(e.target.value)}
                placeholder="+919876543210 or 9876543210"
                required
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-sm text-zinc-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={fHasFood}
                onChange={(e) => setFHasFood(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300"
              />
              <span>Food</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={fHasWater}
                onChange={(e) => setFHasWater(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300"
              />
              <span>Water</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={fHasMedical}
                onChange={(e) => setFHasMedical(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300"
              />
              <span>Medical</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={fClosed}
                onChange={(e) => setFClosed(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300"
              />
              <span>Mark Closed</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : editingShelter ? "Save changes" : "Create shelter"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Update Occupancy Modal */}
      <Modal
        open={Boolean(occShelter)}
        onClose={() => setOccShelter(null)}
        title="Update Shelter Occupancy"
        description={
          occShelter
            ? `${occShelter.name} · Current: ${occShelter.current_occupancy} / ${occShelter.capacity}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAdjustOccupancy} className="space-y-4">
          {occError && <ErrorState message={occError} />}

          <div className="space-y-1.5">
            <Label htmlFor="occ-delta">Change in Occupants (+/-)</Label>
            <Input
              id="occ-delta"
              type="number"
              value={occDelta}
              onChange={(e) => setOccDelta(e.target.value)}
              placeholder="e.g., 15 or -10"
              required
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[-25, -10, -5, 5, 10, 25].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setOccDelta(String(preset))}
                  className="rounded-[6px] border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 tabular-nums"
                >
                  {preset > 0 ? `+${preset}` : preset}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="occ-note">Note (Optional)</Label>
            <Input
              id="occ-note"
              value={occNote}
              onChange={(e) => setOccNote(e.target.value)}
              placeholder="e.g., Bus arrival from flood zone"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
            <Button type="button" variant="outline" onClick={() => setOccShelter(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={occSaving}>
              {occSaving ? "Updating..." : "Apply change"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
