"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { useAuth } from "@/lib/auth-context";
import { can, type Role } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { ApiKeysTab } from "./ApiKeysTab";
import { AuditLogsTab } from "./AuditLogsTab";
import { CarrierAccountsTab } from "./CarrierAccountsTab";
import { MembersTab } from "./MembersTab";
import { ShipmentAutomationTab } from "./ShipmentAutomationTab";
import { TenantProfileTab } from "./TenantProfileTab";
import { VpMerchandiseTab } from "./VpMerchandiseTab";

type SettingsTab = {
  id: string;
  label: string;
  render: () => React.ReactNode;
  visible: boolean;
};

export function SettingsShell({
  currentUserId,
  role: roleProp,
  tenantId,
}: {
  currentUserId?: string;
  role?: Role;
  tenantId?: string;
}) {
  const { membership, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab") ?? "tenant-profile";
  const role = roleProp ?? membership?.role ?? "VIEWER";
  const resolvedCurrentUserId = currentUserId ?? user?.id ?? "";
  const resolvedTenantId = tenantId ?? membership?.tenantId ?? "";

  const tabs = useMemo<SettingsTab[]>(
    () => [
      {
        id: "tenant-profile",
        label: "Tenant Profile",
        visible: true,
        render: () => <TenantProfileTab tenantId={resolvedTenantId} />,
      },
      {
        id: "api-keys",
        label: "API Keys",
        visible: true,
        render: () => <ApiKeysTab role={role} />,
      },
      {
        id: "members",
        label: "Members",
        visible: true,
        render: () => (
          <MembersTab currentUserId={resolvedCurrentUserId} role={role} />
        ),
      },
      {
        id: "carrier-accounts",
        label: "Carrier Accounts",
        visible: true,
        render: () => <CarrierAccountsTab role={role} />,
      },
      {
        id: "shipment-automation",
        label: "Shipment Automation",
        visible: can.manageShipmentAutomation(role),
        render: () => <ShipmentAutomationTab role={role} />,
      },
      {
        id: "audit-logs",
        label: "Audit Logs",
        visible: can.viewAuditLogs(role),
        render: () => <AuditLogsTab />,
      },
      {
        id: "vp-merchandise",
        label: "Khai báo hàng VP",
        visible: can.shipOrder(role),
        render: () => <VpMerchandiseTab initialSearch={searchParams.get("sku") ?? ""} />,
      },
    ],
    [resolvedCurrentUserId, resolvedTenantId, role, searchParams],
  );

  const visibleTabs = tabs.filter((tab) => tab.visible);
  const activeTab =
    visibleTabs.find((tab) => tab.id === requestedTab) ?? visibleTabs[0];

  useEffect(() => {
    if (requestedTab === "audit-logs" && !can.viewAuditLogs(role)) {
      router.replace(`${pathname}?tab=tenant-profile`);
      return;
    }

    if (
      requestedTab === "shipment-automation" &&
      !can.manageShipmentAutomation(role)
    ) {
      router.replace(`${pathname}?tab=tenant-profile`);
      return;
    }

    if (!visibleTabs.some((tab) => tab.id === requestedTab)) {
      router.replace(`${pathname}?tab=tenant-profile`);
    }
  }, [pathname, requestedTab, role, router, visibleTabs]);

  function selectTab(tabId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tabId);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <section className="grid items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="rounded-xl border border-[#e1e3e5] bg-white p-2 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <nav aria-label="Settings tabs" className="flex flex-col gap-1">
          {visibleTabs.map((tab) => {
            const active = activeTab.id === tab.id;
            return (
              <button
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors",
                  active
                    ? "bg-[#e3f1df] font-semibold text-[#004c3f]"
                    : "font-medium text-[#4a4a4a] hover:bg-[#f6f6f7] hover:text-[#202223]",
                )}
                key={tab.id}
                onClick={() => selectTab(tab.id)}
                type="button"
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0 rounded-xl border border-[#e1e3e5] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        {activeTab.render()}
      </div>
    </section>
  );
}
