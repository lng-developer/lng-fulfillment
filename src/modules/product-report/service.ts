import { AppError } from "@/shared/errors";
import { listShippedItems } from "./repository";
import type { ShippedItem, ShippedProductReport, ShippedProductRow } from "./types";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
// Business months/days follow Vietnam time (UTC+7, no DST).
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function resolveMonthRange(month: string | null | undefined, now = new Date()) {
  const value = month || new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 7);
  if (!MONTH_PATTERN.test(value)) {
    throw new AppError("VALIDATION_ERROR", "month must be in YYYY-MM format.", 400);
  }
  const [year, monthIndex] = value.split("-").map(Number);
  return {
    month: value,
    from: new Date(Date.UTC(year, monthIndex - 1, 1) - VN_OFFSET_MS),
    to: new Date(Date.UTC(year, monthIndex, 1) - VN_OFFSET_MS),
  };
}

function parseVnDayStart(value: string, label: string, addDays = 0) {
  if (!DATE_PATTERN.test(value)) {
    throw new AppError("VALIDATION_ERROR", `${label} must be in YYYY-MM-DD format.`, 400);
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + addDays) - VN_OFFSET_MS);
  const check = new Date(date.getTime() + VN_OFFSET_MS - addDays * 86400000).toISOString().slice(0, 10);
  if (check !== value) {
    throw new AppError("VALIDATION_ERROR", `${label} is not a valid calendar date.`, 400);
  }
  return date;
}

export function resolveReportRange(
  query: { month?: string | null; from?: string; to?: string },
  now = new Date(),
) {
  const monthRange = resolveMonthRange(query.month, now);
  if (!query.from && !query.to) return monthRange;

  const from = query.from ? parseVnDayStart(query.from, "from") : monthRange.from;
  const to = query.to ? parseVnDayStart(query.to, "to", 1) : monthRange.to;
  if (from >= to) {
    throw new AppError("VALIDATION_ERROR", "from must be on or before to.", 400);
  }
  return { month: monthRange.month, from, to };
}

export function aggregateShippedItems(
  items: ShippedItem[],
  filter: { style?: string; size?: string; color?: string },
): Omit<ShippedProductReport, "month"> {
  const styles = new Set<string>();
  const sizes = new Set<string>();
  const colors = new Set<string>();
  const groups = new Map<string, ShippedProductRow>();
  const orderSets = new Map<string, Set<string>>();

  for (const item of items) {
    if (item.style) styles.add(item.style);
    if (item.size) sizes.add(item.size);
    if (item.color) colors.add(item.color);
    if (filter.style && item.style !== filter.style) continue;
    if (filter.size && item.size !== filter.size) continue;
    if (filter.color && item.color !== filter.color) continue;

    const key = JSON.stringify([item.sku, item.style, item.size, item.color]);
    const row = groups.get(key) ?? {
      sku: item.sku,
      name: item.name,
      quantity: 0,
      style: item.style,
      size: item.size,
      color: item.color,
      orderNumbers: [],
    };
    const seenOrders = orderSets.get(key) ?? new Set<string>();
    row.quantity += item.quantity;
    if (item.orderNumber && !seenOrders.has(item.orderNumber)) {
      seenOrders.add(item.orderNumber);
      row.orderNumbers.push(item.orderNumber);
    }
    groups.set(key, row);
    orderSets.set(key, seenOrders);
  }

  const rows = [...groups.values()].sort((a, b) => b.quantity - a.quantity);
  return {
    totalQuantity: rows.reduce((sum, row) => sum + row.quantity, 0),
    rows,
    styles: [...styles].sort(),
    sizes: [...sizes].sort(),
    colors: [...colors].sort(),
  };
}

export async function getShippedProductReport(
  tenantId: string,
  query: {
    month?: string | null;
    from?: string;
    to?: string;
    style?: string;
    size?: string;
    color?: string;
  },
): Promise<ShippedProductReport> {
  const { month, from, to } = resolveReportRange(query);
  const items = await listShippedItems(tenantId, from, to);
  return { month, ...aggregateShippedItems(items, query) };
}
