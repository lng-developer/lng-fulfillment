"use client";

import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { ApiError, apiFetch, getErrorMessage, type ApiSuccessEnvelope } from "@/lib/api/base";
import type { TwinklprintOrderInput, TwinklprintSubmission } from "@/shared/twinklprint";
import type { OrderDetail } from "@/types/orders";

type OrderState = {
  accounts: Array<{ id: string; displayName: string; isDefault: boolean }>;
  canCreate: boolean;
  requiredAccountId: string | null;
  submission: TwinklprintSubmission | null;
};
type Preflight = { reference: string; itemCount: number; liveEnabled: boolean };

const submissionLabels: Record<TwinklprintSubmission["state"], string> = {
  sending: "Đang gửi hoặc chờ đối soát",
  created: "Đã tạo trên Twinklprint",
  needs_review: "Cần đối soát",
  rejected: "Chưa tạo đơn",
};

const fieldClass = "h-9 min-w-0 rounded border border-slate-300 bg-white px-2";
const buttonClass = "rounded border border-slate-300 bg-white px-3 py-2 font-medium hover:bg-slate-100 disabled:opacity-50";

export function TwinklprintOrderPanel({ order, open: controlledOpen, onOpenChange, onChanged }: {
  order: OrderDetail;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onChanged?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const open = controlledOpen ?? expanded;
  const setOpen = onOpenChange ?? setExpanded;
  return (
    <section className="rounded border border-slate-200 bg-white p-3 text-xs">
      <button type="button" aria-expanded={open} className="font-semibold text-slate-800" onClick={() => setOpen(!open)}>
        {open ? "Ẩn Twinklprint" : "Twinklprint"}
      </button>
      {open ? <TwinklprintOrderForm order={order} onChanged={onChanged} submissionOnly /> : null}
    </section>
  );
}

export function TwinklprintOrderForm({ order, onChanged, onBusyChange, renderLayout, submissionOnly = false }: {
  order: OrderDetail;
  onChanged?: (submission?: TwinklprintSubmission) => void;
  onBusyChange?: (busy: boolean) => void;
  renderLayout?: (content: ReactNode, actions: ReactNode) => ReactNode;
  submissionOnly?: boolean;
}) {
  const [state, setState] = useState<OrderState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shippingMode, setShippingMode] = useState("vendor");
  const [preview, setPreview] = useState<Preflight | null>(null);
  const [reload, setReload] = useState(0);
  const formId = useId();
  const path = `/api/orders/${encodeURIComponent(order.id)}/twinklprint`;
  const showCreateForm = !submissionOnly && state?.canCreate === true;

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<ApiSuccessEnvelope<OrderState>>(path, { signal: controller.signal })
      .then((response) => setState(response.data))
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, [path, reload]);

  function updateBusy(value: boolean) {
    setBusy(value);
    onBusyChange?.(value);
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !showCreateForm) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const input: TwinklprintOrderInput = {
      carrierAccountId: field("carrierAccountId") || state?.accounts.find((account) => account.id === state.requiredAccountId)?.id || "",
      shippingMethod: field("shippingMethod"),
      labelLink: field("labelLink"),
      items: order.items.map(({ id }) => ({
        orderItemId: id,
        sku: field(`${id}-sku`),
        printTech: field(`${id}-printTech`),
        frontSlot: field(`${id}-frontSlot`),
        frontMockupSlot: field(`${id}-frontMockupSlot`),
        frontSize: field(`${id}-frontSize`),
        backSlot: field(`${id}-backSlot`),
        backMockupSlot: field(`${id}-backMockupSlot`),
        backSize: field(`${id}-backSize`),
      })),
    };
    if (input.carrierAccountId) {
      await submit("create", input);
      return;
    }

    setPreview(null);
    setError(null);
    updateBusy(true);
    try {
      const response = await apiFetch<ApiSuccessEnvelope<{ preflight: Preflight }>>(path, {
        method: "POST", body: JSON.stringify({ ...input, action: "preflight" }),
      });
      setPreview(response.data.preflight);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      updateBusy(false);
    }
  }

  async function submit(action: "create" | "sync", input?: TwinklprintOrderInput) {
    if (busy) return;
    setError(null);
    updateBusy(true);
    try {
      const response = await apiFetch<ApiSuccessEnvelope<{ submission: TwinklprintSubmission }>>(path, {
        method: "POST", body: JSON.stringify({ ...input, action }),
      });
      const { submission } = response.data;
      setState((current) => current && {
        ...current,
        submission,
        canCreate: submission.state === "rejected",
        requiredAccountId: current.requiredAccountId ?? input?.carrierAccountId ?? null,
      });
      setPreview(null);
      onChanged?.(submission);
    } catch (failure) {
      setError(errorMessage(failure));
      if (action === "create") {
        setPreview(null);
        setReload((value) => value + 1);
        onChanged?.();
      }
    } finally {
      updateBusy(false);
    }
  }

  const content = (
    <div className="grid gap-3 text-xs text-slate-700">
      {error ? <p role="alert" className="text-rose-700">{error}</p> : null}
      {!state && !error ? <p role="status">Đang tải dữ liệu Twinklprint…</p> : null}
      {!state && error ? <button type="button" className={`${buttonClass} justify-self-start`} onClick={() => { setError(null); setReload((value) => value + 1); }}>Tải lại</button> : null}
      {state?.submission ? (
        <div className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3">
          <p role="status"><strong>{submissionLabels[state.submission.state]}</strong> · {state.submission.reference}</p>
          {state.submission.vendorStatus ? <p>Trạng thái Twinklprint {state.submission.vendorStatus}</p> : null}
          {state.submission.estimatedCost !== null ? <p>Chi phí Twinklprint báo {state.submission.estimatedCost}</p> : null}
          {state.submission.message ? <p>{state.submission.message}</p> : null}
          {state.submission.state !== "rejected" && state.accounts.some((account) => account.id === state.requiredAccountId) ? (
            <button type="button" className={`${buttonClass} justify-self-start`} disabled={busy} onClick={() => void submit("sync")}>
              Đối soát Twinklprint
            </button>
          ) : null}
        </div>
      ) : null}
      {state && !state.canCreate && !state.submission && !submissionOnly ? <p>Đơn phải ở trạng thái Chờ sản xuất / QC hoặc Sẵn sàng ship để gửi Twinklprint.</p> : null}
      {submissionOnly && state?.canCreate ? <p>Mở Ship → Twinklprint để gửi lại đơn.</p> : null}
      {submissionOnly && state && !state.submission ? <p>Đơn này chưa được gửi sang Twinklprint.</p> : null}
      {showCreateForm && !state.accounts.length ? (
        <p>
          {state.requiredAccountId ? "Tài khoản Twinklprint đã dùng cho đơn này hiện không hoạt động." : "Bạn có thể kiểm tra dữ liệu ngay. Để gửi đơn, thêm tài khoản Twinklprint trong "}
          {!state.requiredAccountId ? <a className="font-medium text-[#008060] underline" href="/settings">Cài đặt → Carrier Accounts</a> : null}
        </p>
      ) : null}
      {showCreateForm ? (
        <form id={formId} className="grid gap-3" onSubmit={submitOrder} onChange={() => setPreview(null)}>
          <fieldset disabled={busy} className="grid min-w-0 gap-3">
            <div className="grid gap-3 md:grid-cols-3">
              {state.accounts.length ? (
                <label className="grid gap-1">Tài khoản Twinklprint
                  <select name="carrierAccountId" required disabled={Boolean(state.requiredAccountId)} key={state.requiredAccountId ?? "new"}
                    className={fieldClass} defaultValue={state.requiredAccountId ?? state.accounts.find((account) => account.isDefault)?.id ?? state.accounts[0].id}>
                    {state.accounts.map((account) => <option key={account.id} value={account.id}>{account.displayName}</option>)}
                  </select>
                </label>
              ) : null}
              <label className="grid gap-1">Giao hàng
                <select className={fieldClass} value={shippingMode} onChange={(event) => setShippingMode(event.target.value)}>
                  <option value="vendor">Twinklprint giao</option>
                  <option value="label">Dùng nhãn có sẵn</option>
                </select>
              </label>
              {shippingMode === "vendor" ? (
                <label className="grid gap-1">Dịch vụ giao hàng
                  <input className={fieldClass} name="shippingMethod" maxLength={100} placeholder="Standard" required />
                </label>
              ) : (
                <label className="grid gap-1">URL nhãn PDF
                  <input className={fieldClass} name="labelLink" type="url" maxLength={4096} required />
                </label>
              )}
            </div>
            {order.items.map((item) => {
              const slots = Object.keys(item.fulfillmentFiles);
              return (
                <fieldset className="grid min-w-0 gap-2 rounded border border-slate-200 p-2" key={item.id}>
                  <legend className="px-1 font-semibold">{item.title ?? item.name ?? item.sku ?? "Sản phẩm"} × {item.quantity}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-1">SKU Twinklprint
                      <input className={fieldClass} name={`${item.id}-sku`} placeholder={item.sku ?? undefined} maxLength={50} required />
                    </label>
                    <label className="grid gap-1">Kỹ thuật in
                      <input className={fieldClass} name={`${item.id}-printTech`} placeholder="DTG Print" maxLength={100} required />
                    </label>
                  </div>
                  {!slots.length ? <p className="text-rose-700">Sản phẩm chưa có file Fulfillment.</p> : null}
                  <PrintSide itemId={item.id} side="front" label="Mặt trước" slots={slots} />
                  <PrintSide itemId={item.id} side="back" label="Mặt sau" slots={slots} />
                </fieldset>
              );
            })}
          </fieldset>
          {preview ? (
            <div className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3">
              <p role="status">{preview.reference} · {preview.itemCount} dòng sản phẩm đã kiểm tra.</p>
            </div>
          ) : null}
        </form>
      ) : null}
    </div>
  );

  const actions = showCreateForm ? (
    <Button variant="primary" type="submit" form={formId} isLoading={busy}
      disabled={!order.items.length || order.items.some((item) => !Object.keys(item.fulfillmentFiles).length)}>
      {state.accounts.length ? "Tạo đơn Twinklprint" : "Kiểm tra dữ liệu"}
    </Button>
  ) : null;

  return renderLayout ? renderLayout(content, actions) : <div className="mt-3">{content}</div>;
}

function PrintSide({ itemId, side, label, slots }: { itemId: string; side: "front" | "back"; label: string; slots: string[] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="grid gap-1">{label} · File in
        <select name={`${itemId}-${side}Slot`} className={fieldClass}>
          <option value="">Chọn file in</option>
          {slots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
        </select>
      </label>
      <label className="grid gap-1">{label} · Mockup
        <select name={`${itemId}-${side}MockupSlot`} className={fieldClass}>
          <option value="">Chọn mockup nếu có</option>
          {slots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
        </select>
      </label>
      <label className="grid gap-1">{label} · Khổ in
        <input name={`${itemId}-${side}Size`} className={fieldClass} maxLength={100} placeholder="14x16" />
      </label>
    </div>
  );
}

function errorMessage(error: unknown) {
  return error instanceof ApiError && error.status === 400 ? error.message : getErrorMessage(error);
}
