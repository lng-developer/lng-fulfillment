import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<string, string> = {
  READY_TO_SHIP: "bg-[#bae6fd] text-[#075985] border-[#93c5fd]",
  FULFILLED: "bg-[#bae6fd] text-[#075985] border-[#93c5fd]",
  CREATED: "bg-[#bae6fd] text-[#075985] border-[#93c5fd]",

  RECEIVED: "bg-[#ffea8a] text-[#594300] border-[#f5d565]",
  PENDING: "bg-[#ffea8a] text-[#594300] border-[#f5d565]",
  IN_PROCESSING: "bg-[#ffea8a] text-[#594300] border-[#f5d565]",
  TRACKING_PENDING: "bg-[#ffea8a] text-[#594300] border-[#f5d565]",

  SHIPPED: "bg-[#aee9d1] text-[#004c3f] border-[#8cdbb9]",
  DELIVERED: "bg-[#aee9d1] text-[#004c3f] border-[#8cdbb9]",
  IN_TRANSIT: "bg-[#aee9d1] text-[#004c3f] border-[#8cdbb9]",
  ACTIVE: "bg-[#aee9d1] text-[#004c3f] border-[#8cdbb9]",
  LABEL_READY: "bg-[#aee9d1] text-[#004c3f] border-[#8cdbb9]",

  FAILED_CREATE: "bg-[#fed3d1] text-[#7a1c0a] border-[#f8b4b0]",
  FAILED_LABEL: "bg-[#fed3d1] text-[#7a1c0a] border-[#f8b4b0]",
  EXCEPTION: "bg-[#fed3d1] text-[#7a1c0a] border-[#f8b4b0]",
  REVOKED: "bg-[#fed3d1] text-[#7a1c0a] border-[#f8b4b0]",
  CANCELLED: "bg-[#fed3d1] text-[#7a1c0a] border-[#f8b4b0]",

  ON_HOLD: "bg-[#e4e5e7] text-[#4a4a4a] border-[#d2d5d8]",
  DRAFT: "bg-[#e4e5e7] text-[#4a4a4a] border-[#d2d5d8]",
  DISABLED: "bg-[#e4e5e7] text-[#4a4a4a] border-[#d2d5d8]",
  RETURNED: "bg-[#ffd79d] text-[#613c00] border-[#f4c078]",
};

export function StatusBadge({
  status,
  className,
  showDot = true,
  label,
}: {
  status: string | null | undefined;
  className?: string;
  showDot?: boolean;
  label?: string;
}) {
  const safeStatus = status ?? "UNKNOWN";
  const style = STATUS_STYLES[safeStatus] ?? "bg-[#e4e5e7] text-[#4a4a4a] border-[#d2d5d8]";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight",
        style,
        className,
      )}
    >
      {showDot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-85" />}
      <span className="truncate">{label ?? formatStatus(safeStatus)}</span>
    </span>
  );
}

export function formatStatus(status: string) {
  const customMap: Record<string, string> = {
    READY_TO_SHIP: "Sẵn sàng ship (Đã QC)",
    IN_PROCESSING: "Đang xử lý",
    SHIPPED: "Đã xuất kho",
    DELIVERED: "Đã giao",
    IN_TRANSIT: "Đang vận chuyển",
    TRACKING_PENDING: "Chờ tracking",
    CANCELLED: "Đã hủy",
    ON_HOLD: "Tạm giữ",
    RECEIVED: "Chờ sản xuất / QC",
    LABEL_READY: "Đã có nhãn in",
    FAILED_CREATE: "Lỗi tạo vận đơn",
    FAILED_LABEL: "Lỗi tạo nhãn",
    EXCEPTION: "Bất thường",
  };

  if (customMap[status]) {
    return customMap[status];
  }

  return status
    .toLowerCase()
    .split("_")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}
