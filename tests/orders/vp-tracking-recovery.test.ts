import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "@/shared/db";
import { resolveFailedVpTracking } from "@/modules/shipment/vp-tracking-recovery";
import { updateShipmentTrackingSyncResult } from "@/modules/shipment/repository";

const shipment = {
  id: "shipment", orderId: "order", externalOrderId: "external", carrierAccountId: "account",
  carrierShipmentId: null, trackingNumber: null, createdAt: new Date(), updatedAt: new Date(),
  vpSubmission: { reference: "external-R2", attempt: 2, carrierAccountId: "account" },
};
const remote = {
  orderId: "external", orderReferenceId: "external-R2", status: 0, id: "remote",
  shipmentCode: "EPK1234", trackingNumber: "9214490374008505253650",
  labelUrl: "https://example.test/label", dateCreate: "2026-12-16",
};

test("VP status 0 with one exact match recovers tracking without handoff", () => {
  const result = resolveFailedVpTracking(shipment, "account", [remote]);
  assert.equal(result.status, "TRACKING_PENDING");
  assert.equal(result.trackingNumber, remote.trackingNumber);
  assert.equal(result.carrierShipmentId, remote.id);
  assert.deepEqual(result.events, []);
  assert.equal(resolveFailedVpTracking({ ...shipment, trackingNumber: remote.trackingNumber,
    carrierShipmentId: remote.id }, "account", [remote]).status, "TRACKING_PENDING");
});

test("ambiguous, mismatched and unverified VP results cannot overwrite a failure", () => {
  for (const results of [[], [remote, { ...remote, id: "other" }], [{ ...remote, orderId: "other" }],
    [{ ...remote, orderReferenceId: "external" }], [{ ...remote, trackingNumber: null }],
    ...[4, 5, 6, 7, 11, 99].map(status => [{ ...remote, status }])]) {
    assert.throws(() => resolveFailedVpTracking(shipment, "account", results));
  }
  assert.throws(() => resolveFailedVpTracking(shipment, "other", [remote]));
  assert.throws(() => resolveFailedVpTracking({ ...shipment, trackingNumber: "different" }, "account", [remote]));
  assert.throws(() => resolveFailedVpTracking({ ...shipment, carrierShipmentId: "other" }, "account", [remote]));
});

test("recovery guards shipment and order, records history and queues the corrected event atomically", async () => {
  const original = prisma.$transaction;
  const writes: string[] = [];
  let eligible = true;
  let duplicate = false;
  const tx = {
    shipment: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        assert.equal(where.tenantId, "tenant");
        assert.deepEqual(where.OR, [{ trackingNumber: remote.trackingNumber }, { carrierShipmentId: remote.id }]);
        return duplicate ? { id: "other" } : null;
      },
      update: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        assert.equal(where.tenantId, "tenant");
        assert.equal(where.status, "FAILED_CREATE");
        assert.equal(where.updatedAt, shipment.updatedAt);
        assert.equal(data.actualShipAt, undefined);
        assert.ok(data.statusHistory);
        writes.push("shipment");
        return { ...shipment, ...data, carrierCode: "VIETTEL_POST", items: [], order: { externalOrderId: "external" } };
      },
    },
    order: { updateMany: async ({ where, data }: { where: Record<string, unknown>; data: { status: string } }) => {
      assert.equal(where.tenantId, "tenant");
      assert.equal(where.id, "order");
      assert.equal(data.status, "IN_PROCESSING");
      assert.ok(where.status);
      writes.push("order");
      return { count: eligible ? 1 : 0 };
    } },
    orderStatusHistory: { create: async () => { writes.push("history"); } },
    lifecycleEventOutbox: { create: async ({ data }: { data: { body: string } }) => {
      assert.equal(JSON.parse(data.body).shipment.status, "TRACKING_PENDING");
      writes.push("event");
    } },
  };
  prisma.$transaction = (async (run: (client: typeof tx) => Promise<unknown>) => run(tx)) as unknown as typeof original;
  try {
    const save = () => updateShipmentTrackingSyncResult({
      tenantId: "tenant", shipmentId: shipment.id, actorType: "SYSTEM", status: "TRACKING_PENDING",
      carrierShipmentId: remote.id, trackingNumber: remote.trackingNumber, statusChanged: true,
      emitLifecycleEvent: true, vpRecovery: shipment,
    });
    await save();
    assert.deepEqual(writes.sort(), ["event", "history", "order", "shipment"]);
    writes.length = 0;
    eligible = false;
    await assert.rejects(save, /đối soát|thay đổi/i);
    assert.ok(!writes.includes("event"));
    writes.length = 0;
    duplicate = true;
    await assert.rejects(save, /vận đơn khác/i);
    assert.equal(writes.length, 0);
  } finally { prisma.$transaction = original; }
});
