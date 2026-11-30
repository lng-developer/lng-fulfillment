import { isVpMerchandiseCode, normalizeVpMerchandiseCode } from "@/shared/vp-declarations";
import { verifyViettelPostCreation } from "./create-verification";
import { stripPhoneExtension } from "@/shared/recipient-phone";
import {
  createCarrierError,
  CarrierIntegrationError,
} from "@/modules/carrier/errors";
import { normalizeViettelPostTrackingNumber } from "./tracking";
export { normalizeViettelPostTrackingNumber } from "./tracking";
import type {
  CarrierAdapter,
  CarrierAdapterContext,
  CreateCarrierShipmentInput,
  CreateCarrierShipmentResult,
} from "@/modules/carrier/types";

type AdapterOptions = { fetchImpl?: typeof fetch };

type ViettelPostConfig = {
  clientId: string;
  clientSecret: string;
  authUrl: string;
  orderUrl: string;
  lineShipId: string;
  shipFromFirstName: string;
  shipFromLastName: string;
  shipFromCompanyName?: string;
  shipFromEmail?: string;
  shipFromPhoneNumber: string;
  shipFromAddress1: string;
  shipFromCountry: string;
  shipFromState: string;
  shipFromDistrict?: string;
  shipFromWard?: string;
  shipFromCity: string;
  shipFromZipCode: string;
  liveEnabled: boolean;
};

export function createViettelPostAdapter(
  options: AdapterOptions = {},
): CarrierAdapter {
  const tokenCache = new Map<string, { token: string; expiresAt: number }>();
  async function assertCanCreateShipment(
    input: CreateCarrierShipmentInput,
    context: CarrierAdapterContext,
  ) {
    const config = getConfig(context);
    if (!config.liveEnabled) {
      throw carrierError("NOT_SUPPORTED", "Viettel Post shipment creation is disabled.", false, 501);
    }

    assertShipmentInput(input);
    assertViettelPostDestination(input.recipient?.country);
  }

  return {
    carrierCode: "VIETTEL_POST",
    assertCanCreateShipment,
    async createShipment(input, context) {
      await assertCanCreateShipment(input, context);
      const config = getConfig(context);
      const transport = options.fetchImpl ?? fetch;
      const deadline = AbortSignal.timeout(120_000);
      const fetchImpl: typeof fetch = (url, init) => transport(url, { ...init, signal: init?.signal ? AbortSignal.any([deadline, init.signal]) : deadline });
      const token = await requestAccessToken(config, fetchImpl, tokenCache);
      if (stringValue(input.metadata?.vpOrderReference)) {
        const existing = await reconcileVpSubmission(input, context, config, token, fetchImpl);
        if (existing) return existing;
      }
      const merchandise = await resolveViettelPostMerchandise(input, config, token, fetchImpl);
      const url = resolveViettelPostOrderUrl(config.orderUrl, "/api/partner/order/shipment");
      const shipmentPayload = mapShipment(input, config, merchandise);
      console.log("[ViettelPost] Sending shipment shipFrom:", JSON.stringify(shipmentPayload.shipFrom));
      const response = await fetchImpl(url, {
        method: "POST",
        headers: new Headers({
          authorization: `Bearer ${token}`,
          accept: "application/json",
          "content-type": "application/json",
        }),
        body: JSON.stringify(shipmentPayload),
        signal: AbortSignal.timeout(30_000),
      });

      if (!response.ok) {
        let remoteMessage = "Viettel Post rejected shipment creation.";
        try {
          const errorBody = await readJson(response);
          console.error("[ViettelPost] Error response:", response.status, JSON.stringify(errorBody));
          if (isRecord(errorBody)) {
            const msg =
              stringValue(errorBody.message) ??
              stringValue(errorBody.error_description) ??
              stringValue(errorBody.error);
            const detailMsg =
              stringValue(errorBody.details) ??
              stringValue(errorBody.detail) ??
              (Array.isArray(errorBody.validationErrors)
                ? errorBody.validationErrors
                    .map((v: unknown) => (isRecord(v) && stringValue(v.message)) || JSON.stringify(v))
                    .join("; ")
                : undefined);
            if (msg) remoteMessage = `Viettel Post: ${msg}${detailMsg ? ` (${detailMsg})` : ""}`;
            if (response.status === 410 || msg?.toLowerCase().includes("not enough balance")) {
              remoteMessage =
                "Viettel Post: Tài khoản chưa đủ số dư tiền cước (Not enough balance). Vui lòng nạp tiền vào tài khoản Viettel Post để tiếp tục tạo vận đơn.";
            }
          }
        } catch {
          // ignore parsing error
        }
        throw carrierError("REMOTE_REJECTED", remoteMessage, false, response.status);
      }

      const body = await readJson(response);
      const result = normalizeCreateResponse(body);
      return verifyViettelPostCreation(result, body, () => fetchImpl(
        resolveViettelPostOrderUrl(config.orderUrl, `/api/partner/order/shipment/${encodeURIComponent(result.carrierShipmentId)}`),
        { headers: new Headers({ authorization: `Bearer ${token}`, accept: "application/json" }), signal: AbortSignal.timeout(15_000) },
      ));
    },
    async getLabel(input, context) {
      const tracking = await this.getTracking({ ...input, requireExactShipment: true }, context);
      const config = getConfig(context);
      const fetchImpl = options.fetchImpl ?? fetch;
      const token = await requestAccessToken(config, fetchImpl, tokenCache);
      const response = await fetchImpl(resolveViettelPostOrderUrl(config.orderUrl,
        `/api/partner/order/shipment/${encodeURIComponent(tracking.carrierShipmentId!)}`), {
        headers: new Headers({ authorization: `Bearer ${token}`, accept: "application/json" }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw carrierError("REMOTE_REJECTED", "Viettel Post không trả được file nhãn của vận đơn này.", false, response.status);
      const body = await readJson(response);
      const data = isRecord(body) && isRecord(body.data) ? body.data : body;
      if (!isRecord(data) || ![data.id, data.shipmentCode, data.vtpOrderNumber].includes(input.carrierShipmentId)) {
        throw carrierError("VALIDATION_FAILED", "Label response does not match the requested shipment.", false, 409);
      }
      const mergeLabelUrl = stringValue(data.mergeLabelUrl);
      return { carrierCode: "VIETTEL_POST", carrierShipmentId: tracking.carrierShipmentId!,
        labelUrl: stringValue(data.labelUrl) ?? stringValue(data.labelUrlVTP), mimeType: "application/pdf",
        metadata: { safe: { ...(mergeLabelUrl ? { mergeLabelUrl } : {}) } },
      };
    },
    async getTracking(input, context) {
      const shipmentIdentifier = input.carrierShipmentId || input.customerOrderNumber;
      if (!shipmentIdentifier) {
        throw carrierError("VALIDATION_FAILED", "Viettel Post tracking requires a shipment identifier.", false, 400);
      }
      const config = getConfig(context);
      const fetchImpl = options.fetchImpl ?? fetch;
      const token = (!input.requireExactShipment && process.env.VIETTEL_POST_BEARER_TOKEN) || await requestAccessToken(config, fetchImpl, tokenCache);

      // Try partner shipment search first
      try {
        const searchUrl = resolveViettelPostOrderUrl(
          config.orderUrl,
          `/api/partner/order/shipment?filter=${encodeURIComponent(shipmentIdentifier)}&skipCount=0&maxResultCount=5`,
        );
        const searchRes = await fetchImpl(searchUrl, {
          headers: new Headers({
            authorization: `Bearer ${token}`,
            accept: "application/json",
          }),
        });
        if (searchRes.ok) {
          const json = await readJson(searchRes);
          const data = isRecord(json) && isRecord(json.data) ? json.data : json;
          const items = isRecord(data) && Array.isArray(data.items) ? data.items : [];
          const item = input.requireExactShipment
            ? items.find((item) => isRecord(item) && [item.id, item.shipmentCode, item.vtpOrderNumber].includes(shipmentIdentifier))
            : items[0];
          if (isRecord(item)) {
            return normalizeSubAgencyTrackingItem(item, shipmentIdentifier);
          }
        }
      } catch {
        // Fall back to partner endpoint
      }

      const detailUrl = resolveViettelPostOrderUrl(
        config.orderUrl,
        `/api/partner/order/shipment/${encodeURIComponent(shipmentIdentifier)}`,
      );
      const response = await fetchImpl(detailUrl, {
        headers: new Headers({ authorization: `Bearer ${token}`, accept: "application/json" }),
      });
      if (!response.ok) {
        let remoteMessage = "Viettel Post rejected shipment detail lookup.";
        try {
          const errorBody = await readJson(response);
          if (isRecord(errorBody)) {
            const msg =
              stringValue(errorBody.message) ??
              stringValue(errorBody.error_description) ??
              stringValue(errorBody.error);
            if (msg) remoteMessage = `Viettel Post: ${msg}`;
          }
        } catch {
          // ignore parsing error
        }
        throw carrierError("REMOTE_REJECTED", remoteMessage, false, response.status);
      }
      const body = await readJson(response);
      if (input.requireExactShipment) {
        const data = isRecord(body) && isRecord(body.data) ? body.data : body;
        if (!isRecord(data) || ![data.id, data.shipmentCode, data.vtpOrderNumber].includes(shipmentIdentifier)) {
          throw carrierError("VALIDATION_FAILED", "Carrier response does not match the requested shipment.", false, 409);
        }
      }
      return normalizeTrackingResponse(body, shipmentIdentifier);
    },
    async cancelShipment() {
      throw notSupported("Viettel Post shipment cancellation is not implemented.");
    },
    async updateWeight() {
      throw notSupported("Viettel Post shipment weight update is not implemented.");
    },
    async estimateRate() {
      throw notSupported("Viettel Post rate estimation is not implemented.");
    },
  };
}

function getConfig(context: CarrierAdapterContext): ViettelPostConfig {
  const payload = context.credentials?.payload;
  if (!payload) {
    throw carrierError("AUTHENTICATION_FAILED", "Viettel Post credential is not configured.", false, 503);
  }

  const fields = [
    "clientId", "clientSecret", "authUrl", "orderUrl", "lineShipId",
    "shipFromFirstName", "shipFromLastName", "shipFromPhoneNumber", "shipFromAddress1",
    "shipFromCountry", "shipFromState", "shipFromCity", "shipFromZipCode",
  ] as const;
  const missing = fields.filter((field) => !stringValue(payload[field]));
  if (missing.length > 0) {
    throw carrierError("AUTHENTICATION_FAILED", "Viettel Post credential is incomplete.", false, 503, { missing });
  }

  return {
    clientId: stringValue(payload.clientId)!,
    clientSecret: stringValue(payload.clientSecret)!,
    authUrl: stringValue(payload.authUrl)!,
    orderUrl: stringValue(payload.orderUrl)!,
    lineShipId: stringValue(payload.lineShipId)!,
    shipFromFirstName: stringValue(payload.shipFromFirstName)!,
    shipFromLastName: stringValue(payload.shipFromLastName)!,
    shipFromCompanyName: stringValue(payload.shipFromCompanyName),
    shipFromEmail: stringValue(payload.shipFromEmail),
    shipFromPhoneNumber: stringValue(payload.shipFromPhoneNumber)!,
    shipFromAddress1: stringValue(payload.shipFromAddress1)!,
    shipFromCountry: stringValue(payload.shipFromCountry)!,
    shipFromState: stringValue(payload.shipFromState)!,
    shipFromDistrict: stringValue(payload.shipFromDistrict),
    shipFromWard: stringValue(payload.shipFromWard),
    shipFromCity: stringValue(payload.shipFromCity)!,
    shipFromZipCode: stringValue(payload.shipFromZipCode)!,
    liveEnabled: payload.liveEnabled === true,
  };
}

export function getViettelPostShipmentMissingFields(input: CreateCarrierShipmentInput): string[] {
  const dimensions = ["weight", "length", "width", "height"] as const;
  const missing: string[] = dimensions.filter((field) => !positiveNumber(input.metadata?.[field]));
  if (!input.recipient?.name || !input.recipient.phone || !input.recipient.line1 || !input.recipient.country) {
    missing.push("recipient");
  }
  return missing;
}

function assertShipmentInput(input: CreateCarrierShipmentInput) {
  if (!isVpMerchandiseCode(String(input.metadata?.hsCode ?? "")) || input.items.some(i=>!i.name?.trim())) {
    throw carrierError("VALIDATION_FAILED", "Thiếu tên khai báo hoặc mã merchandise VP. Không tự phân loại thành T-shirt.", false, 400);
  }
  const missing = getViettelPostShipmentMissingFields(input);
  if (missing.length > 0) {
    throw carrierError("VALIDATION_FAILED", "Viettel Post shipment data is incomplete.", false, 400, { missing });
  }
}

export const US_STATE_CODE_MAP: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
  "district of columbia": "DC",
  "puerto rico": "PR",
  guam: "GU",
  "virgin islands": "VI",
  "american samoa": "AS",
  "northern mariana islands": "MP",
  "armed forces americas": "AA",
  "armed forces europe": "AE",
  "armed forces pacific": "AP",
};

export function normalizeStateCode(
  state: string | null | undefined,
  countryCode?: string,
): string | undefined {
  if (!state) return undefined;
  const trimmed = state.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length === 2) return trimmed.toUpperCase();

  const normalizedCountry = countryCode?.trim().toUpperCase();
  if (
    !normalizedCountry ||
    normalizedCountry === "US" ||
    normalizedCountry === "USA" ||
    normalizedCountry === "UNITED STATES"
  ) {
    const matched = US_STATE_CODE_MAP[trimmed.toLowerCase()];
    if (matched) return matched;
  }

  return trimmed.slice(0, 2).toUpperCase();
}

export function normalizeCountryCode(country: string | null | undefined): string {
  if (!country) return "US";
  const trimmed = country.trim().toUpperCase();
  if (trimmed === "UNITED STATES" || trimmed === "USA") return "US";
  if (trimmed === "VIETNAM" || trimmed === "VIET NAM") return "VN";
  return trimmed.slice(0, 2);
}

export function normalizeZipCode(zip: string | null | undefined): string {
  if (!zip) return "00000";
  const trimmed = zip.trim();
  // Viettel Post requires a 5-digit US zipcode (e.g. 97478-6902 -> 97478)
  const match = trimmed.match(/^(\d{5})/);
  if (match) return match[1];
  return trimmed.slice(0, 5);
}

export function normalizeViettelPostPhone(phone: string | null | undefined, country = "US"): string {
  if (!phone) {
    return country === "US" ? "2025550100" : "0988888888";
  }
  // Strip extensions like "ext. 29157" or "x123"
  const stripped = stripPhoneExtension(phone);
  const rawDigits = stripped.replace(/\D/g, "");
  if (!rawDigits || rawDigits.length < 7) {
    return country === "US" ? "2025550100" : "0988888888";
  }

  if (country === "US") {
    if (rawDigits.length === 11 && rawDigits.startsWith("1")) {
      return rawDigits.slice(1);
    }
    if (rawDigits.length === 10) {
      return rawDigits;
    }
    if (rawDigits.length > 10) {
      return rawDigits.slice(-10);
    }
    return rawDigits.padStart(10, "0");
  }

  return rawDigits;
}

export function resolveViettelPostAuthUrl(authUrl: string): string {
  const stripped = stripTrailingSlash(authUrl);
  if (stripped.endsWith("/connect/token")) {
    return stripped;
  }
  return `${stripped}/connect/token`;
}

export function resolveViettelPostOrderUrl(orderUrl: string, endpoint: string): string {
  const stripped = stripTrailingSlash(orderUrl);
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  if (stripped.endsWith("/gateway")) {
    return `${stripped}${cleanEndpoint}`;
  }
  if (stripped.includes("api-global.viettelpost.vn")) {
    return `${stripped}/gateway${cleanEndpoint}`;
  }
  return `${stripped}${cleanEndpoint}`;
}

export function resolveViettelPostManagementUrl(orderUrl: string, endpoint: string): string {
  const stripped = stripTrailingSlash(orderUrl);
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  if (stripped.includes("logistek.com.vn")) {
    return `https://management-staging.logistek.com.vn${cleanEndpoint}`;
  }
  if (stripped.endsWith("/gateway")) {
    return `${stripped}${cleanEndpoint}`;
  }
  if (stripped.includes("api-global.viettelpost.vn")) {
    return `${stripped}/gateway${cleanEndpoint}`;
  }
  return `${stripped}${cleanEndpoint}`;
}

export type ViettelPostMerchandise = {
  id: string;
  code: string;
  names: Array<{ name: string; languageCode: string }>;
  merchandiseType: string;
};

export async function resolveViettelPostMerchandise(
  input: CreateCarrierShipmentInput,
  config: ViettelPostConfig,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ViettelPostMerchandise> {
  const hsCode = stringValue(input.metadata?.hsCode);
  if (!hsCode || !isVpMerchandiseCode(hsCode)) throw carrierError("VALIDATION_FAILED", "Chưa khai báo mã merchandise VP cho hàng hóa.", false, 400);
  // The supplied VP document spells Fillter; retain Filter for existing gateway compatibility.
  const url = resolveViettelPostManagementUrl(config.orderUrl, `/api/partner/management/get-merchandise?Fillter=${encodeURIComponent(normalizeVpMerchandiseCode(hsCode)!)}&Filter=${encodeURIComponent(normalizeVpMerchandiseCode(hsCode)!)}&Take=100&Skip=0`);
  let response: Response;
  try {
    response = await fetchImpl(url,{headers:new Headers({authorization:`Bearer ${token}`,accept:"application/json"}),signal:AbortSignal.timeout(10000)});
  } catch {
    throw carrierError("TEMPORARY_UNAVAILABLE", "Không tra được merchandise VP. Chưa gửi vận đơn; thử lại sau.", true, 502);
  }
  if (!response.ok) throw carrierError("REMOTE_REJECTED", "VP từ chối tra merchandise. Chưa gửi vận đơn.", false, 502);
  const json = await readJson(response);
  const data = isRecord(json) && isRecord(json.data) ? json.data : json;
  const items = isRecord(data) && Array.isArray(data.items) ? data.items : [];
  const matches = items.filter(isRecord).filter(item => normalizeVpMerchandiseCode(stringValue(item.code) ?? "") === normalizeVpMerchandiseCode(hsCode));
  if (matches.length !== 1) throw carrierError("VALIDATION_FAILED", "Không tìm thấy duy nhất mã merchandise đã khai báo trong danh mục VP. Kiểm tra mapping SKU.", false, 400);
  const item = matches[0];
  if (item.isActive === false) throw carrierError("VALIDATION_FAILED", "Merchandise này đã bị VP ngừng sử dụng. Chọn lại danh mục trước khi gửi.", false, 400);
  const id = stringValue(item.id), parentCode = stringValue(item.parentCode), name = stringValue(item.name);
  const names = (Array.isArray(item.names) ? item.names : []).filter(isRecord).flatMap(n => {
    const value = stringValue(n.name), languageCode = stringValue(n.languageCode);
    return value && languageCode ? [{name:value,languageCode}] : [];
  });
  if (!id || !parentCode || (!name && !names.length)) throw carrierError("VALIDATION_FAILED", "Danh mục merchandise VP thiếu thông tin. Chưa gửi vận đơn.", false, 400);
  return {id,code:stringValue(item.code)!,merchandiseType:parentCode,names:names.length ? names : [{name:name!,languageCode:"en"}]};
}

async function requestAccessToken(
  config: ViettelPostConfig,
  fetchImpl: typeof fetch,
  tokenCache: Map<string, { token: string; expiresAt: number }>,
) {
  const tokenUrl = resolveViettelPostAuthUrl(config.authUrl);
  const cacheKey = `${tokenUrl}\u0000${config.clientId}\u0000${config.clientSecret}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  const response = await fetchImpl(tokenUrl, {
    method: "POST",
    headers: new Headers({ accept: "application/json", "content-type": "application/x-www-form-urlencoded" }),
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  });
  const body = await readJson(response);
  const token = isRecord(body) ? stringValue(body.access_token) : undefined;
  if (!response.ok || !token) {
    let errorDetail = "Viettel Post authentication failed.";
    if (isRecord(body)) {
      const desc = stringValue(body.error_description) ?? stringValue(body.message) ?? stringValue(body.error);
      if (desc) errorDetail = `Viettel Post auth failed: ${desc}`;
    }
    throw carrierError("AUTHENTICATION_FAILED", errorDetail, false, response.status || 502);
  }
  const expiresIn = isRecord(body) && typeof body.expires_in === "number" ? body.expires_in : 300;
  tokenCache.set(cacheKey, {
    token,
    expiresAt: Date.now() + Math.max(1, expiresIn - 30) * 1000,
  });
  return token;
}

export const KNOWN_VIETTEL_POST_LINES: Record<string, { lineCode: string; lineShipId: string }> = {
  // Staging lines
  LS494228: {
    lineCode: "LS494228",
    lineShipId: "437f7a8d-6995-4781-9333-ba297d14c573",
  },
  LS946787: {
    lineCode: "LS946787",
    lineShipId: "72bc0f88-cb1a-4e52-9bd9-4592aaac12eb",
  },
  // Production lines
  LS485343: {
    lineCode: "LS485343",
    lineShipId: "3a18a0cc-bb94-4181-7219-0eefe788762b",
  },
  LS220769: {
    lineCode: "LS220769",
    lineShipId: "fdcf8264-11fc-438d-ba80-241bd1f383e8",
  },
};

export const VIETTEL_POST_LINES_BY_ENV: Record<
  "staging" | "production",
  Record<string, { lineCode: string; lineShipId: string }>
> = {
  staging: {
    LS494228: {
      lineCode: "LS494228",
      lineShipId: "437f7a8d-6995-4781-9333-ba297d14c573",
    },
    LS946787: {
      lineCode: "LS946787",
      lineShipId: "72bc0f88-cb1a-4e52-9bd9-4592aaac12eb",
    },
  },
  production: {
    LS485343: {
      lineCode: "LS485343",
      lineShipId: "3a18a0cc-bb94-4181-7219-0eefe788762b",
    },
    LS220769: {
      lineCode: "LS220769",
      lineShipId: "fdcf8264-11fc-438d-ba80-241bd1f383e8",
    },
    LS494228: {
      lineCode: "LS485343",
      lineShipId: "3a18a0cc-bb94-4181-7219-0eefe788762b",
    },
    LS946787: {
      lineCode: "LS220769",
      lineShipId: "fdcf8264-11fc-438d-ba80-241bd1f383e8",
    },
  },
};

export function assertViettelPostDestination(country: string | undefined) {
  // Only the current VN-US route is verified; add destination routing once VP supplies supported lines.
  if (!country?.trim() || normalizeCountryCode(country) !== "US") {
    throw carrierError("VALIDATION_FAILED", "Viettel Post: Chưa cấu hình tuyến phù hợp cho nước nhận. Không thể gửi qua tuyến VN-US.", false, 400);
  }
}

export function mapShipment(
  input: CreateCarrierShipmentInput,
  config: ViettelPostConfig,
  merchandise?: ViettelPostMerchandise,
) {
  assertViettelPostDestination(input.recipient?.country);
  const recipient = input.recipient!;
  const rawRecipientName = (recipient.name ?? "Customer").trim();
  const nameParts = rawRecipientName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || "Customer";
  // Viettel Post requires non-empty ShipTo.LastName. If customer has a single name (e.g. "ruby"), duplicate firstName as lastName.
  const lastName = nameParts.slice(1).join(" ").trim() || firstName;
  const recipientCountry = normalizeCountryCode(recipient.country);
  const recipientState = normalizeStateCode(recipient.state, recipientCountry);
  const orderRef = stringValue(input.externalOrderId) ?? stringValue(input.orderId);
  const hsCode = stringValue(input.metadata?.hsCode);

  const isProd =
    !config.orderUrl.includes("logistek.com.vn") &&
    !config.authUrl.includes("logistek.com.vn");
  const envKey = isProd ? "production" : "staging";

  const configuredLine = (config.lineShipId || "").trim();
  const envLines = VIETTEL_POST_LINES_BY_ENV[envKey] || VIETTEL_POST_LINES_BY_ENV.production;
  const mapped =
    envLines[configuredLine] ||
    envLines[configuredLine.toUpperCase()] ||
    KNOWN_VIETTEL_POST_LINES[configuredLine];
  const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(configuredLine);
  const defaultLineCode = isProd ? "LS485343" : "LS494228";
  const defaultLineShipId = isProd
    ? "3a18a0cc-bb94-4181-7219-0eefe788762b"
    : "437f7a8d-6995-4781-9333-ba297d14c573";

  const lineCode = mapped?.lineCode || (isUUID ? defaultLineCode : configuredLine) || defaultLineCode;
  const lineShipId = mapped?.lineShipId || (isUUID ? configuredLine : defaultLineShipId) || defaultLineShipId;

  if (!hsCode || !isVpMerchandiseCode(hsCode) || !merchandise || normalizeVpMerchandiseCode(merchandise.code) !== normalizeVpMerchandiseCode(hsCode)) throw carrierError("VALIDATION_FAILED", "Merchandise chưa được xác minh đúng mã khai báo.", false, 400);

  return {
    lineCode,
    lineShipId,
    orderId: orderRef,
    orderReferenceId: stringValue(input.metadata?.vpOrderReference) ?? orderRef,
    hsCode,
    merchandise,
    parcel: {
      weight: Math.round(Number(input.metadata!.weight) * 1000),
      length: Number(input.metadata?.length) || 5,
      width: Number(input.metadata?.width) || 5,
      height: Number(input.metadata?.height) || 2,
      weightUnit: 2,
      lengthUnit: 1,
      labelDate: new Date().toISOString(),
      labelFormat: 0,
    },
    lineItems: input.items.map((item) => {
      let price = item.declaredValue && item.declaredValue > 0 ? item.declaredValue : 1.0;
      // Safeguard: if price is in cents (e.g. 2785 cents = $27.85), convert to dollars
      if (price > 100) {
        price = Math.round((price / 100) * 100) / 100;
      }
      return {
        name: item.name!,
        sku: item.sku ?? item.externalItemId ?? item.orderItemId,
        quantity: item.quantity,
        price,
        currency: "USD",
        countryOfOrigin: "VN",
      };
    }),
    shipFrom: {
      firstName: config.shipFromFirstName || "Mai",
      lastName: config.shipFromLastName || "Hung",
      company: config.shipFromCompanyName || "ECOMATRIX",
      phoneNumber: config.shipFromPhoneNumber || "0389029339",
      email: config.shipFromEmail || "Ecomatrixgroup@gmail.com",
      address1: config.shipFromAddress1 || "66 Hoa Lâm",
      country: normalizeCountryCode(config.shipFromCountry) || "VN",
      ward: config.shipFromWard || "Việt Hưng",
      district: config.shipFromDistrict || "Long Biên",
      state: config.shipFromDistrict || config.shipFromState || "Long Biên",
      city: config.shipFromCity || "Hà Nội",
      zipCode: config.shipFromZipCode || "100000",
      isBusinessAddress: true,
    },
    shipTo: {
      firstName,
      lastName,
      company: (recipient as { company?: string }).company || rawRecipientName || "Customer",
      phoneNumber: normalizeViettelPostPhone(recipient.phone, recipientCountry),
      email: recipient.email,
      address1: recipient.line1 || "Street Address",
      address2: recipient.line2 || "",
      country: recipientCountry || "US",
      state: recipientState || "CA",
      city: recipient.city || "City",
      zipCode: normalizeZipCode(recipient.postalCode),
      useRawAddress: true,
      isBusinessAddress: true,
    },
  };
}

function normalizeCreateResponse(body: unknown): CreateCarrierShipmentResult {
  const data = isRecord(body) && isRecord(body.data) ? body.data : body;
  const shipment = isRecord(data) ? data : {};
  if (isRecord(body) && (body.success === false || body.status === false) &&
      !stringValue(shipment.id) && !stringValue(shipment.shipmentId) &&
      !stringValue(shipment.shipmentCode) && !stringValue(shipment.vtpOrderNumber)) {
    throw carrierError("REMOTE_REJECTED", "Viettel Post rejected shipment creation.", false, 502);
  }
  const carrierShipmentId =
    stringValue(shipment.shipmentId) ??
    stringValue(shipment.id) ??
    stringValue(shipment.shipmentCode) ??
    stringValue(shipment.vtpOrderNumber) ??
    stringValue(shipment.trackingNumber) ??
    stringValue(shipment.code);
  if (!carrierShipmentId) {
    throw carrierError("REMOTE_REJECTED", "Viettel Post returned no shipment identifier.", false, 502);
  }
  const vtpOrderNumber = stringValue(shipment.vtpOrderNumber) ?? stringValue(shipment.code);
  const shipmentCode = stringValue(shipment.shipmentCode) ?? stringValue(shipment.code);
  const shipBy = stringValue(shipment.shipBy);
  const finalMileCarrier = shipBy ? shipBy.toUpperCase() : "USPS";
  const lineShip = isRecord(shipment.lineShip) ? shipment.lineShip : null;
  const lineShipCode = stringValue(lineShip?.code);
  const lineShipName = stringValue(lineShip?.name);
  const shippingMethod = finalMileCarrier === "USPS" ? "USPS First Class" : (lineShipName || "Standard");

  const rawTracking =
    stringValue(shipment.trackingCode) ??
    stringValue(shipment.trackingNumber);

  return {
    carrierCode: "VIETTEL_POST",
    carrierShipmentId,
    trackingNumber: normalizeViettelPostTrackingNumber(rawTracking) ?? undefined,
    labelUrl: stringValue(shipment.labelUrl) ?? stringValue(shipment.labelUrlVTP),
    metadata: {
      safe: {
        ...(vtpOrderNumber ? { vtpOrderNumber } : {}),
        ...(shipmentCode ? { shipmentCode } : {}),
        finalMileCarrier,
        carrierName: finalMileCarrier,
        shippingMethod,
        ...(lineShipCode ? { shippingMethodCode: lineShipCode } : {}),
        ...(lineShipName ? { shippingMethodName: lineShipName } : {}),
      },
    },
  };
}

function normalizeTrackingResponse(body: unknown, fallbackShipmentId: string) {
  const data = isRecord(body) && isRecord(body.data) ? body.data : body;
  const shipment = isRecord(data) ? data : {};
  const status = typeof shipment.status === "number" ? shipment.status : null;
  const vtpOrderNumber = stringValue(shipment.vtpOrderNumber);
  const shipmentCode = stringValue(shipment.shipmentCode);
  const labelUrl = stringValue(shipment.labelUrl) ?? stringValue(shipment.labelUrlVTP);
  const rawEvents = Array.isArray(shipment.activitiesTimeline) ? shipment.activitiesTimeline : [];
  const events = rawEvents
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item) => {
      const checkpoint = stringValue(item.activity) ?? stringValue(item.code) ?? "Checkpoint";
      return {
        eventStatus: checkpoint,
        eventTime: item.dateCreate ? new Date(String(item.dateCreate)) : new Date(),
        checkpoint,
        location: stringValue(item.location) ?? undefined,
      };
    })
    .filter((e) => !isNaN(e.eventTime.getTime()));

  return {
    carrierCode: "VIETTEL_POST",
    carrierShipmentId: stringValue(shipment.id) ?? fallbackShipmentId,
    trackingNumber: normalizeViettelPostTrackingNumber(stringValue(shipment.trackingNumber)) ?? undefined,
    labelUrl,
    status: normalizeTrackingStatus(status),
    packageState: status,
    trackingStatus: status,
    events,
    latestEvent: events[events.length - 1] ?? null,
    metadata: {
      safe: {
        shipmentStatus: status ?? "unknown",
        finalMileCarrier: stringValue(shipment.shipBy)?.toUpperCase() || "USPS",
        carrierName: stringValue(shipment.shipBy)?.toUpperCase() || "USPS",
        shippingMethod: (stringValue(shipment.shipBy)?.toUpperCase() || "USPS") === "USPS" ? "USPS First Class" : "Standard",
        ...(vtpOrderNumber ? { vtpOrderNumber } : {}),
        ...(shipmentCode ? { shipmentCode } : {}),
        ...(labelUrl ? { labelUrl } : {}),
      },
    },
  };
}

function normalizeSubAgencyTrackingItem(item: Record<string, unknown>, fallbackId: string) {
  const status = typeof item.status === "number" ? item.status : null;
  const vtpOrderNumber = stringValue(item.vtpOrderNumber) ?? stringValue(item.shipmentCode);
  const shipmentCode = stringValue(item.shipmentCode);
  const rawTracking = stringValue(item.trackingCode) ?? stringValue(item.trackingNumber);
  const trackingNumber = normalizeViettelPostTrackingNumber(rawTracking) ?? undefined;
  const labelUrl = stringValue(item.labelUrl) ?? stringValue(item.labelUrlVTP);

  return {
    carrierCode: "VIETTEL_POST" as const,
    carrierShipmentId: stringValue(item.id) ?? vtpOrderNumber ?? fallbackId,
    trackingNumber,
    labelUrl,
    status: normalizeTrackingStatus(status),
    packageState: status,
    trackingStatus: status,
    events: [],
    latestEvent: null,
    metadata: {
      safe: {
        shipmentStatus: status ?? "unknown",
        finalMileCarrier: stringValue(item.shipBy)?.toUpperCase() || "USPS",
        carrierName: stringValue(item.shipBy)?.toUpperCase() || "USPS",
        shippingMethod: (stringValue(item.shipBy)?.toUpperCase() || "USPS") === "USPS" ? "USPS First Class" : "Standard",
        ...(vtpOrderNumber ? { vtpOrderNumber } : {}),
        ...(shipmentCode ? { shipmentCode } : {}),
        ...(labelUrl ? { labelUrl } : {}),
      },
    },
  };
}

export function normalizeTrackingStatus(status: number | null) {
  switch (status) {
    case 0:
    case 1:
    case 8:
    case 9:
    case 10:
      return "TRACKING_PENDING" as const;
    case 2:
      return "IN_TRANSIT" as const;
    case 3:
      return "DELIVERED" as const;
    case 4:
      return "EXCEPTION" as const;
    case 5:
    case 6:
    case 7:
      return "CANCELLED" as const;
    case 11:
      return "RETURNED" as const;
    default:
      return "UNKNOWN" as const;
  }
}

async function readJson(response: Response): Promise<unknown> {
  try { return await response.json(); } catch { return null; }
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripTrailingSlash(value: string) { return value.replace(/\/+$/, ""); }

function carrierError(reason: Parameters<typeof createCarrierError>[0]["reason"], message: string, retryable: boolean, statusCode: number, safeMetadata?: Record<string, string[]>) {
  return new CarrierIntegrationError(createCarrierError({ carrierCode: "VIETTEL_POST", reason, message, retryable, statusCode, safeMetadata }));
}

function notSupported(message: string) {
  return carrierError("NOT_SUPPORTED", message, false, 501);
}

export type VpRemoteShipment = {
  id: string; orderId: string; shipmentCode: string; status: number;
  trackingNumber: string | null; labelUrl: string | null; dateCreate: string; orderReferenceId?: string;
};

export async function lookupViettelPostOrderShipments(
  context: CarrierAdapterContext,
  externalOrderId: string | undefined,
  fetchImpl: typeof fetch = fetch,
  includeReferences = false,
): Promise<VpRemoteShipment[]> {
  const config = getConfig(context);
  const boundedFetch: typeof fetch = (url, init) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(15_000) });
  const token = await requestAccessToken(config, boundedFetch, new Map());
  const records: VpRemoteShipment[] = [];
  for (let page = 0; page < 10; page++) {
    const url = resolveViettelPostOrderUrl(config.orderUrl,
      `/api/partner/order/shipment?filter=${encodeURIComponent(externalOrderId ?? "")}&skipCount=${page * 50}&maxResultCount=50`);
    const response = await boundedFetch(url, { headers: { authorization: `Bearer ${token}` } });
    const body = await readJson(response);
    const data = isRecord(body) && isRecord(body.data) ? body.data : body;
    if (!response.ok || !isRecord(data) || !Array.isArray(data.items)) {
      throw carrierError("REMOTE_REJECTED", "Cannot verify complete VP shipment list.", false, 502);
    }
    for (const raw of data.items) {
      if (!isRecord(raw)) throw carrierError("REMOTE_REJECTED", "Invalid VP shipment list.", false, 502);
      if (externalOrderId && raw.orderId !== externalOrderId) continue;
      const orderId = stringValue(raw.orderId);
      if (!orderId) continue;
      const id = stringValue(raw.id);
      const code = stringValue(raw.vtpOrderNumber) ?? stringValue(raw.shipmentCode);
      if (!id || !code || typeof raw.status !== "number") throw carrierError("REMOTE_REJECTED", "Incomplete VP shipment identity.", false, 502);
      let orderReferenceId = stringValue(raw.orderReferenceId);
      if (includeReferences) {
        const detailResponse = await boundedFetch(resolveViettelPostOrderUrl(config.orderUrl, `/api/partner/order/shipment/${encodeURIComponent(id)}`), { headers: { authorization: `Bearer ${token}` } });
        const detailBody = await readJson(detailResponse);
        const detail = isRecord(detailBody) && isRecord(detailBody.data) ? detailBody.data : detailBody;
        if (!detailResponse.ok || !isRecord(detail) || detail.id !== id || detail.orderId !== orderId || detail.status !== raw.status) throw carrierError("REMOTE_REJECTED", "Cannot verify VP submission reference.", false, 502);
        orderReferenceId = stringValue(detail.orderReferenceId);
      }
      records.push({ id, orderId, orderReferenceId, shipmentCode: code, status: raw.status,
        trackingNumber: normalizeViettelPostTrackingNumber(stringValue(raw.trackingCode) ?? stringValue(raw.trackingNumber)) ?? null,
        labelUrl: stringValue(raw.labelUrl) ?? stringValue(raw.labelUrlVTP) ?? null,
        dateCreate: stringValue(raw.dateCreate) ?? "" });
    }
    // Account-wide pages discover orders only; every replacement requires a complete exact-order lookup.
    if (!externalOrderId && page === 3) return records;
    if (typeof data.totalCount === "number" && (page * 50 + data.items.length) >= data.totalCount) return records;
    if (typeof data.totalCount === "number" && (page * 50 + data.items.length) < data.totalCount) {
      if (data.items.length !== 50) throw carrierError("REMOTE_REJECTED", "Incomplete VP pagination.", false, 502);
      continue;
    }
    if (data.items.length < 50) return records;
  }
  throw carrierError("REMOTE_REJECTED", "VP lookup exceeds safe pagination limit.", false, 502);
}

async function reconcileVpSubmission(input: CreateCarrierShipmentInput, context: CarrierAdapterContext, config: ViettelPostConfig, token: string, fetchImpl: typeof fetch): Promise<CreateCarrierShipmentResult | null> {
  const orderId = stringValue(input.externalOrderId) ?? input.orderId;
  const reference = stringValue(input.metadata?.vpOrderReference)!;
  const remote = await lookupViettelPostOrderShipments(context, orderId, fetchImpl);
  let found: CreateCarrierShipmentResult | null = null;
  for (const candidate of remote) {
    const response = await fetchImpl(resolveViettelPostOrderUrl(config.orderUrl, `/api/partner/order/shipment/${encodeURIComponent(candidate.id)}`), {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" }, signal: AbortSignal.timeout(15_000),
    });
    const body = await readJson(response);
    const data = isRecord(body) && isRecord(body.data) ? body.data : body;
    if (!response.ok || !isRecord(data) || data.id !== candidate.id || data.orderId !== orderId) throw carrierError("TEMPORARY_UNAVAILABLE", "Không xác minh được mã lần gửi VP. Chưa tạo vận đơn mới.", true, 502);
    const remoteReference = stringValue(data.orderReferenceId);
    if (candidate.status === 7 && data.status === 7 && remoteReference !== reference) continue;
    if (remoteReference !== reference || data.status !== candidate.status || ![0, 1, 2, 3].includes(candidate.status) || found) throw carrierError("VALIDATION_FAILED", "VP có vận đơn cần đối soát. Không tự tạo thêm hoặc đổi mã lần gửi.", false, 409);
    found = normalizeCreateResponse(body);
    found.metadata = { ...found.metadata, safe: { ...found.metadata?.safe, creationVerified: true, recoveredSubmission: true } };
  }
  return found;
}
