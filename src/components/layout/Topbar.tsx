"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Boxes } from "lucide-react";
import { RoleBadge } from "@/components/ui/RoleBadge";
import { useAuth } from "@/lib/auth-context";
import { UserMenu } from "./UserMenu";

const PAGE_TITLES: Record<string, string> = {
  "/orders": "Đơn hàng",
  "/shipments": "Vận đơn & Tracking",
  "/shipping-costs": "Chi phí vận chuyển",
  "/shipped-products": "Thống kê sản phẩm",
  "/order-lookup": "Tra cứu đơn",
  "/settings": "Cài đặt kho & tài khoản",
  "/platform": "Quản trị hệ thống",
};

export function Topbar() {
  const pathname = usePathname();
  const { membership } = useAuth();
  const role = membership?.role ?? "VIEWER";
  const tenantName = membership?.tenantName ?? "Fulfillment Store";

  const currentTitle =
    PAGE_TITLES[pathname] ??
    Object.entries(PAGE_TITLES).find(([key]) => pathname.startsWith(`${key}/`))?.[1] ??
    "Bảng điều khiển";

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 bg-[#1a1c1d] px-4 text-[#f6f6f7] shadow-sm md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Link className="flex items-center gap-2.5" href="/orders">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#008060] text-white shadow-sm">
            <Boxes className="h-4 w-4" />
          </span>
          <span className="hidden text-sm font-bold tracking-tight text-white sm:inline">
            Fulfillment Platform
          </span>
        </Link>
        <span className="hidden text-[#5c5f62] sm:inline">/</span>
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="hidden truncate font-medium text-[#b5b8bb] md:inline">
            {tenantName}
          </span>
          <span className="hidden text-[#5c5f62] md:inline">·</span>
          <h1 className="truncate text-xs font-semibold text-white">
            {currentTitle}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <span className="hidden items-center gap-1.5 rounded-full border border-[#2c4f43] bg-[#0f2920] px-2.5 py-0.5 text-[11px] font-medium text-[#aee9d1] sm:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[#00c48c]" />
          Live Ready
        </span>
        <RoleBadge role={role} />
        <UserMenu />
      </div>
    </header>
  );
}
