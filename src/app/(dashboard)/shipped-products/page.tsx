import { Metadata } from "next";
import { ShippedProductsPage } from "@/components/reports/ShippedProductsPage";

export const metadata: Metadata = {
  title: "Thống kê sản phẩm | Fulfillment Platform",
};

export default function Page() {
  return <ShippedProductsPage />;
}
