import type { ShippedProductReport } from "@/modules/product-report/types";
import type { ApiSuccess } from "@/types/orders";
import { apiFetch } from "./base";

export type { ShippedProductReport };

export async function getShippedProductReport(params: {
  month: string;
  from?: string;
  to?: string;
  style?: string;
  size?: string;
  color?: string;
}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) query.set(key, value);
  });

  const response = await apiFetch<ApiSuccess<{ report: ShippedProductReport }>>(
    `/api/reports/shipped-products?${query.toString()}`,
  );
  return response.data.report;
}
