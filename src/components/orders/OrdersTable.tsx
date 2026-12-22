"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShipmentDetailPanel } from "@/components/shipments/ShipmentDetailPanel";
import { syncTracking as syncShipmentTracking } from "@/lib/api/shipments";
import { useVpShipping, VpShippingProgress } from "./VpShippingProgress";
import { VpBatchShipModal } from "./VpBatchShipModal";
import { PrintLabelModal } from "./PrintLabelModal";
import { OrdersFilterBar } from "./OrdersFilterBar";
import { getOrderTrackingNumber } from "./presenters/orderPresenter";
import { currentTrackingNumber } from "@/shared/shipment-tracking";
import {
  hasGkeShipment,
  hasVpShipment,
  isVpPrintableOrder,
  resolveCarrierBatchActions,
  resolveCarrierMenuActions,
  resolveCarrierRowActions,
  type CarrierActionKind,
  type CarrierBatchActionKind,
  type CarrierMenuAction,
  type CarrierMenuActionKind,
} from "./adapters/carrierActionAdapter";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  Loader2,
  MoreHorizontal,
  Package,
  Printer,
  Eye,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { HoverCopy } from "@/components/ui/HoverCopy";
import { LoadingSkeleton } from "@/components/ui/LoadingSkeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { getErrorMessage } from "@/lib/api/base";
import {
  cancelYunShipment,
  confirmOrderShipped,
  getOrder,
  getOrders,
  markOrdersReadyToShip,
  resetOrder,
  shipOrder,
  shipOrdersBatch,
} from "@/lib/api/orders";
import { useAuth } from "@/lib/auth-context";
import { can, type Role } from "@/lib/rbac";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { TWINKLPRINT } from "@/shared/twinklprint";
import type {
  OrderDetail,
  OrderListItem,
  ShipmentCostSummary,
} from "@/types/orders";
import { BatchShipModal, type BatchShipSubmitInput } from "./BatchShipModal";
import { CancelYunModal } from "./CancelYunModal";
import { CancelOrderModal } from "./CancelOrderModal";
import { OrderExpandPanel } from "./OrderExpandPanel";
import { ResetOrderModal } from "./ResetOrderModal";
import { ShipOrderModal, type ShipOrderSubmitInput } from "./ShipOrderModal";

type OrderMutationShipment = {
  id?: string;
  status?: string;
  carrierCode?: string | null;
  carrierShipmentId?: string | null;
  trackingNumber?: string | null;
  labelUrl?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

type OrderMutationResult = {
  orderId: string;
  orderStatus: string;
  labelUrl?: string | null;
  shipment?: OrderMutationShipment;
  shipmentCost?: ShipmentCostSummary;
};

type PendingOrderAction = "ship" | "cancel" | "sync" | "reset" | "qc";

export function OrdersTable({ role: roleProp }: { role?: Role }) {
  const { membership } = useAuth();
  const role = roleProp ?? membership?.role ?? "VIEWER";
  const [viewShipmentId, setViewShipmentId] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [pendingVp, setPendingVp] = useState(false);
  const [hasShipmentError, setHasShipmentError] = useState(false);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [sourceChannel, setSourceChannel] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [openTwinklprintRows, setOpenTwinklprintRows] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detailCache, setDetailCache] = useState<Record<string, OrderDetail>>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [shipTarget, setShipTarget] = useState<OrderListItem | null>(null);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [showVpBatchModal, setShowVpBatchModal] = useState(false);
  const vpFlow = useVpShipping(() => refreshOrders());
  const [cancelTarget, setCancelTarget] = useState<OrderListItem | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<OrderListItem | null>(null);
  const [resetTarget, setResetTarget] = useState<OrderListItem | null>(null);
  const [activeMenuOrderId, setActiveMenuOrderId] = useState<string | null>(null);
  const [printOrderId, setPrintOrderId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0, above: false });
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!activeMenuOrderId) return;
    const close = () => setActiveMenuOrderId(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        menuTriggerRef.current?.focus();
      }
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeMenuOrderId]);
  const [pendingOrderActions, setPendingOrderActions] = useState<
    Record<string, PendingOrderAction>
  >({});
  const detailCacheRef = useRef(detailCache);
  const detailLoadingRef = useRef(new Set<string>());

  useEffect(() => {
    detailCacheRef.current = detailCache;
  }, [detailCache]);

  const ensureDetail = useCallback(async (orderId: string) => {
    if (detailCacheRef.current[orderId] || detailLoadingRef.current.has(orderId)) {
      return;
    }

    detailLoadingRef.current.add(orderId);
    setDetailErrors((current) => {
      const next = { ...current };
      delete next[orderId];
      return next;
    });

    try {
      const detail = await getOrder(orderId);
      setDetailCache((current) => {
        const next = { ...current, [orderId]: detail };
        detailCacheRef.current = next;
        return next;
      });
    } catch (detailError) {
      setDetailErrors((current) => ({
        ...current,
        [orderId]: getErrorMessage(detailError),
      }));
    } finally {
      detailLoadingRef.current.delete(orderId);
    }
  }, []);

  const refreshOrders = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOrders() {
      setIsLoading(true);
      setError(null);

      try {
        const result = await getOrders(
          {
            page,
            pageSize: 20,
            include: "expanded",
            sortBy: "receivedAt",
            sortOrder,
            search,
            status,
            sourceChannel,
            pendingVp: pendingVp || undefined,
            hasShipmentError: hasShipmentError || undefined,
            from: fromDate || undefined,
            to: toDate || undefined,
          },
          controller.signal,
        );

        if (controller.signal.aborted) {
          return;
        }

        setOrders(result.data);
        if (result.expandedData) {
          const expandedById = Object.fromEntries(
            result.expandedData.map((order) => [order.id, order]),
          );
          setDetailCache((current) => {
            const next = { ...current, ...expandedById };
            detailCacheRef.current = next;
            return next;
          });
        }
        setPagination({
          page: result.pagination.page,
          pageSize: result.pagination.pageSize,
          totalItems: result.pagination.totalItems,
          totalPages: result.pagination.totalPages,
        });
      } catch (loadError) {
        if (controller.signal.aborted) {
          return;
        }

        setOrders([]);
        setError(getErrorMessage(loadError));
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    loadOrders();

    return () => controller.abort();
  }, [fromDate, page, reloadKey, search, sourceChannel, status, toDate, pendingVp, hasShipmentError, sortOrder]);

  const toggleRow = useCallback(
    (orderId: string) => {
      const nextState = !expandedRows[orderId];
      setExpandedRows((current) => ({ ...current, [orderId]: nextState }));

      if (nextState) {
        void ensureDetail(orderId);
      } else {
        setOpenTwinklprintRows((current) => ({ ...current, [orderId]: false }));
      }
    },
    [ensureDetail, expandedRows],
  );

  function openTwinklprint(orderId: string) {
    setExpandedRows((current) => ({ ...current, [orderId]: true }));
    setOpenTwinklprintRows((current) => ({ ...current, [orderId]: true }));
    void ensureDetail(orderId);
  }

  const toggleSelect = useCallback((orderId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(orderId)) {
        next.delete(orderId);
      } else if (next.size < 10) {
        next.add(orderId);
      }
      return next;
    });
  }, []);

  const batchSelectionOrders = orders.slice(0, 10);
  function selectAll() {
    setSelectedIds(new Set(batchSelectionOrders.map((order) => order.id)));
  }

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  function applyOrderMutation(result: OrderMutationResult) {
    const now = new Date().toISOString();
    const shipmentPatch = result.shipment;

    setOrders((current) => {
      return current.map((order) => {
        if (order.id !== result.orderId) {
          return order;
        }

        const tracking = shipmentPatch ? currentTrackingNumber(shipmentPatch) : getOrderTrackingNumber(order, null);
        return {
          ...order,
          status: result.orderStatus,
          updatedAt: now,
          latestShipmentId: shipmentPatch?.id ?? order.latestShipmentId,
          latestCarrierCode: shipmentPatch?.carrierCode ?? order.latestCarrierCode,
          latestShipmentStatus: shipmentPatch?.status ?? order.latestShipmentStatus,
          latestShipmentIssue: shipmentPatch ? (shipmentPatch.status === "EXCEPTION" ? "Vận đơn cần đối soát với hãng vận chuyển." : null) : order.latestShipmentIssue,
          latestTrackingNumber: tracking,
          latestLabelUrl: shipmentPatch?.labelUrl ?? (result.labelUrl ?? order.latestLabelUrl),
          trackingNumber: tracking,
          carrierShipmentId: shipmentPatch?.carrierShipmentId ?? (order.carrierShipmentId ?? null),
          labelUrl: shipmentPatch?.labelUrl ?? (result.labelUrl ?? order.labelUrl ?? null),
          latestShipmentCarrier: shipmentPatch?.carrierCode ?? (order.latestShipmentCarrier ?? null),
          latestShipmentCost: result.shipmentCost ?? order.latestShipmentCost ?? null,
        };
      });
    });

    void ensureDetail(result.orderId);
  }

  // 1-Click fast fulfillment executor
  async function handleSyncVp(orderId: string, shipmentId: string) {
    setPendingOrderActions(current => ({ ...current, [orderId]: "sync" }));
    try {
      await syncShipmentTracking(shipmentId);
      toastSuccess("Đã đồng bộ vận đơn Viettel Post.");
      refreshOrders();
    } catch (error) {
      toastError(getErrorMessage(error));
    } finally {
      setPendingOrderActions(current => {
        const next = { ...current };
        delete next[orderId];
        return next;
      });
    }
  }

  async function handleExecuteShip(input: ShipOrderSubmitInput) {
    if (!shipTarget) return;
    const targetOrder = shipTarget;
    if (input.carrierCode === "VIETTEL_POST") {
      if (vpFlow.running) return;
      setShipTarget(null);
      void vpFlow.start([{ orderId: targetOrder.id, orderNumber: targetOrder.orderNumber || targetOrder.externalOrderId, options: input.options, environment: input.environment, carrierAccountId: input.carrierAccountId ?? null }], input.autoPrint ?? true, input.labelMode ?? "single");
      return;
    }
    setShipTarget(null);

    setPendingOrderActions((current) => ({
      ...current,
      [targetOrder.id]: "ship",
    }));

    try {
      const result = await shipOrder(
        targetOrder.id,
        input.environment,
        input.options,
        input.carrierCode,
        input.carrierAccountId,
      );
      if (result.shipment?.status === "EXCEPTION") {
        applyOrderMutation(result);
        toastError("VP đã trả mã nhưng vận đơn chưa được xác minh hoặc đang lỗi. Cần đối soát trước khi gửi lại.");
        return;
      }
      const tracking = currentTrackingNumber(result.shipment);

      const labelUrl = result.shipment?.labelUrl;

      // Auto-open label PDF in new tab for thermal printing
      if (labelUrl) {
        window.open(labelUrl, "_blank", "noopener,noreferrer");
      }

      // Auto-confirm package dimensions in background for cost calculation
      if (input.options.weight && input.options.length && (labelUrl || input.carrierCode !== "GKE_LOGISTICS")) {
        void confirmOrderShipped(targetOrder.id, {
          weightKg: input.options.weight,
          lengthCm: input.options.length,
          widthCm: input.options.width ?? 5,
          heightCm: input.options.height ?? 2,
        }).then((costRes) => {
          applyOrderMutation(costRes);
        }).catch(() => {});
      }

      const carrierName = input.carrierCode === "GKE_LOGISTICS" ? "GKE Logistics" : "YunExpress";
      toastSuccess(`Tạo vận đơn ${carrierName} thành công! ${tracking ? `Mã tracking: ${tracking}` : "Đang chờ cấp tracking."}`);
      applyOrderMutation(result);
    } catch (err) {
      toastError(getErrorMessage(err));
      refreshOrders();
    } finally {
      setPendingOrderActions((current) => {
        const next = { ...current };
        delete next[targetOrder.id];
        return next;
      });
    }
  }

  async function handleBarcodeScan(e: React.FormEvent) {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;

    setIsScanning(true);
    try {
      const res = await markOrdersReadyToShip({ barcode: code });
      if (res.success) {
        toastSuccess(res.message);
        setBarcodeInput("");
        if (res.scannedOrder) {
          applyOrderMutation({
            orderId: res.scannedOrder.id,
            orderStatus: "READY_TO_SHIP",
          });
        }
      } else {
        toastError(res.message);
      }
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      setIsScanning(false);
      barcodeInputRef.current?.focus();
    }
  }

  async function handleQcPass(orderIds: string[]) {
    if (!orderIds.length) return;

    setPendingOrderActions((current) => ({
      ...current,
      ...Object.fromEntries(orderIds.map((id) => [id, "qc" as const])),
    }));

    try {
      const res = await markOrdersReadyToShip({ orderIds });
      if (res.success) {
        toastSuccess(res.message);
        orderIds.forEach((id) => {
          applyOrderMutation({
            orderId: id,
            orderStatus: "READY_TO_SHIP",
          });
        });
        setSelectedIds((prev) => {
          const next = new Set(prev);
          orderIds.forEach((id) => next.delete(id));
          return next;
        });
      } else {
        toastError(res.message);
      }
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      setPendingOrderActions((current) => {
        const next = { ...current };
        orderIds.forEach((id) => delete next[id]);
        return next;
      });
    }
  }

  async function handleBatchShip(input: BatchShipSubmitInput) {
    setShowBatchModal(false);
    const orderIds = input.orderIds;

    setPendingOrderActions((current) => ({
      ...current,
      ...Object.fromEntries(orderIds.map((id) => [id, "ship"])),
    }));

    try {
      const result = await shipOrdersBatch(
        orderIds,
        input.environment,
        input.optionsByOrderId,
      );

      const successCount = result.succeeded.length;
      const failedCount = result.failed.length;

      if (successCount) {
        toastSuccess(`Đã tạo thành công ${successCount} vận đơn!`);
        result.succeeded.forEach((s) => {
          applyOrderMutation({
            orderId: s.orderId,
            orderStatus: "IN_PROCESSING",
            shipment: s.shipment ?? undefined,
          });
        });
        clearSelection();
      }

      if (failedCount) {
        toastError(`${failedCount} đơn tạo vận đơn thất bại.`);
      }
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      orderIds.forEach((id) => {
        setPendingOrderActions((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
      });
    }
  }

  async function handleCancelYun(order: OrderListItem) {
    setCancelTarget(null);
    setPendingOrderActions((current) => ({ ...current, [order.id]: "cancel" }));

    try {
      const result = await cancelYunShipment(order.id);
      toastSuccess("Đã hủy vận đơn YunExpress thành công.");
      applyOrderMutation(result);
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      setPendingOrderActions((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
    }
  }

  async function handleExport(exportSelectedOnly = false) {
    setIsExporting(true);
    try {
      const params = new URLSearchParams({ sortOrder });
      if (exportSelectedOnly && selectedIds.size > 0) {
        params.set("orderIds", Array.from(selectedIds).join(","));
      } else {
        if (status) params.set("status", status);
        if (pendingVp) params.set("pendingVp", "true");
        if (hasShipmentError) params.set("hasShipmentError", "true");
        if (sourceChannel) params.set("sourceChannel", sourceChannel);
        if (search) params.set("search", search);
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);
      }

      const res = await fetch(`/api/orders/export?${params.toString()}`);
      if (!res.ok) {
        throw new Error("Không thể xuất file. Vui lòng thử lại.");
      }

      const blob = await res.blob();
      const contentDisposition = res.headers.get("Content-Disposition");
      let filename = "orders_export.csv";
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) filename = match[1];
      }

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toastSuccess(`Xuất file "${filename}" thành công!`);
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      setIsExporting(false);
    }
  }

  async function handleResetOrder(order: OrderListItem, oldCarrierAccountId?: string) {
    setResetTarget(null);
    setPendingOrderActions((current) => ({ ...current, [order.id]: "reset" }));

    try {
      const result = await resetOrder(order.id, oldCarrierAccountId);
      toastSuccess("Đã reset và giữ lịch sử vận đơn. Chọn tài khoản mới ở bước Ship để gửi lại.");
      applyOrderMutation(result);
    } catch (err) {
      toastError(getErrorMessage(err));
    } finally {
      setPendingOrderActions((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
    }
  }

  const recoveredPending = useRef(false);
  useEffect(() => {
    if (recoveredPending.current || vpFlow.running || vpFlow.jobs.length || !can.syncTracking(role)) return;
    const pending = orders.filter(o => o.latestCarrierCode === "VIETTEL_POST" && o.latestCarrierAccountId && o.latestShipmentId && !o.latestLabelUrl && ["CREATED","TRACKING_PENDING","LABEL_READY"].includes(o.latestShipmentStatus ?? "")).slice(0,10);
    if (!pending.length) return;
    recoveredPending.current = true;
    void vpFlow.resume(pending.map(o => ({orderId:o.id,orderNumber:o.orderNumber || o.externalOrderId,shipmentId:o.latestShipmentId!,state:"waiting"})), "single");
  }, [orders,role,vpFlow]);
  const selectedOrders = orders.filter((o) => selectedIds.has(o.id));
  const qcEligibleOrders = selectedOrders.filter(
    (o) => o.status === "RECEIVED" || o.status === "ON_HOLD",
  );
  const shipEligibleOrders = selectedOrders.filter(
    (o) => (o.status === "READY_TO_SHIP" || o.status === "FULFILLED") && !hasGkeShipment(o) && !hasVpShipment(o),
  );

  return (
    <div className="space-y-4">
      <VpShippingProgress flow={vpFlow} />
      <OrdersFilterBar
        barcodeInput={barcodeInput}
        barcodeInputRef={barcodeInputRef}
        canQc={can.qcOrder(role)}
        fromDate={fromDate}
        hasShipmentError={hasShipmentError}
        isExporting={isExporting}
        isScanning={isScanning}
        onBarcodeInputChange={setBarcodeInput}
        onBarcodeSubmit={handleBarcodeScan}
        onDateChange={(from, to) => {
          setFromDate(from);
          setToDate(to);
          setPage(1);
        }}
        onExport={() => void handleExport(selectedIds.size > 0)}
        onHasShipmentErrorChange={(checked) => {
          setHasShipmentError(checked);
          setPage(1);
          setSelectedIds(new Set());
        }}
        onPendingVpChange={(checked) => {
          setPendingVp(checked);
          setStatus("");
          setPage(1);
          setSelectedIds(new Set());
        }}
        onRefresh={refreshOrders}
        onResetFilters={() => {
          setSearchInput("");
          setSearch("");
          setStatus("");
          setPendingVp(false);
          setHasShipmentError(false);
          setSourceChannel("");
          setFromDate("");
          setToDate("");
          setPage(1);
          setSelectedIds(new Set());
        }}
        onSearchInputChange={setSearchInput}
        onSortOrderChange={(value) => {
          setSortOrder(value);
          setPage(1);
          setSelectedIds(new Set());
        }}
        onSourceChannelChange={(value) => {
          setSourceChannel(value);
          setPage(1);
        }}
        onStatusChange={(value) => {
          setStatus(value);
          setPendingVp(false);
          setSelectedIds(new Set());
          setPage(1);
        }}
        pendingVp={pendingVp}
        searchInput={searchInput}
        selectedCount={selectedIds.size}
        sortOrder={sortOrder}
        sourceChannel={sourceChannel}
        status={status}
        toDate={toDate}
      />

      {/* Batch Floating / Active selection banner (Polaris Dark Bar) */}
      {selectedIds.size > 0 && (
        <div role="region" aria-label="Thao tác đơn đã chọn" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#202223] bg-[#202223] px-4 py-3 text-xs text-white shadow-lg animate-in fade-in duration-200">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">Đã chọn {selectedIds.size}/10 đơn · Tối đa 10 đơn/lượt</span>
            {qcEligibleOrders.length > 0 && (
              <span className="rounded-full bg-[#ffea8a] px-2.5 py-0.5 text-[11px] font-semibold text-[#594300]">
                {qcEligibleOrders.length} chờ QC
              </span>
            )}
            {shipEligibleOrders.length > 0 && (
              <span className="rounded-full bg-[#aee9d1] px-2.5 py-0.5 text-[11px] font-semibold text-[#004c3f]">
                {shipEligibleOrders.length} sẵn sàng ship
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {resolveCarrierBatchActions({
              canShip: can.shipOrder(role),
              shipEligibleCount: shipEligibleOrders.length,
              selectedOrders,
              vpRunning: vpFlow.running,
            }).map((action) => {
              const runBatch = (kind: CarrierBatchActionKind) => {
                if (kind === "batch_ship_vp") setShowVpBatchModal(true);
                else if (kind === "batch_ship_yun") setShowBatchModal(true);
                else if (kind === "batch_print_vp") {
                  void vpFlow.resume(
                    selectedOrders
                      .filter(isVpPrintableOrder)
                      .map((o) => ({
                        orderId: o.id,
                        orderNumber: o.orderNumber || o.externalOrderId,
                        shipmentId: o.latestShipmentId!,
                        state: "waiting",
                      })),
                    "single",
                    true,
                  );
                }
              };
              const Icon = action.icon === "printer" ? Printer : Truck;
              return (
                <Button
                  key={action.key}
                  size="sm"
                  variant={action.variant}
                  leftIcon={<Icon className="h-3.5 w-3.5" />}
                  disabled={action.disabled}
                  onClick={() => runBatch(action.kind)}
                >
                  {action.label}
                </Button>
              );
            })}
            {can.qcOrder(role) && qcEligibleOrders.length > 0 && (
              <Button
                className="h-8 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => void handleQcPass(qcEligibleOrders.map((o) => o.id))}
                size="sm"
              >
                QC Pass hàng loạt ({qcEligibleOrders.length})
              </Button>
            )}
            <Button
              className="h-8 text-xs"
              disabled={isExporting}
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleExport(true)}
              size="sm"
              variant="secondary"
            >
              Xuất ({selectedIds.size})
            </Button>
            <Button className="text-white hover:bg-white/10 hover:text-white" onClick={clearSelection} size="sm" variant="ghost">
              Bỏ chọn
            </Button>
          </div>
        </div>
      )}

      {/* Main Table */}
      {isLoading ? (
        <LoadingSkeleton />
      ) : error ? (
        <ErrorState message={error} retry={refreshOrders} />
      ) : orders.length === 0 ? (
        <EmptyState
          description="Không tìm thấy đơn hàng nào phù hợp với bộ lọc hiện tại."
          heading="Chưa có đơn hàng"
          icon={<Package className="h-6 w-6" />}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#e1e3e5] text-left">
              <thead className="bg-[#f6f6f7] text-[11px] font-semibold uppercase tracking-wider text-[#6d7175]">
                <tr>
                  <th className="w-10 px-3.5 py-2.5">
                    <input
                      checked={
                        batchSelectionOrders.length > 0 &&
                        batchSelectionOrders.every((o) => selectedIds.has(o.id))
                      }
                      aria-label="Chọn tối đa 10 đơn trên trang"
                      title="Chọn tối đa 10 đơn trên trang này"
                      className="h-4 w-4 rounded border-[#c9cccf] text-[#008060] focus:ring-[#008060]"
                      onChange={(e) => {
                        if (e.target.checked) selectAll();
                        else clearSelection();
                      }}
                      type="checkbox"
                    />
                  </th>
                  <th className="px-3.5 py-2.5">Mã đơn & Kênh</th>
                  <th className="px-3.5 py-2.5">Sản phẩm</th>
                  <th className="px-3.5 py-2.5 text-center">Trạng thái</th>
                  <th className="px-3.5 py-2.5">Mã Tracking</th>
                  <th className="px-3.5 py-2.5">Thời gian nhận</th>
                  <th className="px-3.5 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f2f4] text-xs text-[#4a4a4a]">
                {orders.map((order) => {
                  const isExpanded = expandedRows[order.id] ?? false;
                  const isSelected = selectedIds.has(order.id);
                  const detail = detailCache[order.id] ?? null;
                  const tracking = getOrderTrackingNumber(order, detail);
                  const firstShipment = detail?.shipments?.[0] as
                    | (Record<string, unknown> & { labelUrl?: string | null; trackingNumber?: string | null })
                    | undefined;
                  const metadataCarrier =
                    firstShipment?.metadata &&
                    typeof firstShipment.metadata === "object" &&
                    !Array.isArray(firstShipment.metadata) &&
                    (firstShipment.metadata as Record<string, unknown>).carrier &&
                    typeof (firstShipment.metadata as Record<string, unknown>).carrier === "object"
                      ? ((firstShipment.metadata as Record<string, unknown>).carrier as Record<string, unknown>)
                      : null;
                  const labelUrl =
                    order.labelUrl ??
                    order.latestLabelUrl ??
                    firstShipment?.labelUrl ??
                    (typeof metadataCarrier?.labelUrl === "string" ? metadataCarrier.labelUrl : null) ??
                    null;
                  const latestShipmentId = order.latestShipmentId ??
                    (typeof firstShipment?.id === "string" ? firstShipment.id : null);
                  const pendingAction = pendingOrderActions[order.id] ?? (vpFlow.running && vpFlow.jobs.some(j => j.orderId === order.id && ["queued","sending"].includes(j.state)) ? "ship" : null);
                  const isMenuOpen = activeMenuOrderId === order.id;
                  const actionContext = {
                    canShip: can.shipOrder(role),
                    canQc: can.qcOrder(role),
                    isBusy: Boolean(pendingAction),
                    vpRunning: vpFlow.running,
                    hasLabel: Boolean(labelUrl),
                    hasTracking: Boolean(tracking),
                    latestShipmentId,
                  };
                  const rowResolution = resolveCarrierRowActions(order, actionContext);
                  const menuActions = resolveCarrierMenuActions(order, {
                    ...actionContext,
                    canSyncTracking: can.syncTracking(role),
                    canCancelOrder: can.cancelOrder(role),
                    canCancelYun: can.cancelYun(role),
                  });
                  const menuToneClass: Record<CarrierMenuAction["tone"], string> = {
                    default: "text-[#4a4a4a] hover:bg-[#f6f6f7]",
                    success: "font-medium text-emerald-700 hover:bg-emerald-50",
                    danger: "text-rose-600 hover:bg-rose-50",
                  };
                  const runMenuAction = (kind: CarrierMenuActionKind) => {
                    setActiveMenuOrderId(null);
                    if (kind === "qc_pass") void handleQcPass([order.id]);
                    else if (kind === "sync_vp" && latestShipmentId) {
                      void handleSyncVp(order.id, latestShipmentId);
                    } else if (kind === "cancel_order") setCancelOrderTarget(order);
                    else if (kind === "cancel_yun") setCancelTarget(order);
                    else if (kind === "reset_order") setResetTarget(order);
                  };
                  const actionIconMap: Record<CarrierActionKind, typeof Eye> = {
                    view_shipment: Eye,
                    print_label: Printer,
                    qc_pass: CheckCircle2,
                    ship: Truck,
                    open_twinklprint: Package,
                  };
                  const runCarrierAction = (kind: CarrierActionKind) => {
                    if (kind === "view_shipment") setViewShipmentId(latestShipmentId);
                    else if (kind === "print_label") setPrintOrderId(order.id);
                    else if (kind === "qc_pass") void handleQcPass([order.id]);
                    else if (kind === "open_twinklprint") openTwinklprint(order.id);
                    else if (kind === "ship") {
                      if (!detailCacheRef.current[order.id]) void ensureDetail(order.id);
                      setShipTarget(order);
                    }
                  };

                  return (
                    <Fragment key={order.id}>
                      <tr
                        className={cn(
                          "transition-colors hover:bg-[#f6f6f7]",
                          isSelected ? "bg-[#e3f1df]/40" : "",
                        )}
                      >
                        <td className="w-10 px-3.5 py-2.5">
                          <input
                            checked={isSelected}
                            disabled={!isSelected && selectedIds.size >= 10}
                            aria-label={`Chọn đơn ${order.orderNumber ?? order.externalOrderId}`}
                            title={!isSelected && selectedIds.size >= 10 ? "Đã chọn đủ 10 đơn. Bỏ chọn một đơn để chọn đơn khác." : undefined}
                            className="h-4 w-4 rounded border-[#c9cccf] text-[#008060] focus:ring-[#008060]"
                            onChange={() => toggleSelect(order.id)}
                            type="checkbox"
                          />
                        </td>

                        {/* Order ID & Source */}
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <HoverCopy
                              align="left"
                              copyLabel="Sao chép mã đơn"
                              copyValue={order.orderNumber ?? order.externalOrderId}
                            >
                              <span className="font-mono font-bold text-[#202223]">
                                #{order.orderNumber ?? order.externalOrderId}
                              </span>
                            </HoverCopy>
                            <span className="rounded bg-[#f1f2f4] px-1.5 py-0.5 text-[10px] font-semibold text-[#4a4a4a] uppercase">
                              {order.sourceChannel || "Manual"}
                            </span>
                          </div>
                          {order.shopName && (
                            <span className="text-[11px] text-[#8c9196] block truncate max-w-[150px]">
                              {order.shopName}
                            </span>
                          )}
                        </td>

                        {/* Items */}
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded-full bg-[#f1f2f4] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#4a4a4a]">
                              {order.totalQuantity} món
                            </span>
                            {order.firstSku && (
                              <span className="font-mono text-[11px] text-[#6d7175] truncate max-w-[120px]">
                                {order.firstSku}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="px-3.5 py-2.5 text-center">
                          {(order.latestShipmentIssue || order.latestShipmentStatus === "EXCEPTION") ? (
                            <HoverCopy
                              copyLabel="Sao chép lỗi"
                              popoverText="Nhấn để sao chép lỗi"
                              copyValue={order.latestShipmentIssue || "Vận đơn có lỗi — cần kiểm tra hãng vận chuyển"}
                              tone="danger"
                            >
                              <span className="flex w-52 max-w-full flex-col items-center gap-1">
                                <StatusBadge status={order.status} />
                                <span className="flex items-start gap-1 whitespace-normal text-left text-[11px] font-medium leading-4 text-red-700">
                                  <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                                  {order.latestShipmentIssue || "Vận đơn cần đối soát"}
                                </span>
                              </span>
                            </HoverCopy>
                          ) : (
                            <StatusBadge status={order.status} />
                          )}
                        </td>

                        {/* Tracking */}
                        <td className="px-3.5 py-2.5">
                          {tracking ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <HoverCopy copyLabel="Sao chép tracking" copyValue={tracking}>
                                <span className="font-mono font-semibold text-[#202223] text-[11px]">
                                  {tracking}
                                </span>
                              </HoverCopy>
                              {(order.latestCarrierAccountId === "cmwjc0l9q0001iq1sse3mzemj" ||
                                labelUrl?.includes(".stg.") ||
                                order.latestLabelUrl?.includes(".stg.")) ? (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 border border-amber-300">
                                  STAGING
                                </span>
                              ) : (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 border border-emerald-200">
                                  PROD
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#8c9196] text-xs">-</span>
                          )}
                        </td>

                        {/* Received Time */}
                        <td className="px-3.5 py-2.5 text-[11px] text-[#6d7175]">
                          {relativeTime(order.receivedAt)}
                        </td>

                        {/* Actions */}
                        <td className="px-3.5 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Carrier Action Adapter */}
                            {pendingAction ? (
                              <span className="inline-flex items-center gap-1 text-xs text-[#008060] font-medium">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Đang xử lý...
                              </span>
                            ) : rowResolution.type === "actions" ? (
                              rowResolution.actions.map((action) => {
                                const Icon = actionIconMap[action.kind];
                                return (
                                  <Button
                                    disabled={action.disabled}
                                    key={action.key}
                                    leftIcon={<Icon className="h-3.5 w-3.5" />}
                                    onClick={() => runCarrierAction(action.kind)}
                                    size="sm"
                                    variant={action.variant}
                                  >
                                    {action.label}
                                  </Button>
                                );
                              })
                            ) : (
                              <span
                                className={cn(
                                  "inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-medium",
                                  rowResolution.tone === "warn"
                                    ? "border-[#f5d565] bg-[#ffea8a] text-[#594300]"
                                    : "border-[#e1e3e5] bg-[#f6f6f7] text-[#6d7175]",
                                )}
                              >
                                {rowResolution.label}
                              </span>
                            )}

                            {/* Details expand toggle */}
                            <button
                              aria-label="Xem chi tiết đơn hàng"
                              className={cn(
                                "h-8 w-8 rounded-md border border-[#e1e3e5] bg-white text-[#6d7175] shadow-sm transition-colors hover:bg-[#f6f6f7] hover:text-[#202223] flex items-center justify-center",
                                isExpanded ? "bg-[#f1f2f4]" : "",
                              )}
                              onClick={() => toggleRow(order.id)}
                              type="button"
                            >
                              <ChevronDown
                                className={cn(
                                  "h-3.5 w-3.5 transition-transform duration-150",
                                  isExpanded ? "rotate-180" : "",
                                )}
                              />
                            </button>

                            {/* Secondary menu ... */}
                            <div className="relative">
                              <button
                                aria-label="Tùy chọn khác"
                                aria-expanded={isMenuOpen}
                                className="h-8 w-8 rounded-md border border-[#e1e3e5] bg-white text-[#8c9196] shadow-sm hover:bg-[#f6f6f7] hover:text-[#4a4a4a] flex items-center justify-center"
                                onClick={(event) => {
                                  const rect = event.currentTarget.getBoundingClientRect();
                                  menuTriggerRef.current = event.currentTarget;
                                  const above = window.innerHeight - rect.bottom < 150;
                                  setMenuPosition({ top: above ? rect.top - 4 : rect.bottom + 4,
                                    left: Math.max(8, Math.min(rect.right - 176, window.innerWidth - 184)), above });
                                  setActiveMenuOrderId(isMenuOpen ? null : order.id);
                                }}
                                type="button"
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>

                              {isMenuOpen && createPortal(
                                <>
                                  <div
                                    className="fixed inset-0 z-20"
                                    onClick={() => setActiveMenuOrderId(null)}
                                  />
                                  <div className="fixed z-30 w-44 rounded-lg border border-[#e1e3e5] bg-white p-1 text-xs shadow-dropdown text-left"
                                    style={{ top: menuPosition.top, left: menuPosition.left,
                                      transform: menuPosition.above ? "translateY(-100%)" : undefined }}>
                                    {menuActions.map((action) => (
                                      <button
                                        key={action.key}
                                        type="button"
                                        disabled={action.disabled}
                                        className={cn(
                                          "w-full rounded px-2.5 py-1.5 text-left disabled:opacity-50",
                                          menuToneClass[action.tone],
                                        )}
                                        onClick={() => runMenuAction(action.kind)}
                                      >
                                        {action.label}
                                      </button>
                                    ))}
                                  </div>
                                </>, document.body
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>

                      {/* Expandable Order Detail Panel */}
                      {isExpanded && (
                        <tr>
                          <td className="p-0" colSpan={7}>
                            {detailErrors[order.id] ? (
                              <div className="p-4 bg-rose-50 border-b border-rose-200">
                                <ErrorState message={detailErrors[order.id]} />
                              </div>
                            ) : (
                              <OrderExpandPanel
                                isLoading={!detail}
                                order={detail}
                                canUseTwinklprint={can.shipOrder(role) && order.latestCarrierCode === TWINKLPRINT}
                                twinklprintOpen={openTwinklprintRows[order.id] ?? false}
                                onTwinklprintOpenChange={(open) => setOpenTwinklprintRows((current) => ({ ...current, [order.id]: open }))}
                                onTwinklprintChanged={refreshOrders}
                              />
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Table Footer Pagination */}
          <div className="flex flex-col gap-3 border-t border-[#e1e3e5] bg-[#f6f6f7] px-4 py-2.5 text-xs text-[#6d7175] sm:flex-row sm:items-center sm:justify-between">
            <span>
              Hiển thị{" "}
              <span className="font-semibold text-[#202223]">
                {(pagination.page - 1) * pagination.pageSize + 1}
              </span>
              –
              <span className="font-semibold text-[#202223]">
                {Math.min(pagination.page * pagination.pageSize, pagination.totalItems)}
              </span>{" "}
              trong{" "}
              <span className="font-semibold text-[#202223]">
                {pagination.totalItems}
              </span>{" "}
              đơn hàng
            </span>
            <div className="flex items-center gap-2">
              <Button
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                size="sm"
                variant="secondary"
              >
                Trước
              </Button>
              <span className="text-xs text-[#4a4a4a]">
                Trang {pagination.page} / {pagination.totalPages || 1}
              </span>
              <Button
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                size="sm"
                variant="secondary"
              >
                Sau
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 1-Click Fast Fulfillment Modal */}
      {shipTarget && (
        <ShipOrderModal
          key={shipTarget.id}
          detail={detailCache[shipTarget.id] ?? null}
          detailError={detailErrors[shipTarget.id]}
          onRetryDetail={() => void ensureDetail(shipTarget.id)}
          onClose={() => setShipTarget(null)}
          onSubmit={handleExecuteShip}
          onTwinklprintChanged={refreshOrders}
          order={shipTarget}
        />
      )}

      {showVpBatchModal && <VpBatchShipModal initialDetails={detailCache} orders={shipEligibleOrders} onClose={() => setShowVpBatchModal(false)} onSubmit={(inputs,autoPrint,mode) => {setShowVpBatchModal(false);void vpFlow.start(inputs,autoPrint,mode);}} />}
      {/* Batch Ship Modal */}
      {showBatchModal && (
        <BatchShipModal
          detailsByOrderId={detailCache}
          onClose={() => setShowBatchModal(false)}
          onSubmit={handleBatchShip}
          orders={shipEligibleOrders}
        />
      )}

      {viewShipmentId && (
        <ShipmentDetailPanel shipmentId={viewShipmentId} role={role}
          onClose={() => setViewShipmentId(null)} onChanged={refreshOrders} />
      )}

      {/* Cancel Yun Modal */}
      {cancelOrderTarget && (
        <CancelOrderModal order={cancelOrderTarget} onClose={() => setCancelOrderTarget(null)}
          onCancelled={() => {
            const orderId = cancelOrderTarget.id;
            setCancelOrderTarget(null);
            setSelectedIds(current => { const next = new Set(current); next.delete(orderId); return next; });
            setDetailCache(current => { const next = { ...current }; delete next[orderId]; return next; });
            refreshOrders();
          }} />
      )}
      {cancelTarget && (
        <CancelYunModal
          detail={detailCache[cancelTarget.id] ?? null}
          onClose={() => setCancelTarget(null)}
          onConfirm={() => handleCancelYun(cancelTarget)}
          order={cancelTarget}
        />
      )}

      {/* Reset Order Modal */}
      {printOrderId && <PrintLabelModal orderId={printOrderId} onClose={() => setPrintOrderId(null)} />}
      {resetTarget && (
        <ResetOrderModal
          onClose={() => setResetTarget(null)}
          onSubmit={(oldAccount) => handleResetOrder(resetTarget, oldAccount)}
          order={resetTarget}
        />
      )}
    </div>
  );
}

function relativeTime(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  const diffMs = Date.now() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));

  if (diffHours < 1) {
    const diffMins = Math.floor(diffMs / (1000 * 60));
    return `${Math.max(1, diffMins)} phút trước`;
  }
  if (diffHours < 24) {
    return `${diffHours} giờ trước`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays} ngày trước`;
  }

  return new Intl.DateTimeFormat("vi-VN", {
    month: "numeric",
    day: "numeric",
  }).format(date);
}
