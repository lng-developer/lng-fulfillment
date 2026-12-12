import {
  createTwinklprintAdapter,
  TwinklprintRequestError,
  type TwinklprintPayload,
  type TwinklprintRemoteOrder,
} from "@/integrations/twinklprint/adapter";
import { getCarrierCredentialRuntimeStatus, listCarrierAccounts, resolveCarrierRuntimeCredentials } from "@/modules/carrier";
import { AppError } from "@/shared/errors";
import { isTwinklprintCreateOrderStatus, TWINKLPRINT, type TwinklprintSubmission } from "@/shared/twinklprint";
import { buildTwinklprintPayload } from "./twinklprint-mapping";
import { finishTwinklprintSubmission, getTwinklprintOrder, startTwinklprintSubmission } from "./twinklprint-repository";

type Order = NonNullable<Awaited<ReturnType<typeof getTwinklprintOrder>>>;
type Attempt = Order["shipments"][number];
type Adapter = ReturnType<typeof createTwinklprintAdapter>;

const REVIEW_MESSAGE = "Chưa xác minh được đơn Twinklprint. Đối soát lại bằng mã đơn đã lưu.";
const LOOKUP_GRACE_MS = 60_000;

export async function readTwinklprintOrder(tenantId: string, orderId: string) {
  const order = await getOrder(tenantId, orderId);
  const attempt = order.shipments[0];
  const accounts = (await listCarrierAccounts(tenantId)).filter((account) =>
    account.carrierCode === TWINKLPRINT && account.status === "ACTIVE" &&
    (!attempt?.carrierAccountId || account.id === attempt.carrierAccountId),
  );
  return {
    accounts: accounts.map(({ id, displayName, isDefault }) => ({ id, displayName, isDefault })),
    canCreate: isTwinklprintCreateOrderStatus(order.status) && (!attempt || attempt.status === "FAILED_CREATE"),
    requiredAccountId: attempt?.carrierAccountId ?? null,
    submission: attempt ? toSubmission(orderId, attempt) : null,
  };
}

export async function runTwinklprintOrderAction(tenantId: string, orderId: string, actorId: string, body: unknown) {
  const input = asRecord(body);
  const action = input.action;
  if (action !== "preflight" && action !== "create" && action !== "sync") {
    throw new AppError("VALIDATION_ERROR", "Thao tác Twinklprint không hợp lệ.", 400);
  }

  const order = await getOrder(tenantId, orderId);
  const reference = orderReference(orderId);
  const existing = order.shipments[0];
  if (action === "sync") {
    if (!existing?.carrierAccountId || !["CREATING", "CREATED", "EXCEPTION"].includes(existing.status)) {
      throw new AppError("CONFLICT", "Chưa có lần gửi Twinklprint để đối soát.", 409);
    }
    const { adapter } = await resolveAdapter(tenantId, existing.carrierAccountId);
    const result = await adapter.findOrder(reference).catch(() => {
      throw new AppError("CARRIER_ERROR", "Không thể tra cứu đơn Twinklprint lúc này.", 502);
    });
    if (!result) {
      const unresolved = existing.status === "CREATING" || existing.status === "EXCEPTION";
      if (unresolved && !existing.carrierShipmentId && Date.now() - existing.updatedAt.getTime() >= LOOKUP_GRACE_MS) {
        const saved = await finishTwinklprintSubmission({
          tenantId, orderId, actorId, previous: existing,
          ...rejected("Twinklprint chưa tìm thấy mã đơn. Có thể gửi lại bằng cùng mã và tài khoản đã lưu."),
        });
        return { submission: toSubmission(orderId, saved) };
      }
      throw new AppError("CONFLICT", "Chưa tìm thấy mã đơn trên Twinklprint. Hãy chờ rồi đối soát lại.", 409);
    }
    if (existing.carrierShipmentId && existing.carrierShipmentId !== result.vendorId) {
      throw new AppError("CONFLICT", "Chưa tìm thấy đơn Twinklprint khớp mã đã lưu.", 409);
    }
    const saved = await finishTwinklprintSubmission({ tenantId, orderId, actorId, previous: existing, ...created(result) });
    return { submission: toSubmission(orderId, saved) };
  }

  if (!isTwinklprintCreateOrderStatus(order.status) || (existing && existing.status !== "FAILED_CREATE")) {
    throw new AppError("CONFLICT", "Chỉ gửi Twinklprint khi đơn đang Chờ sản xuất / QC hoặc Sẵn sàng ship và chưa có lần gửi đang xử lý.", 409);
  }
  const accountId = typeof input.carrierAccountId === "string" ? input.carrierAccountId.trim() : "";
  if ((!accountId && action === "create") || accountId.length > 100) {
    throw new AppError("VALIDATION_ERROR", "Chọn tài khoản Twinklprint.", 400);
  }
  if (accountId && existing?.carrierAccountId && existing.carrierAccountId !== accountId) {
    throw new AppError("CONFLICT", "Lần gửi lại phải dùng tài khoản Twinklprint đã lưu.", 409);
  }
  const payload = buildTwinklprintPayload(order, reference, input);
  if (action === "preflight") {
    const liveEnabled = accountId
      ? (await getCarrierCredentialRuntimeStatus(tenantId, TWINKLPRINT, accountId)).liveEnabled
      : false;
    return { preflight: { reference, itemCount: payload.items.length, liveEnabled } };
  }
  const { adapter, liveEnabled } = await resolveAdapter(tenantId, accountId);
  if (!liveEnabled) {
    throw new AppError("CONFLICT", "Tài khoản Twinklprint chưa bật quyền tạo đơn.", 409);
  }

  const previous = await startTwinklprintSubmission({
    tenantId, orderId, actorId, carrierAccountId: accountId, orderUpdatedAt: order.updatedAt, orderStatus: order.status,
    items: order.items.map(({ id, quantity }) => ({ orderItemId: id, quantity })),
  });
  const result = await submitTwinklprintOrder(adapter, payload);
  const saved = await finishTwinklprintSubmission({ tenantId, orderId, actorId, previous, ...result });
  return { submission: toSubmission(orderId, saved) };
}

export async function submitTwinklprintOrder(adapter: Adapter, payload: TwinklprintPayload) {
  try {
    return created(await adapter.createOrder(payload));
  } catch (error) {
    const status = error instanceof TwinklprintRequestError ? error.status : null;
    if (status === 401 || status === 403) return rejected("Twinklprint từ chối token hoặc IP truy cập.");
    if (status === 429) return rejected("Twinklprint đã giới hạn tần suất. Chờ rồi thử lại.");

    const existing = await adapter.findOrder(payload.OrderId).catch(() => undefined);
    if (existing) return created(existing);
    if (status === 400 && existing === null) {
      return rejected("Twinklprint từ chối dữ liệu. Kiểm tra SKU, kỹ thuật in, khổ in và thông tin giao hàng.");
    }
    return { status: "EXCEPTION" as const, vendorStatus: null, estimatedCost: null, message: REVIEW_MESSAGE };
  }
}

function created(order: TwinklprintRemoteOrder) {
  return { ...order, status: "CREATED" as const, message: null };
}

function rejected(message: string) {
  return { status: "FAILED_CREATE" as const, vendorStatus: null, estimatedCost: null, message };
}

async function getOrder(tenantId: string, orderId: string) {
  const order = await getTwinklprintOrder(tenantId, orderId);
  if (!order) throw new AppError("NOT_FOUND", "Không tìm thấy đơn hàng.", 404);
  return order;
}

async function resolveAdapter(tenantId: string, accountId: string) {
  const credentials = await resolveCarrierRuntimeCredentials(tenantId, TWINKLPRINT, accountId);
  const token = credentials.payload.token;
  if (typeof token !== "string") throw new AppError("CARRIER_ERROR", "Thiếu token Twinklprint.", 503);
  return { adapter: createTwinklprintAdapter(token), liveEnabled: credentials.payload.liveEnabled === true };
}

function orderReference(orderId: string) {
  const reference = `TP-${orderId}`;
  if (!/^[A-Za-z0-9#_+.-]{1,64}$/.test(reference)) {
    throw new AppError("VALIDATION_ERROR", "Mã đơn không tương thích với Twinklprint.", 400);
  }
  return reference;
}

function toSubmission(orderId: string, attempt: Attempt): TwinklprintSubmission {
  const metadata = asRecord(asRecord(attempt.metadata).twinklprint);
  const vendorStatus = metadata.vendorStatus;
  const state = {
    CREATING: "sending", CREATED: "created", FAILED_CREATE: "rejected",
  } as const;
  return {
    reference: orderReference(orderId),
    state: attempt.status in state ? state[attempt.status as keyof typeof state] : "needs_review",
    vendorStatus: vendorStatus === "New" || vendorStatus === "Test" || vendorStatus === "Confirmed" ||
      vendorStatus === "Producing" || vendorStatus === "Shipped" ? vendorStatus : null,
    estimatedCost: typeof metadata.estimatedCost === "number" ? metadata.estimatedCost : null,
    message: typeof metadata.message === "string" ? metadata.message : null,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
