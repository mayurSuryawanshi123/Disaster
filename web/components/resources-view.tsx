"use client";

import * as React from "react";
import { PackagePlus, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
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
import { formatDateTimeIST, formatInteger } from "@/lib/format";
import {
  LOW_STOCK_THRESHOLD,
  RESOURCE_CATEGORIES,
  RESOURCE_CATEGORY_LABELS,
  ResourceCategory,
  adjustStockSchema,
} from "@/lib/resources";
import { UserRole } from "@/lib/rbac";

export interface ResourceTypeRow {
  id: string;
  name: string;
  unit: string;
  category: ResourceCategory;
}

export interface ResourceStockRow {
  id: string;
  resource_type_id: string;
  taluka_id: string;
  quantity_available: number;
  updated_at: string;
  resource_types: ResourceTypeRow | null;
  talukas: {
    id: string;
    name: string;
    district_id: string;
    districts: { id: string; name: string } | null;
  } | null;
}

interface ResourcesViewProps {
  initialTypes: ResourceTypeRow[];
  initialStock: ResourceStockRow[];
  talukas: Array<{ id: string; name: string; district_id: string }>;
  districts: Array<{ id: string; name: string }>;
  userRole: UserRole;
}

export function ResourcesView({
  initialTypes,
  initialStock,
  talukas,
  districts,
  userRole,
}: ResourcesViewProps) {
  const canManage = userRole === "authority" || userRole === "admin";
  const [resourceTypes, setResourceTypes] = React.useState<ResourceTypeRow[]>(initialTypes);
  const [stock, setStock] = React.useState<ResourceStockRow[]>(initialStock);
  const [talukaFilter, setTalukaFilter] = React.useState("");
  const [districtFilter, setDistrictFilter] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("");
  const [lowStockOnly, setLowStockOnly] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Stock adjustment modal
  const [modalOpen, setModalOpen] = React.useState(false);
  const [mTypeId, setMTypeId] = React.useState(initialTypes[0]?.id || "");
  const [mTalukaId, setMTalukaId] = React.useState(talukas[0]?.id || "");
  const [mMode, setMMode] = React.useState<"add" | "remove" | "set">("add");
  const [mQty, setMQty] = React.useState("50");
  const [mReason, setMReason] = React.useState("");
  const [mError, setMError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const fetchResources = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/resources", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load resource inventory.");
        return;
      }
      setResourceTypes(data.resourceTypes || []);
      setStock(data.stock || []);
    } catch {
      setError("Network error while loading resources.");
    }
  }, []);

  const visibleTalukas = React.useMemo(() => {
    if (!districtFilter) return talukas;
    return talukas.filter((t) => t.district_id === districtFilter);
  }, [talukas, districtFilter]);

  const filteredStock = React.useMemo(() => {
    return stock.filter((s) => {
      if (talukaFilter && s.taluka_id !== talukaFilter) return false;
      if (districtFilter && s.talukas?.district_id !== districtFilter) return false;
      if (categoryFilter && s.resource_types?.category !== categoryFilter) return false;
      if (lowStockOnly && s.quantity_available >= LOW_STOCK_THRESHOLD) return false;
      return true;
    });
  }, [stock, talukaFilter, districtFilter, categoryFilter, lowStockOnly]);

  const groupedByType = React.useMemo(() => {
    const map = new Map<
      string,
      { type: ResourceTypeRow; total: number; rows: ResourceStockRow[] }
    >();

    for (const rt of resourceTypes) {
      if (categoryFilter && rt.category !== categoryFilter) continue;
      map.set(rt.id, { type: rt, total: 0, rows: [] });
    }

    for (const row of filteredStock) {
      const entry = map.get(row.resource_type_id);
      if (entry) {
        entry.rows.push(row);
        entry.total += row.quantity_available;
      }
    }

    return Array.from(map.values()).filter(
      (group) =>
        (!talukaFilter && !districtFilter && !lowStockOnly) || group.rows.length > 0
    );
  }, [resourceTypes, filteredStock, categoryFilter, talukaFilter, districtFilter, lowStockOnly]);

  const summary = React.useMemo(() => {
    let totalUnits = 0;
    let lowCount = 0;
    let outCount = 0;
    for (const s of filteredStock) {
      totalUnits += s.quantity_available;
      if (s.quantity_available === 0) outCount += 1;
      if (s.quantity_available < LOW_STOCK_THRESHOLD) lowCount += 1;
    }
    return {
      typesCount: resourceTypes.length,
      totalUnits,
      lowCount,
      outCount,
    };
  }, [filteredStock, resourceTypes.length]);

  const openAdjustModal = (presetTypeId?: string, presetTalukaId?: string) => {
    setMTypeId(presetTypeId || resourceTypes[0]?.id || "");
    setMTalukaId(presetTalukaId || talukaFilter || talukas[0]?.id || "");
    setMMode("add");
    setMQty("50");
    setMReason("");
    setMError(null);
    setModalOpen(true);
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMError(null);

    const parsed = adjustStockSchema.safeParse({
      resource_type_id: mTypeId,
      taluka_id: mTalukaId,
      mode: mMode,
      quantity: Number(mQty),
      reason: mReason,
    });

    if (!parsed.success) {
      setMError(parsed.error.issues[0]?.message || "Validation failed.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json();
      if (!res.ok) {
        setMError(data.error || "Failed to adjust stock.");
        return;
      }
      await fetchResources();
      setModalOpen(false);
    } catch {
      setMError("Network error while updating stock.");
    } finally {
      setSaving(false);
    }
  };

  const activeFilters =
    (districtFilter ? 1 : 0) +
    (talukaFilter ? 1 : 0) +
    (categoryFilter ? 1 : 0) +
    (lowStockOnly ? 1 : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relief Resource Inventory"
        description={`Stock levels by resource type and storage taluka (low-stock threshold: < ${LOW_STOCK_THRESHOLD} units)`}
        actions={
          canManage && (
            <Button size="sm" onClick={() => openAdjustModal()}>
              <PackagePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Add / Adjust stock</span>
            </Button>
          )
        }
      />

      {error && <ErrorState message={error} onRetry={fetchResources} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Resource Types"
          value={formatInteger(summary.typesCount)}
          hint="Standard relief categories"
        />
        <StatCard
          label="Total Available Units"
          value={formatInteger(summary.totalUnits)}
          hint={`${filteredStock.length} stock depot record(s)`}
        />
        <StatCard
          label="Low Stock Depots"
          value={formatInteger(summary.lowCount)}
          dotLevel={summary.lowCount > 0 ? "high" : "low"}
          hint={`Under ${LOW_STOCK_THRESHOLD} units`}
        />
        <StatCard
          label="Out of Stock"
          value={formatInteger(summary.outCount)}
          dotLevel={summary.outCount > 0 ? "critical" : "low"}
          hint="0 units remaining"
        />
      </div>

      <FilterBar
        activeCount={activeFilters}
        onClear={() => {
          setDistrictFilter("");
          setTalukaFilter("");
          setCategoryFilter("");
          setLowStockOnly(false);
        }}
        meta={`${filteredStock.length} depot record(s)`}
      >
        <select
          aria-label="Filter by district"
          value={districtFilter}
          onChange={(e) => {
            setDistrictFilter(e.target.value);
            setTalukaFilter("");
          }}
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
          aria-label="Filter by taluka"
          value={talukaFilter}
          onChange={(e) => setTalukaFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All talukas</option>
          {visibleTalukas.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All categories</option>
          {RESOURCE_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {RESOURCE_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-sm text-zinc-700 cursor-pointer">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300"
          />
          <span>Low stock only (&lt; {LOW_STOCK_THRESHOLD})</span>
        </label>
      </FilterBar>

      {groupedByType.length === 0 ? (
        <EmptyState message="No resource stock records match the selected filters." />
      ) : (
        <div className="space-y-4">
          {groupedByType.map(({ type, total, rows }) => (
            <div
              key={type.id}
              className="rounded-[8px] border border-zinc-200 bg-white overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-semibold text-zinc-900">{type.name}</span>
                  <span className="rounded-[6px] border border-zinc-200 bg-white px-2 py-0.5 text-xs font-medium text-zinc-600">
                    {RESOURCE_CATEGORY_LABELS[type.category]}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-zinc-600 tabular-nums">
                    Total:{" "}
                    <strong className="font-semibold text-zinc-900">
                      {formatInteger(total)} {type.unit}
                    </strong>
                  </span>
                  {canManage && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openAdjustModal(type.id)}
                    >
                      Adjust
                    </Button>
                  )}
                </div>
              </div>

              {rows.length === 0 ? (
                <div className="px-4 py-3 text-xs text-zinc-500">
                  No stock recorded in any taluka yet.
                </div>
              ) : (
                <DataTable className="border-0 rounded-none">
                  <DataTableHead>
                    <tr>
                      <DataTableHeaderCell>Storage Taluka</DataTableHeaderCell>
                      <DataTableHeaderCell>District</DataTableHeaderCell>
                      <DataTableHeaderCell numeric>Available</DataTableHeaderCell>
                      <DataTableHeaderCell>Stock Status</DataTableHeaderCell>
                      <DataTableHeaderCell>Updated</DataTableHeaderCell>
                      {canManage && <DataTableHeaderCell>Action</DataTableHeaderCell>}
                    </tr>
                  </DataTableHead>
                  <tbody>
                    {rows.map((r) => {
                      const isLow = r.quantity_available < LOW_STOCK_THRESHOLD;
                      const isOut = r.quantity_available === 0;
                      return (
                        <DataTableRow key={r.id}>
                          <DataTableCell className="font-medium text-zinc-900">
                            {r.talukas?.name || "—"}
                          </DataTableCell>
                          <DataTableCell className="text-zinc-600">
                            {r.talukas?.districts?.name || "—"}
                          </DataTableCell>
                          <DataTableCell numeric className="font-medium text-zinc-900">
                            {formatInteger(r.quantity_available)} {type.unit}
                          </DataTableCell>
                          <DataTableCell>
                            {isOut ? (
                              <span className="inline-flex items-center gap-1 rounded-[6px] border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                                <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                                <span>Out of stock</span>
                              </span>
                            ) : isLow ? (
                              <span className="inline-flex items-center gap-1 rounded-[6px] border border-orange-200 bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">
                                <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                                <span>Low stock</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                                <span className="h-1.5 w-1.5 rounded-full bg-green-600" />
                                <span>Adequate</span>
                              </span>
                            )}
                          </DataTableCell>
                          <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                            {formatDateTimeIST(r.updated_at)} IST
                          </DataTableCell>
                          {canManage && (
                            <DataTableCell>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openAdjustModal(type.id, r.taluka_id)}
                              >
                                Adjust
                              </Button>
                            </DataTableCell>
                          )}
                        </DataTableRow>
                      );
                    })}
                  </tbody>
                </DataTable>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add / Adjust Stock Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add or Adjust Resource Stock"
        description="Every stock adjustment requires a reason and is permanently recorded in audit_logs."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          {mError && <ErrorState message={mError} />}

          <div className="space-y-1.5">
            <Label htmlFor="stock-resource">Resource Type</Label>
            <select
              id="stock-resource"
              value={mTypeId}
              onChange={(e) => setMTypeId(e.target.value)}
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
            <Label htmlFor="stock-taluka">Storage Taluka</Label>
            <select
              id="stock-taluka"
              value={mTalukaId}
              onChange={(e) => setMTalukaId(e.target.value)}
              className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
            >
              {talukas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="stock-mode">Adjustment Type</Label>
              <select
                id="stock-mode"
                value={mMode}
                onChange={(e) => setMMode(e.target.value as "add" | "remove" | "set")}
                className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
              >
                <option value="add">Add stock (+)</option>
                <option value="remove">Remove stock (-)</option>
                <option value="set">Set exact count</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="stock-qty">Quantity</Label>
              <Input
                id="stock-qty"
                type="number"
                min={mMode === "set" ? 0 : 1}
                value={mQty}
                onChange={(e) => setMQty(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="stock-reason">Reason (Required)</Label>
            <textarea
              id="stock-reason"
              rows={2}
              value={mReason}
              onChange={(e) => setMReason(e.target.value)}
              placeholder="e.g., Received NDRF supply truck batch #42 or damaged goods write-off"
              required
              className="flex w-full rounded-[8px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save adjustment"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
