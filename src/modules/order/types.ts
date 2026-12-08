import type { VpSubmission } from "@/shared/vp-submission";
import type {
  AutoShipmentJobStatus,
  OrderSourceChannel,
  OrderStatus,
  Prisma,
} from "@prisma/client";
import type { ShipmentCostSummary } from "@/modules/shipment-cost/types";
import type { ApiErrorCode } from "@/shared/errors";

export const MAX_PORTAL_ORDER_BATCH_SIZE = 50;
export const DEFAULT_ORDER_PAGE = 1;
export const DEFAULT_ORDER_PAGE_SIZE = 20;
export const MAX_ORDER_PAGE_SIZE = 100;

export const ORDER_LIST_SORT_FIELDS = [
  "receivedAt",
  "createdAt",
  "updatedAt",
  "externalOrderId",
  "orderNumber",
  "status",
] as const;

export type OrderListSortField = (typeof ORDER_LIST_SORT_FIELDS)[number];
export type SortOrder = "asc" | "desc";

export type PortalOrderItemInput = {
  externalItemId?: string;
  sku?: string;
  name?: string;
  title?: string;
  quantity: number;
  asin?: string;
  listingId?: string;
  productType?: string;
  variant?: string;
  unitPrice?: number;
  currency?: string;
  weight?: number;
  declaredValue?: number;
  customizationUrl?: string;
  customizationData?: Prisma.InputJsonValue;
  snapshotImageUrl?: string;
  fulfillmentFile?: Prisma.InputJsonValue;
  listingSnapshot?: Prisma.InputJsonValue;
  costCenterSnapshot?: Prisma.InputJsonValue;
  productionStatus?: string;
  scaleStatus?: string;
  qcNote?: string;
  metadata?: Prisma.InputJsonValue;
  rawPayload: Prisma.InputJsonValue;
};

export type PortalOrderInput = {
  externalOrderId: string;
  orderNumber?: string;
  source?: string;
  sourceChannel?: OrderSourceChannel;
  sourceAccount?: string;
  shopName?: string;
  marketplace?: string;
  externalStatus?: string;
  purchaseAt?: Date;
  paidAt?: Date;
  recipientName?: string;
  recipientPhone?: string;
  recipientEmail?: string;
  recipientAddress?: Prisma.InputJsonValue;
  destinationCountry?: string;
  destinationState?: string;
  destinationCity?: string;
  destinationPostalCode?: string;
  shippingService?: string;
  shippingType?: string;
  currency?: string;
  orderTotal?: number;
  metadata?: Prisma.InputJsonValue;
  rawPayload: Prisma.InputJsonValue;
  items: PortalOrderItemInput[];
};

export type PortalOrderValidationError = {
  externalOrderId?: string;
  code: ApiErrorCode;
  message: string;
};

export type PortalOrdersValidationResult = {
  orders: PortalOrderInput[];
  errors: PortalOrderValidationError[];
  received: number;
};

export type PortalTenantContext = {
  tenantId: string;
  apiKeyId: string;
  scopes: string[];
};

export type ReceivedOrderSummary = {
  id: string;
  tenantId: string;
  externalOrderId: string;
  status: OrderStatus;
  receivedAt: Date;
};

export type PortalOrderAcceptance = {
  externalOrderId: string;
  disposition: "accepted" | "duplicate";
  fulfillmentOrderId: string;
  status: OrderStatus;
  receivedAt: Date;
};

export type PortalReceiveResult = {
  received: number;
  inserted: number;
  updated: 0;
  skipped: number;
  errors: PortalOrderValidationError[];
  orders: ReceivedOrderSummary[];
  acceptances: PortalOrderAcceptance[];
  autoShipment?: PortalAutoShipmentSummary;
};

export type PortalAutoShipmentSummary = {
  queued: number;
  attempted: number;
  succeeded: number;
  failed: number;
  skippedDisabled: number;
  missingSkuMapping: number;
  methodConflict: number;
  skippedExistingShipment: number;
};

export type OrderListQuery = {
  page: number;
  pageSize: number;
  status?: OrderStatus;
  sourceChannel?: OrderSourceChannel;
  autoShipmentStatus?: AutoShipmentJobStatus;
  pendingVp?: boolean;
  hasShipmentError?: boolean;
  search?: string;
  from?: Date;
  to?: Date;
  sortBy: OrderListSortField;
  sortOrder: SortOrder;
  includeExpanded: boolean;
};

export type OrderListItem = {
  id: string;
  externalOrderId: string;
  orderNumber: string | null;
  source: string | null;
  sourceChannel: OrderSourceChannel | null;
  shopName: string | null;
  marketplace: string | null;
  status: OrderStatus;
  recipientName: string | null;
  destinationCountry: string | null;
  destinationState: string | null;
  destinationCity: string | null;
  destinationPostalCode: string | null;
  shippingService: string | null;
  shippingType: string | null;
  purchaseAt: Date | null;
  paidAt: Date | null;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
  itemCount: number;
  firstSku: string | null;
  firstItemName: string | null;
  totalQuantity: number;
  latestShipmentId?: string | null;
  latestCarrierCode?: string | null;
  latestCarrierAccountId?: string | null;
  latestShipmentStatus: string | null;
  latestShipmentIssue?: string | null;
  latestTrackingNumber: string | null;
  latestLabelUrl: string | null;
  latestShipmentCost: ShipmentCostSummary | null;
  autoShipmentJob: OrderAutoShipmentJobSummary | null;
};

export type OrderDetail = {
  vpSubmission?: VpSubmission;
  id: string;
  externalOrderId: string;
  orderNumber: string | null;
  source: string | null;
  sourceChannel: OrderSourceChannel | null;
  sourceAccount: string | null;
  shopName: string | null;
  marketplace: string | null;
  externalStatus: string | null;
  purchaseAt: Date | null;
  paidAt: Date | null;
  status: OrderStatus;
  recipientName: string | null;
  recipientPhone: string | null;
  recipientEmail: string | null;
  recipientAddress: Prisma.JsonValue | null;
  destinationCountry: string | null;
  destinationState: string | null;
  destinationCity: string | null;
  destinationPostalCode: string | null;
  shippingService: string | null;
  shippingType: string | null;
  currency: string | null;
  orderTotal: string | null;
  portalMetadata: OrderPortalMetadata | null;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
  items: OrderDetailItem[];
  statusHistory: OrderDetailStatusHistory[];
  shipments?: OrderDetailShipment[];
  autoShipmentJob: OrderAutoShipmentJobSummary | null;
};

export type OrderAutoShipmentJobSummary = {
  id: string;
  status: AutoShipmentJobStatus;
  shippingMethodCode: string | null;
  skuCodes: unknown;
  missingSkuCodes: unknown;
  conflictingMethods: unknown;
  shipmentId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attemptCount: number;
  lastAttemptAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type OrderPortalMetadata = {
  merchantId: string | null;
  marketplaceId: string | null;
  portalCreatedAt: string | null;
  baseCost: string | null;
  addressValidation: boolean | null;
  scaleOverallStatus: string | null;
  scaledBy: PortalPersonSummary | null;
  seller: PortalPersonSummary | null;
};

export type PortalPersonSummary = {
  id: string | null;
  name: string | null;
  email: string | null;
};

export type OrderDetailShipment = {
  vpSubmission?: VpSubmission | null;
  id: string;
  carrierAccountId?: string | null;
  issue?: string | null;
  status: string;
  carrierCode: string | null;
  carrierShipmentId: string | null;
  trackingNumber: string | null;
  labelUrl: string | null;
  failure: ShipmentFailureSummary | null;
  cost: ShipmentCostSummary | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ShipmentFailureSummary = {
  carrierCode: string | null;
  code: string | null;
  message: string;
  remarks: string[];
};

export type OrderDetailItem = {
  id: string;
  externalItemId: string | null;
  sku: string | null;
  name: string | null;
  title: string | null;
  quantity: number;
  asin: string | null;
  listingId: string | null;
  productType: string | null;
  variant: string | null;
  unitPrice: string | null;
  currency: string | null;
  weight: string | null;
  declaredValue: string | null;
  customizationUrl: string | null;
  snapshotImageUrl: string | null;
  baseImageUrl: string | null;
  totalCustomizationPrice: string | null;
  customizationOptions: PortalCustomizationOption[];
  trackingInfo: PortalItemTrackingInfo | null;
  fulfillmentFiles: PortalFileLinks;
  costCenter: PortalCostCenterSummary | null;
  listing: PortalListingSummary | null;
  fulfillmentFileSummary: SafeJsonSummary | null;
  listingSnapshotSummary: SafeJsonSummary | null;
  costCenterSnapshotSummary: SafeJsonSummary | null;
  productionStatus: string | null;
  scaleStatus: string | null;
  qcNote: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type PortalCustomizationOption = {
  label: string;
  value: string;
};

export type PortalItemTrackingInfo = {
  fulfillment: string | null;
  status: string | null;
  tracking: string | null;
  note: string | null;
};

export type PortalFileLinks = Record<string, string>;

export type PortalCostCenterSummary = {
  vendorProductId: string | null;
  vendorProductDisplayName: string | null;
  vendorProductSKU: string | null;
  sizeValue: string | null;
  colorValue: string | null;
};

export type PortalListingSummary = {
  asinType: string | null;
  productImageUrl: string | null;
  psd: PortalListingPsdSummary | null;
};

export type PortalListingPsdSummary = {
  status: string | null;
  fileExt: string | null;
  archive: boolean | null;
  fileName: string | null;
  mime: string | null;
  psdId: string | null;
  size: string | null;
  url: string | null;
};

export type OrderDetailStatusHistory = {
  id: string;
  status: OrderStatus;
  note: string | null;
  actorType: "USER" | "API_KEY" | "SYSTEM";
  createdAt: Date;
};

export type SafeJsonSummary = {
  type: "object" | "array" | "string" | "number" | "boolean";
  keys?: string[];
  itemCount?: number;
  valuePreview?: string;
};

export type PaginationMeta = {
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
};

export type MarkOrdersReadyToShipInput = {
  orderIds?: string[];
  barcode?: string;
  note?: string;
};

export type MarkOrdersReadyToShipResult = {
  success: boolean;
  updatedCount: number;
  orders: Array<{
    id: string;
    orderNumber: string | null;
    externalOrderId: string;
    status: OrderStatus;
  }>;
  scannedOrder?: {
    id: string;
    orderNumber: string | null;
    externalOrderId: string;
    status: OrderStatus;
  };
  message: string;
};

