import { prisma } from "@/shared/db";
import { AppError } from "@/shared/errors";
import { nextVpSubmission } from "@/shared/vp-submission";

export async function reserveVpSubmission(tenantId: string, orderId: string, carrierAccountId: string) {
  return prisma.$transaction(async tx => {
    const order = await tx.order.findFirst({ where: { id: orderId, tenantId }, include: { shipments: { where: { tenantId } } } });
    if (!order || !["READY_TO_SHIP", "FULFILLED"].includes(order.status)) throw new AppError("CONFLICT", "Đơn đã thay đổi hoặc đang gửi. Vui lòng tải lại.", 409);
    for (const s of order.shipments) {
      if (s.carrierShipmentId || s.trackingNumber || !["DRAFT", "FAILED_CREATE", "CANCELLED"].includes(s.status)) {
        const meta = s.metadata as { resetVerifiedAt?: string } | null;
        if (s.status !== "CANCELLED" || !meta?.resetVerifiedAt) throw new AppError("CONFLICT", "Cần xác minh hủy và reset vận đơn cũ trước khi gửi lại.", 409);
      }
    }
    const submission = nextVpSubmission(order.externalOrderId, order.metadata, order.shipments, carrierAccountId);
    if (submission.carrierAccountId !== carrierAccountId) throw new AppError("CONFLICT", "Lần gửi đang chờ đối soát thuộc tài khoản VP khác. Dùng đúng tài khoản trước khi gửi lại.", 409);
    const metadata = order.metadata && typeof order.metadata === "object" && !Array.isArray(order.metadata) ? order.metadata : {};
    const changed = await tx.order.updateMany({ where: { id: orderId, tenantId, status: order.status, updatedAt: order.updatedAt }, data: { status: "IN_PROCESSING", metadata: { ...metadata, vpSubmission: submission, vpSubmissionInFlight: true, vpSubmissionStartedAt: new Date().toISOString() } } });
    if (changed.count !== 1) throw new AppError("CONFLICT", "Đơn đang được xử lý. Vui lòng tải lại.", 409);
    return submission;
  }, { isolationLevel: "Serializable" }).catch(error => {
    if (error?.code === "P2034") throw new AppError("CONFLICT", "Đơn đang được xử lý đồng thời. Vui lòng tải lại.", 409);
    throw error;
  });
}

export async function finishVpSubmission(tenantId: string, orderId: string, reference: string, previousStatus?: "FULFILLED" | "READY_TO_SHIP") {
  await prisma.$transaction(async tx => {
    const order = await tx.order.findFirst({ where: { id: orderId, tenantId }, select: { metadata: true, updatedAt: true } });
    const metadata = order?.metadata && typeof order.metadata === "object" && !Array.isArray(order.metadata) ? order.metadata : {};
    if ((metadata.vpSubmission as { reference?: string } | undefined)?.reference !== reference) throw new AppError("CONFLICT", "Mã lần gửi đã thay đổi. Cần đối soát.", 409);
    const result = await tx.order.updateMany({ where: { id: orderId, tenantId, updatedAt: order!.updatedAt, status: "IN_PROCESSING" }, data: { ...(previousStatus ? { status: previousStatus } : {}), metadata: { ...metadata, vpSubmissionInFlight: false } } });
    if (result.count !== 1) throw new AppError("CONFLICT", "Đơn đã thay đổi. Cần đối soát.", 409);
  }, { isolationLevel: "Serializable" });
}
