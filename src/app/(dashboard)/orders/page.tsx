import type { Metadata } from "next";
import { OrdersTable } from "@/components/orders/OrdersTable";

export const metadata: Metadata = {
  title: "Đơn hàng | Fulfillment Platform",
};

export default function OrdersPage() {
  return (
    <div className="mx-auto grid max-w-[1440px] gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6d7175]">
            Vận hành
          </p>
          <h1 className="mt-0.5 text-xl font-bold tracking-tight text-[#202223]">
            Đơn hàng
          </h1>
        </div>
      </header>

      <OrdersTable />
    </div>
  );
}
