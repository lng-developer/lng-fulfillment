export type VpSubmission = { reference: string; attempt: number; carrierAccountId: string };
export type VpSubmissionHistory = { carrierCode: string | null; carrierShipmentId: string | null; status: string; metadata?: unknown };
export function readVpSubmission(metadata: unknown): VpSubmission | null {
  const value = (metadata as { vpSubmission?: VpSubmission } | null)?.vpSubmission;
  return value && typeof value.reference === "string" && Number.isSafeInteger(value.attempt) && value.attempt > 0 && typeof value.carrierAccountId === "string" ? value : null;
}
export function nextVpSubmission(externalOrderId: string, metadata: unknown, shipments: VpSubmissionHistory[], carrierAccountId: string): VpSubmission {
  const cancelled = shipments.filter(s => s.carrierCode === "VIETTEL_POST" && s.carrierShipmentId && s.status === "CANCELLED");
  const completedAttempt = Math.max(0, ...cancelled.map(s => readVpSubmission(s.metadata)?.attempt ?? 1));
  const pending = [readVpSubmission(metadata), ...shipments.map(s => readVpSubmission(s.metadata))]
    .filter((s): s is VpSubmission => Boolean(s)).sort((a, b) => b.attempt - a.attempt)[0];
  if (pending && pending.attempt > completedAttempt) return pending;
  const attempt = completedAttempt + 1;
  return { reference: attempt === 1 ? externalOrderId : `${externalOrderId}-R${attempt}`, attempt, carrierAccountId };
}

export function hasFreshVpSubmission(metadata: unknown, now = Date.now()): boolean {
  const meta = metadata as { vpSubmissionInFlight?: boolean; vpSubmissionStartedAt?: string } | null;
  if (!meta?.vpSubmissionInFlight) return false;
  const started = Date.parse(meta.vpSubmissionStartedAt ?? "");
  return !Number.isFinite(started) || now - started < 10 * 60_000;
}
