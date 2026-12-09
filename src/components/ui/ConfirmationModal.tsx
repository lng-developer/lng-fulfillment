"use client";

import { AlertTriangle } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import { Modal } from "./Modal";
import { WarningBox } from "./WarningBox";

export function ConfirmationModal({
  title,
  description,
  confirmLabel,
  variant = "default",
  requireTypedConfirmation,
  requireCheckbox,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  variant: "default" | "danger" | "live";
  requireTypedConfirmation?: string;
  requireCheckbox?: string;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  const [typedValue, setTypedValue] = useState("");
  const [checked, setChecked] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pendingRef = useRef(false);
  const canConfirm =
    (!requireTypedConfirmation ||
      typedValue === requireTypedConfirmation) &&
    (!requireCheckbox || checked) &&
    !isPending;

  async function confirm() {
    if (!canConfirm || pendingRef.current) {
      return;
    }

    pendingRef.current = true;
    setIsPending(true);
    try {
      await onConfirm();
    } finally {
      pendingRef.current = false;
      setIsPending(false);
    }
  }

  const icon =
    variant !== "default" ? (
      <span
        className={cn(
          "grid h-8 w-8 shrink-0 place-items-center rounded-lg border",
          variant === "danger"
            ? "border-rose-200 bg-rose-50 text-rose-600"
            : "border-amber-200 bg-amber-50 text-amber-600",
        )}
      >
        <AlertTriangle className="h-4 w-4" aria-hidden />
      </span>
    ) : undefined;

  return (
    <Modal
      disabled={isPending}
      footer={
        <>
          <Button
            autoFocus
            data-autofocus="true"
            disabled={isPending}
            onClick={onCancel}
            variant="secondary"
          >
            Hủy bỏ
          </Button>
          <Button
            disabled={!canConfirm}
            isLoading={isPending}
            onClick={confirm}
            variant={variant === "danger" || variant === "live" ? "danger" : "primary"}
          >
            {isPending ? "Đang xử lý..." : confirmLabel}
          </Button>
        </>
      }
      icon={icon}
      onClose={onCancel}
      size="md"
      subtitle={description}
      title={title}
    >
      <div className="grid gap-4">
        {variant === "live" ? (
          <WarningBox
            message="Thao tác này sẽ gọi trực tiếp hệ thống đối tác vận chuyển. Vui lòng kiểm tra kỹ trước khi xác nhận."
            variant="danger"
          />
        ) : null}

        {requireCheckbox ? (
          <label className="flex items-start gap-2.5 text-xs text-[#4a4a4a]">
            <input
              checked={checked}
              className="mt-0.5 h-4 w-4 rounded border-[#c9cccf] text-[#008060] focus:ring-[#008060]"
              onChange={(event) => setChecked(event.target.checked)}
              type="checkbox"
            />
            <span>{requireCheckbox}</span>
          </label>
        ) : null}

        {requireTypedConfirmation ? (
          <label className="grid gap-1.5 text-xs font-medium text-[#4a4a4a]">
            Nhập chữ{" "}
            <span className="font-mono text-xs font-semibold text-[#004c3f]">
              {requireTypedConfirmation}
            </span>
            <input
              className="h-9 rounded-lg border border-[#c9cccf] bg-white px-3 font-mono text-xs text-[#202223] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060]"
              onChange={(event) => setTypedValue(event.target.value)}
              value={typedValue}
            />
          </label>
        ) : null}
      </div>
    </Modal>
  );
}
