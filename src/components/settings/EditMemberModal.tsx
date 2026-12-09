"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { WarningBox } from "@/components/ui/WarningBox";
import { getErrorMessage } from "@/lib/api/base";
import { updateMember } from "@/lib/api/members";
import { toastError } from "@/lib/toast";
import type { Role } from "@/lib/rbac";
import type { Member } from "@/types/settings";

const ROLE_OPTIONS: Role[] = ["OWNER", "ADMIN", "OPERATOR", "VIEWER"];

export function EditMemberModal({
  currentUserId,
  isLastOwner,
  member,
  onCancel,
  onSaved,
}: {
  currentUserId: string;
  isLastOwner: boolean;
  member: Member;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [role, setRole] = useState<Role>(member.role);
  const [status, setStatus] = useState<"ACTIVE" | "DISABLED">(
    getMemberStatus(member),
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const isSelf = member.userId === currentUserId;
  const memberId = member.membershipId ?? member.id;
  const roleDisabled = isLastOwner && member.role === "OWNER";
  const statusDisabled = isSelf;

  async function save() {
    setError(null);
    setIsPending(true);

    try {
      await updateMember(memberId, {
        role: roleDisabled ? undefined : role,
        status: statusDisabled ? undefined : status,
      });
      onSaved();
    } catch (error) {
      setError(getErrorMessage(error));
      toastError("Something went wrong. Please try again.");
      setIsPending(false);
    }
  }

  return (
    <Modal
      disabled={isPending}
      footer={
        <>
          <Button disabled={isPending} onClick={onCancel} variant="secondary">
            Hủy
          </Button>
          <Button isLoading={isPending} onClick={save} variant="primary">
            {isPending ? "Đang lưu..." : "Lưu thay đổi"}
          </Button>
        </>
      }
      onClose={onCancel}
      size="md"
      title={`Chỉnh sửa thành viên - ${member.email}`}
    >
      <div className="grid gap-4">
        <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
          Vai trò (Role)
          <select
            className="h-9 rounded-lg border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] disabled:cursor-not-allowed disabled:bg-[#f6f6f7] disabled:text-[#8c9196]"
            disabled={roleDisabled || isPending}
            onChange={(event) => setRole(event.target.value as Role)}
            value={role}
          >
            {ROLE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="grid gap-2">
          <legend className="text-xs font-semibold text-[#4a4a4a]">
            Trạng thái
          </legend>
          <div className="flex gap-6">
            {(["ACTIVE", "DISABLED"] as const).map((option) => (
              <label
                className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#4a4a4a]"
                key={option}
              >
                <input
                  checked={status === option}
                  className="h-4 w-4 border-[#c9cccf] text-[#008060] focus:ring-[#008060] disabled:opacity-50"
                  disabled={statusDisabled || isPending}
                  name="member-status"
                  onChange={() => setStatus(option)}
                  type="radio"
                />
                {option === "ACTIVE" ? "Đang hoạt động" : "Đã vô hiệu"}
              </label>
            ))}
          </div>
        </fieldset>

        {isSelf ? (
          <WarningBox message="Bạn không thể vô hiệu hóa tài khoản của chính mình." />
        ) : null}

        {roleDisabled ? (
          <WarningBox message="Không thể thay đổi vai trò của OWNER duy nhất còn lại." />
        ) : null}

        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function getMemberStatus(member: Member): "ACTIVE" | "DISABLED" {
  return member.membershipStatus ?? member.status ?? "ACTIVE";
}
