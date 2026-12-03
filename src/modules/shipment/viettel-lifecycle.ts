import type { AuditActorType, Prisma, PrismaClient, ShipmentStatus } from "@prisma/client";
import { normalizeViettelPostTrackingNumber } from "@/integrations/viettel-post/adapter";
import { createLifecycleOutboxInTransaction } from "@/modules/callback/repository";

export type ViettelTrackingWrite = {
  tenantId: string; shipmentId: string; carrierShipmentId: string; trackingNumber: string;
  labelUrl?: string | null; status: ShipmentStatus; metadata?: Prisma.InputJsonValue;
  actorType: AuditActorType; actorId?: string;
};

export async function updateViettelTrackingWithLifecycle(db: PrismaClient, input: ViettelTrackingWrite) {
  return db.$transaction(async (tx) => {
    const previous = await tx.shipment.findFirst({ where: { id: input.shipmentId, tenantId: input.tenantId }, select: { trackingNumber: true, status: true } });
    const row = await tx.shipment.update({
      where: { id: input.shipmentId, tenantId: input.tenantId, status: { not: "CANCELLED" } },
      data: {
        carrierCode: "VIETTEL_POST", carrierShipmentId: input.carrierShipmentId,
        trackingNumber: normalizeViettelPostTrackingNumber(input.trackingNumber) ?? input.trackingNumber,
        labelUrl: input.labelUrl ?? null, status: input.status, updatedAt: new Date(),
        ...(input.metadata ? { metadata: input.metadata } : {}),
        statusHistory: { create: { tenantId: input.tenantId, status: input.status, note: "Tracking synced from Viettel Post Global.", actorType: input.actorType, actorId: input.actorId } },
      },
      include: { order: { select: { externalOrderId: true } } },
    });
    if (row.actualShipAt && normalizeViettelPostTrackingNumber(row.trackingNumber) && previous && (previous.trackingNumber !== row.trackingNumber || previous.status !== row.status)) {
      await createLifecycleOutboxInTransaction(tx, {
        eventType: "tracking.updated", tenantId: input.tenantId, orderId: row.orderId, shipmentId: row.id,
        externalOrderId: row.order.externalOrderId,
        shipment: { shipmentId: row.id, carrierCode: "VIETTEL_POST", carrierShipmentId: row.carrierShipmentId, trackingNumber: row.trackingNumber, labelUrl: row.labelUrl, status: row.status, actualShipAt: row.actualShipAt.toISOString() },
      });
    }
    const { order: _order, ...shipment } = row;
    void _order;
    return shipment;
  });
}
