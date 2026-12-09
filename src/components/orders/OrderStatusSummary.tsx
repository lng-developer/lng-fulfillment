"use client";

import { CheckCircle, Loader2, Package, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OrderListItem } from "@/types/orders";

type CountData = {
  total: number;
  fulfilled: number;
  inProcessing: number;
  shippedOrCancelled: number;
};

export function OrderStatusSummary({
  orders,
  totalItems,
  isLoading = false,
}: {
  orders: OrderListItem[];
  totalItems: number;
  isLoading?: boolean;
}) {
  const counts: CountData = {
    total: totalItems || orders.length,
    fulfilled: orders.filter((order) =>
      ["FULFILLED", "READY_TO_SHIP"].includes(order.status),
    ).length,
    inProcessing: orders.filter((order) => order.status === "IN_PROCESSING")
      .length,
    shippedOrCancelled: orders.filter((order) =>
      ["SHIPPED", "CANCELLED"].includes(order.status),
    ).length,
  };

  const metrics = [
    {
      label: "Tổng đơn hàng",
      count: counts.total,
      valueClass: "text-[#202223]",
      iconClass: "text-[#6d7175]",
      Icon: Package,
    },
    {
      label: "Sẵn sàng / Đã đóng",
      count: counts.fulfilled,
      valueClass: "text-[#008060]",
      iconClass: "text-[#008060]",
      Icon: CheckCircle,
    },
    {
      label: "Đang xử lý",
      count: counts.inProcessing,
      valueClass: "text-[#b98900]",
      iconClass: "text-[#b98900]",
      Icon: Loader2,
    },
    {
      label: "Đã xuất kho / Hủy",
      count: counts.shippedOrCancelled,
      valueClass: "text-[#4a4a4a]",
      iconClass: "text-[#6d7175]",
      Icon: Truck,
    },
  ];

  return (
    <section
      aria-label="Tổng quan trạng thái đơn hàng"
      className="grid divide-y divide-[#e1e3e5] overflow-hidden rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4"
    >
      {metrics.map(({ label, count, valueClass, iconClass, Icon }) => (
        <div className="px-4 py-3.5" key={label}>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#6d7175]">
            <Icon
              className={cn(
                "h-3.5 w-3.5",
                iconClass,
                label === "Đang xử lý" && isLoading ? "animate-spin" : "",
              )}
              aria-hidden
            />
            <span>{label}</span>
          </div>
          <div
            className={cn(
              "mt-1 text-xl font-bold tabular-nums tracking-tight",
              valueClass,
            )}
          >
            {count.toLocaleString("vi-VN")}
          </div>
        </div>
      ))}
    </section>
  );
}
