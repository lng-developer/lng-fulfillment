"use client";
import { AlertCircle } from "lucide-react";
import { HoverCopy } from "@/components/ui/HoverCopy";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { ShipmentListItem } from "@/types/shipments";

export function ShipmentStatus({ shipment }: { shipment: ShipmentListItem }) {
  const badge = (
    <StatusBadge
      status={shipment.status}
      label={
        shipment.carrierCode === "VIETTEL_POST" &&
        shipment.status === "TRACKING_PENDING" &&
        shipment.trackingNumber
          ? "Chờ vận chuyển"
          : undefined
      }
    />
  );

  if (!shipment.carrierIssue) {
    return badge;
  }

  return (
    <HoverCopy
      copyLabel="Sao chép lỗi"
      popoverText="Nhấn để sao chép lỗi"
      copyValue={shipment.carrierIssue}
      tone="danger"
    >
      <span className="flex max-w-52 flex-col items-start gap-1">
        {badge}
        <span className="flex items-start gap-1 whitespace-normal text-[11px] font-medium leading-4 text-red-700">
          <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          {shipment.carrierIssue}
        </span>
      </span>
    </HoverCopy>
  );
}

export function ShipmentHistory({ shipments, onSelect }: { shipments: ShipmentListItem[]; onSelect: (id: string) => void }) {
  return <div className="space-y-2 p-4">
    <p className="text-xs font-semibold text-[#4a4a4a]">Lịch sử vận đơn — mới nhất trước</p>
    <ul className="space-y-2">
      {shipments.map(shipment => <li key={shipment.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#e1e3e5] bg-white p-3 text-xs">
        <span className="font-mono font-semibold text-[#202223]">{shipment.carrierShipmentId ?? 'Chưa có mã vận đơn'}</span>
        <ShipmentStatus shipment={shipment} />
        {shipment.vpSubmission && <span className="font-mono">Lần {shipment.vpSubmission.attempt} · {shipment.vpSubmission.reference}</span>}
        {shipment.trackingNumber && (
          <HoverCopy copyLabel="Sao chép tracking cũ" copyValue={shipment.trackingNumber}>
            <span className="font-mono">{shipment.trackingNumber}</span>
          </HoverCopy>
        )}
        <span className="text-[#6d7175]">Tạo: {new Date(shipment.createdAt).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'})}</span>
        <button type="button" className="rounded px-2 py-1 font-medium text-[#004c3f] hover:bg-[#e3f1df] focus-visible:ring-2 focus-visible:ring-[#008060]" onClick={() => onSelect(shipment.id)}>Xem chi tiết</button>
      </li>)}
    </ul>
  </div>;
}
