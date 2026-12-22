"use client";

import type React from "react";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type { OrderDetail, OrderListItem } from "@/types/orders";
import { getOrderTrackingNumber } from "./presenters/orderPresenter";

export function CancelYunModal({
  order,
  detail,
  onClose,
  onConfirm,
}: {
  order: OrderListItem;
  detail: OrderDetail | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [hasConfirmed, setHasConfirmed] = useState(false);
  const latestShipment = detail?.shipments?.[0] ?? null;
  const trackingNumber = getOrderTrackingNumber(order, detail);
  const waybill =
    order.carrierShipmentId ?? latestShipment?.carrierShipmentId ?? trackingNumber ?? "-";

  return (
    <Modal
      footer={
        <>
          <Button
            autoFocus
            data-autofocus="true"
            onClick={onClose}
            variant="secondary"
          >
            Keep shipment
          </Button>
          <Button
            disabled={hasConfirmed}
            onClick={() => {
              if (hasConfirmed) return;
              setHasConfirmed(true);
              onConfirm();
            }}
            variant="danger"
          >
            Cancel Yun shipment
          </Button>
        </>
      }
      icon={
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-rose-200 bg-[#fed3d1] text-[#d72c0d]">
          <AlertTriangle className="h-4 w-4" aria-hidden />
        </span>
      }
      onClose={onClose}
      size="md"
      subtitle="This will request YunExpress to delete the current waybill."
      title="Cancel YunExpress shipment?"
    >
      <div className="grid gap-3">
        <div className="rounded-lg border border-[#d72c0d]/30 bg-[#fed3d1]/60 p-3 text-xs text-[#7a1c0a]">
          The order will be marked as CANCELLED if the carrier confirms.
        </div>
        <div className="grid gap-2 text-xs">
          <InfoRow label="Order #" mono value={order.orderNumber ?? order.externalOrderId} />
          <InfoRow label="Waybill" mono value={waybill} />
          <InfoRow label="Tracking" mono value={trackingNumber ?? "-"} />
        </div>
      </div>
    </Modal>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#f1f2f4] py-2 last:border-b-0">
      <span className="text-[#6d7175]">{label}</span>
      <span className={mono ? "text-right font-mono text-[11px] text-[#202223]" : "text-right text-[#202223]"}>
        {value}
      </span>
    </div>
  );
}
