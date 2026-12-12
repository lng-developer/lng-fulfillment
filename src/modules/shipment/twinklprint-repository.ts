import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/db";
import { AppError } from "@/shared/errors";
import { TWINKLPRINT, type TwinklprintCreateOrderStatus, type TwinklprintSubmission } from "@/shared/twinklprint";

const submissionSelect = {
  id: true,
  status: true,
  carrierAccountId: true,
  carrierShipmentId: true,
  metadata: true,
  updatedAt: true,
} satisfies Prisma.ShipmentSelect;

export function getTwinklprintOrder(tenantId: string, orderId: string) {
  return prisma.order.findFirst({
    where: { tenantId, id: orderId },
    select: {
      status: true,
      updatedAt: true,
      recipientName: true,
      recipientPhone: true,
      recipientAddress: true,
      destinationCountry: true,
      items: {
        where: { tenantId },
        select: { id: true, quantity: true, fulfillmentFile: true },
      },
      shipments: {
        where: { tenantId, carrierCode: TWINKLPRINT },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: submissionSelect,
      },
    },
  });
}

type Submission = NonNullable<Awaited<ReturnType<typeof getTwinklprintOrder>>>["shipments"][number];

export async function startTwinklprintSubmission(input: {
  tenantId: string;
  orderId: string;
  orderUpdatedAt: Date;
  orderStatus: TwinklprintCreateOrderStatus;
  actorId: string;
  carrierAccountId: string;
  items: Array<{ orderItemId: string; quantity: number }>;
}): Promise<Submission> {
  const { tenantId, orderId, actorId, carrierAccountId } = input;
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.updateMany({
      where: { tenantId, id: orderId, status: input.orderStatus, updatedAt: input.orderUpdatedAt },
      data: { status: "IN_PROCESSING" },
    });
    if (order.count !== 1) {
      throw new AppError("CONFLICT", "Đơn đã thay đổi hoặc đang được xử lý. Vui lòng tải lại.", 409);
    }

    const existing = await tx.shipment.findFirst({
      where: { tenantId, orderId, carrierCode: TWINKLPRINT },
      orderBy: { createdAt: "desc" },
      select: submissionSelect,
    });
    if (existing && (existing.status !== "FAILED_CREATE" || existing.carrierAccountId !== carrierAccountId)) {
      throw new AppError("CONFLICT", "Hãy đối soát lần gửi Twinklprint bằng tài khoản đã chọn trước đó.", 409);
    }

    const otherShipment = await tx.shipment.findFirst({
      where: {
        tenantId, orderId,
        status: { not: "CANCELLED" },
        AND: [
          { OR: [{ carrierCode: { not: TWINKLPRINT } }, { carrierCode: null }] },
          { OR: [
            { status: { notIn: ["DRAFT", "FAILED_CREATE"] } },
            { carrierShipmentId: { not: null } },
            { trackingNumber: { not: null } },
            { labelUrl: { not: null } },
            { actualShipAt: { not: null } },
            { metadata: { path: ["carrier", "retryable"], equals: true } },
          ] },
        ],
      },
      select: { id: true },
    });
    if (otherShipment) {
      throw new AppError("CONFLICT", "Đơn đã có vận đơn đang xử lý.", 409);
    }

    await tx.orderStatusHistory.create({
      data: { tenantId, orderId, actorType: "USER", actorId, status: "IN_PROCESSING", note: "Đang tạo đơn Twinklprint." },
    });
    const items = input.items.map((item) => ({ tenantId, ...item }));
    const metadata = { twinklprint: { previousOrderStatus: input.orderStatus } };
    const statusHistory = {
      create: { tenantId, actorType: "USER" as const, actorId, status: "CREATING" as const, note: "Đang tạo đơn Twinklprint." },
    };
    if (existing) {
      return tx.shipment.update({
        where: { tenantId, id: existing.id, status: "FAILED_CREATE" },
        data: { status: "CREATING", metadata, items: { deleteMany: { tenantId }, create: items }, statusHistory },
        select: submissionSelect,
      });
    }
    return tx.shipment.create({
      data: { tenantId, orderId, carrierAccountId, carrierCode: TWINKLPRINT, status: "CREATING", metadata, items: { create: items }, statusHistory },
      select: submissionSelect,
    });
  });
}

export function finishTwinklprintSubmission(input: {
  tenantId: string;
  orderId: string;
  actorId: string;
  previous: Submission;
  status: "CREATED" | "FAILED_CREATE" | "EXCEPTION";
  vendorId?: string;
  vendorStatus: TwinklprintSubmission["vendorStatus"];
  estimatedCost: number | null;
  message: string | null;
}): Promise<Submission> {
  const { tenantId, orderId, actorId, previous, status } = input;
  const previousOrderStatus = readPreviousOrderStatus(previous.metadata);
  return prisma.$transaction(async (tx) => {
    const where = { tenantId, orderId, id: previous.id, carrierCode: TWINKLPRINT };
    const changed = await tx.shipment.updateMany({
      where: { ...where, status: previous.status, updatedAt: previous.updatedAt },
      data: {
        status,
        ...(input.vendorId ? { carrierShipmentId: input.vendorId } : {}),
        metadata: { twinklprint: { previousOrderStatus, vendorStatus: input.vendorStatus, estimatedCost: input.estimatedCost, message: input.message } },
      },
    });
    if (changed.count) {
      if (status !== previous.status) {
        await tx.shipmentStatusHistory.create({
          data: { tenantId, shipmentId: previous.id, status, actorType: "USER", actorId, note: input.message ?? "Đã xác nhận mã đơn Twinklprint." },
        });
      }
      if (status === "FAILED_CREATE") {
        const order = await tx.order.updateMany({
          where: { tenantId, id: orderId, status: "IN_PROCESSING" },
          data: { status: previousOrderStatus },
        });
        if (order.count) {
          await tx.orderStatusHistory.create({
            data: { tenantId, orderId, actorType: "USER", actorId, status: previousOrderStatus, note: input.message ?? "Twinklprint chưa tạo đơn." },
          });
        }
      }
    }
    const row = await tx.shipment.findFirst({ where, select: submissionSelect });
    if (!row) throw new AppError("NOT_FOUND", "Không tìm thấy lần gửi Twinklprint.", 404);
    return row;
  });
}

function readPreviousOrderStatus(metadata: Prisma.JsonValue): TwinklprintCreateOrderStatus {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return "RECEIVED";
  const attempt = metadata.twinklprint;
  if (attempt && typeof attempt === "object" && !Array.isArray(attempt) && attempt.previousOrderStatus === "READY_TO_SHIP") {
    return "READY_TO_SHIP";
  }
  return "RECEIVED";
}
