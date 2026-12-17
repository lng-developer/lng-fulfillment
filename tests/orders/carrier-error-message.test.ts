import assert from "node:assert/strict";
import { getErrorMessage, ApiError } from "../../src/lib/api/base";
import { getShipmentIssue } from "../../src/shared/shipment-issue";
import { buildShipmentFailureSummary } from "../../src/modules/order/shipment-failure";

for (const [carrierCode, message, expected] of [
  ["VIETTEL_POST", "Viettel Post: Sender address is invalid", /người gửi/],
  ["VIETTEL_POST", "Viettel Post: Receiver address is invalid", /người nhận/],
  ["GKE_LOGISTICS", "GKE Logistics rejected the request: 收件人地址超出服务商服务范围", /vùng phục vụ/],
] as const) {
  const carrier = { carrierCode, message: message + " private@example.test" };
  const issue = getShipmentIssue({ carrierCode, status: "FAILED_CREATE", metadata: { carrier } })!;
  assert.match(issue, expected);
  assert.ok(!issue.includes("private"));
  assert.equal(getErrorMessage(new ApiError(400, "CARRIER_ERROR", carrier.message, { carrierCode })), issue);
  assert.equal(buildShipmentFailureSummary({ carrier })?.message, issue);
}

const error = new ApiError(
  502,
  "CARRIER_ERROR",
  "YunExpress OMS request was rejected.",
  {
    carrierCode: "YUNEXPRESS_OMS",
    reason: "REMOTE_REJECTED",
    retryable: false,
    safeMetadata: {
      code: "1001",
      message: "Submission failed!",
      itemRemarks: [
        "Reachable country validation failed. Please modify the destination.",
      ],
      itemCustomerOrderNumbers: ["ORDER-1"],
    },
  },
);

assert.equal(
  getErrorMessage(error),
  "Reachable country validation failed. Please modify the destination.",
);
