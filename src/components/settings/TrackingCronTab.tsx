"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, getErrorMessage, type ApiSuccessEnvelope } from "@/lib/api/base";

type Control = { config: { enabled: boolean; intervalMinutes: number; runRequestedAt?: string }; lastRun: null | { startedAt: string; finishedAt?: string; httpStatus?: number; outcome: string; attempted?: number; synced?: number; failed?: number; matched?: number; updated?: number; created?: number; failedAccounts?: number; reviewRequired?: number; metricsVersion?: number; source?: string; selectionPolicy?: string; unprocessedRecords?: { orderId: string; shipmentCode: string; reason: string }[] } };
const options = [[15, "15 phút"], [30, "30 phút"], [60, "1 giờ"], [120, "2 giờ"], [360, "6 giờ"], [720, "12 giờ"], [1440, "24 giờ"]] as const;

export function TrackingCronTab() {
  const [data, setData] = useState<Control | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async (initialize = false) => {
    const response = await apiFetch<ApiSuccessEnvelope<Control>>("/api/tenants/current/tracking-cron");
    setData(response.data); if (initialize) { setEnabled(response.data.config.enabled); setIntervalMinutes(response.data.config.intervalMinutes); }
  }, []);
  useEffect(() => { void load(true).catch((e) => setError(getErrorMessage(e))); const timer = window.setInterval(() => { void load().catch((e) => setError(getErrorMessage(e))); }, 5000); return () => window.clearInterval(timer); }, [load]);
  async function submit(method: "PATCH" | "POST") {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await apiFetch<ApiSuccessEnvelope<Control>>("/api/tenants/current/tracking-cron", { method, ...(method === "PATCH" ? { body: JSON.stringify({ enabled, intervalMinutes }) } : {}) });
      setData(response.data);
      if (method === "PATCH") setMessage("Đã lưu cấu hình.");
    } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
  }
  const last = data?.lastRun;
  const skippedCount = last?.unprocessedRecords?.filter((item) => item.reason.startsWith("Bỏ qua:") || item.reason.startsWith("Bỏ qua bản ghi cũ")).length ?? 0;
  const needsReview = last?.unprocessedRecords?.filter((item) => !item.reason.startsWith("Bỏ qua:") && !item.reason.startsWith("Bỏ qua bản ghi cũ"));
  const pending = !!data?.config.runRequestedAt && (!last || Date.parse(data.config.runRequestedAt) > Date.parse(last.startedAt));
  return <div className="max-w-4xl space-y-5">
    <div><h2 className="text-lg font-semibold text-slate-900">Cron đồng bộ Viettel Post</h2><p className="mt-1 text-sm text-slate-600">Tự động lấy trạng thái vận đơn từ tài khoản Viettel Post mặc định theo chu kỳ.</p></div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
    {(pending || last?.outcome === "running") && <div role="status" className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-700">{pending ? "Đã yêu cầu chạy, đang chờ bắt đầu." : "Đang đồng bộ dữ liệu Viettel."}</div>}
    {message && !pending && last?.outcome !== "running" && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{message}</div>}
    {!data && !error && <p className="text-sm text-slate-500">Đang tải cấu hình...</p>}
    {data && <>
      <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
        <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Bật đồng bộ tự động</label>
        <label className="block text-sm font-medium">Chu kỳ đồng bộ<select className="mt-2 block w-48 rounded-md border border-slate-300 bg-white px-3 py-2" value={intervalMinutes} onChange={(e) => setIntervalMinutes(Number(e.target.value))}>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <div className="flex flex-wrap gap-3"><button disabled={busy} onClick={() => void submit("PATCH")} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Lưu cấu hình</button><button disabled={busy || !data.config.enabled} onClick={() => void submit("POST")} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">Chạy đồng bộ ngay</button></div>
      </section>
      <section className="rounded-lg border border-slate-200 bg-white p-5"><div className="flex items-center justify-between"><h3 className="font-semibold">Lần chạy gần nhất</h3></div>{last ? <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">Bắt đầu</dt><dd>{new Date(last.startedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</dd></div><div><dt className="text-slate-500">Kết quả yêu cầu</dt><dd>{last.outcome === "success" ? "Hoàn tất" : last.outcome === "running" ? "Đang chạy" : "Thất bại"}{last.httpStatus ? ` (HTTP ${last.httpStatus})` : ""}</dd></div>{last.metricsVersion !== 2 ? <div className="sm:col-span-2 text-amber-700">Lượt cũ chưa phân biệt số khớp và số cập nhật. Chạy lại để xem số liệu chính xác.</div> : <>{last.source === "batch" ? <><div><dt className="text-slate-500">Bản ghi Viettel nhận được</dt><dd className="font-medium">{last.attempted ?? "—"}</dd></div><div><dt className="text-slate-500">Bản ghi đã xử lý / bỏ qua / cần kiểm tra</dt><dd className="font-medium">{last.attempted !== undefined && last.unprocessedRecords ? Math.max(0, last.attempted - last.unprocessedRecords.length) : "—"} / {last.unprocessedRecords ? skippedCount : "—"} / {needsReview?.length ?? "—"}</dd></div><div><dt className="text-slate-500">Vận đơn Fulfillment khớp</dt><dd className="font-medium">{last.matched ?? "—"}</dd></div><div><dt className="text-slate-500">Vận đơn cập nhật / tạo mới</dt><dd className="font-medium">{last.updated ?? "—"} / {last.created ?? "—"}</dd></div><p className="sm:col-span-2 text-slate-500">Số vận đơn khớp được đếm riêng: một bản ghi Viettel có thể khớp nhiều vận đơn Fulfillment.</p></> : <div><dt className="text-slate-500">Đã kiểm tra / đồng bộ / lỗi</dt><dd>{last.attempted ?? "—"} / {last.synced ?? "—"} / {last.failed ?? "—"}</dd></div>}<div className="sm:col-span-2 text-slate-500">{last.selectionPolicy === "latest_in_page" ? "Lấy tối đa 50 bản ghi để xử lý, bỏ qua đơn đã có tracking và kiểm tra bản ghi mới nhất của từng đơn. Bản ghi chưa xác minh được sẽ được bỏ qua." : last.source === "batch" ? "Lấy tối đa 200 bản ghi đầu tiên từ Viettel mỗi lượt." : "Lượt này dùng phương án đồng bộ dự phòng."} {last.selectionPolicy !== "latest_in_page" && `Đối soát: ${last.failedAccounts ?? "—"} tài khoản lỗi, ${last.reviewRequired ?? "—"} cần kiểm tra.`}</div></>}</dl> : <p className="mt-3 text-sm text-slate-500">Chưa có kết quả được ghi nhận.</p>}{last?.source === "batch" && (last.unprocessedRecords ? <div className="mt-5 border-t border-slate-200 pt-4"><h4 className="font-semibold">Bản ghi cần kiểm tra ({needsReview?.length ?? 0})</h4>{needsReview?.length ? <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="text-slate-500"><th className="pb-2 pr-4">Mã đơn</th><th className="pb-2 pr-4">Mã vận đơn Viettel</th><th className="pb-2">Lý do</th></tr></thead><tbody>{needsReview.map((item, index) => <tr key={`${item.orderId}-${item.shipmentCode}-${index}`} className="border-t border-slate-100"><td className="py-2 pr-4">{item.orderId || "—"}</td><td className="py-2 pr-4">{item.shipmentCode || "—"}</td><td className="py-2">{item.reason}</td></tr>)}</tbody></table></div> : <p className="mt-2 text-sm text-slate-500">Không có bản ghi cần kiểm tra.</p>}</div> : <p className="mt-4 text-sm text-slate-500">Chạy đồng bộ lại để xem chi tiết bản ghi chưa xử lý.</p>)}</section>
    </>}
  </div>;
}
