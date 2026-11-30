import { AppError } from "@/shared/errors";
import { readVpSubmission } from "@/shared/vp-submission";
export async function verifyVpResetClaim(metadata: unknown, lookup: (accountId: string) => Promise<Array<{ status: number; id?: string; shipmentCode?: string; orderReferenceId?: string }>>, now = Date.now(), localIdentities: string[] = []) {
  const meta = metadata as { vpSubmissionInFlight?: boolean; vpSubmissionStartedAt?: string } | null;
  if (!meta?.vpSubmissionInFlight) return;
  const started = Date.parse(meta.vpSubmissionStartedAt ?? "");
  const submission = readVpSubmission(metadata);
  if (!submission || !Number.isFinite(started) || now - started < 10 * 60_000) throw new AppError("CONFLICT", "Đơn đang gửi VP. Không reset khi request còn chạy; nếu tiến trình bị ngắt, đối soát lại sau 10 phút.", 409);
  const remote = await lookup(submission.carrierAccountId);
  if (remote.some(s => s.orderReferenceId === submission.reference && !localIdentities.includes(s.id ?? "") && !localIdentities.includes(s.shipmentCode ?? ""))) throw new AppError("CONFLICT", "Đồng bộ VP trước để khôi phục lịch sử của lần gửi bị ngắt, rồi reset nếu cần.", 409);
  if (remote.some(s => s.status !== 7)) throw new AppError("CONFLICT", "VP vẫn có vận đơn chưa hủy. Đồng bộ VP để khôi phục trước khi reset.", 409);
}
