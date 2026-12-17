import { createHash } from "node:crypto";
import {
  CarrierIntegrationError,
  createCarrierError,
} from "@/modules/carrier/errors";
import type {
  CarrierAdapter,
  CarrierAdapterContext,
  CarrierTrackingEvent,
  CreateCarrierShipmentInput,
} from "@/modules/carrier/types";
import { GKE_DEFAULT_PACKAGE_WEIGHT_KG } from "@/shared/gke-package";
import { getGkeLoginIssue } from "@/shared/shipment-issue";

const CARRIER_CODE = "GKE_LOGISTICS";
const DEFAULT_BASE_URL = "https://order.gkelogistics.com/openapi/customer";
const TOKEN_TTL_MS = 11 * 60 * 60 * 1000;

export type GkeLogisticsShipperInfo = {
  fullName?: string;
  phone?: string;
  country?: string;
  postcode?: string;
  province?: string;
  city?: string;
  address?: string;
  company?: string;
  email?: string;
};

export type GkeLogisticsServiceItem = {
  serviceCode: string;
  serviceName: string;
};

export type GkeLogisticsConfig = {
  username: string;
  password: string;
  baseUrl: string;
  serviceCode: string;
  shipperAddressNum?: string;
  shipperInfo?: GkeLogisticsShipperInfo;
  liveEnabled: boolean;
};

type AdapterOptions = {
  config?: GkeLogisticsConfig;
  fetchImpl?: typeof fetch;
};

type GkeEnvelope = {
  code?: number;
  success?: boolean;
  detail?: string;
  data?: unknown;
};

export function createGkeLogisticsAdapter(options: AdapterOptions = {}): CarrierAdapter {
  const tokenCache = new Map<string, { token: string; expiresAt: number }>();

  function getConfig(context: CarrierAdapterContext): GkeLogisticsConfig {
    const payload = context.credentials?.payload;
    const fallback = options.config;
    const config: GkeLogisticsConfig = {
      username: readString(payload?.username) ?? fallback?.username ?? "",
      password: readString(payload?.password) ?? fallback?.password ?? "",
      baseUrl: readString(payload?.baseUrl) ?? fallback?.baseUrl ?? DEFAULT_BASE_URL,
      serviceCode: readString(payload?.serviceCode) ?? fallback?.serviceCode ?? "",
      shipperAddressNum:
        readString(payload?.shipperAddressNum) ?? fallback?.shipperAddressNum,
      shipperInfo: readShipperInfo(payload?.shipperInfo) ?? fallback?.shipperInfo,
      liveEnabled:
        typeof payload?.liveEnabled === "boolean"
          ? payload.liveEnabled
          : fallback?.liveEnabled ?? false,
    };
    return config;
  }

  async function assertCanCreateShipment(input: CreateCarrierShipmentInput, context: CarrierAdapterContext) {
    const config = getConfig(context);
    if (!config.liveEnabled) {
      throw carrierError("NOT_SUPPORTED", "GKE Logistics shipment creation is disabled.", false, 501);
    }
    const missing = getMissingConfig(config);
    if (missing.length) {
      throw carrierError("AUTHENTICATION_FAILED", "GKE Logistics configuration is incomplete.", false, 503, { missing });
    }
    assertCreateInput(input, config);
  }

  return {
    carrierCode: CARRIER_CODE,
    assertCanCreateShipment,
    async createShipment(input, context) {
      await assertCanCreateShipment(input, context);
      const config = getConfig(context);
      const fetchImpl = options.fetchImpl ?? fetch;
      const token = await getToken(config, fetchImpl, tokenCache);
      const response = await post(config, "order/create/", token, mapCreateOrder(input, config), fetchImpl);
      const data = asRecord(response.data);
      const carrierShipmentId = readString(data?.order_num);
      if (!carrierShipmentId) {
        throw carrierError("REMOTE_REJECTED", "GKE Logistics returned no order number.", false, 502);
      }
      return {
        carrierCode: CARRIER_CODE,
        carrierShipmentId,
        trackingNumber: readString(data?.tracking_num) ?? null,
        metadata: {
          safe: {
            customerOrderNumber: readString(data?.customer_order_num) ?? input.externalOrderId,
            serviceCode: config.serviceCode,
            ...(readString(data?.create_time) ? { createdAt: readString(data?.create_time)! } : {}),
          },
        },
      };
    },
    async getLabel(input, context) {
      const config = getConfig(context);
      assertLive(config);
      const num = input.carrierShipmentId || input.trackingNumber;
      if (!num) throw carrierError("VALIDATION_FAILED", "GKE Logistics label lookup requires an order number.", false, 400);
      const fetchImpl = options.fetchImpl ?? fetch;
      const token = await getToken(config, fetchImpl, tokenCache);
      const envelope = await post(config, "label/print/", token, { num_type: 2, num }, fetchImpl);
      const data = asRecord(envelope.data);
      const labelData = readString(data?.label_base64);
      const labelUrl = safeGkeUrl(readString(data?.label_url));
      if (!labelData && !labelUrl) {
        throw carrierError("REMOTE_REJECTED", "GKE Logistics returned no label data.", true, 502);
      }
      return {
        carrierCode: CARRIER_CODE,
        carrierShipmentId: readString(data?.order_num) ?? num,
        labelData,
        labelUrl,
        mimeType: "application/pdf",
        metadata: { safe: { labelSource: labelData ? "base64" : "url" } },
      };
    },
    async getTracking(input, context) {
      const config = getConfig(context);
      assertLive(config);
      const num = input.carrierShipmentId || input.customerOrderNumber;
      if (!num) throw carrierError("VALIDATION_FAILED", "GKE Logistics tracking lookup requires an order number.", false, 400);
      const fetchImpl = options.fetchImpl ?? fetch;
      const token = await getToken(config, fetchImpl, tokenCache);
      const envelope = await post(config, "query/track/", token, { num_type: 2, num }, fetchImpl);
      const rawEvents = Array.isArray(envelope.data) ? envelope.data : [];
      const events = rawEvents
        .filter(isRecord)
        .map(mapTrackingEvent)
        .filter((event): event is CarrierTrackingEvent => event !== null)
        .sort((left, right) => right.eventTime.getTime() - left.eventTime.getTime());
      const latestEvent = events[0] ?? null;
      const status = normalizeTrackingStatus(latestEvent?.eventStatus ?? latestEvent?.message ?? "");
      const first = asRecord(rawEvents[0]);
      return {
        carrierCode: CARRIER_CODE,
        carrierShipmentId: readString(first?.order_num) ?? input.carrierShipmentId ?? null,
        trackingNumber: readString(first?.tracking_num) ?? input.trackingNumber ?? null,
        status,
        events,
        latestEvent,
        provider: readString(first?.delivery_carrier)
          ? { carrierCode: readString(first?.delivery_carrier), carrierName: readString(first?.delivery_carrier) }
          : null,
        metadata: { safe: { eventCount: events.length } },
      };
    },
    async cancelShipment() {
      throw notSupported("GKE Logistics shipment cancellation is not implemented.");
    },
    async updateWeight() {
      throw notSupported("GKE Logistics weight updates are not implemented.");
    },
    async estimateRate() {
      throw notSupported("GKE Logistics rate estimates are not implemented.");
    },
  };
}

export function getGkeLogisticsMissingFields(input: CreateCarrierShipmentInput, config: GkeLogisticsConfig) {
  const fields = [...getMissingConfig(config)];
  if (!input.externalOrderId.trim()) fields.push("externalOrderId");
  if (!input.recipient?.name?.trim()) fields.push("recipient.name");
  if (!input.recipient?.country?.trim()) fields.push("recipient.country");
  if (!input.recipient?.line1?.trim()) fields.push("recipient.line1");
  if (!input.items.length) fields.push("items");
  for (const dimension of ["length", "width", "height"] as const) {
    if (positiveNumber(input.metadata?.[dimension]) <= 0) fields.push(`package.${dimension}`);
  }
  if (positiveNumber(input.metadata?.packageCount) > 1) {
    fields.push("packageCount (GKE currently accepts one parcel per platform shipment)");
  }
  return [...new Set(fields)];
}

export async function fetchGkeLogisticsServices(
  config: Pick<GkeLogisticsConfig, "username" | "password" | "baseUrl">,
  fetchImpl: typeof fetch = fetch,
): Promise<GkeLogisticsServiceItem[]> {
  const missing = [
    ...(!config.username.trim() ? ["username"] : []),
    ...(!config.password.trim() ? ["password"] : []),
    ...(!validBaseUrl(config.baseUrl) ? ["baseUrl"] : []),
  ];
  if (missing.length) {
    throw carrierError("AUTHENTICATION_FAILED", "GKE Logistics configuration is incomplete.", false, 400, { missing });
  }
  const token = await getToken(
    { ...config, serviceCode: "", liveEnabled: true },
    fetchImpl,
    new Map(),
  );
  const envelope = await request(config, "get/services/", token, undefined, fetchImpl, "GET");
  const rows = Array.isArray(envelope.data) ? envelope.data : [];
  return rows
    .filter(isRecord)
    .map((row) => {
      const serviceCode = readString(row.service_code);
      if (!serviceCode) return null;
      return {
        serviceCode,
        serviceName: readString(row.service_name) ?? serviceCode,
      };
    })
    .filter((item): item is GkeLogisticsServiceItem => item !== null);
}

const REQUIRED_SHIPPER_INFO_FIELDS = [
  "fullName",
  "phone",
  "country",
  "postcode",
  "province",
  "city",
  "address",
] as const;

function hasAnyShipperInfo(shipperInfo?: GkeLogisticsShipperInfo) {
  if (!shipperInfo) return false;
  return Object.values(shipperInfo).some((value) => typeof value === "string" && value.trim().length > 0);
}

function getMissingConfig(config: GkeLogisticsConfig) {
  const missing = [
    ...(!config.username.trim() ? ["username"] : []),
    ...(!config.password.trim() ? ["password"] : []),
    ...(!config.serviceCode.trim() ? ["serviceCode"] : []),
    ...(!validBaseUrl(config.baseUrl) ? ["baseUrl"] : []),
  ];
  if (!config.shipperAddressNum?.trim()) {
    if (!hasAnyShipperInfo(config.shipperInfo)) {
      missing.push("shipperAddressNum or shipperInfo");
    } else {
      for (const field of REQUIRED_SHIPPER_INFO_FIELDS) {
        if (!config.shipperInfo?.[field]?.trim()) {
          missing.push(`shipperInfo.${field}`);
        }
      }
    }
  }
  return missing;
}

function assertCreateInput(input: CreateCarrierShipmentInput, config: GkeLogisticsConfig) {
  const missing = getGkeLogisticsMissingFields(input, config);
  if (missing.length) {
    throw carrierError("VALIDATION_FAILED", "GKE Logistics shipment data is incomplete.", false, 400, { missing });
  }
}

function assertLive(config: GkeLogisticsConfig) {
  if (!config.liveEnabled) throw carrierError("NOT_SUPPORTED", "GKE Logistics API calls are disabled.", false, 501);
  const missing = getMissingConfig(config);
  if (missing.length) throw carrierError("AUTHENTICATION_FAILED", "GKE Logistics configuration is incomplete.", false, 503, { missing });
}

function buildShipperInfo(config: GkeLogisticsConfig) {
  const addressNum = readString(config.shipperAddressNum);
  if (addressNum) return { address_num: addressNum };
  if (!hasAnyShipperInfo(config.shipperInfo)) return undefined;
  const info = config.shipperInfo!;
  return {
    full_name: info.fullName ?? "",
    phone: info.phone ?? "",
    mobile: info.phone ?? "",
    country: (info.country ?? "").toUpperCase(),
    postcode: info.postcode ?? "",
    province: info.province ?? "",
    city: info.city ?? "",
    address: info.address ?? "",
    ...(info.company ? { company: info.company } : {}),
    ...(info.email ? { email: info.email } : {}),
  };
}

function mapCreateOrder(input: CreateCarrierShipmentInput, config: GkeLogisticsConfig) {
  const recipient = input.recipient ?? {};
  const packageWeight = getGkePackageWeight(input);
  const hsCode = readString(input.metadata?.hsCode);
  const shipperInfo = buildShipperInfo(config);
  return {
    customer_order_num: input.externalOrderId,
    service_code: config.serviceCode,
    ...(shipperInfo ? { shipper_info: shipperInfo } : {}),
    consignee_info: {
      full_name: recipient.name,
      phone: recipient.phone ?? "",
      mobile: recipient.phone ?? "",
      email: recipient.email ?? "",
      country: (recipient.country ?? input.destinationCountry ?? "").toUpperCase(),
      postcode: recipient.postalCode ?? "",
      province: recipient.state ?? "",
      city: recipient.city ?? "",
      region: "",
      house_no: "",
      street: recipient.line2 ?? "",
      address: recipient.line1 ?? "",
    },
    parcel_list: [{
      parcel_num: `${input.externalOrderId}-1`,
      weight: packageWeight,
      length: positiveNumber(input.metadata?.length),
      width: positiveNumber(input.metadata?.width),
      height: positiveNumber(input.metadata?.height),
      item_list: input.items.map((item) => ({
        export_declared: item.cName ?? item.name ?? item.sku ?? "",
        ...(hsCode ? { export_hscode: hsCode, import_hscode: hsCode } : {}),
        export_price: item.declaredValue ?? 0,
        export_price_currency: item.currencyCode ?? "USD",
        import_declared: item.eName ?? item.name ?? item.sku ?? "",
        import_price: item.declaredValue ?? 0,
        import_price_currency: item.currencyCode ?? "USD",
        sku: item.sku ?? item.externalItemId ?? item.orderItemId,
        sale_price: item.declaredValue ?? 0,
        sale_currency: item.currencyCode ?? "USD",
        qty: item.quantity,
        ...(positiveNumber(item.weight) > 0 ? { weight: positiveNumber(item.weight) } : {}),
        remark: item.remark ?? "",
        name: item.name ?? item.eName ?? item.cName ?? item.sku ?? item.orderItemId,
        desc: item.cName ?? item.name ?? item.sku ?? "",
        desc_en: item.eName ?? item.name ?? item.sku ?? "",
        ...(item.invoiceUsage ? { uses: item.invoiceUsage } : {}),
      })),
    }],
  };
}

export function getGkePackageWeight(input: CreateCarrierShipmentInput) {
  return positiveNumber(input.metadata?.weight) ||
    input.items.reduce((sum, item) => sum + positiveNumber(item.weight) * item.quantity, 0) ||
    GKE_DEFAULT_PACKAGE_WEIGHT_KG;
}

async function getToken(config: GkeLogisticsConfig, fetchImpl: typeof fetch, cache: Map<string, { token: string; expiresAt: number }>) {
  const cacheKey = createHash("sha256").update(`${config.baseUrl}\n${config.username}\n${config.password}`).digest("hex");
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  const response = await request(config, "auth/login/", undefined, {
    username: config.username,
    password: config.password,
  }, fetchImpl);
  const data = asRecord(response.data);
  const token = readString(data?.token);
  if (!token) throw carrierError("AUTHENTICATION_FAILED", "GKE Logistics did not return an access token.", false, 502);
  cache.set(cacheKey, { token, expiresAt: Date.now() + TOKEN_TTL_MS });
  return token;
}

async function post(config: GkeLogisticsConfig, path: string, token: string, body: unknown, fetchImpl: typeof fetch) {
  return request(config, path, token, body, fetchImpl);
}

async function request(
  config: Pick<GkeLogisticsConfig, "baseUrl">,
  path: string,
  token: string | undefined,
  body: unknown,
  fetchImpl: typeof fetch,
  method: "POST" | "GET" = "POST",
): Promise<GkeEnvelope> {
  const url = `${config.baseUrl.replace(/\/+$/, "")}/${path}`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: {
        accept: "application/json",
        ...(method === "POST" ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw carrierError("REMOTE_TIMEOUT", "GKE Logistics request failed before a response was received.", true, 504);
  }
  let envelope: GkeEnvelope;
  try {
    envelope = await response.json() as GkeEnvelope;
  } catch {
    throw carrierError("REMOTE_REJECTED", "GKE Logistics returned an invalid response.", false, 502);
  }
  if (!response.ok || envelope.success === false || (typeof envelope.code === "number" && envelope.code !== 200)) {
    const unauthorized = response.status === 401 || response.status === 403;
    const rawDetail =
      readString(envelope.detail) ??
      readString((envelope as Record<string, unknown>).msg) ??
      readString((envelope as Record<string, unknown>).message);
    const retryable = response.status >= 500 || response.status === 429;
    if (path === "auth/login/") {
      // Upstream login failures must not expire the user's Fulfillment session.
      throw carrierError("AUTHENTICATION_FAILED", getGkeLoginIssue(rawDetail), retryable, 502);
    }
    const safeDetail = rawDetail ? rawDetail.slice(0, 300) : undefined;
    throw carrierError(
      unauthorized ? "AUTHENTICATION_FAILED" : "REMOTE_REJECTED",
      safeDetail ? `GKE Logistics rejected the request: ${safeDetail}` : "GKE Logistics rejected the request.",
      retryable,
      response.status || 502,
      safeDetail ? { detail: [safeDetail] } : undefined,
    );
  }
  return envelope;
}

function mapTrackingEvent(item: Record<string, unknown>): CarrierTrackingEvent | null {
  const rawTime = readString(item.actual_time);
  const eventTime = rawTime
    ? parseGkeEventTime(rawTime, readString(item.timezone))
    : null;
  if (!eventTime || Number.isNaN(eventTime.getTime())) return null;
  const message = readString(item.track_name_en) ?? readString(item.track_name) ?? readString(item.node_event);
  return {
    eventCode: readString(item.track_code) ?? readString(item.order_node),
    eventStatus: message ?? "UNKNOWN",
    eventTime,
    timezone: readString(item.timezone),
    statusDescription: readString(item.track_name_en) ?? null,
    message: readString(item.node_event) ?? message ?? null,
    location: readString(item.location),
    country: readString(item.receive_country),
    description: readString(item.lm_track_description) ?? readString(item.node_event) ?? null,
  };
}

function parseGkeEventTime(rawTime: string, timezone?: string) {
  const local = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(rawTime);
  if (!local) return new Date(rawTime);

  const offset = /^UTC\s*([+-])(\d{2}):?(\d{2})$/i.exec(timezone ?? "");
  const sign = offset?.[1] === "-" ? -1 : 1;
  const offsetMinutes = offset
    ? sign * (Number(offset[2]) * 60 + Number(offset[3]))
    : 0;
  const milliseconds = Number((local[7] ?? "").padEnd(3, "0"));
  return new Date(
    Date.UTC(
      Number(local[1]),
      Number(local[2]) - 1,
      Number(local[3]),
      Number(local[4]),
      Number(local[5]),
      Number(local[6]),
      milliseconds,
    ) - offsetMinutes * 60_000,
  );
}

function normalizeTrackingStatus(value: string): "TRACKING_PENDING" | "IN_TRANSIT" | "DELIVERED" | "EXCEPTION" | "CANCELLED" | "RETURNED" | "UNKNOWN" {
  const status = value.toLowerCase();
  if (/deliver|签收|배송완료|배달완료/.test(status)) return "DELIVERED";
  if (/return|returned|退回/.test(status)) return "RETURNED";
  if (/cancel|取消/.test(status)) return "CANCELLED";
  if (/exception|failed|problem|异常|失败/.test(status)) return "EXCEPTION";
  if (/transit|depart|arriv|pickup|picked|shipment|运输|揽收|到达|发出/.test(status)) return "IN_TRANSIT";
  return status ? "TRACKING_PENDING" : "UNKNOWN";
}

function validBaseUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "gkelogistics.com" || url.hostname.endsWith(".gkelogistics.com"));
  } catch {
    return false;
  }
}

function safeGkeUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "gkelogistics.com" || url.hostname.endsWith(".gkelogistics.com")) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function positiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readShipperInfo(value: unknown): GkeLogisticsShipperInfo | undefined {
  let parsed = value;
  if (typeof parsed === "string" && parsed.trim()) {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return undefined;
    }
  }
  if (!isRecord(parsed)) return undefined;
  const info: GkeLogisticsShipperInfo = {
    ...(readString(parsed.fullName) ? { fullName: readString(parsed.fullName) } : {}),
    ...(readString(parsed.phone) ? { phone: readString(parsed.phone) } : {}),
    ...(readString(parsed.country) ? { country: readString(parsed.country) } : {}),
    ...(readString(parsed.postcode) ? { postcode: readString(parsed.postcode) } : {}),
    ...(readString(parsed.province) ? { province: readString(parsed.province) } : {}),
    ...(readString(parsed.city) ? { city: readString(parsed.city) } : {}),
    ...(readString(parsed.address) ? { address: readString(parsed.address) } : {}),
    ...(readString(parsed.company) ? { company: readString(parsed.company) } : {}),
    ...(readString(parsed.email) ? { email: readString(parsed.email) } : {}),
  };
  return Object.keys(info).length ? info : undefined;
}

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function carrierError(reason: Parameters<typeof createCarrierError>[0]["reason"], message: string, retryable: boolean, statusCode: number, safeMetadata?: Record<string, string[]>) {
  return new CarrierIntegrationError(createCarrierError({ carrierCode: CARRIER_CODE, reason, message, retryable, statusCode, safeMetadata }));
}

function notSupported(message: string) {
  return carrierError("NOT_SUPPORTED", message, false, 501);
}
