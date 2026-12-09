import { prisma } from "@/shared/db";
import { asRecord, buildCustomizationOptions, buildPortalCostCenter } from "@/modules/order/repository";
import type { Prisma } from "@prisma/client";
import { resolveProductAttributes } from "./attributes";
import type { ShippedItem } from "./types";

/** Shipment items sent in [from, to), falling back to createdAt for active shipments without actualShipAt. */
export async function listShippedItems(
  tenantId: string,
  from: Date,
  to: Date,
): Promise<ShippedItem[]> {
  const rows = await prisma.shipmentItem.findMany({
    where: {
      tenantId,
      shipment: {
        tenantId,
        status: { not: "CANCELLED" },
        OR: [
          { actualShipAt: { gte: from, lt: to } },
          {
            actualShipAt: null,
            status: {
              in: ["CREATED", "LABEL_READY", "TRACKING_PENDING", "IN_TRANSIT", "DELIVERED"],
            },
            createdAt: { gte: from, lt: to },
          },
        ],
      },
    },
    select: {
      quantity: true,
      shipment: {
        select: {
          order: { select: { orderNumber: true, externalOrderId: true } },
        },
      },
      orderItem: {
        select: {
          sku: true,
          title: true,
          name: true,
          costCenterSnapshot: true,
          customizationData: true,
          rawPayload: true,
        },
      },
    },
  });

  return rows.map(({ quantity, shipment, orderItem }) => {
    // Same customization source order as the order detail view.
    const raw = asRecord(orderItem.rawPayload);
    const options = buildCustomizationOptions(
      orderItem.customizationData ??
        (raw?.customizationData as Prisma.JsonValue | undefined) ??
        (raw?.customization as Prisma.JsonValue | undefined) ??
        null,
    );
    return {
      orderNumber: shipment.order.orderNumber ?? shipment.order.externalOrderId,
      sku: orderItem.sku,
      name: orderItem.title ?? orderItem.name,
      quantity,
      ...resolveProductAttributes(buildPortalCostCenter(orderItem.costCenterSnapshot), options),
    };
  });
}
