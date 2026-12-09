import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type DataTableColumn<T> = {
  key: string;
  header: ReactNode;
  className?: string;
  sortable?: boolean;
  render: (row: T, index: number) => ReactNode;
};

export type DataTablePagination = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

export type DataTableSort = {
  key: string;
  direction: "asc" | "desc";
};

export function DataTable<T>({
  columns,
  data,
  getRowKey,
  pagination,
  onPageChange,
  onRowClick,
  onSortChange,
  sort,
  empty,
}: {
  columns: Array<DataTableColumn<T>>;
  data: T[];
  getRowKey: (row: T) => string;
  pagination: DataTablePagination;
  onPageChange: (page: number) => void;
  onRowClick?: (row: T) => void;
  onSortChange?: (sort: DataTableSort) => void;
  sort?: DataTableSort;
  empty?: ReactNode;
}) {
  const start =
    pagination.totalItems === 0
      ? 0
      : (pagination.page - 1) * pagination.pageSize + 1;
  const end = Math.min(
    pagination.page * pagination.pageSize,
    pagination.totalItems,
  );

  return (
    <div className="overflow-hidden rounded-xl border border-[#e1e3e5] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <div className="overflow-x-auto">
        <table className="min-w-full table-fixed divide-y divide-[#e1e3e5]">
          <thead className="bg-[#f6f6f7]">
            <tr>
              {columns.map((column) => (
                <th
                  className={cn(
                    "border-b border-[#e1e3e5] px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[#6d7175]",
                    column.className,
                  )}
                  key={column.key}
                  scope="col"
                >
                  {column.sortable ? (
                    <button
                      className="inline-flex items-center gap-1 rounded hover:text-[#202223] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#008060]"
                      onClick={() =>
                        onSortChange?.({
                          key: column.key,
                          direction:
                            sort?.key === column.key &&
                            sort.direction === "desc"
                              ? "asc"
                              : "desc",
                        })
                      }
                      type="button"
                    >
                      <span>{column.header}</span>
                      <span aria-hidden className="text-[#8c9196]">
                        {sort?.key === column.key
                          ? sort.direction === "asc"
                            ? "↑"
                            : "↓"
                          : "↕"}
                      </span>
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f2f4] bg-white">
            {data.length ? (
              data.map((row, index) => (
                <tr
                  className={cn(
                    "h-11 text-[13px] text-[#4a4a4a] transition-colors",
                    onRowClick
                      ? "cursor-pointer hover:bg-[#f6f6f7]"
                      : undefined,
                  )}
                  key={getRowKey(row)}
                  onClick={() => onRowClick?.(row)}
                  role={onRowClick ? "button" : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={(event) => {
                    if (onRowClick && (event.key === "Enter" || event.key === " ")) {
                      event.preventDefault();
                      onRowClick(row);
                    }
                  }}
                >
                  {columns.map((column) => (
                    <td
                      className={cn(
                        "px-4 py-2.5 align-middle text-[13px]",
                        column.className,
                      )}
                      key={column.key}
                    >
                      {column.render(row, index)}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length} className="p-8 text-center text-sm text-[#6d7175]">
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-3 border-t border-[#e1e3e5] bg-[#f6f6f7] px-4 py-2.5 text-xs text-[#6d7175] sm:flex-row sm:items-center sm:justify-between">
        <span>
          Hiển thị <span className="font-semibold text-[#202223]">{start}</span>–<span className="font-semibold text-[#202223]">{end}</span> trong <span className="font-semibold text-[#202223]">{pagination.totalItems}</span> mục
        </span>
        <div className="flex items-center gap-2">
          <button
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#c9cccf] bg-white px-2.5 text-xs font-medium text-[#202223] shadow-sm hover:bg-[#f6f6f7] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={pagination.page <= 1}
            onClick={() => onPageChange(Math.max(1, pagination.page - 1))}
            type="button"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
            Trước
          </button>
          <span className="min-w-16 text-center text-xs text-[#4a4a4a]">
            Trang {pagination.totalPages ? pagination.page : 0} /{" "}
            {pagination.totalPages}
          </span>
          <button
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#c9cccf] bg-white px-2.5 text-xs font-medium text-[#202223] shadow-sm hover:bg-[#f6f6f7] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={
              pagination.totalPages === 0 ||
              pagination.page >= pagination.totalPages
            }
            onClick={() =>
              onPageChange(
                Math.min(pagination.totalPages, pagination.page + 1),
              )
            }
            type="button"
          >
            Sau
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
