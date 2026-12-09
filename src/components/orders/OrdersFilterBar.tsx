"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  QrCode,
  RotateCcw,
  Search,
  Truck,
  X,
} from "lucide-react";
import type { FormEvent, RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { FULFILLMENT_SEARCH_PLACEHOLDER } from "@/shared/fulfillment-search";
import { DateFilterPopover } from "./DateFilterPopover";

const STATUS_TABS = [
  { label: "Tất cả", value: "" },
  { label: "Chờ sản xuất / QC", value: "RECEIVED" },
  { label: "Sẵn sàng ship", value: "READY_TO_SHIP" },
  { label: "Đang giao", value: "IN_PROCESSING" },
  { label: "Đã xuất kho", value: "SHIPPED" },
  { label: "Đã hủy", value: "CANCELLED" },
] as const;

const SOURCE_CHANNELS = [
  { label: "Tất cả kênh", value: "" },
  { label: "Amazon", value: "AMAZON" },
  { label: "Etsy", value: "ETSY" },
  { label: "Manual", value: "MANUAL" },
  { label: "Khác", value: "UNKNOWN" },
] as const;

export function OrdersFilterBar({
  status,
  onStatusChange,
  searchInput,
  onSearchInputChange,
  pendingVp,
  onPendingVpChange,
  hasShipmentError,
  onHasShipmentErrorChange,
  sortOrder,
  onSortOrderChange,
  fromDate,
  toDate,
  onDateChange,
  sourceChannel,
  onSourceChannelChange,
  onResetFilters,
  onRefresh,
  onExport,
  isExporting,
  selectedCount,
  canQc,
  barcodeInput,
  onBarcodeInputChange,
  onBarcodeSubmit,
  isScanning,
  barcodeInputRef,
}: {
  status: string;
  onStatusChange: (value: string) => void;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  pendingVp: boolean;
  onPendingVpChange: (value: boolean) => void;
  hasShipmentError: boolean;
  onHasShipmentErrorChange: (value: boolean) => void;
  sortOrder: "asc" | "desc";
  onSortOrderChange: (value: "asc" | "desc") => void;
  fromDate: string;
  toDate: string;
  onDateChange: (from: string, to: string) => void;
  sourceChannel: string;
  onSourceChannelChange: (value: string) => void;
  onResetFilters: () => void;
  onRefresh: () => void;
  onExport: () => void;
  isExporting: boolean;
  selectedCount: number;
  canQc: boolean;
  barcodeInput: string;
  onBarcodeInputChange: (value: string) => void;
  onBarcodeSubmit: (event: FormEvent) => void;
  isScanning: boolean;
  barcodeInputRef: RefObject<HTMLInputElement | null>;
}) {
  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      status ||
      pendingVp ||
      hasShipmentError ||
      sourceChannel ||
      fromDate ||
      toDate,
  );

  return (
    <div className="space-y-3">
      {/* Unified Polaris Search & Filter Card */}
      <div className="rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        {/* Top Row: Status Tabs + Export / Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-xl border-b border-[#e1e3e5] px-4">
          <div className="flex gap-1 overflow-x-auto py-2">
            {STATUS_TABS.map((tab) => {
              const active = status === tab.value && !pendingVp;
              return (
                <button
                  className={cn(
                    "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs transition-colors",
                    active
                      ? "bg-[#e3f1df] font-semibold text-[#004c3f]"
                      : "font-medium text-[#6d7175] hover:bg-[#f6f6f7] hover:text-[#202223]",
                  )}
                  key={tab.value}
                  onClick={() => onStatusChange(tab.value)}
                  type="button"
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 py-2">
            <Button
              disabled={isExporting}
              isLoading={isExporting}
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={onExport}
              size="sm"
              variant="secondary"
            >
              {selectedCount > 0 ? `Xuất (${selectedCount})` : "Xuất Excel"}
            </Button>
            <Button
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={onRefresh}
              size="sm"
              variant="secondary"
            >
              Làm mới
            </Button>
          </div>
        </div>

        {/* Bottom Row: Search Input + Faceted Pill Filters */}
        <div className="flex flex-col gap-2.5 rounded-b-xl bg-[#f6f6f7]/60 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6d7175]" />
            <input
              aria-label="Tìm kiếm đơn hàng"
              className="h-9 w-full rounded-lg border border-[#c9cccf] bg-white pl-9 pr-8 text-xs text-[#202223] placeholder:text-[#8c9196] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060]"
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder={FULFILLMENT_SEARCH_PLACEHOLDER}
              value={searchInput}
            />
            {searchInput && (
              <button
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6d7175] hover:text-[#202223]"
                onClick={() => onSearchInputChange("")}
                type="button"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Pill Toggle: Chờ gửi vận đơn */}
            <button
              aria-pressed={pendingVp}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                pendingVp
                  ? "border-[#008060] bg-[#e3f1df] font-semibold text-[#004c3f]"
                  : "border-[#c9cccf] bg-white text-[#4a4a4a] hover:bg-[#f6f6f7]",
              )}
              onClick={() => onPendingVpChange(!pendingVp)}
              type="button"
            >
              <Truck className="h-3.5 w-3.5" />
              Chờ gửi vận đơn
            </button>

            {/* Pill Toggle: Có lỗi vận đơn */}
            <button
              aria-pressed={hasShipmentError}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                hasShipmentError
                  ? "border-[#d72c0d] bg-[#fed3d1] font-semibold text-[#7a1c0a]"
                  : "border-[#c9cccf] bg-white text-[#4a4a4a] hover:bg-[#f6f6f7]",
              )}
              onClick={() => onHasShipmentErrorChange(!hasShipmentError)}
              type="button"
            >
              <AlertCircle className="h-3.5 w-3.5" />
              Lỗi vận đơn
            </button>

            <DateFilterPopover
              fromDate={fromDate}
              onChange={onDateChange}
              toDate={toDate}
            />

            <select
              aria-label="Lọc theo kênh bán"
              className="h-8 rounded-lg border border-[#c9cccf] bg-white px-2.5 text-xs font-medium text-[#202223] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060]"
              onChange={(e) => onSourceChannelChange(e.target.value)}
              value={sourceChannel}
            >
              {SOURCE_CHANNELS.map((ch) => (
                <option key={ch.value} value={ch.value}>
                  {ch.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Sắp xếp theo thời gian nhận đơn"
              className="h-8 rounded-lg border border-[#c9cccf] bg-white px-2.5 text-xs font-medium text-[#202223] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060]"
              onChange={(e) => onSortOrderChange(e.target.value as "asc" | "desc")}
              value={sortOrder}
            >
              <option value="desc">Mới nhất</option>
              <option value="asc">Cũ nhất</option>
            </select>

            {hasActiveFilters && (
              <button
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#d72c0d] hover:bg-[#fed3d1]/50"
                onClick={onResetFilters}
                type="button"
              >
                <X className="h-3.5 w-3.5" />
                Xóa lọc
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Compact QC Barcode Scan Strip */}
      {canQc && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[#aee9d1] bg-[#e3f1df]/60 px-3.5 py-2"
          onSubmit={onBarcodeSubmit}
        >
          <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[#004c3f]">
            <QrCode className="h-4 w-4 text-[#008060]" />
            <span>Quét mã QC:</span>
          </div>
          <input
            ref={barcodeInputRef}
            className="h-8 min-w-[200px] flex-1 max-w-xs rounded-lg border border-[#8cdbb9] bg-white px-2.5 font-mono text-xs text-[#202223] placeholder:text-[#8c9196] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060]"
            disabled={isScanning}
            onChange={(e) => onBarcodeInputChange(e.target.value)}
            placeholder="Quét barcode hoặc nhập mã đơn (#...)..."
            value={barcodeInput}
          />
          <Button
            disabled={!barcodeInput.trim() || isScanning}
            isLoading={isScanning}
            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
            size="sm"
            type="submit"
            variant="primary"
          >
            QC Pass
          </Button>
        </form>
      )}
    </div>
  );
}
