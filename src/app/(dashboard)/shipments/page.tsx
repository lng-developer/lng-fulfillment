import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { ShipmentsPageContent } from "@/components/shipments/ShipmentsPageContent";

export const metadata: Metadata = {
  title: "Vận đơn & Tracking | Fulfillment Platform",
};

export default function ShipmentsPage() {
  return (
    <div className="mx-auto grid max-w-[1440px] gap-5">
      <PageHeader
        description="Theo dõi vận đơn, kiểm tra preflight, đồng bộ tracking hãng và Etsy."
        kicker="Vận hành"
        title="Vận đơn & Tracking"
      />

      <ShipmentsPageContent />
    </div>
  );
}
