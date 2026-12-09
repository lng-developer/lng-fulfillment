"use client";

import { Building2, ClipboardList, Radio } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { PlatformAdminRole } from "@/types/platform";
import { PlatformAuthProvider } from "./PlatformAuthContext";
import { PlatformUserMenu } from "./PlatformUserMenu";

const navItems = [
  { href: "/platform/tenants", label: "Tenants", icon: Building2 },
  { href: "/platform/audit-logs", label: "Audit Logs", icon: ClipboardList },
  { href: "/platform/yun-webhooks", label: "Yun Webhooks", icon: Radio },
] as const;

export function PlatformShell({
  children,
  role,
  user,
}: {
  children: ReactNode;
  role: PlatformAdminRole;
  user: { email: string; name: string | null };
}) {
  const pathname = usePathname();

  return (
    <PlatformAuthProvider role={role} user={user}>
      <div className="min-h-screen bg-[#f1f2f4] text-[#202223]">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between bg-[#1a1c1d] px-6 text-white shadow-sm">
          <Link className="flex items-center gap-2.5" href="/platform/tenants">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#008060] text-xs font-bold text-white">
              PA
            </span>
            <span className="text-sm font-bold tracking-tight text-white">Platform Admin</span>
          </Link>
          <PlatformUserMenu role={role} user={user} />
        </header>
        <div className="flex min-h-[calc(100vh-56px)]">
          <aside className="hidden w-[224px] border-r border-[#dcdcdc] bg-[#ebebeb] px-3 py-4 md:block">
            <nav className="space-y-1" aria-label="Platform navigation">
              <div className="px-2.5 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-[#6d7175]">
                System
              </div>
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    className={cn(
                      "flex h-9 items-center gap-2.5 rounded-lg px-3 text-[13px] transition-all",
                      active
                        ? "bg-white font-semibold text-[#202223] shadow-sm"
                        : "font-medium text-[#4a4a4a] hover:bg-white/60 hover:text-[#202223]",
                    )}
                    href={item.href}
                    key={item.href}
                  >
                    <Icon
                      className={cn("h-4 w-4", active ? "text-[#008060]" : "text-[#6d7175]")}
                      aria-hidden
                    />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </aside>
          <main className="min-w-0 flex-1 px-4 py-5 md:px-7 md:py-6">
            {children}
          </main>
        </div>
      </div>
    </PlatformAuthProvider>
  );
}
