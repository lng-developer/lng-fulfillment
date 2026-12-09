"use client";

import { BarChart3, ChevronDown, ChevronRight, Layers, List } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { DateFilterPopover } from "@/components/orders/DateFilterPopover";
import { Button } from "@/components/ui/Button";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import {
  CONTROL_INPUT_CLASS,
  FilterBar,
  FilterSelect,
  SearchInput,
} from "@/components/ui/FilterBar";
import { HoverCopy } from "@/components/ui/HoverCopy";
import { LoadingSkeleton } from "@/components/ui/LoadingSkeleton";
import { PageHeader } from "@/components/ui/PageHeader";
import { getErrorMessage } from "@/lib/api/base";
import { getShippedProductReport, type ShippedProductReport } from "@/lib/api/reports";
import type { ShippedProductRow } from "@/modules/product-report/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const currentVnMonth = () =>
  new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 7);

type SkuGroup = {
  key: string;
  sku: string | null;
  name: string | null;
  totalQuantity: number;
  orderCount: number;
  variants: ShippedProductRow[];
};

function OrderBadges({ orderNumbers }: { orderNumbers: string[] }) {
  if (!orderNumbers.length) {
    return <span className="text-xs text-[#8c9196]">—</span>;
  }
  const visible = orderNumbers.slice(0, 2);
  const remaining = orderNumbers.length - visible.length;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {visible.map((orderNo) => (
        <HoverCopy align="left" copyLabel="Sao chép mã đơn" copyValue={orderNo} key={orderNo}>
          <span className="rounded bg-[#f6f6f7] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#202223]">
            #{orderNo}
          </span>
        </HoverCopy>
      ))}
      {remaining > 0 && (
        <HoverCopy
          align="left"
          copyLabel="Sao chép tất cả mã đơn"
          copyValue={orderNumbers.join(", ")}
          popoverText={orderNumbers.map((id) => `#${id}`).join(", ")}
        >
          <span className="rounded bg-[#e3f1df] px-1.5 py-0.5 text-[11px] font-semibold text-[#004c3f]">
            +{remaining}
          </span>
        </HoverCopy>
      )}
    </div>
  );
}

const columns: Array<DataTableColumn<ShippedProductRow>> = [
  {
    key: "orderNumbers",
    header: "Mã đơn",
    render: (row) => <OrderBadges orderNumbers={row.orderNumbers} />,
  },
  {
    key: "sku",
    header: "SKU",
    render: (row) =>
      row.sku ? (
        <HoverCopy align="left" copyLabel="Sao chép SKU" copyValue={row.sku}>
          <span className="font-mono text-xs font-semibold text-[#202223]">
            {row.sku}
          </span>
        </HoverCopy>
      ) : (
        <span className="font-mono text-xs text-[#8c9196]">—</span>
      ),
  },
  {
    key: "style",
    header: "Style / Chất liệu",
    render: (row) => <span className="text-xs text-[#4a4a4a]">{row.style ?? "—"}</span>,
  },
  {
    key: "size",
    header: "Size",
    render: (row) => <span className="text-xs text-[#4a4a4a]">{row.size ?? "—"}</span>,
  },
  {
    key: "color",
    header: "Color",
    render: (row) => <span className="text-xs text-[#4a4a4a]">{row.color ?? "—"}</span>,
  },
  {
    key: "quantity",
    header: "Số lượng",
    className: "text-right",
    render: (row) => (
      <span className="block text-right text-xs font-semibold tabular-nums text-[#202223]">
        {row.quantity.toLocaleString("vi-VN")}
      </span>
    ),
  },
];

export function ShippedProductsPage() {
  const [month, setMonth] = useState(currentVnMonth);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [style, setStyle] = useState("");
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [groupBySku, setGroupBySku] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [report, setReport] = useState<ShippedProductReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!month) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    getShippedProductReport({ month, from: fromDate, to: toDate, style, size, color })
      .then((result) => {
        if (!cancelled) {
          setReport(result);
          setPage(1);
        }
      })
      .catch((err) => !cancelled && setError(getErrorMessage(err)))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [month, fromDate, toDate, style, size, color, reloadKey]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const all = report?.rows ?? [];
    return term
      ? all.filter((row) =>
          `${row.sku ?? ""} ${row.name ?? ""} ${row.orderNumbers.join(" ")}`
            .toLowerCase()
            .includes(term),
        )
      : all;
  }, [report, search]);

  const groups = useMemo<SkuGroup[]>(() => {
    const map = new Map<string, SkuGroup>();
    const orderSets = new Map<string, Set<string>>();
    for (const row of rows) {
      const key = row.sku ?? row.name ?? "__unknown__";
      const existing = map.get(key) ?? {
        key,
        sku: row.sku,
        name: row.name,
        totalQuantity: 0,
        orderCount: 0,
        variants: [],
      };
      const seenOrders = orderSets.get(key) ?? new Set<string>();
      existing.totalQuantity += row.quantity;
      for (const ord of row.orderNumbers) seenOrders.add(ord);
      existing.orderCount = seenOrders.size;
      existing.variants.push(row);
      map.set(key, existing);
      orderSets.set(key, seenOrders);
    }
    return [...map.values()].sort((a, b) => b.totalQuantity - a.totalQuantity);
  }, [rows]);

  const totalQuantity = rows.reduce((sum, row) => sum + row.quantity, 0);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const allExpanded = groups.length > 0 && groups.every((g) => expandedGroups[g.key]);

  function toggleAllGroups() {
    if (allExpanded) {
      setExpandedGroups({});
    } else {
      setExpandedGroups(Object.fromEntries(groups.map((g) => [g.key, true])));
    }
  }

  const styleOptions = [
    { label: "Tất cả", value: "" },
    ...(report?.styles.map((value) => ({ label: value, value })) ?? []),
  ];
  const sizeOptions = [
    { label: "Tất cả", value: "" },
    ...(report?.sizes.map((value) => ({ label: value, value })) ?? []),
  ];
  const colorOptions = [
    { label: "Tất cả", value: "" },
    ...(report?.colors.map((value) => ({ label: value, value })) ?? []),
  ];

  const emptyState = (
    <EmptyState
      heading="Chưa có sản phẩm nào được gửi"
      description="Không có vận đơn nào khớp với tháng và bộ lọc đã chọn."
      icon={<BarChart3 className="h-5 w-5" aria-hidden />}
    />
  );

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#c9cccf] bg-white p-0.5">
              <button
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                  groupBySku
                    ? "bg-[#e3f1df] font-semibold text-[#004c3f]"
                    : "text-[#6d7175] hover:text-[#202223]",
                )}
                onClick={() => setGroupBySku(true)}
                type="button"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden />
                Gom theo SKU
              </button>
              <button
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                  !groupBySku
                    ? "bg-[#e3f1df] font-semibold text-[#004c3f]"
                    : "text-[#6d7175] hover:text-[#202223]",
                )}
                onClick={() => setGroupBySku(false)}
                type="button"
              >
                <List className="h-3.5 w-3.5" aria-hidden />
                Bảng phẳng
              </button>
            </div>
            {groupBySku && groups.length > 0 && (
              <Button onClick={toggleAllGroups} size="sm" variant="secondary">
                {allExpanded ? "Thu gọn" : "Mở tất cả"}
              </Button>
            )}
          </div>
        }
        kicker="Báo cáo"
        title="Thống kê sản phẩm đã gửi"
        description="Tổng số lượng sản phẩm trong các vận đơn hợp lệ (ưu tiên ngày gửi thực tế, nếu chưa có thì tính theo ngày tạo vận đơn, giờ Việt Nam). Không tính đơn lỗi/nháp/huỷ."
      />

      <FilterBar
        rightSlot={
          <div className="text-right" aria-live="polite">
            <div className="text-xs text-[#6d7175]">Tổng sản phẩm đã gửi</div>
            <div className="text-2xl font-bold tabular-nums text-[#202223]">
              {isLoading ? "…" : totalQuantity.toLocaleString("vi-VN")}
            </div>
          </div>
        }
      >
        <label className="grid gap-1 text-xs font-medium text-[#6d7175]">
          Tháng
          <input
            className={CONTROL_INPUT_CLASS}
            max={currentVnMonth()}
            onChange={(e) => {
              setMonth(e.target.value);
              setFromDate("");
              setToDate("");
            }}
            type="month"
            value={month}
          />
        </label>
        <div className="grid gap-1">
          <span className="text-xs font-medium text-[#6d7175]">Ngày gửi</span>
          <DateFilterPopover
            fromDate={fromDate}
            onChange={(nextFrom, nextTo) => {
              setFromDate(nextFrom);
              setToDate(nextTo);
            }}
            toDate={toDate}
          />
        </div>
        <FilterSelect
          label="Style / Chất liệu"
          onChange={setStyle}
          options={styleOptions}
          value={style}
        />
        <FilterSelect
          label="Size"
          onChange={setSize}
          options={sizeOptions}
          value={size}
        />
        <FilterSelect
          label="Color"
          onChange={setColor}
          options={colorOptions}
          value={color}
        />
        <div className="grid min-w-[220px] flex-1 gap-1 sm:max-w-xs">
          <span className="text-xs font-medium text-[#6d7175]">Tìm kiếm</span>
          <SearchInput
            ariaLabel="Tìm theo mã đơn, SKU hoặc tên sản phẩm"
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
            placeholder="Mã đơn, SKU hoặc tên sản phẩm"
            value={search}
          />
        </div>
      </FilterBar>

      {isLoading ? (
        <LoadingSkeleton />
      ) : error ? (
        <ErrorState message={error} retry={() => setReloadKey((k) => k + 1)} />
      ) : !groupBySku ? (
        <DataTable
          columns={columns}
          data={pagedRows}
          empty={emptyState}
          getRowKey={(row) => `${row.sku}|${row.style}|${row.size}|${row.color}`}
          onPageChange={setPage}
          pagination={{
            page: safePage,
            pageSize: PAGE_SIZE,
            totalItems: rows.length,
            totalPages,
          }}
        />
      ) : groups.length === 0 ? (
        emptyState
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#e1e3e5] text-left text-xs">
              <thead className="bg-[#f6f6f7] text-[11px] font-semibold uppercase tracking-wider text-[#6d7175]">
                <tr>
                  <th className="w-8 px-3 py-2.5" />
                  <th className="px-3.5 py-2.5">SKU</th>
                  <th className="px-3.5 py-2.5">Biến thể / Tùy chọn</th>
                  <th className="px-3.5 py-2.5 text-right">Số đơn</th>
                  <th className="px-3.5 py-2.5 text-right">Tổng SL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f2f4]">
                {groups.map((group) => {
                  const isOpen = Boolean(expandedGroups[group.key]);
                  return (
                    <Fragment key={group.key}>
                      <tr
                        className="cursor-pointer bg-white transition-colors hover:bg-[#f6f6f7]"
                        onClick={() =>
                          setExpandedGroups((cur) => ({ ...cur, [group.key]: !cur[group.key] }))
                        }
                      >
                        <td className="px-3 py-2.5 text-[#6d7175]">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" aria-hidden />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden />
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {group.sku ? (
                            <HoverCopy align="left" copyLabel="Sao chép SKU" copyValue={group.sku}>
                              <span className="font-mono font-bold text-[#202223]">
                                {group.sku}
                              </span>
                            </HoverCopy>
                          ) : (
                            <span className="font-mono text-[#8c9196]">—</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-[#f1f2f4] px-2 py-0.5 text-[11px] font-medium text-[#4a4a4a]">
                            {group.variants.length} cấu hình
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums text-[#4a4a4a]">
                          {group.orderCount}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold tabular-nums text-[#004c3f]">
                          {group.totalQuantity.toLocaleString("vi-VN")}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#f6f6f7]/60">
                          <td className="p-0" colSpan={5}>
                            <table className="w-full divide-y divide-[#e1e3e5]/70 text-xs">
                              <thead className="text-[10px] font-semibold uppercase tracking-wider text-[#6d7175]">
                                <tr>
                                  <th className="py-2 pl-12 pr-3 text-left">Mã đơn</th>
                                  <th className="px-3 py-2 text-left">Style / Chất liệu</th>
                                  <th className="px-3 py-2 text-left">Size</th>
                                  <th className="px-3 py-2 text-left">Color</th>
                                  <th className="py-2 pl-3 pr-3.5 text-right">SL</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#e1e3e5]/50">
                                {group.variants.map((variant) => (
                                  <tr
                                    className="hover:bg-white/80"
                                    key={`${variant.sku}|${variant.style}|${variant.size}|${variant.color}`}
                                  >
                                    <td className="py-2 pl-12 pr-3">
                                      <OrderBadges orderNumbers={variant.orderNumbers} />
                                    </td>
                                    <td className="px-3 py-2 text-[#4a4a4a]">{variant.style ?? "—"}</td>
                                    <td className="px-3 py-2 text-[#4a4a4a]">{variant.size ?? "—"}</td>
                                    <td className="px-3 py-2 text-[#4a4a4a]">{variant.color ?? "—"}</td>
                                    <td className="py-2 pl-3 pr-3.5 text-right font-semibold tabular-nums text-[#202223]">
                                      {variant.quantity.toLocaleString("vi-VN")}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
