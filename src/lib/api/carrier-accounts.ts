import type {
  ApiSuccess,
  CarrierAccount,
  CredentialFormValues,
  ViettelPostCredentialFormValues,
} from "@/types/settings";
import { apiFetch } from "./base";

export async function getCarrierAccounts(
  signal?: AbortSignal,
): Promise<CarrierAccount[]> {
  const response = await apiFetch<ApiSuccess<{ carrierAccounts: CarrierAccount[] }>>(
    "/api/tenants/current/carrier-accounts",
    { signal },
  );

  return response.data.carrierAccounts;
}

export async function listCarrierAccounts(signal?: AbortSignal) {
  const carrierAccounts = await getCarrierAccounts(signal);
  return { success: true as const, data: { carrierAccounts } };
}

export async function createCarrierAccount(input: {
  carrierCode: string;
  displayName: string;
  isDefault?: boolean;
}): Promise<CarrierAccount> {
  const response = await apiFetch<ApiSuccess<{ carrierAccount: CarrierAccount }>>(
    "/api/tenants/current/carrier-accounts",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );

  return response.data.carrierAccount;
}

export async function updateCarrierAccount(
  carrierAccountId: string,
  input: {
    displayName?: string;
    status?: "ACTIVE" | "DISABLED";
    isDefault?: boolean;
  },
): Promise<CarrierAccount> {
  const response = await apiFetch<ApiSuccess<{ carrierAccount: CarrierAccount }>>(
    `/api/tenants/current/carrier-accounts/${carrierAccountId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );

  return response.data.carrierAccount;
}

export async function saveCredential(
  carrierAccountId: string,
  values: CredentialFormValues,
) {
  await apiFetch<ApiSuccess<unknown>>(
    `/api/tenants/current/carrier-accounts/${carrierAccountId}/credentials`,
    {
      method: "POST",
      body: JSON.stringify({
        credentialType: "YUNEXPRESS_OMS",
        mode: "encryptedPayload",
        credentials: {
          customerNo: values.customerNo,
          apiSecret: values.apiSecret,
          baseUrl: values.baseUrl,
          lang: values.lang,
          defaultShippingMethodCode: values.shippingMethodCode,
          defaultSourceCode: values.sourceCode,
          defaultSizeUnit: values.sizeUnit,
          liveEnabled: values.liveEnabled,
        },
      }),
    },
  );
}

export async function saveCarrierCredential(
  carrierAccountId: string,
  values: CredentialFormValues,
) {
  await saveCredential(carrierAccountId, values);
  return { success: true as const, data: {} };
}

export async function saveViettelPostCredential(
  carrierAccountId: string,
  values: ViettelPostCredentialFormValues,
) {
  await apiFetch<ApiSuccess<unknown>>(
    `/api/tenants/current/carrier-accounts/${carrierAccountId}/credentials`,
    {
      method: "POST",
      body: JSON.stringify({
        credentialType: "VIETTEL_POST",
        mode: "encryptedPayload",
        credentials: {
          clientId: values.clientId,
          clientSecret: values.clientSecret,
          authUrl: values.authUrl,
          orderUrl: values.orderUrl,
          lineShipId: values.lineShipId,
          shipFromFirstName: values.shipFromFirstName,
          shipFromLastName: values.shipFromLastName,
          shipFromCompanyName: values.shipFromCompanyName,
          shipFromEmail: values.shipFromEmail,
          shipFromPhoneNumber: values.shipFromPhoneNumber,
          shipFromAddress1: values.shipFromAddress1,
          shipFromWard: values.shipFromWard,
          shipFromDistrict: values.shipFromDistrict,
          shipFromCountry: values.shipFromCountry,
          shipFromState: values.shipFromState,
          shipFromCity: values.shipFromCity,
          shipFromZipCode: values.shipFromZipCode,
          liveEnabled: values.liveEnabled,
        },
      }),
    },
  );
  return { success: true as const, data: {} };
}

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

export type GkeLogisticsCredentialFormValues = {
  username: string;
  password: string;
  baseUrl: string;
  serviceCode: string;
  shipperAddressNum?: string;
  shipperInfo?: GkeLogisticsShipperInfo;
  liveEnabled: boolean;
};

export async function fetchGkeLogisticsServices(
  carrierAccountId: string,
  input?: {
    username?: string;
    password?: string;
    baseUrl?: string;
  },
): Promise<GkeLogisticsServiceItem[]> {
  const result = await apiFetch<ApiSuccess<{ services: GkeLogisticsServiceItem[] }>>(
    `/api/tenants/current/carrier-accounts/${carrierAccountId}/gke-services`,
    {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    },
  );
  return result.data.services;
}

export async function saveGkeLogisticsCredential(
  carrierAccountId: string,
  values: GkeLogisticsCredentialFormValues,
) {
  const { shipperAddressNum, shipperInfo, ...rest } = values;
  const cleanedShipperInfo = shipperInfo
    ? Object.fromEntries(
        Object.entries(shipperInfo).filter(
          ([, v]) => typeof v === "string" && v.trim().length > 0,
        ),
      )
    : undefined;
  const credentials = {
    ...rest,
    ...(shipperAddressNum?.trim() ? { shipperAddressNum: shipperAddressNum.trim() } : {}),
    ...(!shipperAddressNum?.trim() && cleanedShipperInfo && Object.keys(cleanedShipperInfo).length > 0
      ? { shipperInfo: cleanedShipperInfo }
      : {}),
  };
  await apiFetch<ApiSuccess<unknown>>(
    `/api/tenants/current/carrier-accounts/${carrierAccountId}/credentials`,
    {
      method: "POST",
      body: JSON.stringify({
        credentialType: "GKE_LOGISTICS",
        mode: "encryptedPayload",
        credentials,
      }),
    },
  );
  return { success: true as const, data: {} };
}

export async function disableCredential(
  carrierAccountId: string,
  credentialId: string,
): Promise<void> {
  await apiFetch<ApiSuccess<unknown>>(
    `/api/tenants/current/carrier-accounts/${carrierAccountId}/credentials/${credentialId}/disable`,
    { method: "PATCH" },
  );
}

export async function saveTwinklprintCredential(carrierAccountId: string, token: string, liveEnabled: boolean) {
  await apiFetch<ApiSuccess<unknown>>(`/api/tenants/current/carrier-accounts/${carrierAccountId}/credentials`, {
    method: "POST",
    body: JSON.stringify({ credentialType: "API_KEY", mode: "encryptedPayload", credentials: { token, liveEnabled } }),
  });
}
