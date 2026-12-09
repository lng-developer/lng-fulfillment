"use client";

import { Check, Clipboard, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

export function ApiKeyRevealModal({
  plaintext,
  onClose,
}: {
  plaintext: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copyKey() {
    await navigator.clipboard.writeText(plaintext);
    setCopied(true);
  }

  return (
    <Modal
      footer={
        <Button className="w-full" onClick={onClose} variant="primary">
          Tôi đã sao chép khóa - Đóng
        </Button>
      }
      icon={
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#aee9d1] bg-[#e3f1df] text-[#008060]">
          <ShieldCheck className="h-5 w-5" aria-hidden />
        </span>
      }
      onClose={onClose}
      size="lg"
      subtitle="API key này chỉ được hiển thị một lần duy nhất."
      title="Khởi tạo API Key thành công"
    >
      <div className="grid gap-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900">
          <p className="font-semibold">Hãy sao chép và lưu trữ mã khóa này ngay</p>
          <p className="mt-0.5 text-amber-800">
            Mã khóa sẽ bị mã hóa và không bao giờ hiển thị lại sau khi bạn đóng hộp thoại này.
          </p>
        </div>

        <div className="select-all break-all rounded-lg border border-[#e1e3e5] bg-[#f6f6f7] p-3 font-mono text-xs font-semibold text-[#202223]">
          {plaintext}
        </div>

        <Button
          leftIcon={
            copied ? (
              <Check className="h-4 w-4 text-[#008060]" aria-hidden />
            ) : (
              <Clipboard className="h-4 w-4 text-[#6d7175]" aria-hidden />
            )
          }
          onClick={copyKey}
          variant="secondary"
        >
          {copied ? "Đã sao chép vào bộ nhớ tạm" : "Sao chép API Key"}
        </Button>
      </div>
    </Modal>
  );
}
