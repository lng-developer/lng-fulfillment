export function currentTrackingNumber(
  shipment?: { status?: string | null; trackingNumber?: string | null } | null,
) {
  return shipment?.status === "CANCELLED" ? null : shipment?.trackingNumber ?? null;
}
