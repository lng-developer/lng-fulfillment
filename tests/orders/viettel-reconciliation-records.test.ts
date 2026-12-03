import assert from 'node:assert/strict';
import { prisma } from '@/shared/db';
import { saveVpReplacement } from '@/modules/shipment/viettel-reconciliation.repository';
async function main() {
    const original = prisma.$transaction;
    const date = new Date('2026-11-23');
    const order = { id: 'order', externalOrderId: 'external', tenantId: 'tenant', status: 'SHIPPED', updatedAt: date, shipments: [{ id: 'old', carrierCode: 'VIETTEL_POST', carrierAccountId: 'acc2', status: 'IN_TRANSIT', updatedAt: date, actualShipAt: date, actualShipEvidence: null }], items: [{ id: 'item', quantity: 1 }] };
    const candidate = { id: 'new-remote', orderId: 'external', shipmentCode: 'EPK-new', status: 1, trackingNumber: '9214490374008505253650', labelUrl: null, dateCreate: '2026-11-25' };
    const input = { tenantId: 'tenant', accountId: 'acc2', order, selection: { candidate, verified: [{ shipmentId: 'old', status: 'EXCEPTION' }] }, actor: { actorType: 'SYSTEM' } } as unknown as Parameters<typeof saveVpReplacement>[0];
    let changed = false, duplicate = false, writes: Array<{
        kind: string;
        data: Record<string, unknown>;
    }> = [];
    const tx = {
        order: { findFirst: async () => ({ status: 'SHIPPED', updatedAt: changed ? new Date() : date }), update: async ({ where, data }: {
                where: {
                    tenantId: string;
                };
                data: Record<string, unknown>;
            }) => { assert.equal(where.tenantId, 'tenant'); writes.push({ kind: 'order', data }); } },
        shipment: { findMany: async () => [{ id: 'old', updatedAt: date }], findFirst: async () => duplicate ? { id: 'existing' } : null,
            update: async ({ data }: {
                data: Record<string, unknown>;
            }) => { assert.equal(data.carrierShipmentId, undefined); assert.equal(data.trackingNumber, undefined); writes.push({ kind: 'old', data }); },
            create: async ({ data }: {
                data: Record<string, unknown>;
            }) => { writes.push({ kind: 'new', data }); return { id: 'new' }; } },
        orderItem: { findMany: async () => order.items },
        carrierAccount: { findFirst: async ({ where }: {
                where: {
                    tenantId: string;
                    id: string;
                };
            }) => { assert.deepEqual(where, { id: 'acc2', tenantId: 'tenant', carrierCode: 'VIETTEL_POST', status: 'ACTIVE' }); return { id: 'acc2' }; } },
        autoShipmentJob: { count: async () => 0, updateMany: async () => ({ count: 0 }) },
        auditLog: { create: async ({ data }: {
                data: Record<string, unknown>;
            }) => { writes.push({ kind: 'audit', data }); } },
        lifecycleEventOutbox: { create: async ({ data }: { data: Record<string, unknown> }) => { writes.push({ kind: 'event', data }); } },
    };
    prisma.$transaction = (async (fn: (value: unknown) => unknown, options: unknown) => { assert.deepEqual(options, { isolationLevel: 'Serializable' }); return fn(tx); }) as typeof prisma.$transaction;
    try {
        await saveVpReplacement(input);
        const shipment = writes.find(w => w.kind === 'new')!.data;
        assert.equal(shipment.carrierAccountId, 'acc2');
        assert.equal(shipment.status, 'TRACKING_PENDING');
        assert.equal(shipment.actualShipAt, undefined);
        assert.equal(writes.find(w => w.kind === 'old')!.data.status, 'EXCEPTION');
        assert.equal(writes.find(w => w.kind === 'old')!.data.actualShipAt, null);
        assert.equal(writes.find(w => w.kind === 'order')!.data.status, 'IN_PROCESSING');
        assert.ok(writes.some(w => w.kind === 'audit'));
        assert.equal(writes.find(w => w.kind === 'event')!.data.eventType, 'shipment.created');
        writes = [];
        const submission = { reference: 'external-R2', attempt: 2, carrierAccountId: 'acc2' };
        input.order.metadata = { vpSubmission: submission, vpSubmissionInFlight: true, vpSubmissionStartedAt: new Date(0).toISOString() };
        input.selection.candidate.orderReferenceId = 'external-R2';
        await saveVpReplacement(input);
        assert.deepEqual((writes.find(w => w.kind === 'new')!.data.metadata as Record<string, unknown>).vpSubmission, submission);
        assert.equal((writes.find(w => w.kind === 'order')!.data.metadata as Record<string, unknown>).vpSubmissionInFlight, false);
        assert.equal(writes.find(w => w.kind === 'event')!.data.eventType, 'shipment.created');
        writes = [];
        input.selection.candidate.orderReferenceId = 'wrong';
        await assert.rejects(saveVpReplacement(input), /reserved submission/);
        assert.equal(writes.length, 0);
        input.order.shipments[0].status = 'EXCEPTION';
        input.selection.verified = [];
        await saveVpReplacement({ ...input, selectedCarrierShipmentId: 'EPK-new' });
        assert.equal(writes.find(w => w.kind === 'event')!.data.eventType, 'shipment.created');
        assert.equal(writes.find(w => w.kind === 'old'), undefined);
        writes = [];
        await assert.rejects(saveVpReplacement({ ...input, selectedCarrierShipmentId: 'other' }), /selected/);
        assert.equal(writes.length, 0);
        input.selection.candidate.labelUrl = 'https://example.test/label.pdf';
        await saveVpReplacement({ ...input, selectedCarrierShipmentId: 'EPK-new' });
        assert.equal(writes.find(w => w.kind === 'new')!.data.status, 'LABEL_READY');
        assert.equal(writes.find(w => w.kind === 'event')!.data.eventType, 'shipment.label_ready');
        writes = [];
        input.selection.candidate.labelUrl = null;
        input.order.shipments[0].status = 'IN_TRANSIT';
        await assert.rejects(saveVpReplacement({ ...input, selectedCarrierShipmentId: 'EPK-new' }), /selected/);
        assert.equal(writes.length, 0);
        input.order.shipments[0].status = 'EXCEPTION';
        input.selection.candidate.orderReferenceId = 'external-R2';
        changed = true;
        await assert.rejects(saveVpReplacement(input), /changed/);
        assert.equal(writes.length, 0);
        changed = false;
        duplicate = true;
        await assert.rejects(saveVpReplacement(input), /changed/);
        assert.equal(writes.length, 0);
        console.log('PASS: transactional account/history/audit, no fabricated handoff, concurrency and duplicate guards.');
    }
    finally {
        prisma.$transaction = original;
    }
}
void main();
