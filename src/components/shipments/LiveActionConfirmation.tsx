"use client";

import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { getErrorMessage } from "@/lib/api/base";
import { executeShipment, type ShipmentCarrierCode } from "@/lib/api/shipments";
import { toastError } from "@/lib/toast";
import { getCarrierPresentation } from "./carrier-presentation";
import type { ShipOrderOptions } from "@/modules/shipment/types";

export function LiveActionConfirmation({
  shipmentId,
  carrierCode = "YUNEXPRESS_OMS",
  carrierAccountId = null,
  options,
  onSuccess,
  onCancel,
}: {
  shipmentId: string;
  carrierCode?: ShipmentCarrierCode;
  carrierAccountId?: string | null;
  options?: ShipOrderOptions;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const [typedValue, setTypedValue] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const presentation = getCarrierPresentation(carrierCode);

  useEffect(() => {
    setChecked(false);
    setTypedValue("");
    setHasSubmitted(false);
    setError(null);
  }, [carrierAccountId, carrierCode, options]);

  const canConfirm =
    checked && typedValue === presentation.confirmationText && !isSubmitting && !hasSubmitted;

  async function confirm() {
    if (!canConfirm) {
      return;
    }

    setIsSubmitting(true);
    setHasSubmitted(true);
    setError(null);

    try {
      const result = await executeShipment(shipmentId, carrierCode, carrierAccountId, options) as { shipment?: { status?: string } };
      if (result.shipment?.status === "EXCEPTION") {
        toastError("VP đã trả mã nhưng vận đơn cần đối soát trước khi gửi lại.");
      }
      onSuccess();
    } catch (executionError) {
      const safeMessage = getErrorMessage(executionError);
      setError(
        "Thực thi vận đơn thất bại. Vui lòng kiểm tra lại trạng thái hoặc xác nhận lại.",
      );
      toastError(`Thực thi thất bại: ${safeMessage}`);
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      disabled={isSubmitting}
      footer={
        <>
          <Button disabled={isSubmitting} onClick={onCancel} variant="secondary">
            Hủy
          </Button>
          <Button
            disabled={!canConfirm}
            isLoading={isSubmitting}
            onClick={confirm}
            variant="danger"
          >
            {isSubmitting ? "Đang gửi lệnh..." : "Xác nhận tạo vận đơn thật"}
          </Button>
        </>
      }
      icon={
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600">
          <AlertTriangle className="h-4 w-4" aria-hidden />
        </div>
      }
      onClose={onCancel}
      size="md"
      subtitle={presentation.liveWarning}
      title="XÁC NHẬN TẠO VẬN ĐƠN THẬT (LIVE)"
    >
      <div className="grid gap-3.5">
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-800">
          <p className="font-semibold">Lưu ý rủi ro:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
            <li>Lệnh vận chuyển sẽ được gửi trực tiếp đến hệ thống {presentation.name}</li>
            <li>Không thể tự động hoàn tác sau khi tạo thành công</li>
            <li>Có thể phát sinh cước phí vận chuyển thực tế</li>
          </ul>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-[#4a4a4a]">
          <input
            checked={checked}
            className="mt-0.5 h-4 w-4 rounded border-[#c9cccf] text-rose-600 focus:ring-rose-500"
            disabled={isSubmitting || hasSubmitted}
            onChange={(event) => setChecked(event.target.checked)}
            type="checkbox"
          />
          <span>Tôi hiểu đây là thao tác thật với đối tác vận chuyển</span>
        </label>

        <label className="grid gap-1.5 text-xs font-medium text-[#4a4a4a]">
          Nhập chữ xác nhận:{" "}
          <span className="font-mono text-xs font-semibold text-rose-700">
            {presentation.confirmationText}
          </span>
          <input
            className="h-9 rounded-lg border border-[#c9cccf] bg-white px-3 font-mono text-xs text-[#202223] focus:border-rose-500 focus:outline-none focus:ring-1 focus:ring-rose-500 disabled:cursor-not-allowed disabled:bg-[#f6f6f7]"
            disabled={isSubmitting || hasSubmitted}
            onChange={(event) => setTypedValue(event.target.value)}
            value={typedValue}
          />
        </label>

        {error ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
