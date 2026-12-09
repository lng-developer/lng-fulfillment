"use client";

import { Eye, EyeOff } from "lucide-react";
import { FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { changePassword } from "@/lib/api/auth";
import { getErrorMessage } from "@/lib/api/base";
import { toastError, toastSuccess } from "@/lib/toast";

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const formId = useId();
  const currentPasswordId = useId();
  const newPasswordId = useId();
  const confirmPasswordId = useId();
  const errorId = useId();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  function clearPasswordFields() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;

    setError(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Vui lòng điền đầy đủ các trường mật khẩu.");
      return;
    }

    if (newPassword.length < 12) {
      setError("Mật khẩu mới phải có ít nhất 12 ký tự.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Xác nhận mật khẩu mới không khớp.");
      return;
    }

    setIsPending(true);
    try {
      await changePassword({ currentPassword, newPassword });
      clearPasswordFields();
      toastSuccess("Đổi mật khẩu thành công.");
      onClose();
    } catch (error) {
      clearPasswordFields();
      setError(getErrorMessage(error));
      toastError("Đổi mật khẩu thất bại.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Modal
      disabled={isPending}
      footer={
        <>
          <Button disabled={isPending} onClick={onClose} variant="secondary">
            Hủy
          </Button>
          <Button
            form={formId}
            isLoading={isPending}
            type="submit"
            variant="primary"
          >
            {isPending ? "Đang cập nhật..." : "Lưu mật khẩu"}
          </Button>
        </>
      }
      onClose={onClose}
      size="sm"
      subtitle="Mật khẩu mới phải có độ dài tối thiểu 12 ký tự."
      title="Đổi mật khẩu"
    >
      <form
        aria-describedby={error ? errorId : undefined}
        autoComplete="off"
        className="grid gap-3.5"
        id={formId}
        noValidate
        onSubmit={submit}
      >
        <PasswordField
          disabled={isPending}
          id={currentPasswordId}
          label="Mật khẩu hiện tại"
          onChange={setCurrentPassword}
          show={showPasswords}
          value={currentPassword}
        />
        <PasswordField
          autoComplete="new-password"
          disabled={isPending}
          id={newPasswordId}
          label="Mật khẩu mới"
          onChange={setNewPassword}
          show={showPasswords}
          value={newPassword}
        />
        <PasswordField
          autoComplete="new-password"
          disabled={isPending}
          id={confirmPasswordId}
          label="Xác nhận mật khẩu mới"
          onChange={setConfirmPassword}
          show={showPasswords}
          value={confirmPassword}
        />
        <button
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-[#008060] hover:text-[#004c3f]"
          disabled={isPending}
          onClick={() => setShowPasswords((value) => !value)}
          type="button"
        >
          {showPasswords ? (
            <EyeOff className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <Eye className="h-3.5 w-3.5" aria-hidden />
          )}
          {showPasswords ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
        </button>

        {error ? (
          <div
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            id={errorId}
            role="alert"
          >
            {error}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

function PasswordField({
  autoComplete = "current-password",
  disabled,
  id,
  label,
  onChange,
  show,
  value,
}: {
  autoComplete?: string;
  disabled: boolean;
  id: string;
  label: string;
  onChange: (value: string) => void;
  show: boolean;
  value: string;
}) {
  return (
    <label className="grid gap-1.5 text-xs font-medium text-[#4a4a4a]">
      <span>{label}</span>
      <input
        autoComplete={autoComplete}
        className="h-9 rounded-lg border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] shadow-sm placeholder:text-[#8c9196] focus:border-[#008060] focus:outline-none focus:ring-1 focus:ring-[#008060] disabled:cursor-not-allowed disabled:opacity-50"
        disabled={disabled}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        type={show ? "text" : "password"}
        value={value}
      />
    </label>
  );
}
