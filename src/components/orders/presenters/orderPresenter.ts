import type { OrderDetail, OrderListItem } from "@/types/orders";

export type CarrierBadgeMeta = {
  code: string;
  label: string;
  pillClass: string;
};

const CARRIER_REGISTRY: Record<string, CarrierBadgeMeta> = {
  YUNEXPRESS_OMS: {
    code: "YUNEXPRESS_OMS",
    label: "YunExpress",
    pillClass: "bg-[#ffea8a] text-[#594300] border-[#f5d565]",
  },
  VIETTEL_POST: {
    code: "VIETTEL_POST",
    label: "Viettel Post",
    pillClass: "bg-[#aee9d1] text-[#004c3f] border-[#8cdbb9]",
  },
  GKE_LOGISTICS: {
    code: "GKE_LOGISTICS",
    label: "GKE Logistics",
    pillClass: "bg-[#bae6fd] text-[#075985] border-[#93c5fd]",
  },
};

export function getCarrierMeta(carrierCode: string | null | undefined): CarrierBadgeMeta {
  if (!carrierCode) {
    return {
      code: "NONE",
      label: "Chưa gán hãng",
      pillClass: "bg-[#e4e5e7] text-[#4a4a4a] border-[#d2d5d8]",
    };
  }

  return (
    CARRIER_REGISTRY[carrierCode] ?? {
      code: carrierCode,
      label: carrierCode,
      pillClass: "bg-[#e4e5e7] text-[#4a4a4a] border-[#d2d5d8]",
    }
  );
}

export function formatDestination(order: Pick<
  OrderListItem,
  "destinationCity" | "destinationState" | "destinationPostalCode" | "destinationCountry"
>): string {
  return (
    [
      order.destinationCity,
      order.destinationState,
      order.destinationPostalCode,
      order.destinationCountry,
    ]
      .filter(Boolean)
      .join(", ") || "Chưa có địa chỉ"
  );
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export type OrderInspectorViewModel = {
  id: string;
  displayOrderNumber: string;
  externalOrderId: string;
  shopLabel: string;
  status: string;
  recipientName: string;
  recipientPhone: string | null;
  destination: string;
  shippingService: string | null;
  carrier: CarrierBadgeMeta;
  shipmentId: string | null;
  shipmentStatus: string | null;
  trackingNumber: string | null;
  hasLabel: boolean;
  canShip: boolean;
  items: Array<{
    id: string;
    sku: string;
    title: string;
    quantity: number;
    variant: string | null;
    weight: string | null;
    productionStatus: string | null;
    qcNote: string | null;
  }>;
  timeline: Array<{
    id: string;
    label: string;
    time: string;
    note: string | null;
  }>;
};

export function getOrderTrackingNumber(order: OrderListItem, detail: OrderDetail | null) {
  const shipment = detail?.shipments?.[0];
  const matches = !order.latestShipmentId || order.latestShipmentId === shipment?.id;
  if (order.latestShipmentStatus === "CANCELLED" || (matches && shipment?.status === "CANCELLED")) {
    return null;
  }
  return order.trackingNumber ?? order.latestTrackingNumber ?? (matches ? shipment?.trackingNumber ?? null : null);
}

export function toOrderInspectorViewModel(
  order: OrderListItem,
  detail: OrderDetail | null,
): OrderInspectorViewModel {
  const firstShipment = detail?.shipments?.[0];
  const trackingNumber = getOrderTrackingNumber(order, detail);
  const shipmentId = order.latestShipmentId ?? firstShipment?.id ?? null;
  const shipmentStatus = order.latestShipmentStatus ?? firstShipment?.status ?? null;
  const hasLabel = Boolean(
    order.labelUrl ?? order.latestLabelUrl ?? firstShipment?.labelUrl,
  );
  const carrierCode = order.latestCarrierCode ?? firstShipment?.carrierCode ?? null;

  const items = detail?.items?.length
    ? detail.items.map((item) => ({
        id: item.id,
        sku: item.sku ?? "NO-SKU",
        title: item.title ?? item.name ?? "Sản phẩm",
        quantity: item.quantity,
        variant: item.variant ?? null,
        weight: item.weight ?? null,
        productionStatus: item.productionStatus ?? null,
        qcNote: item.qcNote ?? null,
      }))
    : [
        {
          id: order.id,
          sku: order.firstSku ?? "—",
          title: order.firstItemName ?? "Chưa có mô tả",
          quantity: order.totalQuantity,
          variant: null,
          weight: null,
          productionStatus: null,
          qcNote: null,
        },
      ];

  const timeline = detail?.statusHistory?.length
    ? detail.statusHistory.map((h) => ({
        id: h.id,
        label: h.status,
        time: formatDateTime(h.createdAt),
        note: h.note ?? null,
      }))
    : [
        {
          id: "received",
          label: order.status,
          time: formatDateTime(order.receivedAt),
          note: "Đã đồng bộ từ Portal",
        },
      ];

  return {
    id: order.id,
    displayOrderNumber: order.orderNumber || order.externalOrderId,
    externalOrderId: order.externalOrderId,
    shopLabel: order.shopName ?? order.source ?? "Portal",
    status: order.status,
    recipientName: order.recipientName ?? "Chưa có tên người nhận",
    recipientPhone: detail?.recipientPhone ?? null,
    destination: formatDestination(order),
    shippingService: order.shippingService ?? null,
    carrier: getCarrierMeta(carrierCode),
    shipmentId,
    shipmentStatus,
    trackingNumber,
    hasLabel,
    canShip: !hasLabel && order.status !== "CANCELLED",
    items,
    timeline,
  };
}
