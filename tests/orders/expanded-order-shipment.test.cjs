/* eslint-disable @typescript-eslint/no-require-imports -- isolate repository; no live data */
require("tsx/cjs");
const assert = require("node:assert/strict");
const Module = require("node:module");
const original = Module._load;
const order = {
  id: "order", items: [], status: "IN_PROCESSING",
  shipments: [{id: "shipment", carrierCode: "VIETTEL_POST", carrierAccountId: "acc2", status: "LABEL_READY", labelUrl: "https://example.test/label.pdf", issue: "curated issue"}],
};
Module._load = function (name, parent, ...rest) {
  if (parent?.filename.replaceAll("\\", "/").endsWith("/modules/order/service.ts")) {
    if (name === "./repository") return {
      listOrderDetailPage: async tenant => {assert.equal(tenant,"tenant-a");return [order];},
      countOrders: async () => 1,
    };
    if (name === "@/modules/audit" || name === "./validation") return {};
  }
  return original.call(this, name, parent, ...rest);
};
const { listTenantOrders, buildOrdersCsv } = require("../../src/modules/order/service");
const { toOrderInspectorViewModel } = require("../../src/components/orders/presenters/orderPresenter");
Module._load = original;
(async () => {
  const result = await listTenantOrders("tenant-a", {includeExpanded:true,page:1,pageSize:20});
  const row = result.orders[0];
  assert.equal(row.latestShipmentId,"shipment");
  assert.equal(row.latestCarrierCode,"VIETTEL_POST");
  assert.equal(row.latestCarrierAccountId,"acc2");
  assert.equal(row.latestShipmentIssue,"curated issue");
  assert.equal(row.latestLabelUrl,order.shipments[0].labelUrl);
  const archived = { ...order.shipments[0], status: "CANCELLED", trackingNumber: "OLD-TRACKING" };
  order.shipments = [archived];
  const reset = await listTenantOrders("tenant-a", {includeExpanded:true,page:1,pageSize:20});
  const summary = reset.orders[0];
  assert.equal(summary.latestTrackingNumber, null);
  assert.equal(summary.latestShipmentStatus, "CANCELLED");
  assert.doesNotMatch(buildOrdersCsv([order]), /OLD-TRACKING/);
  assert.equal(toOrderInspectorViewModel({...summary, trackingNumber:"OLD-TRACKING"}, order).trackingNumber, null);
  const replacement = {...summary, latestShipmentId:"new", latestShipmentStatus:"TRACKING_PENDING"};
  assert.equal(toOrderInspectorViewModel(replacement, order).trackingNumber, null);
  const cached = { ...order, shipments: [{...archived, status:"TRACKING_PENDING"}] };
  assert.equal(toOrderInspectorViewModel(replacement, cached).trackingNumber, null);
  assert.equal(toOrderInspectorViewModel({...replacement, latestShipmentId:"shipment"}, cached).trackingNumber, "OLD-TRACKING");
  assert.equal(toOrderInspectorViewModel({...replacement, latestTrackingNumber:"NEW"}, order).trackingNumber, "NEW");
  assert.equal(archived.trackingNumber, "OLD-TRACKING");
  order.shipments = [];
  const empty = await listTenantOrders("tenant-a", {includeExpanded:true,page:1,pageSize:20});
  assert.equal(empty.orders[0].latestShipmentId,null);
  assert.equal(empty.orders[0].latestCarrierCode,null);
  console.log("PASS expanded orders preserve shipment identity, account, labels, issue and empty state");
})().catch(error => {console.error(error);process.exitCode=1;});
