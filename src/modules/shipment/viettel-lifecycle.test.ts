import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { updateViettelTrackingWithLifecycle } from "./viettel-lifecycle";

test("writes a lifecycle event atomically when handed-off tracking changes", async () => {
  const events: Array<{ data: { tenantId: string; eventType: string; body: string } }> = [];
  const previous = { trackingNumber: "OLD123456", status: "IN_TRANSIT" };
  const current = { id: "ship-1", orderId: "order-1", carrierShipmentId: "vp-1", trackingNumber: "NEW123456", labelUrl: null, status: "IN_TRANSIT", actualShipAt: new Date("2026-11-26T00:00:00Z"), order: { externalOrderId: "external-1" } };
  const tx = { shipment: { findFirst: async () => previous, update: async () => current }, lifecycleEventOutbox: { create: async (data: typeof events[number]) => events.push(data) } };
  const db = { $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx) } as unknown as PrismaClient;
  await updateViettelTrackingWithLifecycle(db, { tenantId: "tenant-1", shipmentId: "ship-1", carrierShipmentId: "vp-1", trackingNumber: "NEW123456", status: "IN_TRANSIT", actorType: "SYSTEM" });
  assert.equal(events.length, 1);
  assert.equal(events[0].data.tenantId, "tenant-1");
  assert.equal(events[0].data.eventType, "tracking.updated");
  assert.equal(JSON.parse(events[0].data.body).shipment.trackingNumber, "NEW123456");
  current.actualShipAt = null as unknown as Date;
  await updateViettelTrackingWithLifecycle(db, { tenantId: "tenant-1", shipmentId: "ship-1", carrierShipmentId: "vp-1", trackingNumber: "NEW123456", status: "TRACKING_PENDING", actorType: "SYSTEM" });
  assert.equal(events.length, 1, "tracking without handoff must not be sent");
  current.actualShipAt = new Date("2026-11-26T00:00:00Z");
  previous.trackingNumber = "NEW123456";
  await updateViettelTrackingWithLifecycle(db, { tenantId: "tenant-1", shipmentId: "ship-1", carrierShipmentId: "vp-1", trackingNumber: "NEW123456", status: "IN_TRANSIT", actorType: "SYSTEM" });
  assert.equal(events.length, 1, "unchanged tracking must not produce duplicate events");
});
