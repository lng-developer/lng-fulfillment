const GKE_BAD_CREDENTIALS = "GKE Logistics báo sai tên đăng nhập hoặc mật khẩu. Kiểm tra tài khoản GKE trong Settings → Carrier Accounts.";
const GKE_LOGIN_FAILED = "Không đăng nhập được vào GKE Logistics. Kiểm tra tài khoản GKE trong Settings → Carrier Accounts.";

export function getGkeLoginIssue(detail: unknown): string {
  const text = Array.isArray(detail) ? detail[0] : detail;
  return typeof text === "string" && /^(wrong|invalid|incorrect) username or password[.!]?$/i.test(text.trim())
    ? GKE_BAD_CREDENTIALS
    : GKE_LOGIN_FAILED;
}

export function getCarrierGuidance(carrierCode: string | null | undefined, message: string): string | null {
  if (carrierCode === "VIETTEL_POST") {
    if (/sender address is invalid/i.test(message)) {
      return "Viettel Post báo địa chỉ người gửi không hợp lệ. Kiểm tra địa chỉ kho và mã bưu chính trong tài khoản gửi hàng.";
    }
    if (/receiver address is invalid/i.test(message)) {
      return "Viettel Post báo địa chỉ người nhận không hợp lệ. Kiểm tra số nhà, đường, thành phố, bang và mã bưu chính của người nhận.";
    }
    if (/not enough balance|không đủ số dư|chưa đủ số dư|partner_not_enough_balance/i.test(message)) {
      return "Tài khoản Viettel Post không đủ số dư. Nạp tiền vào tài khoản đã chọn rồi gửi lại đơn.";
    }
  }
  if (carrierCode === "GKE_LOGISTICS") {
    if (message === GKE_BAD_CREDENTIALS || message === GKE_LOGIN_FAILED) return message;
    if (/余额不足|insufficient balance|not enough balance|không đủ số dư/i.test(message)) {
      return "Tài khoản GKE Logistics không đủ số dư. Nạp tiền vào tài khoản GKE rồi gửi lại đơn.";
    }
    if (/超出服务商服务范围|outside (the )?service area/i.test(message)) {
      return "Địa chỉ người nhận nằm ngoài vùng phục vụ của GKE Logistics. Kiểm tra mã bưu chính hoặc chọn dịch vụ khác.";
    }
  }
  return null;
}

// Only expose curated guidance, not raw carrier response metadata.
export function getShipmentIssue(shipment: { status?: string; carrierCode?: string | null; metadata?: unknown; trackingNumber?: string | null; carrierShipmentId?: string | null } | undefined): string | null {
  if (!shipment || !["FAILED_CREATE", "EXCEPTION"].includes(shipment.status ?? "")) return null;
  type Failure = { message?: unknown; creationVerified?: unknown; safeMetadata?: { detail?: unknown } };
  const metadata = shipment.metadata as { carrier?: Failure; safe?: Failure } | null;
  const carrier = metadata?.carrier ?? metadata?.safe;
  const message = typeof carrier?.message === "string" ? carrier.message : "";
  // Older login failures stored the reason separately from the generic message.
  if (shipment.carrierCode === "GKE_LOGISTICS" && message === "GKE Logistics authentication failed.") {
    return getGkeLoginIssue(carrier?.safeMetadata?.detail);
  }
  if (shipment.carrierCode === "VIETTEL_POST" && shipment.status === "FAILED_CREATE" &&
      (shipment.trackingNumber || shipment.carrierShipmentId)) {
    return "Đã có mã vận đơn Viettel Post. Đồng bộ VP để đối soát, tránh gửi lại đơn trùng.";
  }
  if (shipment.carrierCode === "VIETTEL_POST" && carrier?.creationVerified === false) {
    return "VP đã trả mã nhưng vận đơn chưa được xác minh hoặc đang lỗi. Cần đối soát trước khi gửi lại.";
  }
  const guidance = getCarrierGuidance(shipment.carrierCode, message);
  if (guidance) return guidance;
  return shipment.status === "FAILED_CREATE"
    ? "Tạo vận đơn thất bại. Kiểm tra thông tin và lỗi của hãng vận chuyển trước khi gửi lại."
    : "Vận đơn có lỗi. Cần kiểm tra hãng vận chuyển.";
}
