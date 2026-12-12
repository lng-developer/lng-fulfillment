export const TWINKLPRINT = "TWINKLPRINT";

export type TwinklprintCreateOrderStatus = "RECEIVED" | "READY_TO_SHIP";

export function isTwinklprintCreateOrderStatus(status: string): status is TwinklprintCreateOrderStatus {
  return status === "RECEIVED" || status === "READY_TO_SHIP";
}

export type TwinklprintSubmission = {
  reference: string;
  state: "sending" | "created" | "needs_review" | "rejected";
  vendorStatus: "New" | "Test" | "Confirmed" | "Producing" | "Shipped" | null;
  estimatedCost: number | null;
  message: string | null;
};

export type TwinklprintOrderInput = {
  carrierAccountId: string;
  shippingMethod?: string;
  labelLink?: string;
  items: Array<{
    orderItemId: string;
    sku: string;
    printTech: string;
    frontSlot?: string;
    frontMockupSlot?: string;
    frontSize?: string;
    backSlot?: string;
    backMockupSlot?: string;
    backSize?: string;
  }>;
};
