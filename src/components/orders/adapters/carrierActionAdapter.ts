import type { OrderListItem } from "@/types/orders";
import { TWINKLPRINT } from "@/shared/twinklprint";

export type CarrierActionKind = "view_shipment" | "print_label" | "qc_pass" | "ship" | "open_twinklprint";

export type CarrierMenuActionKind =
  | "qc_pass"
  | "sync_vp"
  | "cancel_order"
  | "cancel_yun"
  | "reset_order";

export type CarrierBatchActionKind =
  | "batch_ship_vp"
  | "batch_print_vp"
  | "batch_ship_yun";

export type CarrierBatchAction = {
  key: string;
  kind: CarrierBatchActionKind;
  label: string;
  variant: "primary" | "secondary";
  icon: "truck" | "printer";
  disabled?: boolean;
};

export type CarrierRowAction = {
  key: string;
  kind: CarrierActionKind;
  label: string;
  variant: "primary" | "secondary";
  disabled?: boolean;
};

export type CarrierMenuAction = {
  key: string;
  kind: CarrierMenuActionKind;
  label: string;
  tone: "default" | "success" | "danger";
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

export type CarrierMenuCallbacks = CarrierActionCallbacks & {
  canSyncTracking: boolean;
  canCancelOrder: boolean;
  canCancelYun: boolean;
};

export type CarrierBatchContext = {
  canShip: boolean;
  shipEligibleCount: number;
  selectedOrders: OrderListItem[];
  vpRunning: boolean;
};

export interface CarrierUiAdapter {
  readonly carrierCode: string;
  readonly displayName: string;
  readonly defaultShippingMethod?: string;
  matches(order: OrderListItem): boolean;
  resolveProcessingLabel(order: OrderListItem): string;
  resolveShipmentActions(
    order: OrderListItem,
    ctx: CarrierActionCallbacks,
  ): CarrierRowAction[] | null;
  resolveMenuActions?(
    order: OrderListItem,
    ctx: CarrierMenuCallbacks,
  ): CarrierMenuAction[];
  resolveBatchActions?(ctx: CarrierBatchContext): CarrierBatchAction[];
  formatSyncResult?(result: {
    synced: number;
    attempted: number;
    reconciliation?: {
      reconciled?: number;
      reviewRequired?: number;
      failedAccounts?: number;
    };
  }): string;
}

export function hasGkeShipment(
  order: OrderListItem,
  shipmentId: string | null = order.latestShipmentId ?? null,
): boolean {
  return (
    Boolean(shipmentId) &&
    order.latestCarrierCode === "GKE_LOGISTICS" &&
    Boolean(order.latestShipmentStatus) &&
    order.latestShipmentStatus !== "CANCELLED" &&
    (Boolean(order.latestTrackingNumber) ||
      !["DRAFT", "FAILED_CREATE"].includes(order.latestShipmentStatus ?? ""))
  );
}

export function hasVpShipment(
  order: OrderListItem,
  shipmentId: string | null = order.latestShipmentId ?? null,
): boolean {
  return (
    Boolean(shipmentId) &&
    order.latestCarrierCode === "VIETTEL_POST" &&
    Boolean(order.latestShipmentStatus) &&
    !["DRAFT", "CANCELLED"].includes(order.latestShipmentStatus ?? "") &&
    (order.latestShipmentStatus !== "FAILED_CREATE" || Boolean(order.latestTrackingNumber || order.latestLabelUrl))
  );
}

export function isOrderShipped(
  order: OrderListItem,
  ctx: Pick<CarrierActionCallbacks, "hasLabel" | "hasTracking">,
): boolean {
  return (
    order.status === "SHIPPED" ||
    (order.latestShipmentStatus !== "CANCELLED" && ctx.hasLabel) ||
    (order.status === "IN_PROCESSING" && ctx.hasTracking)
  );
}

const gkeAdapter: CarrierUiAdapter = {
  carrierCode: "GKE_LOGISTICS",
  displayName: "GKE Logistics",
  defaultShippingMethod: "Standard",
  matches: (order) => order.latestCarrierCode === "GKE_LOGISTICS",
  resolveProcessingLabel: () => "Đang xử lý GKE",
  formatSyncResult: (result) =>
    `GKE Logistics: cập nhật ${result.synced} / ${result.attempted} vận đơn.`,
  resolveShipmentActions: (order, ctx) => {
    if (!hasGkeShipment(order, ctx.latestShipmentId)) return null;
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
  defaultShippingMethod: "USPS First Class",
  matches: (order) => order.latestCarrierCode === "VIETTEL_POST",
  resolveProcessingLabel: () => "Chờ VP xác nhận",
  formatSyncResult: (result) =>
    `VP: cập nhật ${result.synced} vận đơn; liên kết mới ${result.reconciliation?.reconciled ?? 0}; cần kiểm tra ${result.reconciliation?.reviewRequired ?? 0}; tài khoản lỗi ${result.reconciliation?.failedAccounts ?? 0}.`,
  resolveShipmentActions: (order, ctx) => {
    if (!hasVpShipment(order, ctx.latestShipmentId)) return null;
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
  resolveMenuActions: (order, ctx) => {
    const canCheckFailure = order.latestShipmentStatus === "FAILED_CREATE" &&
      Boolean(ctx.latestShipmentId) && ["READY_TO_SHIP", "FULFILLED"].includes(order.status);
    if (!ctx.canSyncTracking || (!canCheckFailure && !hasVpShipment(order, ctx.latestShipmentId))) {
      return [];
    }
    return [
      {
        key: "vp-sync",
        kind: "sync_vp",
        label: "Đồng bộ lại VP",
        tone: "default",
        disabled: ctx.isBusy || ctx.vpRunning,
      },
    ];
  },
  resolveBatchActions: (ctx) => {
    const actions: CarrierBatchAction[] = [];
    if (ctx.shipEligibleCount > 0) {
      actions.push({
        key: "batch-ship-vp",
        kind: "batch_ship_vp",
        label: `Gửi VP (${ctx.shipEligibleCount})`,
        variant: "primary",
        icon: "truck",
        disabled: ctx.vpRunning,
      });
    }
    if (ctx.selectedOrders.some(isVpPrintableOrder)) {
      actions.push({
        key: "batch-print-vp",
        kind: "batch_print_vp",
        label: "Lấy / In nhãn",
        variant: "secondary",
        icon: "printer",
        disabled: ctx.vpRunning || ctx.selectedOrders.length > 10,
      });
    }
    return actions;
  },
};

const yunExpressAdapter: CarrierUiAdapter = {
  carrierCode: "YUNEXPRESS_OMS",
  displayName: "YunExpress",
  defaultShippingMethod: "Standard",
  matches: (order) =>
    order.latestCarrierCode === "YUNEXPRESS_OMS" ||
    order.latestCarrierCode === "YUNEXPRESS",
  resolveProcessingLabel: () => "Đang xử lý YunExpress",
  resolveShipmentActions: () => null,
  resolveMenuActions: (order, ctx) => {
    if (
      !ctx.canCancelYun ||
      order.latestCarrierCode !== "YUNEXPRESS_OMS" ||
      !isOrderShipped(order, ctx)
    ) {
      return [];
    }
    return [
      {
        key: "yun-cancel",
        kind: "cancel_yun",
        label: "Hủy vận đơn Yun (30p)",
        tone: "danger",
      },
    ];
  },
};

const twinklprintAdapter: CarrierUiAdapter = {
  carrierCode: TWINKLPRINT,
  displayName: "Twinklprint",
  matches: (order) => order.latestCarrierCode === TWINKLPRINT,
  resolveProcessingLabel: (order) => order.latestShipmentStatus === "CREATED" ? "Đã tạo đơn Twinklprint" : "Chờ Twinklprint",
  resolveShipmentActions: (order, ctx) => {
    if (order.status !== "IN_PROCESSING" || !ctx.canShip) return null;
    return [{ key: "twinklprint-open", kind: "open_twinklprint", label: "Xem Twinklprint", variant: "secondary" }];
  },
};

export const CARRIER_UI_ADAPTERS: CarrierUiAdapter[] = [
  gkeAdapter,
  viettelPostAdapter,
  yunExpressAdapter,
  twinklprintAdapter,
];

export function getCarrierAdapterByCode(carrierCode: string | null | undefined) {
  if (!carrierCode) return undefined;
  return CARRIER_UI_ADAPTERS.find((item) => item.carrierCode === carrierCode);
}

export function getCarrierDisplayName(carrierCode: string | null | undefined) {
  return getCarrierAdapterByCode(carrierCode)?.displayName ?? carrierCode ?? "Other";
}

export function getDefaultShippingMethod(
  carrierCode: string | null | undefined,
  carrierName?: string | null,
) {
  if (carrierName === "USPS") return "USPS First Class";
  return getCarrierAdapterByCode(carrierCode)?.defaultShippingMethod ?? "Standard";
}

export function resolveCarrierRowActions(
  order: OrderListItem,
  ctx: CarrierActionCallbacks,
): CarrierRowResolution {
  const adapter = CARRIER_UI_ADAPTERS.find((item) => item.matches(order));

  const adapterActions = adapter?.resolveShipmentActions(order, ctx);
  if (adapterActions?.length) {
    return { type: "actions", actions: adapterActions };
  }

  if (isOrderShipped(order, ctx)) {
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
        actions: [{ key: "qc-pass", kind: "qc_pass", label: "QC Pass", variant: "primary" }],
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
      actions: [{ key: "ship-order", kind: "ship", label: "Ship", variant: "primary", disabled: ctx.isBusy || ctx.vpRunning }],
    };
  }

  return { type: "status_pill", label: "—", tone: "neutral" };
}

export function resolveCarrierMenuActions(
  order: OrderListItem,
  ctx: CarrierMenuCallbacks,
): CarrierMenuAction[] {
  const actions: CarrierMenuAction[] = [];

  if (ctx.canQc && (order.status === "RECEIVED" || order.status === "ON_HOLD")) {
    actions.push({
      key: "qc-pass",
      kind: "qc_pass",
      label: "QC Pass (Sẵn sàng ship)",
      tone: "success",
    });
  }

  if (ctx.canCancelOrder && order.status !== "CANCELLED") {
    actions.push({
      key: "cancel-order",
      kind: "cancel_order",
      label: "Hủy đơn Fulfillment",
      tone: "danger",
      disabled: ctx.isBusy,
    });
  }

  const adapter = CARRIER_UI_ADAPTERS.find((item) => item.matches(order));
  if (adapter?.resolveMenuActions) {
    actions.push(...adapter.resolveMenuActions(order, ctx));
  }

  if (
    ctx.canCancelYun &&
    !(order.latestCarrierCode === TWINKLPRINT && order.status === "IN_PROCESSING") &&
    ["CANCELLED", "IN_PROCESSING", "READY_TO_SHIP", "SHIPPED"].includes(order.status)
  ) {
    actions.push({
      key: "reset-order",
      kind: "reset_order",
      label: "Reset để gửi lại",
      tone: "default",
      disabled: ctx.isBusy,
    });
  }

  return actions;
}

export function isVpPrintableOrder(order: OrderListItem): boolean {
  return (
    order.latestCarrierCode === "VIETTEL_POST" &&
    Boolean(order.latestShipmentId) &&
    !["CANCELLED", "FAILED_CREATE"].includes(order.latestShipmentStatus ?? "")
  );
}

export function resolveCarrierBatchActions(ctx: CarrierBatchContext): CarrierBatchAction[] {
  if (!ctx.canShip) return [];
  return CARRIER_UI_ADAPTERS.flatMap((adapter) => adapter.resolveBatchActions?.(ctx) ?? []);
}
