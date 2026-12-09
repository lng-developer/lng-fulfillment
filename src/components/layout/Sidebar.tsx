"use client";

import {
  BarChart3,
  Package,
  ReceiptText,
  Search,
  Settings,
  ShieldCheck,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { RoleBadge } from "@/components/ui/RoleBadge";
import { cn } from "@/lib/utils";

const NAV_OPERATIONS = [
  { href: "/orders", label: "Đơn hàng", icon: Package },
  { href: "/shipments", label: "Vận đơn & Tracking", icon: Truck },
  { href: "/order-lookup", label: "Tra cứu đơn", icon: Search },
  { href: "/shipping-costs", label: "Chi phí vận chuyển", icon: ReceiptText },
  { href: "/shipped-products", label: "Thống kê sản phẩm", icon: BarChart3 },
] as const;

const NAV_SYSTEM = [
  { href: "/settings", label: "Cài đặt", icon: Settings },
  { href: "/platform", label: "Quản trị hệ thống", icon: ShieldCheck, adminOnly: true },
] as const;

export function Sidebar() {
  const pathname = usePathname();
  const { user, membership } = useAuth();
  const userEmail = user?.email ?? "user@example.com";
  const userName = user?.name ?? "User";
  const role = membership?.role ?? "VIEWER";
  const initials = getInitials(userName ?? userEmail);
  const tenantName = membership?.tenantName ?? "Fulfillment Store";

  return (
    <aside className="hidden w-16 shrink-0 border-r border-[#dcdcdc] bg-[#ebebeb] px-2 py-4 text-[#4a4a4a] md:flex md:flex-col lg:w-[232px] lg:px-3">
      {/* Tenant workspace pill */}
      <div className="mb-4 hidden rounded-lg border border-[#dcdcdc] bg-[#e3e3e3]/60 px-3 py-2 lg:block">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#6d7175]">
          Cửa hàng / Tenant
        </div>
        <div className="mt-0.5 truncate text-xs font-bold text-[#202223]">
          {tenantName}
        </div>
      </div>

      {/* Main navigation */}
      <nav aria-label="Menu chính" className="flex-1 space-y-5">
        <div>
          <div className="hidden px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6d7175] lg:block">
            Vận hành
          </div>
          <div className="space-y-1">
            {NAV_OPERATIONS.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href || pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  className={cn(
                    "flex h-9 items-center justify-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all lg:justify-start",
                    active
                      ? "bg-white font-semibold text-[#202223] shadow-sm"
                      : "font-medium text-[#4a4a4a] hover:bg-white/60 hover:text-[#202223]",
                  )}
                  href={item.href}
                  key={item.href}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-[#008060]" : "text-[#6d7175]",
                    )}
                    aria-hidden
                  />
                  <span className="sr-only flex-1 truncate lg:not-sr-only">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        <div>
          <div className="hidden px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6d7175] lg:block">
            Cấu hình
          </div>
          <div className="space-y-1">
            {NAV_SYSTEM.map((item) => {
              if ("adminOnly" in item && item.adminOnly && role !== "OWNER" && role !== "ADMIN") {
                return null;
              }

              const Icon = item.icon;
              const active =
                pathname === item.href || pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  className={cn(
                    "flex h-9 items-center justify-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all lg:justify-start",
                    active
                      ? "bg-white font-semibold text-[#202223] shadow-sm"
                      : "font-medium text-[#4a4a4a] hover:bg-white/60 hover:text-[#202223]",
                  )}
                  href={item.href}
                  key={item.href}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-[#008060]" : "text-[#6d7175]",
                    )}
                    aria-hidden
                  />
                  <span className="sr-only flex-1 truncate lg:not-sr-only">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </nav>

      {/* User profile footer */}
      <div className="mt-auto hidden border-t border-[#dcdcdc] pt-3 lg:block">
        <div className="flex items-center gap-2.5 px-1">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#aee9d1] text-xs font-bold text-[#004c3f]">
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-xs font-semibold text-[#202223]">
                {userName}
              </span>
              <RoleBadge role={role} />
            </div>
            <span className="block truncate text-[11px] text-[#6d7175]">
              {userEmail}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}

function getInitials(value: string) {
  const parts = value
    .replace("@", " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);

  return parts.map((part) => part[0]?.toUpperCase()).join("") || "U";
}
