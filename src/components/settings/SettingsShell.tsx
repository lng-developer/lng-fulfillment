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
import { TrackingCronTab } from "./TrackingCronTab";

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
        id: "tracking-cron",
        label: "Cron Tracking",
        visible: can.manageShipmentAutomation(role),
        render: () => <TrackingCronTab />,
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
    <section className="grid gap-6 p-6">
      <div className="overflow-x-auto border-b border-slate-200">
        <nav
          aria-label="Settings tabs"
          className="flex min-w-max flex-nowrap gap-8"
        >
          {visibleTabs.map((tab) => (
            <button
              className={cn(
                "border-b-2 pb-3 text-xs font-semibold transition-colors",
                activeTab.id === tab.id
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800",
              )}
              key={tab.id}
              onClick={() => selectTab(tab.id)}
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div>{activeTab.render()}</div>
    </section>
  );
}
