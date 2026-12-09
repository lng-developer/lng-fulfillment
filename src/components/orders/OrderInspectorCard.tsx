"use client";

import { useState } from "react";
import {
  Clock,
  ExternalLink,
  MapPin,
  Package,
  Phone,
  Printer,
  RotateCcw,
  Truck,
  User,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { cn } from "@/lib/utils";
import type { OrderDetail, OrderListItem } from "@/types/orders";
import { toOrderInspectorViewModel } from "./presenters/orderPresenter";

type InspectorTab = "pack" | "items" | "timeline";

export function OrderInspectorCard({
  order,
  detail,
  isLoading,
  canShip,
  canCancel,
  onShip,
  onPrintLabel,
  onViewShipment,
  onCancel,
  onReset,
}: {
  order: OrderListItem;
  detail: OrderDetail | null;
  isLoading: boolean;
  canShip: boolean;
  canCancel: boolean;
  onShip: () => void;
  onPrintLabel: () => void;
  onViewShipment: (shipmentId: string) => void;
  onCancel: () => void;
  onReset: () => void;
}) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("pack");
  const vm = toOrderInspectorViewModel(order, detail);

  const tabs: Array<{ id: InspectorTab; label: string }> = [
    { id: "pack", label: "Đóng hàng" },
    { id: "items", label: `Sản phẩm (${vm.items.length})` },
    { id: "timeline", label: "Hành trình" },
  ];

  return (
    <aside
      aria-label="Chi tiết nhanh đơn hàng"
      className="sticky top-[72px] flex flex-col gap-3.5 rounded-xl border border-[#e1e3e5] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-[#f1f2f4] pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6d7175]">
            <span>Đơn hàng đang chọn</span>
            {isLoading && <span className="text-[10px] font-normal">· Đang tải</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="truncate font-mono text-sm font-bold text-[#202223]">
              {vm.displayOrderNumber}
            </span>
            <CopyButton value={vm.displayOrderNumber} />
          </div>
          <div className="mt-0.5 truncate text-xs text-[#6d7175]">
            {vm.shopLabel} · #{vm.externalOrderId}
          </div>
        </div>
        <StatusBadge status={vm.status} />
      </div>

      {/* Segmented Polaris Tabs */}
      <div
        className="grid grid-cols-3 gap-1 rounded-lg bg-[#f1f2f4] p-1"
        role="tablist"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              aria-selected={active}
              className={cn(
                "rounded-md px-2 py-1.5 text-xs font-medium transition-all",
                active
                  ? "bg-white font-semibold text-[#202223] shadow-sm"
                  : "text-[#6d7175] hover:text-[#202223]",
              )}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              type="button"
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Packing & Carrier */}
      {activeTab === "pack" && (
        <div className="space-y-3 text-xs">
          <div className="rounded-lg bg-[#f6f6f7] p-3">
            <div className="flex items-center gap-1.5 font-semibold text-[#202223]">
              <User className="h-3.5 w-3.5 text-[#6d7175]" />
              <span>{vm.recipientName}</span>
            </div>
            {vm.recipientPhone && (
              <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-[#4a4a4a]">
                <Phone className="h-3 w-3 text-[#6d7175]" />
                <span>{vm.recipientPhone}</span>
              </div>
            )}
            <div className="mt-1 flex items-start gap-1.5 text-[#6d7175]">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{vm.destination}</span>
            </div>
            {vm.shippingService && (
              <div className="mt-2 inline-block rounded bg-[#e3f1df] px-2 py-0.5 text-[11px] font-semibold text-[#004c3f]">
                {vm.shippingService}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#e1e3e5] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-[#202223]">
                <Truck className="h-3.5 w-3.5 text-[#008060]" />
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                    vm.carrier.pillClass,
                  )}
                >
                  {vm.carrier.label}
                </span>
              </span>
              {vm.shipmentStatus && (
                <StatusBadge status={vm.shipmentStatus} showDot={false} />
              )}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 font-mono text-xs text-[#202223]">
              <span className="truncate">
                {vm.trackingNumber ?? "Chưa có mã tracking"}
              </span>
              {vm.trackingNumber && <CopyButton value={vm.trackingNumber} />}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Items & QC */}
      {activeTab === "items" && (
        <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5 text-xs">
          {vm.items.map((item) => (
            <div
              className="rounded-lg border border-[#e1e3e5] p-2.5"
              key={item.id}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-mono font-semibold text-[#202223]">
                  <Package className="h-3.5 w-3.5 text-[#6d7175]" />
                  {item.sku}
                </span>
                <span className="font-mono font-bold text-[#008060]">
                  ×{item.quantity}
                </span>
              </div>
              <div className="mt-1 line-clamp-2 text-[#4a4a4a]">{item.title}</div>
              {(item.variant || item.productionStatus || item.weight) && (
                <div className="mt-1.5 flex flex-wrap gap-1 text-[11px] text-[#6d7175]">
                  {item.variant && (
                    <span className="rounded bg-[#f1f2f4] px-1.5 py-0.5">
                      {item.variant}
                    </span>
                  )}
                  {item.productionStatus && (
                    <span className="rounded bg-[#bae6fd] px-1.5 py-0.5 font-semibold text-[#075985]">
                      {item.productionStatus}
                    </span>
                  )}
                  {item.weight && (
                    <span className="rounded bg-[#f1f2f4] px-1.5 py-0.5 font-mono">
                      {item.weight}kg
                    </span>
                  )}
                </div>
              )}
              {item.qcNote && (
                <div className="mt-1.5 rounded bg-[#ffea8a]/60 px-2 py-1 text-[11px] text-[#594300]">
                  QC: {item.qcNote}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Tab 3: Timeline */}
      {activeTab === "timeline" && (
        <div className="max-h-60 space-y-2.5 overflow-y-auto pr-0.5 text-xs">
          {vm.timeline.map((step, index) => (
            <div className="flex gap-2.5" key={step.id}>
              <div className="flex flex-col items-center">
                <span
                  className={cn(
                    "mt-1 h-2 w-2 rounded-full",
                    index === 0 ? "bg-[#008060]" : "bg-[#c9cccf]",
                  )}
                />
                {index < vm.timeline.length - 1 && (
                  <span className="mt-1 w-px flex-1 bg-[#e1e3e5]" />
                )}
              </div>
              <div className="pb-2">
                <div className="flex items-center gap-1.5 font-semibold text-[#202223]">
                  <span>{step.label}</span>
                  <span className="flex items-center gap-1 font-mono text-[10px] font-normal text-[#6d7175]">
                    <Clock className="h-3 w-3" />
                    {step.time}
                  </span>
                </div>
                {step.note && (
                  <div className="mt-0.5 text-[11px] text-[#6d7175]">
                    {step.note}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Actions Footer */}
      <div className="flex flex-col gap-2 border-t border-[#f1f2f4] pt-3">
        <div className="flex gap-2">
          {canShip && vm.canShip && (
            <Button className="flex-1" onClick={onShip} size="sm" variant="primary">
              Tạo vận đơn (Ship)
            </Button>
          )}
          {vm.hasLabel && (
            <Button
              className="flex-1"
              leftIcon={<Printer className="h-3.5 w-3.5" />}
              onClick={onPrintLabel}
              size="sm"
              variant="primary"
            >
              In nhãn PDF
            </Button>
          )}
          {vm.shipmentId && (
            <Button
              leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
              onClick={() => onViewShipment(vm.shipmentId!)}
              size="sm"
              variant="secondary"
            >
              Vận đơn
            </Button>
          )}
        </div>

        {canCancel && order.status !== "CANCELLED" && (
          <div className="flex gap-2">
            <Button
              className="flex-1"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={onReset}
              size="sm"
              variant="ghost"
            >
              Reset
            </Button>
            <Button
              className="flex-1"
              leftIcon={<XCircle className="h-3.5 w-3.5" />}
              onClick={onCancel}
              size="sm"
              variant="danger"
            >
              Hủy đơn
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
}
