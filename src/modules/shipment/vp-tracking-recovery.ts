import { normalizeTrackingStatus, type VpRemoteShipment } from "@/integrations/viettel-post/adapter";
import type { GetCarrierTrackingResult } from "@/modules/carrier";
import { AppError } from "@/shared/errors";
import { safeLabelUrl } from "@/shared/label-url";
import type { ShipmentDetail } from "./types";

type FailedShipment = Pick<ShipmentDetail,
  "externalOrderId" | "carrierAccountId" | "vpSubmission" | "carrierShipmentId" | "trackingNumber"
>;

export function resolveFailedVpTracking(
  shipment: FailedShipment,
  accountId: string | null | undefined,
  remote: VpRemoteShipment[],
) {
  const submission = shipment.vpSubmission;
  if (!accountId || accountId !== shipment.carrierAccountId || submission?.carrierAccountId !== accountId) {
    throw new AppError("CONFLICT", "Không xác minh được tài khoản Viettel Post của lần gửi này. Cần đối soát trước khi gửi lại.", 409);
  }
  // A cancelled previous attempt may share the order number with a resubmission.
  const active = remote.filter(item => item.orderId === shipment.externalOrderId && ![5, 6, 7].includes(item.status));
  const match = active[0];
  if (active.length !== 1 || !match.id || !match.shipmentCode ||
      match.orderReferenceId !== submission.reference ||
      (shipment.carrierShipmentId && ![match.id, match.shipmentCode].includes(shipment.carrierShipmentId)) ||
      (shipment.trackingNumber && shipment.trackingNumber !== match.trackingNumber)) {
    throw new AppError("CONFLICT", "Chưa xác định được duy nhất một vận đơn Viettel Post khớp với lần gửi này. Kiểm tra mã đơn và tài khoản trước khi gửi lại.", 409);
  }
  const status = normalizeTrackingStatus(match.status);
  if (!match.trackingNumber || (status !== "TRACKING_PENDING" && status !== "IN_TRANSIT" && status !== "DELIVERED")) {
    throw new AppError("CONFLICT", "Viettel Post chưa trả tracking hoặc trạng thái hợp lệ. Đồng bộ lại sau và tránh tạo trùng vận đơn.", 409);
  }
  return {
    carrierCode: "VIETTEL_POST",
    carrierShipmentId: match.id,
    trackingNumber: match.trackingNumber,
    labelUrl: safeLabelUrl(match.labelUrl),
    status,
    events: [],
    latestEvent: null,
    metadata: { safe: { shipmentStatus: match.status, shipmentCode: match.shipmentCode, creationVerified: true } },
  } satisfies GetCarrierTrackingResult;
}
