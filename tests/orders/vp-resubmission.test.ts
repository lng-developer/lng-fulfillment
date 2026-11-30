import assert from "node:assert/strict";
import { selectReservedVpReplacement } from "@/modules/shipment/viettel-reconciliation-policy";
import { hasFreshVpSubmission, nextVpSubmission } from "@/shared/vp-submission";
import { reserveVpSubmission } from "@/modules/shipment/vp-submission-repository";
import { verifyVpResetClaim } from "@/modules/shipment/vp-reset-claim";
import { prisma } from "@/shared/db";
const base = "111-6653838-4621062";
const old = { carrierCode: "VIETTEL_POST", carrierShipmentId: "vp-old", status: "CANCELLED", metadata: { resetVerifiedAt: "verified" } };
const second = { reference: `${base}-R2`, attempt: 2, carrierAccountId: "acc2" };
assert.equal(nextVpSubmission(base, null, [], "acc2").reference, base);
assert.deepEqual(nextVpSubmission(base, null, [old], "acc2"), second);
assert.deepEqual(nextVpSubmission(base, { vpSubmission: second }, [old], "acc1"), second);
assert.deepEqual(nextVpSubmission(base, null, [old, { ...old, carrierShipmentId: null, status: "FAILED_CREATE", metadata: { vpSubmission: second } }], "acc1"), second);
assert.equal(nextVpSubmission(base, { vpSubmission: second }, [old, { ...old, carrierShipmentId: "vp-new", metadata: { vpSubmission: second } }], "acc2").reference, `${base}-R3`);
const history = [{ ...old, id: "old", carrierAccountId: "acc1", trackingNumber: null, createdAt: new Date(0) }];
const remote = { id: "new", orderId: base, shipmentCode: "EPK-new", status: 0, orderReferenceId: second.reference, trackingNumber: null, labelUrl: null, dateCreate: new Date().toISOString() };
assert.equal(selectReservedVpReplacement(second, "acc2", history, [remote])?.candidate.id, "new");
assert.equal(selectReservedVpReplacement(second, "acc1", history, [remote]), null);
assert.equal(selectReservedVpReplacement(second, "acc2", history, [remote, remote]), null);
assert.equal(selectReservedVpReplacement(second, "acc2", history, [{ ...remote, orderReferenceId: "other" }]), null);
assert.equal(selectReservedVpReplacement(second, "acc2", history, [{ ...remote, status: 7 }])?.candidate.status, 7);
assert.equal(hasFreshVpSubmission({ vpSubmissionInFlight: true, vpSubmissionStartedAt: new Date().toISOString() }), true);
assert.equal(hasFreshVpSubmission({ vpSubmissionInFlight: true, vpSubmissionStartedAt: new Date(0).toISOString() }), false);
async function main() {
  await assert.rejects(() => verifyVpResetClaim({ vpSubmission: second, vpSubmissionInFlight: true, vpSubmissionStartedAt: new Date().toISOString() }, async () => { throw new Error("must not query during active create"); }), /request/);
  const stale = { vpSubmission: second, vpSubmissionInFlight: true, vpSubmissionStartedAt: new Date(0).toISOString() };
  await verifyVpResetClaim(stale, async account => { assert.equal(account, "acc2"); return [{ status: 7 }]; });
  await assert.rejects(() => verifyVpResetClaim(stale, async () => [{ status: 0 }]));
  await assert.rejects(() => verifyVpResetClaim(stale, async () => [{ status: 7, id: "new", orderReferenceId: second.reference }]), /Đồng bộ VP/);
  const original = prisma.$transaction;
  let order = { id: "o", tenantId: "t", externalOrderId: base, status: "FULFILLED", metadata: { keep: true }, updatedAt: new Date(), shipments: [old] };
  let writes = 0;
  prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>, options: unknown) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return fn({ order: {
      findFirst: async (args: unknown) => { assert.deepEqual(args, { where: { id: "o", tenantId: "t" }, include: { shipments: { where: { tenantId: "t" } } } }); return order; },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        assert.equal(where.tenantId, "t"); assert.equal(where.updatedAt, order.updatedAt);
        const meta = data.metadata as Record<string, unknown>;
        assert.deepEqual(meta.vpSubmission, second); assert.equal(meta.keep, true); assert.equal(meta.vpSubmissionInFlight, true); assert.ok(meta.vpSubmissionStartedAt);
        assert.equal(data.status, "IN_PROCESSING"); writes++; return { count: 1 };
      },
    } });
  }) as typeof prisma.$transaction;
  try {
    assert.deepEqual(await reserveVpSubmission("t", "o", "acc2"), second);
    assert.equal(writes, 1);
    order = { ...order, status: "IN_PROCESSING" }; await assert.rejects(() => reserveVpSubmission("t", "o", "acc2"));
    order = { ...order, status: "FULFILLED", shipments: [{ ...old, status: "CREATED" }] }; await assert.rejects(() => reserveVpSubmission("t", "o", "acc2"));
    order = { ...order, shipments: [{ ...old, metadata: { resetVerifiedAt: "" } }] }; await assert.rejects(() => reserveVpSubmission("t", "o", "acc2"));
    assert.equal(writes, 1);
    console.log("PASS VP retry reference reservation, cancellation gate, stable retry, original ID and tenant isolation");
  } finally { prisma.$transaction = original; }
}
void main();
