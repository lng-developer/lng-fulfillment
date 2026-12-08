import type { OrderListItem } from "@/types/orders";

export type CarrierActionKind = "view_shipment" | "print_label" | "qc_pass" | "ship";

export type CarrierRowAction = {
  key: string;
  kind: CarrierActionKind;
  label: string;
  variant: "primary" | "secondary";
  disabled?: boolean;
};

export type CarrierRowResolution =
  | { type: "actions"; actions: CarrierRowAction[] }
  | { type: "status_pill"; label: string; tone: "neutral" | "warn" };

export type CarrierActionCallbacks = {
  canShip: boolean;
  canQc: boolean;
  isBusy: boolean;
  vpRunning: boolean;
  hasLabel: boolean;
  hasTracking: boolean;
  latestShipmentId: string | null;
};

export interface CarrierUiAdapter {
  readonly carrierCode: string;
  readonly displayName: string;
  matches(order: OrderListItem): boolean;
  resolveProcessingLabel(order: OrderListItem): string;
  resolveShipmentActions(
    order: OrderListItem,
    ctx: CarrierActionCallbacks,
  ): CarrierRowAction[] | null;
}

const gkeAdapter: CarrierUiAdapter = {
  carrierCode: "GKE_LOGISTICS",
  displayName: "GKE Logistics",
  matches: (order) => order.latestCarrierCode === "GKE_LOGISTICS",
  resolveProcessingLabel: () => "Đang xử lý GKE",
  resolveShipmentActions: (order, ctx) => {
    const active =
      Boolean(ctx.latestShipmentId) &&
      Boolean(order.latestShipmentStatus) &&
      order.latestShipmentStatus !== "CANCELLED" &&
      (Boolean(order.latestTrackingNumber) ||
        !["DRAFT", "FAILED_CREATE"].includes(order.latestShipmentStatus ?? ""));

    if (!active) return null;
    return [
      {
        key: "gke-view",
        kind: "view_shipment",
        label: "Xem vận đơn",
        variant: "secondary",
      },
    ];
  },
};

const viettelPostAdapter: CarrierUiAdapter = {
  carrierCode: "VIETTEL_POST",
  displayName: "Viettel Post",
  matches: (order) => order.latestCarrierCode === "VIETTEL_POST",
  resolveProcessingLabel: () => "Chờ VP xác nhận",
  resolveShipmentActions: (order, ctx) => {
    const active =
      Boolean(ctx.latestShipmentId) &&
      Boolean(order.latestShipmentStatus) &&
      !["DRAFT", "FAILED_CREATE", "CANCELLED"].includes(
        order.latestShipmentStatus ?? "",
      );

    if (!active) return null;
    const actions: CarrierRowAction[] = [
      {
        key: "vp-view",
        kind: "view_shipment",
        label: "Xem vận đơn",
        variant: "secondary",
      },
    ];
    if (ctx.hasLabel) {
      actions.push({
        key: "vp-print",
        kind: "print_label",
        label: "In nhãn",
        variant: "secondary",
      });
    }
    return actions;
  },
};

const yunExpressAdapter: CarrierUiAdapter = {
  carrierCode: "YUNEXPRESS_OMS",
  displayName: "YunExpress",
  matches: (order) =>
    order.latestCarrierCode === "YUNEXPRESS_OMS" ||
    order.latestCarrierCode === "YUNEXPRESS",
  resolveProcessingLabel: () => "Đang xử lý YunExpress",
  resolveShipmentActions: () => null,
};

const CARRIER_UI_ADAPTERS: CarrierUiAdapter[] = [
  gkeAdapter,
  viettelPostAdapter,
  yunExpressAdapter,
];

export function resolveCarrierRowActions(
  order: OrderListItem,
  ctx: CarrierActionCallbacks,
): CarrierRowResolution {
  const adapter = CARRIER_UI_ADAPTERS.find((item) => item.matches(order));

  const adapterActions = adapter?.resolveShipmentActions(order, ctx);
  if (adapterActions?.length) {
    return { type: "actions", actions: adapterActions };
  }

  const isShipped =
    order.status === "SHIPPED" ||
    (order.latestShipmentStatus !== "CANCELLED" && ctx.hasLabel) ||
    (order.status === "IN_PROCESSING" && ctx.hasTracking);

  if (isShipped) {
    if (
      ctx.hasLabel ||
      (order.latestCarrierCode === "VIETTEL_POST" &&
        order.latestShipmentStatus !== "CANCELLED")
    ) {
      return {
        type: "actions",
        actions: [
          {
            key: "print-label",
            kind: "print_label",
            label: "In nhãn",
            variant: "primary",
          },
        ],
      };
    }
    return {
      type: "status_pill",
      label: ctx.hasTracking ? "Chờ nhãn in" : "Đã ship",
      tone: "neutral",
    };
  }

  if (order.status === "RECEIVED") {
    if (ctx.canQc) {
      return {
        type: "actions",
        actions: [
          {
            key: "qc-pass",
            kind: "qc_pass",
            label: "QC Pass",
            variant: "primary",
          },
        ],
      };
    }
    return { type: "status_pill", label: "Chờ QC", tone: "warn" };
  }

  if (order.status === "IN_PROCESSING") {
    const label =
      order.latestShipmentStatus === "EXCEPTION"
        ? "Cần đối soát"
        : (adapter?.resolveProcessingLabel(order) ?? "Đang xử lý vận đơn");
    return { type: "status_pill", label, tone: "warn" };
  }

  if (
    ctx.canShip &&
    ["READY_TO_SHIP", "FULFILLED"].includes(order.status)
  ) {
    return {
      type: "actions",
      actions: [
        {
          key: "ship-order",
          kind: "ship",
          label: "Ship",
          variant: "primary",
          disabled: ctx.isBusy || ctx.vpRunning,
        },
      ],
    };
  }

  return { type: "status_pill", label: "—", tone: "neutral" };
}
