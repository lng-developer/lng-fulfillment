"use client";

import type React from "react";
import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { getCarrierAccounts } from "@/lib/api/carrier-accounts";
import type { CarrierAccount } from "@/types/settings";
import type { OrderListItem } from "@/types/orders";

export function ResetOrderModal({
  order,
  onClose,
  onSubmit,
}: {
  order: OrderListItem;
  onClose: () => void;
  onSubmit: (oldCarrierAccountId?: string) => void;
}) {
  const [accounts, setAccounts] = useState<CarrierAccount[]>([]);
  const [oldAccount, setOldAccount] = useState(order.latestCarrierAccountId || "");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void getCarrierAccounts(controller.signal).then(setAccounts).catch(() => {
      if (!controller.signal.aborted) setError("Không tải được tài khoản carrier. Vui lòng mở lại hộp thoại.");
    });
    return () => controller.abort();
  }, []);
  const needsOldAccount = Boolean(order.latestCarrierCode) && !order.latestCarrierAccountId;
  return (
    <Modal
      footer={
        <>
          <Button autoFocus data-autofocus="true" onClick={onClose} variant="secondary">
            Đóng
          </Button>
          <Button
            disabled={Boolean(error) || (needsOldAccount && !oldAccount)}
            onClick={() => onSubmit(oldAccount || undefined)}
            variant="primary"
          >
            Xác minh và reset
          </Button>
        </>
      }
      icon={
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#e3f1df] text-[#008060]">
          <RotateCcw className="h-4 w-4" aria-hidden />
        </span>
      }
      onClose={onClose}
      size="md"
      subtitle="Xác minh hủy vận đơn cũ trước khi cho phép gửi lại."
      title="Reset để gửi lại"
    >
      <div className="grid gap-3">
        <div className="rounded-lg border border-[#e1e3e5] bg-[#f6f6f7] p-3 text-xs text-[#4a4a4a]">
          Hãy hủy vận đơn trên hãng trước. Hệ thống chỉ kiểm tra việc hủy, giữ lịch sử và dừng job tự động cũ. Sau reset, chọn tài khoản mới ở bước Ship; hệ thống không tự gửi lại. Lần gửi VP tiếp theo dùng mã tham chiếu mới (-R2, -R3…), giữ nguyên mã đơn gốc và lịch sử vận đơn.
        </div>
        <label className="grid gap-1 text-xs font-medium text-[#202223]">
          Tài khoản cũ dùng để xác minh (không phải tài khoản gửi lại)
          <select
            className="h-9 rounded-lg border border-[#c9cccf] bg-white px-2.5 text-xs text-[#202223] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060]"
            disabled={Boolean(order.latestCarrierAccountId)}
            onChange={(event) => setOldAccount(event.target.value)}
            value={oldAccount}
          >
            <option value="">Chọn tài khoản cũ</option>
            {accounts
              .filter((a) => !order.latestCarrierCode || a.carrierCode === order.latestCarrierCode)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.displayName}
                </option>
              ))}
          </select>
        </label>
        {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
        <div className="grid gap-2 text-xs">
          <InfoRow label="Order #" mono value={order.orderNumber ?? order.externalOrderId} />
          <InfoRow label="Current status" value={order.status} />
          <InfoRow label="Next status" value="FULFILLED (Sẵn sàng ship)" />
        </div>
      </div>
    </Modal>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#f1f2f4] py-2 last:border-b-0">
      <span className="text-[#6d7175]">{label}</span>
      <span className={mono ? "text-right font-mono text-[11px] text-[#202223]" : "text-right text-[#202223]"}>
        {value}
      </span>
    </div>
  );
}
