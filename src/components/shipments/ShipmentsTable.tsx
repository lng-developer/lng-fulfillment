"use client";

import { FULFILLMENT_SEARCH_PLACEHOLDER } from "@/shared/fulfillment-search";
import { TWINKLPRINT } from "@/shared/twinklprint";

import { ExternalLink, RefreshCw, RotateCcw, Truck } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FilterBar, FilterSelect, SearchInput } from "@/components/ui/FilterBar";
import { HoverCopy } from "@/components/ui/HoverCopy";
import { LoadingSkeleton } from "@/components/ui/LoadingSkeleton";
import {
  CARRIER_UI_ADAPTERS,
  getCarrierAdapterByCode,
  getCarrierDisplayName,
  getDefaultShippingMethod,
} from "@/components/orders/adapters/carrierActionAdapter";
import { ShipmentHistory, ShipmentStatus } from "./ShipmentHistory";
import { getErrorMessage } from "@/lib/api/base";
import {
  getShipments,
  syncEtsyTrackingBatch,
  syncTrackingBatch,
} from "@/lib/api/shipments";
import { can, type Role } from "@/lib/rbac";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { ShipmentListItem } from "@/types/shipments";

const SHIPMENT_STATUSES = [
  { label: "Tất cả trạng thái", value: "" },
  { label: "Đang vận chuyển (In transit)", value: "IN_TRANSIT" },
  { label: "Đã giao (Delivered)", value: "DELIVERED" },
  { label: "Đã tạo nhãn (Created)", value: "CREATED" },
  { label: "Chờ tracking / vận chuyển", value: "TRACKING_PENDING" },
  { label: "Bất thường (Exception)", value: "EXCEPTION" },
  { label: "Đã hủy", value: "CANCELLED" },
];

const CARRIER_TABS = [
  { label: "Tất cả hãng", value: "" },
  ...CARRIER_UI_ADAPTERS.map((adapter) => ({
    label: adapter.displayName,
    value: adapter.carrierCode,
  })),
];

export function ShipmentsTable({
  onShipmentSelect,
  role,
  reloadKey: externalReloadKey = 0,
}: {
  onShipmentSelect: (shipmentId: string) => void;
  role: Role;
  reloadKey?: number;
}) {
  const [shipments, setShipments] = useState<ShipmentListItem[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState("");
  const [carrierFilter, setCarrierFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [isBatchSyncing, setIsBatchSyncing] = useState(false);
  const [isEtsySyncing, setIsEtsySyncing] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadShipments() {
      setIsLoading(true);
      setError(null);

      try {
        const response = await getShipments(
          {
            page,
            pageSize: 20,
            groupByOrder: true,
            carrierCode: carrierFilter || undefined,
            search,
            status,
            sortBy: "createdAt",
            sortOrder: "desc",
          },
          controller.signal,
        );

        if (controller.signal.aborted) {
          return;
        }

        // Grouped results normally include only earlier attempts in history.
        setShipments(response.data.map((shipment) =>
          shipment.status === "CANCELLED" && shipment.trackingNumber
            ? {
                ...shipment,
                trackingNumber: null,
                carrierShipmentId: shipment.carrierShipmentId === shipment.trackingNumber ? null : shipment.carrierShipmentId,
                history: [shipment, ...(shipment.history ?? [])],
              }
            : shipment,
        ));
        setExpandedHistory({});
        setPagination({
          page: response.pagination.page,
          pageSize: response.pagination.pageSize,
          totalItems: response.pagination.totalItems,
          totalPages: response.pagination.totalPages,
        });
      } catch (loadError) {
        if (controller.signal.aborted) {
          return;
        }

        setError(getErrorMessage(loadError));
        setShipments([]);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    loadShipments();

    return () => controller.abort();
  }, [externalReloadKey, page, reloadKey, search, status, carrierFilter]);

  const filteredShipments = shipments;

  const activeCarrierAdapter = getCarrierAdapterByCode(carrierFilter);

  async function handleCarrierSync() {
    setIsBatchSyncing(true);
    try {
      const result = await syncTrackingBatch(carrierFilter || undefined);
      toastSuccess(
        activeCarrierAdapter?.formatSyncResult?.(result) ??
          `Đồng bộ hãng thành công: ${result.synced} / ${result.attempted} vận đơn đã cập nhật.`,
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      setIsBatchSyncing(false);
    }
  }

  async function handleEtsySync() {
    setIsEtsySyncing(true);
    try {
      const result = await syncEtsyTrackingBatch();
      toastSuccess(
        `Đồng bộ Etsy: ${result.portalSynced} / ${result.attempted} đơn cập nhật mã tracking thành công.`,
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      setIsEtsySyncing(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Carrier Tabs + Filter Bar (Shared Polaris FilterBar) */}
      <FilterBar
        rightSlot={
          <div className="flex items-center gap-3">
            {(search || status) && (
              <span className="hidden text-[11px] text-[#6d7175] lg:inline">
                Tìm trong lịch sử; hiển thị vận đơn mới nhất của mỗi đơn.
              </span>
            )}
            <FilterSelect
              ariaLabel="Lọc theo trạng thái vận đơn"
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={SHIPMENT_STATUSES}
              value={status}
            />
          </div>
        }
        topSlot={
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f2f4] px-4">
            <div className="flex min-w-0 max-w-full gap-5 overflow-x-auto overflow-y-hidden">
              {CARRIER_TABS.map((tab) => {
                const active = carrierFilter === tab.value;
                return (
                  <button
                    aria-pressed={active}
                    className={cn(
                      "shrink-0 whitespace-nowrap border-b-2 py-3 text-xs font-medium transition-colors hover:text-[#202223]",
                      active
                        ? "border-[#008060] font-semibold text-[#008060]"
                        : "border-transparent text-[#6d7175]",
                    )}
                    key={tab.value}
                    onClick={() => { setCarrierFilter(tab.value); setPage(1); }}
                    type="button"
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 py-2">
              {can.syncTracking(role) && (
                <>
                  {carrierFilter !== TWINKLPRINT ? (
                    <Button
                      isLoading={isBatchSyncing}
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                      onClick={handleCarrierSync}
                      size="sm"
                      variant="secondary"
                    >
                      {activeCarrierAdapter ? `Đồng bộ ${activeCarrierAdapter.displayName}` : "Đồng bộ hãng"}
                    </Button>
                  ) : null}
                  <Button
                    isLoading={isEtsySyncing}
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                    onClick={handleEtsySync}
                    size="sm"
                    variant="primary"
                  >
                    Đồng bộ Etsy
                  </Button>
                </>
              )}
              <Button
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => setReloadKey((k) => k + 1)}
                size="sm"
                variant="ghost"
              >
                Làm mới
              </Button>
            </div>
          </div>
        }
      >
        <SearchInput
          ariaLabel="Tìm kiếm vận đơn"
          className="max-w-md"
          onChange={setSearchInput}
          placeholder={FULFILLMENT_SEARCH_PLACEHOLDER}
          value={searchInput}
        />
      </FilterBar>

      {/* Shipments Data Table */}
      {isLoading ? (
        <LoadingSkeleton />
      ) : error ? (
        <ErrorState message={error} retry={() => setReloadKey((k) => k + 1)} />
      ) : filteredShipments.length === 0 ? (
        <EmptyState
          description="Không tìm thấy vận đơn nào phù hợp với bộ lọc."
          heading="Chưa có vận đơn"
          icon={<Truck className="h-6 w-6" />}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#e1e3e5] text-left">
              <thead className="bg-[#f6f6f7] text-[11px] font-semibold uppercase tracking-wider text-[#6d7175]">
                <tr>
                  <th className="px-3.5 py-2.5">Đơn & Vận đơn</th>
                  <th className="px-3.5 py-2.5">Hãng & Dịch vụ</th>
                  <th className="px-3.5 py-2.5">Mã Tracking</th>
                  <th className="px-3.5 py-2.5 text-center">Trạng thái</th>
                  <th className="px-3.5 py-2.5">Ngày gửi / Tạo</th>
                  <th className="px-3.5 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f2f4] text-xs text-[#4a4a4a]">
                {filteredShipments.map((shipment) => (
                  <Fragment key={shipment.orderId}>
                  <tr
                    className="cursor-pointer transition-colors hover:bg-[#f6f6f7]"
                    key={shipment.id}
                    onClick={() => onShipmentSelect(shipment.id)}
                  >
                    {/* Order & Shipment IDs */}
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      {(shipment.orderNumber ?? shipment.externalOrderId) ? (
                        <HoverCopy
                          align="left"
                          copyLabel="Sao chép mã đơn"
                          copyValue={(shipment.orderNumber ?? shipment.externalOrderId)!}
                        >
                          <span className="font-mono font-bold text-[#202223]">
                            #{shipment.orderNumber ?? shipment.externalOrderId}
                          </span>
                        </HoverCopy>
                      ) : (
                        <span className="font-mono font-bold text-[#202223]">
                          #{shipment.id}
                        </span>
                      )}
                      <span className="block max-w-[180px] truncate font-mono text-[11px] text-[#8c9196]">
                        {shipment.carrierShipmentId ?? shipment.id}
                      </span>
                    </td>

                    {/* Carrier, Service & Channel */}
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="text-xs font-bold text-[#202223]">
                          {shipment.carrierName ?? getCarrierDisplayName(shipment.carrierCode)}
                        </span>
                        {(shipment.carrierAccountId === "cmwjc0l9q0001iq1sse3mzemj" || shipment.labelUrl?.includes(".stg.")) ? (
                          <span className="rounded border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                            STAGING
                          </span>
                        ) : (
                          <span className="rounded border border-[#aee9d1] bg-[#e3f1df] px-1.5 py-0.5 text-[9px] font-semibold text-[#004c3f]">
                            PROD
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[11px] text-[#6d7175]">
                        <span className="font-mono font-medium text-[#4a4a4a]">
                          {shipment.shippingMethod ?? getDefaultShippingMethod(shipment.carrierCode, shipment.carrierName)}
                        </span>
                        {shipment.sourceChannel && (
                          <span className="text-[10px] uppercase text-[#8c9196]">
                            · {shipment.sourceChannel}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Tracking */}
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      {shipment.trackingNumber ? (
                        <HoverCopy copyLabel="Sao chép tracking" copyValue={shipment.trackingNumber}>
                          <span className="font-mono text-[11px] font-bold text-[#004c3f]">
                            {shipment.trackingNumber}
                          </span>
                        </HoverCopy>
                      ) : (
                        <span className="text-xs text-[#8c9196]">{shipment.status === "CANCELLED" ? "—" : "Chờ tracking"}</span>
                      )}
                    </td>

                    {/* Status & Portal Sync */}
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-center">
                      <div className="inline-flex flex-col items-center gap-1">
                        <ShipmentStatus shipment={shipment} />
                        {shipment.portalTrackingSyncState === "SYNCED" ? (
                          <span className="rounded-full border border-[#aee9d1] bg-[#e3f1df] px-2 py-0.5 text-[10px] font-semibold text-[#004c3f]">
                            Đã sync Etsy
                          </span>
                        ) : shipment.portalTrackingSyncState === "FAILED" ? (
                          <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                            Lỗi sync
                          </span>
                        ) : null}
                      </div>
                    </td>

                    {/* Ship Date & Created Time */}
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <span className="block font-mono text-[11px] font-semibold text-[#202223]">
                        {shipment.actualShipAt ? formatAmazonDate(shipment.actualShipAt) : "Chưa gửi"}
                      </span>
                      <span className="block text-[10px] text-[#8c9196]">
                        Tạo: {formatDate(shipment.createdAt)}
                      </span>
                    </td>

                    {/* Actions */}
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {shipment.labelUrl && shipment.status !== "CANCELLED" && (
                          <a
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#c9cccf] bg-white px-2.5 text-[11px] font-medium text-[#4a4a4a] shadow-sm hover:bg-[#f6f6f7] hover:text-[#202223]"
                            href={shipment.labelUrl}
                            rel="noreferrer"
                            target="_blank"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Nhãn in
                          </a>
                        )}
                        {!!shipment.history?.length && (
                          <button type="button" aria-expanded={!!expandedHistory[shipment.orderId]} aria-controls={`history-${shipment.orderId}`}
                            className="h-7 rounded-md border border-[#c9cccf] bg-white px-2 text-[11px] font-medium text-[#4a4a4a] hover:bg-[#f6f6f7] focus-visible:ring-2 focus-visible:ring-[#008060]"
                            onClick={() => setExpandedHistory(current => ({...current, [shipment.orderId]: !current[shipment.orderId]}))}>
                            Lịch sử ({shipment.history.length})
                          </button>
                        )}
                        <Button
                          onClick={() => onShipmentSelect(shipment.id)}
                          size="sm"
                          variant="ghost"
                        >
                          Hành trình
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {expandedHistory[shipment.orderId] && !!shipment.history?.length && (
                    <tr id={`history-${shipment.orderId}`}><td colSpan={6} className="bg-[#f6f6f7]">
                      <ShipmentHistory shipments={shipment.history} onSelect={onShipmentSelect} />
                    </td></tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* Table Footer */}
          <div className="flex flex-col gap-3 border-t border-[#e1e3e5] bg-[#f6f6f7] px-4 py-2.5 text-xs text-[#6d7175] sm:flex-row sm:items-center sm:justify-between">
            <span>
              Hiển thị{" "}
              <span className="font-semibold text-[#202223]">
                {(pagination.page - 1) * pagination.pageSize + 1}
              </span>
              –
              <span className="font-semibold text-[#202223]">
                {Math.min(pagination.page * pagination.pageSize, pagination.totalItems)}
              </span>{" "}
              trong{" "}
              <span className="font-semibold text-[#202223]">
                {pagination.totalItems}
              </span>{" "}
              đơn hàng
            </span>
            <div className="flex items-center gap-2">
              <Button
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                size="sm"
                variant="secondary"
              >
                Trước
              </Button>
              <span className="text-xs text-[#4a4a4a]">
                Trang {pagination.page} / {pagination.totalPages || 1}
              </span>
              <Button
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                size="sm"
                variant="secondary"
              >
                Sau
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function formatAmazonDate(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toISOString().slice(0, 10);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("vi-VN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
