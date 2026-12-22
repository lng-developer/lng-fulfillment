"use client";

import { AlertTriangle, CheckCircle, ExternalLink } from "lucide-react";
import type React from "react";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { getErrorMessage } from "@/lib/api/base";
import { confirmOrderShipped } from "@/lib/api/orders";
import { toastError, toastSuccess } from "@/lib/toast";
import { calculateShipmentCostEstimate } from "@/modules/shipment-cost/estimate";
import type { OrderDetail, OrderListItem } from "@/types/orders";
import { getOrderTrackingNumber } from "./presenters/orderPresenter";

export function ConfirmShipModal({
  order,
  detail,
  onClose,
  onSuccess,
}: {
  order: OrderListItem;
  detail: OrderDetail | null;
  onClose: () => void;
  onSuccess: (result: Awaited<ReturnType<typeof confirmOrderShipped>>) => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [weightKg, setWeightKg] = useState("");
  const [lengthCm, setLengthCm] = useState("");
  const [widthCm, setWidthCm] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const latestShipment = detail?.shipments?.[0] ?? null;
  const labelUrl = order.labelUrl ?? order.latestLabelUrl ?? latestShipment?.labelUrl ?? null;
  const trackingNumber = getOrderTrackingNumber(order, detail);
  const actualPackage = useMemo(() => {
    const parsed = {
      weightKg: Number(weightKg),
      lengthCm: Number(lengthCm),
      widthCm: Number(widthCm),
      heightCm: Number(heightCm),
    };

    if (
      Object.values(parsed).some((value) => !Number.isFinite(value) || value <= 0)
    ) {
      return null;
    }

    return parsed;
  }, [heightCm, lengthCm, weightKg, widthCm]);
  const estimate = useMemo(() => {
    if (!actualPackage) {
      return null;
    }

    try {
      return calculateShipmentCostEstimate({
        actualWeightKg: actualPackage.weightKg,
        lengthCm: actualPackage.lengthCm,
        widthCm: actualPackage.widthCm,
        heightCm: actualPackage.heightCm,
        countryCode: order.destinationCountry,
        shippingMethodCode:
          order.shipMappingPreview?.shippingMethodCode ?? order.shippingService,
      });
    } catch {
      return null;
    }
  }, [actualPackage, order.destinationCountry, order.shipMappingPreview, order.shippingService]);

  const closeIfAllowed = useCallback(() => {
    if (!isSubmitting) {
      onClose();
    }
  }, [isSubmitting, onClose]);

  async function handleConfirm() {
    if (isSubmitting || !actualPackage) {
      return;
    }

    setIsSubmitting(true);
    const openedWindow = labelUrl
      ? window.open(labelUrl, "_blank", "noopener,noreferrer")
      : null;
    onClose();

    try {
      const result = await confirmOrderShipped(order.id, actualPackage);
      const openUrl = result.labelUrl ?? labelUrl;
      if (openUrl && !openedWindow) {
        window.open(openUrl, "_blank", "noopener,noreferrer");
      }
      toastSuccess("Order marked as shipped.");
      onSuccess(result);
    } catch (error) {
      toastError(getErrorMessage(error));
    }
  }

  return (
    <Modal
      disabled={isSubmitting}
      footer={
        <>
          <Button disabled={isSubmitting} onClick={onClose} variant="secondary">
            Cancel
          </Button>
          <Button
            disabled={isSubmitting || !actualPackage}
            isLoading={isSubmitting}
            onClick={handleConfirm}
            variant="primary"
          >
            Confirm and open label
          </Button>
        </>
      }
      icon={
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#aee9d1] text-[#008060]">
          <CheckCircle className="h-4 w-4" aria-hidden />
        </span>
      }
      onClose={closeIfAllowed}
      size="md"
      subtitle="Enter actual package data before marking this order as SHIPPED."
      title="Confirm shipment completed?"
    >
      <div className="grid gap-3 text-xs">
        <InfoRow label="Order #" mono value={order.orderNumber ?? order.externalOrderId} />
        <InfoRow label="Tracking #" mono value={trackingNumber ?? "-"} />
        <InfoRow
          label="Label"
          value={
            labelUrl ? (
              <span className="inline-flex items-center gap-1 text-[#004c3f]">
                Available <ExternalLink className="h-3 w-3" aria-hidden />
              </span>
            ) : (
              <span className="text-[#594300]">Not available</span>
            )
          }
        />
        <div className="grid grid-cols-2 gap-2 border-t border-[#e1e3e5] pt-3">
          <NumberField
            label="Actual weight (kg)"
            onChange={setWeightKg}
            placeholder="0.10"
            value={weightKg}
          />
          <NumberField
            label="Length (cm)"
            onChange={setLengthCm}
            placeholder="5"
            value={lengthCm}
          />
          <NumberField
            label="Width (cm)"
            onChange={setWidthCm}
            placeholder="5"
            value={widthCm}
          />
          <NumberField
            label="Height (cm)"
            onChange={setHeightCm}
            placeholder="2"
            value={heightCm}
          />
        </div>
        <div className="rounded-lg border border-[#e1e3e5] bg-[#f6f6f7] p-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#6d7175]">
            Estimated shipping cost
          </div>
          {estimate ? (
            <div className="grid gap-1.5">
              <InfoRow
                label="Volumetric weight"
                value={`${estimate.volumetricWeightKg.toFixed(3)} kg`}
              />
              <InfoRow
                label="Chargeable weight"
                value={`${estimate.chargeableWeightKg.toFixed(3)} kg`}
              />
              <InfoRow
                label="Estimated fee"
                value={
                  estimate.estimatedFee !== null
                    ? formatVnd(estimate.estimatedFee)
                    : "No rate found"
                }
              />
              {estimate.volumetricBracketWarning ? (
                <div className="mt-2 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  <AlertTriangle
                    aria-hidden
                    className="mt-0.5 h-3.5 w-3.5 flex-shrink-0"
                  />
                  <div>
                    <div className="font-semibold">
                      Volumetric weight may increase the fee bracket.
                    </div>
                    <div className="mt-0.5 leading-relaxed">
                      Volume is only{" "}
                      {formatKgDelta(
                        estimate.volumetricBracketWarning.volumetricWeightKg -
                          estimate.volumetricBracketWarning.actualWeightKg,
                      )}{" "}
                      above actual weight, but billing moves from{" "}
                      {formatKgDelta(
                        estimate.volumetricBracketWarning.actualWeightBracketKg,
                      )}{" "}
                      to{" "}
                      {formatKgDelta(
                        estimate.volumetricBracketWarning.chargeableWeightBracketKg,
                      )}
                      . Potential saving:{" "}
                      <span className="font-semibold">
                        {formatWarningMoney(
                          estimate.volumetricBracketWarning.estimatedPotentialSaving,
                          estimate.volumetricBracketWarning.estimatedCurrency,
                        )}
                      </span>
                      . Check dimensions if the package can be measured smaller.
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-[#6d7175]">
              Enter actual weight and dimensions to calculate the estimate.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}

function NumberField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="grid gap-1">
      <span className="text-[11px] font-medium text-[#4a4a4a]">{label}</span>
      <input
        className="h-9 rounded-lg border border-[#c9cccf] bg-white px-2.5 text-xs text-[#202223] outline-none transition-colors focus:border-[#008060] focus:ring-2 focus:ring-[#008060]/15"
        min="0"
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        step="0.01"
        type="number"
        value={value}
      />
    </label>
  );
}

function formatVnd(value: number) {
  return new Intl.NumberFormat("vi-VN", {
    currency: "VND",
    maximumFractionDigits: 0,
    style: "currency",
  }).format(value);
}

function formatKgDelta(value: number) {
  return `${value.toFixed(3)} kg`;
}

function formatWarningMoney(value: number, currency: string) {
  if (currency === "VND") {
    return formatVnd(value);
  }

  return `${new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
  }).format(value)} ${currency}`;
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#f1f2f4] py-2 last:border-b-0">
      <span className="text-[#6d7175]">{label}</span>
      <span className={mono ? "text-right font-mono text-[11px] text-[#202223]" : "text-right text-[#202223]"}>
        {value}
      </span>
    </div>
  );
}
