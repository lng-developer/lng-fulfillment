import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { SettingsShell } from "@/components/settings/SettingsShell";

export const metadata: Metadata = {
  title: "Cài đặt | Fulfillment Platform",
};

export default function SettingsPage() {
  return (
    <div className="mx-auto grid max-w-[1440px] gap-5">
      <PageHeader
        description="Quản lý thông tin tenant, thành viên, API keys, tài khoản hãng vận chuyển và tự động hóa."
        kicker="Cấu hình"
        title="Cài đặt"
      />

      <SettingsShell />
    </div>
  );
}
