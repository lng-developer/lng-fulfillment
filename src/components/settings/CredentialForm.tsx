"use client";
import { dismissOnBackdrop } from "@/lib/modal-backdrop";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { WarningBox } from "@/components/ui/WarningBox";
import { getErrorMessage } from "@/lib/api/base";
import {
  fetchGkeLogisticsServices,
  saveGkeLogisticsCredential,
  saveCredential,
  saveTwinklprintCredential,
  saveViettelPostCredential,
  type GkeLogisticsCredentialFormValues,
  type GkeLogisticsServiceItem,
  type GkeLogisticsShipperInfo,
} from "@/lib/api/carrier-accounts";
import { toastError } from "@/lib/toast";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { TWINKLPRINT } from "@/shared/twinklprint";
import type {
  CarrierAccount,
  CredentialFormValues,
  ViettelPostCredentialFormValues,
} from "@/types/settings";

const EMPTY_FORM: CredentialFormValues = {
  customerNo: "",
  apiSecret: "",
  baseUrl: "http://oms.api.yunexpress.com",
  lang: "en-US",
  shippingMethodCode: "THZXR",
  sourceCode: "API",
  sizeUnit: "cm",
  liveEnabled: false,
};

const EMPTY_VIETTEL_POST_FORM: ViettelPostCredentialFormValues = {
  clientId: "",
  clientSecret: "",
  authUrl: "https://auth-global.viettelpost.vn",
  orderUrl: "https://api-global.viettelpost.vn",
  lineShipId: "VTP_DEFAULT",
  shipFromFirstName: "Mai",
  shipFromLastName: "Hung",
  shipFromCompanyName: "ECOMATRIX",
  shipFromEmail: "Ecomatrixgroup@gmail.com",
  shipFromPhoneNumber: "0389029339",
  shipFromAddress1: "66 Hoa Lâm",
  shipFromWard: "Việt Hưng",
  shipFromDistrict: "Long Biên",
  shipFromCountry: "VN",
  shipFromState: "Long Biên",
  shipFromCity: "Hà Nội",
  shipFromZipCode: "100000",
  liveEnabled: false,
};

const EMPTY_GKE_FORM: GkeLogisticsCredentialFormValues = {
  username: "",
  password: "",
  baseUrl: "https://order.gkelogistics.com/openapi/customer",
  serviceCode: "",
  shipperAddressNum: "",
  liveEnabled: false,
};

export function CredentialForm({
  account,
  onCancel,
  onSaved,
}: {
  account: CarrierAccount;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const isViettelPost = account.carrierCode === "VIETTEL_POST";
  const isGkeLogistics = account.carrierCode === "GKE_LOGISTICS";
  const isTwinklprint = account.carrierCode === TWINKLPRINT;
  const isStagingAccount =
    account.displayName.toLowerCase().includes("staging") ||
    account.displayName.toLowerCase().includes("dev");

  const existingConfig = account.credential?.safeConfig as
    | Record<string, unknown>
    | undefined;
  const [twinklprintToken, setTwinklprintToken] = useState("");
  const [twinklprintEnabled, setTwinklprintEnabled] = useState(existingConfig?.liveEnabled === true);

  const [values, setValues] = useState<CredentialFormValues>(() => ({
    ...EMPTY_FORM,
    ...(typeof existingConfig?.customerNo === "string" ? { customerNo: existingConfig.customerNo } : {}),
    ...(typeof existingConfig?.baseUrl === "string" ? { baseUrl: existingConfig.baseUrl } : {}),
    ...(typeof existingConfig?.shippingMethodCode === "string" ? { shippingMethodCode: existingConfig.shippingMethodCode } : {}),
    ...(typeof existingConfig?.liveEnabled === "boolean" ? { liveEnabled: existingConfig.liveEnabled } : {}),
  }));
  const [vpValues, setVpValues] = useState<ViettelPostCredentialFormValues>(() => {
    const isStaging =
      isStagingAccount ||
      (typeof existingConfig?.orderUrl === "string" && existingConfig.orderUrl.includes("staging"));
    return {
      ...EMPTY_VIETTEL_POST_FORM,
      lineShipId:
        typeof existingConfig?.lineShipId === "string" && existingConfig.lineShipId
          ? existingConfig.lineShipId
          : isStaging
            ? "LS494228"
            : "LS485343",
      authUrl:
        typeof existingConfig?.authUrl === "string" && existingConfig.authUrl
          ? existingConfig.authUrl
          : isStaging
            ? "https://auth-staging.logistek.com.vn"
            : "https://auth-global.viettelpost.vn",
      orderUrl:
        typeof existingConfig?.orderUrl === "string" && existingConfig.orderUrl
          ? existingConfig.orderUrl
          : isStaging
            ? "https://order-staging.logistek.com.vn"
            : "https://api-global.viettelpost.vn",
      clientId:
        typeof existingConfig?.clientId === "string"
          ? existingConfig.clientId
          : "",
      shipFromFirstName:
        typeof existingConfig?.shipFromFirstName === "string"
          ? existingConfig.shipFromFirstName
          : "Hung",
      shipFromLastName:
        typeof existingConfig?.shipFromLastName === "string"
          ? existingConfig.shipFromLastName
          : "Mai",
      shipFromCompanyName:
        typeof existingConfig?.shipFromCompanyName === "string"
          ? existingConfig.shipFromCompanyName
          : "ECOMATRIX",
      shipFromEmail:
        typeof existingConfig?.shipFromEmail === "string"
          ? existingConfig.shipFromEmail
          : "Ecomatrixgroup@gmail.com",
      shipFromPhoneNumber:
        typeof existingConfig?.shipFromPhoneNumber === "string"
          ? existingConfig.shipFromPhoneNumber
          : "0389029339",
      shipFromAddress1:
        typeof existingConfig?.shipFromAddress1 === "string"
          ? existingConfig.shipFromAddress1
          : "Hoa Lâm",
      shipFromWard:
        typeof existingConfig?.shipFromWard === "string"
          ? existingConfig.shipFromWard
          : "Việt Hưng",
      shipFromDistrict:
        typeof existingConfig?.shipFromDistrict === "string"
          ? existingConfig.shipFromDistrict
          : "Long Biên",
      shipFromCity:
        typeof existingConfig?.shipFromCity === "string"
          ? existingConfig.shipFromCity
          : "Hà Nội",
      shipFromState:
        typeof existingConfig?.shipFromState === "string"
          ? existingConfig.shipFromState
          : "Hà Nội",
      shipFromCountry:
        typeof existingConfig?.shipFromCountry === "string"
          ? existingConfig.shipFromCountry
          : "VN",
      shipFromZipCode:
        typeof existingConfig?.shipFromZipCode === "string"
          ? existingConfig.shipFromZipCode
          : "100000",
      liveEnabled:
        typeof existingConfig?.liveEnabled === "boolean"
          ? existingConfig.liveEnabled
          : false,
    };
  });
  const [showSecret, setShowSecret] = useState(false);
  const [gkeValues, setGkeValues] = useState<GkeLogisticsCredentialFormValues>(() => ({
    ...EMPTY_GKE_FORM,
    ...(typeof existingConfig?.baseUrl === "string" ? { baseUrl: existingConfig.baseUrl } : {}),
    ...(typeof existingConfig?.serviceCode === "string" ? { serviceCode: existingConfig.serviceCode } : {}),
    ...(typeof existingConfig?.shipperAddressNum === "string" ? { shipperAddressNum: existingConfig.shipperAddressNum } : {}),
    ...(existingConfig?.shipperInfo && typeof existingConfig.shipperInfo === "object"
      ? { shipperInfo: existingConfig.shipperInfo as GkeLogisticsShipperInfo }
      : {}),
    ...(typeof existingConfig?.liveEnabled === "boolean" ? { liveEnabled: existingConfig.liveEnabled } : {}),
  }));
  const [gkeServices, setGkeServices] = useState<GkeLogisticsServiceItem[]>([]);
  const [isLoadingGkeServices, setIsLoadingGkeServices] = useState(false);
  const [gkeServicesError, setGkeServicesError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trapRef = useFocusTrap<HTMLFormElement>(
    true,
    isPending ? undefined : onCancel,
  );

  async function loadGkeServices() {
    setGkeServicesError(null);
    setIsLoadingGkeServices(true);
    try {
      const services = await fetchGkeLogisticsServices(account.id, {
        ...(gkeValues.username.trim() ? { username: gkeValues.username.trim() } : {}),
        ...(gkeValues.password.trim() ? { password: gkeValues.password.trim() } : {}),
        ...(gkeValues.baseUrl.trim() ? { baseUrl: gkeValues.baseUrl.trim() } : {}),
      });
      setGkeServices(services);
      if (services.length && !gkeValues.serviceCode.trim()) {
        setGkeValues((v) => ({ ...v, serviceCode: services[0].serviceCode }));
      }
      if (!services.length) {
        setGkeServicesError("Tài khoản GKE chưa có service nào được cấp.");
      }
    } catch (loadError) {
      setGkeServicesError(
        loadError instanceof Error ? loadError.message : "Không thể tải danh sách dịch vụ từ GKE.",
      );
    } finally {
      setIsLoadingGkeServices(false);
    }
  }

  function updateGkeShipperInfo(field: keyof GkeLogisticsShipperInfo, value: string) {
    setGkeValues((v) => ({
      ...v,
      shipperInfo: { ...(v.shipperInfo ?? {}), [field]: value },
    }));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsPending(true);

    try {
      if (isViettelPost) {
        const payloadToSave: ViettelPostCredentialFormValues = {
          ...vpValues,
          lineShipId: vpValues.lineShipId.trim() || "VTP_DEFAULT",
          shipFromFirstName: vpValues.shipFromFirstName.trim() || "Hung",
          shipFromLastName: vpValues.shipFromLastName.trim() || "Mai",
          shipFromCompanyName: vpValues.shipFromCompanyName?.trim() || "ECOMATRIX",
          shipFromEmail: vpValues.shipFromEmail?.trim() || "Ecomatrixgroup@gmail.com",
          shipFromPhoneNumber: vpValues.shipFromPhoneNumber.trim() || "0389029339",
          shipFromAddress1: vpValues.shipFromAddress1.trim() || "Hoa Lâm",
          shipFromWard: vpValues.shipFromWard?.trim() || "Việt Hưng",
          shipFromDistrict: vpValues.shipFromDistrict?.trim() || "Long Biên",
          shipFromCity: vpValues.shipFromCity.trim() || "Hà Nội",
          shipFromState: vpValues.shipFromState.trim() || "Hà Nội",
          shipFromCountry: vpValues.shipFromCountry.trim() || "VN",
          shipFromZipCode: vpValues.shipFromZipCode.trim() || "100000",
        };
        await saveViettelPostCredential(account.id, payloadToSave);
        setVpValues(EMPTY_VIETTEL_POST_FORM);
      } else if (isGkeLogistics) {
        await saveGkeLogisticsCredential(account.id, gkeValues);
        setGkeValues(EMPTY_GKE_FORM);
      } else if (isTwinklprint) {
        await saveTwinklprintCredential(account.id, twinklprintToken, twinklprintEnabled);
        setTwinklprintToken("");
      } else {
        await saveCredential(account.id, values);
        setValues(EMPTY_FORM);
      }
      onSaved();
    } catch (err) {
      if (isViettelPost) {
        setVpValues((cur) => ({ ...cur, clientSecret: "" }));
      } else if (isGkeLogistics) {
        setGkeValues((cur) => ({ ...cur, password: "" }));
      } else if (isTwinklprint) {
        setTwinklprintToken("");
      } else {
        setValues((cur) => ({ ...cur, apiSecret: "" }));
      }
      setError(getErrorMessage(err));
      toastError("Failed to save credential.");
      setIsPending(false);
    }
  }

  return (
    <div
      aria-modal="true"
      onMouseDown={(event) => dismissOnBackdrop(event, onCancel, isPending)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#202223]/40 backdrop-blur-xs p-4"
      role="dialog"
    >
      <form
        autoComplete="off"
        className="max-h-[calc(100vh-32px)] w-full max-w-[560px] overflow-y-auto rounded-xl border border-[#e1e3e5] bg-white shadow-2xl"
        onSubmit={submit}
        ref={trapRef}
      >
        <div className="border-b border-[#e1e3e5] bg-[#f6f6f7] px-6 py-4">
          <h2 className="text-sm font-bold text-[#202223]">
            {account.displayName} - Thiết lập thông tin kết nối
          </h2>
        </div>

        {isViettelPost ? (
          <div className="grid gap-4 px-6 py-5">
            {account.credential && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800">
                <div className="font-semibold flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>Đang sử dụng cấu hình đã lưu ({account.credential.keyPrefix ?? "Active"})</span>
                </div>
                <p className="mt-1 text-[11px] text-emerald-700">
                  Thông tin kết nối trước đó đã được lưu và mã hóa an toàn trên máy chủ. Bạn chỉ cần điền lại nếu muốn thay đổi thông tin kết nối mới.
                </p>
              </div>
            )}

            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Môi trường Viettel Post (Gateway Environment) *
              <select
                className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#4a4a4a] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                onChange={(e) => {
                  if (e.target.value === "staging") {
                    setVpValues((cur) => ({
                      ...cur,
                      authUrl: "https://auth-staging.logistek.com.vn",
                      orderUrl: "https://order-staging.logistek.com.vn",
                      lineShipId: "LS494228",
                    }));
                  } else {
                    setVpValues((cur) => ({
                      ...cur,
                      authUrl: "https://auth-global.viettelpost.vn",
                      orderUrl: "https://api-global.viettelpost.vn",
                      lineShipId: "LS485343",
                    }));
                  }
                }}
                value={
                  vpValues.orderUrl.includes("staging")
                    ? "staging"
                    : "production"
                }
              >
                <option value="production">Production (api-global.viettelpost.vn)</option>
                <option value="staging">Staging / Test Sandbox (order-staging.logistek.com.vn)</option>
              </select>
            </label>

            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Client ID *
              <input
                autoComplete="off"
                data-1p-ignore="true"
                data-lpignore="true"
                className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] transition-colors"
                onChange={(event) =>
                  setVpValues((current) => ({
                    ...current,
                    clientId: event.target.value,
                  }))
                }
                placeholder="Nhập Client ID từ Viettel Post"
                required
                value={vpValues.clientId}
              />
            </label>

            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Client Secret *
              <span className="flex">
                <input
                  autoComplete="new-password"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  className="h-9 min-w-0 flex-1 rounded-l-md border border-r-0 border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] transition-colors"
                  onChange={(event) =>
                    setVpValues((current) => ({
                      ...current,
                      clientSecret: event.target.value,
                    }))
                  }
                  placeholder="Nhập Client Secret"
                  required
                  spellCheck={false}
                  type={showSecret ? "text" : "password"}
                  value={vpValues.clientSecret}
                />
                <button
                  className="inline-flex h-9 items-center gap-1.5 rounded-r-md border border-[#c9cccf] bg-[#f6f6f7] px-3 text-xs font-medium text-[#4a4a4a] hover:bg-[#f1f2f4] transition-colors"
                  onClick={() => setShowSecret((value) => !value)}
                  type="button"
                >
                  {showSecret ? (
                    <EyeOff className="h-4 w-4" aria-hidden />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden />
                  )}
                  {showSecret ? "Ẩn" : "Hiện"}
                </button>
              </span>
            </label>

            <div className="grid gap-1.5">
              <label className="text-xs font-semibold text-[#4a4a4a]">
                Line Ship ID (Gói tuyến vận chuyển Viettel Post)
              </label>
              <select
                className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] font-mono"
                onChange={(event) =>
                  setVpValues((current) => ({
                    ...current,
                    lineShipId: event.target.value,
                  }))
                }
                value={vpValues.lineShipId}
              >
                {vpValues.orderUrl.includes("staging") ? (
                  <>
                    <option value="LS494228">LS494228 - LINE NHANH TEST (Chặng cuối USPS - Mặc định)</option>
                    <option value="LS946787">LS946787 - LINE TIẾT KIỆM TEST (US)</option>
                    <option value="VTP_DEFAULT">VTP_DEFAULT (Tự động map)</option>
                  </>
                ) : (
                  <>
                    <option value="LS485343">LS485343 - LINE NHANH PROD (Chặng cuối USPS - Mặc định)</option>
                    <option value="LS220769">LS220769 - LINE TIẾT KIỆM PROD (US)</option>
                    <option value="VTP_DEFAULT">VTP_DEFAULT (Tự động map)</option>
                  </>
                )}
              </select>
              <p className="text-[11px] text-[#6d7175]">
                {vpValues.orderUrl.includes("staging")
                  ? "Staging hiện có 2 line: LS494228 (Line Nhanh) và LS946787 (Line Tiết kiệm)."
                  : "Production hiện có 2 line: LS485343 (Line Nhanh) và LS220769 (Line Tiết kiệm)."}
              </p>
            </div>

            <div className="border-t border-[#e1e3e5] pt-3">
              <h3 className="mb-1 text-xs font-bold text-[#202223]">
                Thông tin kho / Người gửi hàng (Tùy chọn)
              </h3>
              <p className="mb-3 text-[11px] text-[#6d7175]">
                Viettel Post đã lưu hồ sơ của bạn. Bạn có thể để trống hoặc tùy chỉnh nếu gửi từ kho khác.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Họ người gửi
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromLastName: e.target.value,
                      }))
                    }
                    placeholder="Mai"
                    value={vpValues.shipFromLastName}
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Tên người gửi
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromFirstName: e.target.value,
                      }))
                    }
                    placeholder="Hung"
                    value={vpValues.shipFromFirstName}
                  />
                </label>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Tên công ty
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromCompanyName: e.target.value,
                      }))
                    }
                    placeholder="ECOMATRIX"
                    value={vpValues.shipFromCompanyName ?? ""}
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Email
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromEmail: e.target.value,
                      }))
                    }
                    placeholder="Ecomatrixgroup@gmail.com"
                    value={vpValues.shipFromEmail ?? ""}
                  />
                </label>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Số điện thoại người gửi
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromPhoneNumber: e.target.value,
                      }))
                    }
                    placeholder="0389029339"
                    value={vpValues.shipFromPhoneNumber}
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Mã Zip Code
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromZipCode: e.target.value,
                      }))
                    }
                    placeholder="100000"
                    value={vpValues.shipFromZipCode}
                  />
                </label>
              </div>

              <label className="mt-3 grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                Địa chỉ kho gửi (Street 1)
                <input
                  className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                  onChange={(e) =>
                    setVpValues((cur) => ({
                      ...cur,
                      shipFromAddress1: e.target.value,
                    }))
                  }
                  placeholder="Hoa Lâm"
                  value={vpValues.shipFromAddress1}
                />
              </label>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Phường / Xã (Ward)
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromWard: e.target.value,
                      }))
                    }
                    placeholder="Việt Hưng"
                    value={vpValues.shipFromWard ?? ""}
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Quận / Huyện (District)
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromDistrict: e.target.value,
                      }))
                    }
                    placeholder="Long Biên"
                    value={vpValues.shipFromDistrict ?? ""}
                  />
                </label>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Thành phố
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromCity: e.target.value,
                      }))
                    }
                    placeholder="Hà Nội"
                    value={vpValues.shipFromCity}
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Tỉnh / Bang
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromState: e.target.value,
                      }))
                    }
                    placeholder="Hà Nội"
                    value={vpValues.shipFromState}
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                  Quốc gia
                  <input
                    className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                    onChange={(e) =>
                      setVpValues((cur) => ({
                        ...cur,
                        shipFromCountry: e.target.value,
                      }))
                    }
                    placeholder="VN"
                    value={vpValues.shipFromCountry}
                  />
                </label>
              </div>
            </div>

            <div className="border-t border-[#e1e3e5] pt-4">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-[#202223] cursor-pointer">
                <input
                  checked={vpValues.liveEnabled}
                  className="h-4 w-4 rounded border-[#c9cccf] text-[#008060] focus:ring-[#008060]"
                  onChange={(event) =>
                    setVpValues((current) => ({
                      ...current,
                      liveEnabled: event.target.checked,
                    }))
                  }
                  type="checkbox"
                />
                Bật chế độ Live (gọi trực tiếp carrier)
              </label>
              {vpValues.liveEnabled ? (
                <div className="mt-3">
                  <WarningBox
                    message="CẢNH BÁO LIVE MODE: Đơn hàng sẽ được gửi trực tiếp đến hệ thống Viettel Post thật. Chỉ bật sau khi credentials đã được xác thực an toàn."
                    variant="danger"
                  />
                </div>
              ) : null}
            </div>

            {error ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            ) : null}
          </div>
        ) : isTwinklprint ? (
          <div className="grid gap-4 px-6 py-5">
            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Twinklprint API token
              <input className="h-9 rounded-md border border-[#c9cccf] px-3" type="password" autoComplete="new-password"
                required value={twinklprintToken} onChange={(event) => setTwinklprintToken(event.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-xs text-[#4a4a4a]">
              <input type="checkbox" checked={twinklprintEnabled} onChange={(event) => setTwinklprintEnabled(event.target.checked)} />
              Cho phép tạo đơn Twinklprint bằng token này
            </label>
            <p className="text-xs text-[#4a4a4a]">Dùng testing token cho lần kiểm thử đầu tiên.</p>
            {error ? <p role="alert" className="text-xs text-rose-700">{error}</p> : null}
          </div>
        ) : isGkeLogistics ? (
          <div className="grid gap-4 px-6 py-5">
            {account.credential && (
              <section className="grid gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <div>
                  <p className="font-semibold">Cấu hình GKE đã lưu</p>
                  <p className="mt-1 text-emerald-800">Username và password được mã hóa trên máy chủ, không hiển thị lại. Nhập lại nếu cần thay đổi.</p>
                </div>
                <dl className="grid gap-2 sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="font-medium text-emerald-700">API Base URL</dt>
                    <dd className="break-all">{typeof existingConfig?.baseUrl === "string" ? existingConfig.baseUrl : "Chưa cấu hình"}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-emerald-700">Service Code</dt>
                    <dd className="break-words">{typeof existingConfig?.serviceCode === "string" ? existingConfig.serviceCode : "Chưa cấu hình"}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-emerald-700">Shipper Address Number</dt>
                    <dd className="break-words">{typeof existingConfig?.shipperAddressNum === "string" ? existingConfig.shipperAddressNum : "Chưa cấu hình"}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-emerald-700">Gửi request live</dt>
                    <dd>{existingConfig?.liveEnabled === true ? "Đang bật" : "Đang tắt"}</dd>
                  </div>
                </dl>
              </section>
            )}
            <p className="text-xs text-[#4a4a4a]">
              Username/password do GKE cấp. Service Code phụ thuộc tuyến và dịch vụ đã đăng ký; Shipper Address Number là mã địa chỉ kho gửi GKE gán cho tài khoản. Các giá trị này được dùng riêng trong tenant hiện tại.
            </p>
            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Username *
              <input autoComplete="off" className="h-9 rounded-md border border-[#c9cccf] px-3 text-xs" required value={gkeValues.username} onChange={(e) => setGkeValues((v) => ({ ...v, username: e.target.value }))} />
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Password *
              <span className="flex">
                <input autoComplete="new-password" className="h-9 min-w-0 flex-1 rounded-l-md border border-r-0 border-[#c9cccf] px-3 text-xs" required type={showSecret ? "text" : "password"} value={gkeValues.password} onChange={(e) => setGkeValues((v) => ({ ...v, password: e.target.value }))} />
                <button className="inline-flex h-9 items-center gap-1.5 rounded-r-md border border-[#c9cccf] bg-[#f6f6f7] px-3 text-xs" onClick={() => setShowSecret((v) => !v)} type="button">{showSecret ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}{showSecret ? "Ẩn" : "Hiện"}</button>
              </span>
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              API Base URL
              <input autoComplete="off" className="h-9 rounded-md border border-[#c9cccf] px-3 text-xs" required value={gkeValues.baseUrl} onChange={(e) => setGkeValues((v) => ({ ...v, baseUrl: e.target.value }))} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                <div className="flex items-center justify-between gap-2">
                  <span>Service code *</span>
                  <button
                    className="rounded border border-[#aee9d1] bg-[#e3f1df] px-2 py-0.5 text-[11px] font-medium text-[#004c3f] hover:bg-[#aee9d1] disabled:opacity-50"
                    disabled={isLoadingGkeServices}
                    onClick={loadGkeServices}
                    type="button"
                  >
                    {isLoadingGkeServices ? "Đang tải..." : "Tải từ GKE"}
                  </button>
                </div>
                {gkeServices.length > 0 && (
                  <select
                    aria-label="Chọn Service code từ GKE"
                    className="h-9 rounded-md border border-[#8cdbb9] bg-white px-2.5 text-xs font-normal text-[#202223]"
                    value={gkeServices.some((s) => s.serviceCode === gkeValues.serviceCode) ? gkeValues.serviceCode : ""}
                    onChange={(e) => {
                      if (e.target.value) setGkeValues((v) => ({ ...v, serviceCode: e.target.value }));
                    }}
                  >
                    <option value="">-- Chọn dịch vụ từ GKE ({gkeServices.length}) --</option>
                    {gkeServices.map((s) => (
                      <option key={s.serviceCode} value={s.serviceCode}>
                        {s.serviceCode} — {s.serviceName}
                      </option>
                    ))}
                  </select>
                )}
                <input autoComplete="off" className="h-9 rounded-md border border-[#c9cccf] px-3 text-xs" placeholder="Nhập tay hoặc chọn từ GKE" required value={gkeValues.serviceCode} onChange={(e) => setGkeValues((v) => ({ ...v, serviceCode: e.target.value }))} />
                {gkeServicesError && <span className="font-normal text-rose-600">{gkeServicesError}</span>}
                <span className="font-normal text-[#6d7175]">Bấm &quot;Tải từ GKE&quot; để lấy theo tài khoản hoặc nhập tay nếu cần.</span>
              </div>
              <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                Shipper address number (tùy chọn)
                <input autoComplete="off" className="h-9 rounded-md border border-[#c9cccf] px-3 text-xs" placeholder="VD: AD00000019 (bỏ trống nếu không có)" value={gkeValues.shipperAddressNum ?? ""} onChange={(e) => setGkeValues((v) => ({ ...v, shipperAddressNum: e.target.value }))} />
                <span className="font-normal text-[#6d7175]">Mã địa chỉ gửi đăng ký trên GKE; nếu chưa có có thể bỏ trống hoặc nhập địa chỉ thủ công bên dưới.</span>
              </label>
            </div>
            {!gkeValues.shipperAddressNum?.trim() && (
              <details className="rounded-md border border-[#e1e3e5] bg-[#f6f6f7] px-3.5 py-2.5 text-xs" open={Boolean(gkeValues.shipperInfo && Object.values(gkeValues.shipperInfo).some(Boolean))}>
                <summary className="cursor-pointer font-semibold text-[#202223]">
                  Nhập địa chỉ người gửi thủ công (tùy chọn khi chưa có Address Number)
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      ["fullName", "Họ tên người gửi *", true],
                      ["phone", "Số điện thoại *", true],
                      ["country", "Mã quốc gia (VD: CN, VN, US) *", true],
                      ["postcode", "Mã bưu điện *", true],
                      ["province", "Tỉnh / Bang *", true],
                      ["city", "Thành phố *", true],
                      ["address", "Địa chỉ chi tiết *", true],
                      ["company", "Công ty", false],
                      ["email", "Email", false],
                    ] as const
                  ).map(([field, label, req]) => {
                    const hasAnyManual = Boolean(gkeValues.shipperInfo && Object.values(gkeValues.shipperInfo).some((val) => typeof val === "string" && val.trim()));
                    return (
                      <label className={`grid gap-1 text-xs font-medium text-[#4a4a4a] ${field === "address" ? "sm:col-span-2" : ""}`} key={field}>
                        {label}
                        <input
                          autoComplete="off"
                          className="h-8 rounded border border-[#c9cccf] bg-white px-2.5 text-xs"
                          required={req && hasAnyManual}
                          value={gkeValues.shipperInfo?.[field] ?? ""}
                          onChange={(e) => updateGkeShipperInfo(field, e.target.value)}
                        />
                      </label>
                    );
                  })}
                </div>
              </details>
            )}
            <a className="w-fit text-xs font-medium text-[#004c3f] underline underline-offset-2 hover:text-[#004c3f]" href="https://www.gkelogistics.com/contact" rel="noreferrer" target="_blank">
              Liên hệ GKE để xin Service Code và Shipper Address Number
            </a>
            <label className="flex items-center gap-2.5 border-t border-[#e1e3e5] pt-4 text-xs font-semibold text-[#202223]">
              <input checked={gkeValues.liveEnabled} className="h-4 w-4" onChange={(e) => setGkeValues((v) => ({ ...v, liveEnabled: e.target.checked }))} type="checkbox" />
              Bật gửi request trực tiếp tới GKE
            </label>
            {gkeValues.liveEnabled && <WarningBox message="Khi bật, thao tác tạo vận đơn sẽ gửi đơn tới GKE. Chỉ bật sau khi xác nhận môi trường và thông tin tài khoản." variant="danger" />}
            {error && <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>}
          </div>
        ) : (
          <div className="grid gap-4 px-6 py-5">
          <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
            Customer No *
            <input
              autoComplete="off"
              className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] transition-colors"
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  customerNo: event.target.value,
                }))
              }
              required
              value={values.customerNo}
            />
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
            API Secret *
            <span className="flex">
              <input
                autoComplete="off"
                className="h-9 min-w-0 flex-1 rounded-l-md border border-r-0 border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] transition-colors"
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    apiSecret: event.target.value,
                  }))
                }
                required
                spellCheck={false}
                type={showSecret ? "text" : "password"}
                value={values.apiSecret}
              />
              <button
                className="inline-flex h-9 items-center gap-1.5 rounded-r-md border border-[#c9cccf] bg-[#f6f6f7] px-3 text-xs font-medium text-[#4a4a4a] hover:bg-[#f1f2f4] transition-colors"
                onClick={() => setShowSecret((value) => !value)}
                type="button"
              >
                {showSecret ? (
                  <EyeOff className="h-4 w-4" aria-hidden />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden />
                )}
                {showSecret ? "Ẩn" : "Hiện"}
              </button>
            </span>
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
            Base URL
            <input
              autoComplete="off"
              className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] transition-colors"
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  baseUrl: event.target.value,
                }))
              }
              value={values.baseUrl}
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Ngôn ngữ
              <select
                className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#4a4a4a] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    lang: event.target.value,
                  }))
                }
                value={values.lang}
              >
                <option value="en-US">en-US</option>
                <option value="zh-CN">zh-CN</option>
              </select>
            </label>

            <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
              Đơn vị kích thước
              <select
                className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#4a4a4a] focus:border-[#008060] focus:ring-1 focus:ring-[#008060]"
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    sizeUnit: event.target.value as "cm" | "inch",
                  }))
                }
                value={values.sizeUnit}
              >
                <option value="cm">cm</option>
                <option value="inch">inch</option>
              </select>
            </label>
          </div>

          <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
            Mã phương thức vận chuyển (Shipping Method)
            <input
              autoComplete="off"
              className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] transition-colors"
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  shippingMethodCode: event.target.value,
                }))
              }
              value={values.shippingMethodCode}
            />
          </label>

          <label className="grid gap-1.5 text-xs font-semibold text-[#4a4a4a]">
            Mã nguồn (Source Code)
            <input
              autoComplete="off"
              className="h-9 rounded-md border border-[#c9cccf] bg-white px-3 text-xs text-[#202223] focus:border-[#008060] focus:ring-1 focus:ring-[#008060] transition-colors"
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  sourceCode: event.target.value,
                }))
              }
              value={values.sourceCode}
            />
          </label>

          <div className="border-t border-[#e1e3e5] pt-4">
            <label className="flex items-center gap-2.5 text-xs font-semibold text-[#202223] cursor-pointer">
              <input
                checked={values.liveEnabled}
                className="h-4 w-4 rounded border-[#c9cccf] text-[#008060] focus:ring-[#008060]"
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    liveEnabled: event.target.checked,
                  }))
                }
                type="checkbox"
              />
              Bật chế độ Live (gọi trực tiếp carrier)
            </label>
            {values.liveEnabled ? (
              <div className="mt-3">
                <WarningBox
                  message="CẢNH BÁO LIVE MODE: Đơn hàng sẽ được gửi trực tiếp đến hệ thống YunExpress OMS thật. Chỉ bật sau khi credentials đã được xác thực an toàn."
                  variant="danger"
                />
              </div>
            ) : null}
          </div>

          {error ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          ) : null}
        </div>
      )}

        <div className="flex justify-end gap-3 border-t border-[#e1e3e5] bg-[#f6f6f7] px-6 py-3.5">
          <button
            className="h-9 rounded-md border border-[#c9cccf] bg-white px-4 text-xs font-semibold text-[#4a4a4a] hover:bg-[#f6f6f7] shadow-sm transition-colors"
            disabled={isPending}
            onClick={onCancel}
            type="button"
          >
            Hủy
          </button>
          <button
            className="h-9 rounded-md bg-[#008060] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#006e52] disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
            disabled={isPending}
            type="submit"
          >
            {isPending ? "Đang lưu..." : "Lưu cấu hình"}
          </button>
        </div>
      </form>
    </div>
  );
}
