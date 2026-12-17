import assert from "node:assert/strict";
import test from "node:test";
import type { OrderListItem } from "@/types/orders";
import {
  resolveCarrierBatchActions,
  resolveCarrierMenuActions,
  resolveCarrierRowActions,
  type CarrierActionCallbacks,
  type CarrierMenuCallbacks,
} from "./carrierActionAdapter";

function makeOrder(overrides: Partial<OrderListItem> = {}): OrderListItem {
  return {
    id: "ord-1",
    externalOrderId: "EXT-1",
    orderNumber: "ORD-1",
    status: "READY_TO_SHIP",
    latestCarrierCode: null,
    latestShipmentId: null,
    latestShipmentStatus: null,
    latestTrackingNumber: null,
    ...overrides,
  } as OrderListItem;
}

function makeCtx(overrides: Partial<CarrierActionCallbacks> = {}): CarrierActionCallbacks {
  return {
    canShip: true,
    canQc: true,
    isBusy: false,
    vpRunning: false,
    hasLabel: false,
    hasTracking: false,
    latestShipmentId: null,
    ...overrides,
  };
}

function makeMenuCtx(overrides: Partial<CarrierMenuCallbacks> = {}): CarrierMenuCallbacks {
  return {
    ...makeCtx(),
    canSyncTracking: true,
    canCancelOrder: true,
    canCancelYun: true,
    ...overrides,
  };
}

test("GKE Logistics: shows view_shipment for active shipment, otherwise falls back", () => {
  const active = resolveCarrierRowActions(
    makeOrder({
      status: "IN_PROCESSING",
      latestCarrierCode: "GKE_LOGISTICS",
      latestShipmentStatus: "CREATED",
    }),
    makeCtx({ latestShipmentId: "shp-gke" }),
  );
  assert.deepEqual(active, {
    type: "actions",
    actions: [
      { key: "gke-view", kind: "view_shipment", label: "Xem vận đơn", variant: "secondary" },
    ],
  });

  const draftNoTracking = resolveCarrierRowActions(
    makeOrder({
      status: "IN_PROCESSING",
      latestCarrierCode: "GKE_LOGISTICS",
      latestShipmentStatus: "DRAFT",
      latestTrackingNumber: null,
    }),
    makeCtx({ latestShipmentId: "shp-gke" }),
  );
  assert.deepEqual(draftNoTracking, {
    type: "status_pill",
    label: "Đang xử lý GKE",
    tone: "warn",
  });

  const cancelled = resolveCarrierRowActions(
    makeOrder({
      status: "READY_TO_SHIP",
      latestCarrierCode: "GKE_LOGISTICS",
      latestShipmentStatus: "CANCELLED",
    }),
    makeCtx({ latestShipmentId: "shp-gke" }),
  );
  assert.equal(cancelled.type, "actions");
  if (cancelled.type === "actions") {
    assert.equal(cancelled.actions[0]?.kind, "ship");
  }
});

test("Viettel Post: shows view_shipment + optional print_label, or processing/exception pills", () => {
  const withoutLabel = resolveCarrierRowActions(
    makeOrder({
      status: "IN_PROCESSING",
      latestCarrierCode: "VIETTEL_POST",
      latestShipmentStatus: "TRACKING_PENDING",
    }),
    makeCtx({ latestShipmentId: "shp-vp", hasLabel: false }),
  );
  assert.deepEqual(withoutLabel, {
    type: "actions",
    actions: [
      { key: "vp-view", kind: "view_shipment", label: "Xem vận đơn", variant: "secondary" },
    ],
  });

  const withLabel = resolveCarrierRowActions(
    makeOrder({
      status: "SHIPPED",
      latestCarrierCode: "VIETTEL_POST",
      latestShipmentStatus: "LABEL_READY",
    }),
    makeCtx({ latestShipmentId: "shp-vp", hasLabel: true }),
  );
  assert.deepEqual(withLabel, {
    type: "actions",
    actions: [
      { key: "vp-view", kind: "view_shipment", label: "Xem vận đơn", variant: "secondary" },
      { key: "vp-print", kind: "print_label", label: "In nhãn", variant: "secondary" },
    ],
  });

  const draftProcessing = resolveCarrierRowActions(
    makeOrder({
      status: "IN_PROCESSING",
      latestCarrierCode: "VIETTEL_POST",
      latestShipmentStatus: "DRAFT",
    }),
    makeCtx({ latestShipmentId: "shp-vp" }),
  );
  assert.deepEqual(draftProcessing, {
    type: "status_pill",
    label: "Chờ VP xác nhận",
    tone: "warn",
  });

  const exceptionProcessing = resolveCarrierRowActions(
    makeOrder({
      status: "IN_PROCESSING",
      latestCarrierCode: "VIETTEL_POST",
      latestShipmentStatus: "EXCEPTION",
    }),
    makeCtx({ latestShipmentId: null }),
  );
  assert.deepEqual(exceptionProcessing, {
    type: "status_pill",
    label: "Cần đối soát",
    tone: "warn",
  });
});

test("YunExpress: resolves print_label, tracking-pending pill, shipped pill, and processing label", () => {
  const shippedWithLabel = resolveCarrierRowActions(
    makeOrder({ status: "SHIPPED", latestCarrierCode: "YUNEXPRESS_OMS" }),
    makeCtx({ hasLabel: true, hasTracking: true }),
  );
  assert.deepEqual(shippedWithLabel, {
    type: "actions",
    actions: [{ key: "print-label", kind: "print_label", label: "In nhãn", variant: "primary" }],
  });

  const trackingOnly = resolveCarrierRowActions(
    makeOrder({ status: "SHIPPED", latestCarrierCode: "YUNEXPRESS_OMS" }),
    makeCtx({ hasLabel: false, hasTracking: true }),
  );
  assert.deepEqual(trackingOnly, {
    type: "status_pill",
    label: "Chờ nhãn in",
    tone: "neutral",
  });

  const shippedNoLabelOrTracking = resolveCarrierRowActions(
    makeOrder({ status: "SHIPPED", latestCarrierCode: "YUNEXPRESS" }),
    makeCtx({ hasLabel: false, hasTracking: false }),
  );
  assert.deepEqual(shippedNoLabelOrTracking, {
    type: "status_pill",
    label: "Đã ship",
    tone: "neutral",
  });

  const processing = resolveCarrierRowActions(
    makeOrder({ status: "IN_PROCESSING", latestCarrierCode: "YUNEXPRESS_OMS" }),
    makeCtx(),
  );
  assert.deepEqual(processing, {
    type: "status_pill",
    label: "Đang xử lý YunExpress",
    tone: "warn",
  });
});

test("General order statuses: QC, Ship disabled state, and terminal fallback", () => {
  assert.deepEqual(
    resolveCarrierRowActions(makeOrder({ status: "RECEIVED" }), makeCtx({ canQc: true })),
    {
      type: "actions",
      actions: [{ key: "qc-pass", kind: "qc_pass", label: "QC Pass", variant: "primary" }],
    },
  );
  assert.deepEqual(
    resolveCarrierRowActions(makeOrder({ status: "RECEIVED" }), makeCtx({ canQc: false, canShip: false })),
    { type: "status_pill", label: "Chờ QC", tone: "warn" },
  );

  const shipBusy = resolveCarrierRowActions(
    makeOrder({ status: "FULFILLED" }),
    makeCtx({ canShip: true, vpRunning: true }),
  );
  assert.deepEqual(shipBusy, {
    type: "actions",
    actions: [
      { key: "ship-order", kind: "ship", label: "Ship", variant: "primary", disabled: true },
    ],
  });

  assert.deepEqual(
    resolveCarrierRowActions(makeOrder({ status: "CANCELLED" }), makeCtx()),
    { type: "status_pill", label: "—", tone: "neutral" },
  );
});

test("processing Twinklprint orders can open their detail, while viewers see the status", () => {
  const order = makeOrder({ status: "IN_PROCESSING", latestCarrierCode: "TWINKLPRINT", latestShipmentStatus: "TRACKING_PENDING" });
  assert.deepEqual(resolveCarrierRowActions(order, makeCtx()), {
    type: "actions",
    actions: [{ key: "twinklprint-open", kind: "open_twinklprint", label: "Xem Twinklprint", variant: "secondary" }],
  });
  assert.deepEqual(resolveCarrierRowActions(order, makeCtx({ canShip: false })), {
    type: "status_pill", label: "Chờ Twinklprint", tone: "warn",
  });
});

test("VP failed attempts can be checked with Sync, and tracking blocks another Ship", () => {
  const order = makeOrder({ latestCarrierCode: "VIETTEL_POST", latestShipmentStatus: "FAILED_CREATE", latestShipmentId: "vp" });
  const ctx = makeMenuCtx({ latestShipmentId: "vp" });
  assert.ok(resolveCarrierMenuActions(order, ctx).some(action => action.kind === "sync_vp"));
  assert.ok(!resolveCarrierMenuActions(order, { ...ctx, canSyncTracking: false }).some(action => action.kind === "sync_vp"));
  const withTracking = resolveCarrierRowActions({ ...order, latestTrackingNumber: "9214" }, { ...ctx, hasTracking: true });
  assert.equal(withTracking.type, "actions");
  assert.deepEqual(withTracking.actions.map(action => action.kind), ["view_shipment"]);
});

test("ordinary QC-passed orders retain only the Ship action", () => {
  const ready = resolveCarrierRowActions(makeOrder({ status: "READY_TO_SHIP" }), makeCtx());
  assert.deepEqual(ready, {
    type: "actions",
    actions: [{ key: "ship-order", kind: "ship", label: "Ship", variant: "primary", disabled: false }],
  });
});

test("resolveCarrierMenuActions: resolves general and carrier-specific menu items", () => {
  const receivedMenu = resolveCarrierMenuActions(
    makeOrder({ status: "RECEIVED" }),
    makeMenuCtx(),
  );
  assert.deepEqual(
    receivedMenu.map((a) => a.kind),
    ["qc_pass", "cancel_order"],
  );

  const vpMenu = resolveCarrierMenuActions(
    makeOrder({
      status: "IN_PROCESSING",
      latestCarrierCode: "VIETTEL_POST",
      latestShipmentStatus: "IN_TRANSIT",
    }),
    makeMenuCtx({ latestShipmentId: "shp-vp", vpRunning: true }),
  );
  assert.deepEqual(
    vpMenu.map((a) => [a.kind, Boolean(a.disabled)]),
    [
      ["cancel_order", false],
      ["sync_vp", true],
      ["reset_order", false],
    ],
  );

  const yunMenu = resolveCarrierMenuActions(
    makeOrder({ status: "SHIPPED", latestCarrierCode: "YUNEXPRESS_OMS" }),
    makeMenuCtx({ hasLabel: true }),
  );
  assert.deepEqual(
    yunMenu.map((a) => a.kind),
    ["cancel_order", "cancel_yun", "reset_order"],
  );

  const yunLegacyNotCancelable = resolveCarrierMenuActions(
    makeOrder({ status: "SHIPPED", latestCarrierCode: "YUNEXPRESS" }),
    makeMenuCtx({ hasLabel: true }),
  );
  assert.deepEqual(
    yunLegacyNotCancelable.map((a) => a.kind),
    ["cancel_order", "reset_order"],
  );
});

test("resolveCarrierBatchActions: delegates to adapters and hides disabled carriers", () => {
  assert.deepEqual(
    resolveCarrierBatchActions({
      canShip: false,
      shipEligibleCount: 2,
      selectedOrders: [makeOrder()],
      vpRunning: false,
    }),
    [],
  );

  const printableVp = resolveCarrierBatchActions({
    canShip: true,
    shipEligibleCount: 2,
    selectedOrders: [
      makeOrder({
        latestCarrierCode: "VIETTEL_POST",
        latestShipmentId: "shp-vp",
        latestShipmentStatus: "CREATED",
      }),
    ],
    vpRunning: false,
  });
  assert.deepEqual(
    printableVp.map((a) => [a.kind, Boolean(a.disabled)]),
    [
      ["batch_ship_vp", false],
      ["batch_print_vp", false],
    ],
  );

  const noEligibleNoVpPrint = resolveCarrierBatchActions({
    canShip: true,
    shipEligibleCount: 0,
    selectedOrders: [makeOrder({ status: "RECEIVED" })],
    vpRunning: false,
  });
  assert.deepEqual(noEligibleNoVpPrint, []);
});
