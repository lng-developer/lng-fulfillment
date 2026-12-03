import { verifyVpResetClaim } from "./vp-reset-claim";
import { reserveVpSubmission, finishVpSubmission } from "./vp-submission-repository";
import { applyVpDeclarations } from "@/modules/vp-merchandise";
import { reconcileVpReplacements } from "./viettel-reconciliation";
import { selectLatestViettelRecord } from "./viettel-cron-selection";
import type { Prisma } from "@prisma/client";
import { recordUserAuditLog } from "@/modules/audit";
import {
  deriveActualShipEvent,
  getCarrierAdapter,
  hasCarrierAdapter,
  isKnownCarrierCode,
  mapCarrierErrorToAppError,
  normalizeCarrierCode,
  preflightCarrierShipmentCreation,
  resolveCarrierRuntimeCredentials,
  type CarrierNormalizedTrackingStatus,
  type GetCarrierTrackingResult,
  type CreateCarrierShipmentInput,
} from "@/modules/carrier";
import { sendPortalTrackingUpdate } from "@/modules/portal-tracking";
import { shouldSendPortalTrackingUpdate } from "./portal-tracking-resync";
import { getFinalMileCarrier, getShippingMethod } from "./carrier-display";
import { calculateShipmentCostEstimate } from "@/modules/shipment-cost/estimate";
import { upsertShipmentCostEstimate } from "@/modules/shipment-cost/repository";
import { assertTenantYunIossReadyForDestination } from "@/modules/yun-ioss";
import { AppError } from "@/shared/errors";
import { claimOrderForShipping, releaseFailedShippingClaim } from "@/modules/order/shipping-claim";
import { createSafeTimingLogger } from "@/shared/timing";
import {
  countShipments,
  cancelDirectYunShipmentRecords,
  createDirectShipmentFailureRecord,
  createDirectShipmentSuccessRecords,
  createDraftShipmentRecord,
  findOrderForDraftShipment,
  assertNoActiveShipmentForGke,
  getDirectCancelYunPreparation,
  getDirectShipOrderPreparation,
  getLatestShipmentForOrder,
  getOrderCostContext,
  getOrderResetPreparation,
  getShipmentCarrierPreparation,
  getShipmentDetail as getShipmentDetailRecord,
  findYunWebhookShipment,
  listEtsyTrackingSyncCandidates,
  listTrackingSyncCandidates,
  listGroupedShipmentsPage,
  listShipments as listShipmentRecords,
  resetCancelledOrderRecords,
  savePortalTrackingSyncState,
  updateOrderWorkflowStatus,
  updateShipmentExecutionFailed,
  updateShipmentExecutionStarted,
  updateShipmentExecutionSucceeded,
  updateShipmentTrackingSyncResult,
  findOrdersForViettelPostSync,
  linkViettelPostTrackingToShipment,
  createViettelPostShipmentForOrder,
} from "./repository";
import {
  lookupViettelPostOrderShipments,
  normalizeViettelPostTrackingNumber,
  resolveViettelPostOrderUrl,
  normalizeTrackingStatus,
} from "@/integrations/viettel-post/adapter";
import type {
  CreateDraftShipmentInput,
  ExecuteShipmentInput,
  ExecuteShipmentResult,
  CancelOrderYunResult,
  ConfirmOrderShippedInput,
  ConfirmOrderShippedResult,
  PaginationMeta,
  PrepareShipmentCarrierExecutionInput,
  PrepareShipmentCarrierExecutionResult,
  PreflightShipmentExecutionInput,
  ResetCancelledOrderResult,
  ShipmentActor,
  ShipmentDetail,
  ShipmentExecutionPreflightResult,
  ShipmentListItem,
  ShipmentListQuery,
  ShipmentTrackingSyncResult,
  EtsyTrackingSyncBatchResult,
  ShipmentYunEnvironment,
  ShipParcelOverride,
  ShipOrderInput,
  ShipOrderResult,
  ShipOrdersBatchInput,
  ShipOrdersBatchResult,
} from "./types";
import {
  TRACKING_SYNC_BATCH_LIMIT,
  classifyTrackingSyncBatchResult,
  ETSY_TRACKING_SYNC_BATCH_LIMIT,
  getTrackingSyncStep,
  shouldEmitTrackingLifecycleEvent,
} from "./tracking-sync-batch";
import { RESETTABLE_ORDER_STATUSES, verifyResetShipments } from "./reset-policy";
import { matchesViettelShipment } from "./viettel-shipment-match";
import { shouldApplyTrackingStatusTransition } from "./tracking-status-reconciliation";

const EXECUTABLE_SHIPMENT_STATUSES = ["DRAFT", "FAILED_CREATE"] as const;
const DIRECT_SHIP_ORDER_STATUSES = [
  "READY_TO_SHIP",
  "FULFILLED",
] as const;
const SHIPPED_CANCEL_WINDOW_MS = 30 * 60 * 1000;
const YUN_TEST_BASE_URL = "http://omsapi.uat.yunexpress.com/";
const YUN_LIVE_BASE_URL = "http://oms.api.yunexpress.com/";

export async function createDraftShipment(
  tenantId: string,
  input: CreateDraftShipmentInput,
  actor: ShipmentActor,
): Promise<ShipmentDetail> {
  const order = await findOrderForDraftShipment(
    tenantId,
    input.orderId,
    input.items.map((item) => item.orderItemId),
  );

  if (!order) {
    throw new AppError("NOT_FOUND", "Order not found.", 404);
  }

  const orderItemsById = new Map(
    order.items.map((item) => [item.id, item.quantity]),
  );

  for (const item of input.items) {
    const orderItemQuantity = orderItemsById.get(item.orderItemId);

    if (orderItemQuantity === undefined) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Shipment items must belong to the selected order.",
        400,
      );
    }

    if (item.quantity > orderItemQuantity) {
      throw new AppError(
        "CONFLICT",
        "Shipment item quantity cannot exceed order item quantity.",
        409,
      );
    }
  }

  const shipment = await createDraftShipmentRecord({
    tenantId,
    shipment: input,
    actorType: actor.actorType,
    actorId: actor.actorId,
  });

  if (actor.actorType === "USER" && actor.actorId) {
    await recordUserAuditLog({
      tenantId,
      actorUserId: actor.actorId,
      action: "SHIPMENT_DRAFT_CREATED",
      resourceType: "Shipment",
      resourceId: shipment.id,
      metadata: {
        shipmentId: shipment.id,
        orderId: input.orderId,
        itemCount: input.items.length,
      },
    });
  }

  return shipment;
}

export async function listTenantShipments(
  tenantId: string,
  query: ShipmentListQuery,
): Promise<{ shipments: ShipmentListItem[]; meta: PaginationMeta }> {
  const canUseGroupedPage = query.groupByOrder && !query.search &&
    Number.isSafeInteger((query.page - 1) * query.pageSize);
  const { shipments, totalItems } = canUseGroupedPage
    ? await listGroupedShipmentsPage(tenantId, query)
    : await Promise.all([
        listShipmentRecords(tenantId, query),
        countShipments(tenantId, query),
      ]).then(([shipments, totalItems]) => ({ shipments, totalItems }));

  return {
    shipments,
    meta: {
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / query.pageSize),
      },
    },
  };
}

export async function getTenantShipmentDetail(
  tenantId: string,
  shipmentId: string,
): Promise<ShipmentDetail> {
  const shipment = await getShipmentDetailRecord(tenantId, shipmentId);

  if (!shipment) {
    throw new AppError("NOT_FOUND", "Shipment not found.", 404);
  }

  return shipment;
}

export async function shipOrderWithYun(
  tenantId: string,
  input: ShipOrderInput,
  actor: ShipmentActor,
): Promise<ShipOrderResult> {
  const timing = createSafeTimingLogger("shipOrderWithYun", {
    orderId: input.orderId,
  });
  const order = await getDirectShipOrderPreparation(tenantId, input.orderId);
  timing("orderLoaded", {
    found: Boolean(order),
    itemCount: order?.items.length ?? 0,
  });

  if (!order) {
    throw new AppError("NOT_FOUND", "Order not found.", 404);
  }

  if (!DIRECT_SHIP_ORDER_STATUSES.includes(order.status as never)) {
    const message =
      order.status === "RECEIVED"
        ? "Đơn hàng đang ở trạng thái Chờ sản xuất / QC. Vui lòng bấm QC Pass (Sẵn sàng ship) trước khi tạo vận đơn."
        : "Order cannot be shipped from its current status.";
    throw new AppError(
      "CONFLICT",
      message,
      409,
      {
        orderStatus: order.status,
        allowedStatuses: [...DIRECT_SHIP_ORDER_STATUSES],
      },
    );
  }

  if (!order.items.length) {
    throw new AppError("CONFLICT", "Order must have items.", 409);
  }

  await assertTenantYunIossReadyForDestination({
    tenantId,
    destinationCountryCode: resolveDirectOrderDestinationCountry(order, input.options),
    sourceChannel: order.sourceChannel,
    iossNumber: input.options?.iossNumber,
  });
  timing("iossGuardPassed");

  const adapter = getCarrierAdapter("YUNEXPRESS_OMS");
  const runtimeCredentials = applyYunEnvironmentOverride(
    await resolveCarrierRuntimeCredentials(tenantId, "YUNEXPRESS_OMS", null),
    input.environment,
  );
  timing("credentialsResolved", {
    credentialSource: runtimeCredentials.source,
  });

  const carrierInput = buildCreateCarrierShipmentInputFromDirectOrder(
    tenantId,
    order,
    "YUNEXPRESS_OMS",
    runtimeCredentials.carrierAccountId ?? null,
    input.options,
  );
  timing("carrierInputBuilt", {
    itemCount: carrierInput.items.length,
  });

  await claimOrderForShipping(tenantId, order.id, order.status);
  let carrierResult;
  try {
    carrierResult = await adapter.createShipment(carrierInput, {
      tenantId,
      credentials: runtimeCredentials,
    });
    timing("carrierCreateCompleted", {
      trackingPresent: Boolean(carrierResult.trackingNumber),
      labelPresent: Boolean(carrierResult.labelUrl),
    });
    logShipmentTrackingFlow("carrierCreateResult", {
      carrierCode: carrierResult.carrierCode,
      carrierShipmentId: carrierResult.carrierShipmentId,
      trackingNumber: carrierResult.trackingNumber ?? null,
      labelUrlPresent: Boolean(carrierResult.labelUrl),
      safeMetadata: carrierResult.metadata?.safe ?? null,
    });
  } catch (error) {
    const appError = mapCarrierErrorToAppError(error);
    await createDirectShipmentFailureRecord({
      tenantId,
      orderId: order.id,
      items: order.items.map((item) => ({
        orderItemId: item.id,
        quantity: item.quantity,
      })),
      carrierCode: "YUNEXPRESS_OMS",
      carrierAccountId: runtimeCredentials.carrierAccountId ?? null,
      metadata: buildCarrierFailureMetadata(
        "YUNEXPRESS_OMS",
        appError,
        input.environment,
      ),
      actorType: actor.actorType,
      actorId: actor.actorId,
    });

    if (actor.actorType === "USER" && actor.actorId) {
      await recordUserAuditLog({
        tenantId,
        actorUserId: actor.actorId,
        action: "SHIPMENT_EXECUTION_FAILED",
        resourceType: "Order",
        resourceId: order.id,
        metadata: {
          orderId: order.id,
          carrierCode: "YUNEXPRESS_OMS",
          errorCode: appError.code,
        },
      });
    }

    await releaseFailedShippingClaim(tenantId, order.id, order.status);
    throw appError;
  }

  const successStatus = carrierResult.metadata?.safe?.creationVerified === false
    ? "EXCEPTION" : carrierResult.trackingNumber
    ? carrierResult.labelUrl
      ? "LABEL_READY"
      : "TRACKING_PENDING"
    : "TRACKING_PENDING";
  const shipment = await createDirectShipmentSuccessRecords({
    tenantId,
    orderId: order.id,
    items: order.items.map((item) => ({
      orderItemId: item.id,
      quantity: item.quantity,
    })),
    status: successStatus,
    carrierCode: carrierResult.carrierCode,
    carrierAccountId: runtimeCredentials.carrierAccountId ?? null,
    carrierShipmentId: carrierResult.carrierShipmentId,
    trackingNumber: carrierResult.trackingNumber ?? null,
    labelUrl: carrierResult.labelUrl ?? null,
    metadata: carrierResult.metadata?.safe
      ? {
          carrier: {
            ...carrierResult.metadata.safe,
            environmentMode: input.environment,
          },
        }
      : undefined,
    actorType: actor.actorType,
    actorId: actor.actorId,
  });
  timing("directShipmentRecordsCreated", {
    shipmentStatus: shipment.status,
    trackingPresent: Boolean(shipment.trackingNumber),
    labelPresent: Boolean(shipment.labelUrl),
  });
  logShipmentTrackingFlow("shipmentPersisted", {
    orderId: order.id,
    externalOrderId: order.externalOrderId,
    shipmentId: shipment.id,
    shipmentStatus: shipment.status,
    carrierShipmentId: shipment.carrierShipmentId,
    trackingNumber: shipment.trackingNumber,
    labelUrlPresent: Boolean(shipment.labelUrl),
    orderStatus: "IN_PROCESSING",
  });

  const portalTrackingSync = await sendPortalTrackingUpdate({
    orderId: order.externalOrderId,
    tracking: shipment.trackingNumber,
    fulfillment: "LNG Group",
    sourceChannel: order.sourceChannel,
  });
  if (portalTrackingSync.attempted) {
    await savePortalTrackingSyncState({
      tenantId,
      shipmentId: shipment.id,
      result: portalTrackingSync,
    });
  }
  timing("portalTrackingSyncCompleted", {
    attempted: portalTrackingSync.attempted,
    delivered:
      portalTrackingSync.attempted === true
        ? portalTrackingSync.delivered
        : false,
  });
  logShipmentTrackingFlow("portalTrackingSyncResult", portalTrackingSync);

  if (actor.actorType === "USER" && actor.actorId) {
    await recordUserAuditLog({
      tenantId,
      actorUserId: actor.actorId,
      action: "SHIPMENT_EXECUTED",
      resourceType: "Shipment",
      resourceId: shipment.id,
      metadata: {
        shipmentId: shipment.id,
        carrierCode: carrierResult.carrierCode,
        carrierShipmentId: carrierResult.carrierShipmentId,
        trackingNumber: carrierResult.trackingNumber ?? null,
      },
    });
    timing("auditRecorded", { action: "SHIPMENT_EXECUTED" });
  }

  return {
    shipment,
    carrierCode: "YUNEXPRESS_OMS",
    carrierAccountId: runtimeCredentials.carrierAccountId ?? null,
    orderId: order.id,
    orderStatus: "IN_PROCESSING",
    environment: input.environment,
  };
}

export async function shipOrderWithViettelPost(
  tenantId: string,
  input: ShipOrderInput,
  actor: ShipmentActor,
): Promise<ShipOrderResult> {
  const timing = createSafeTimingLogger("shipOrderWithViettelPost", {
    orderId: input.orderId,
  });
  const order = await getDirectShipOrderPreparation(tenantId, input.orderId);
  timing("orderLoaded", {
    found: Boolean(order),
    itemCount: order?.items.length ?? 0,
  });

  if (!order) {
    throw new AppError("NOT_FOUND", "Order not found.", 404);
  }

  if (!DIRECT_SHIP_ORDER_STATUSES.includes(order.status as never)) {
    const message =
      order.status === "RECEIVED"
        ? "Đơn hàng đang ở trạng thái Chờ sản xuất / QC. Vui lòng bấm QC Pass (Sẵn sàng ship) trước khi tạo vận đơn."
        : "Order cannot be shipped from its current status.";
    throw new AppError(
      "CONFLICT",
      message,
      409,
      {
        orderStatus: order.status,
        allowedStatuses: [...DIRECT_SHIP_ORDER_STATUSES],
      },
    );
  }

  if (!order.items.length) {
    throw new AppError("CONFLICT", "Order must have items.", 409);
  }

  const adapter = getCarrierAdapter("VIETTEL_POST");
  const runtimeCredentials = await resolveCarrierRuntimeCredentials(
    tenantId,
    "VIETTEL_POST",
    input.carrierAccountId ?? null,
  );
  timing("credentialsResolved", {
    credentialSource: runtimeCredentials.source,
  });

  const carrierInput = await applyVpDeclarations(buildCreateCarrierShipmentInputFromDirectOrder(
    tenantId,
    order,
    "VIETTEL_POST",
    runtimeCredentials.carrierAccountId ?? null,
    input.options,
  ), input.options?.vpDeclarations);
  timing("carrierInputBuilt", {
    itemCount: carrierInput.items.length,
  });

  const submission = await reserveVpSubmission(tenantId, order.id, runtimeCredentials.carrierAccountId!);
  carrierInput.metadata = { ...carrierInput.metadata, vpOrderReference: submission.reference };
  let carrierResult;
  try {
    carrierResult = await adapter.createShipment(carrierInput, {
      tenantId,
      credentials: runtimeCredentials,
    });
    timing("carrierCreateCompleted", {
      trackingPresent: Boolean(carrierResult.trackingNumber),
      labelPresent: Boolean(carrierResult.labelUrl),
    });
    logShipmentTrackingFlow("carrierCreateResult", {
      carrierCode: carrierResult.carrierCode,
      carrierShipmentId: carrierResult.carrierShipmentId,
      trackingNumber: carrierResult.trackingNumber ?? null,
      labelUrlPresent: Boolean(carrierResult.labelUrl),
      safeMetadata: carrierResult.metadata?.safe ?? null,
    });
  } catch (error) {
    const appError = mapCarrierErrorToAppError(error);
    await createDirectShipmentFailureRecord({
      tenantId,
      orderId: order.id,
      items: order.items.map((item) => ({
        orderItemId: item.id,
        quantity: item.quantity,
      })),
      carrierCode: "VIETTEL_POST",
      carrierAccountId: runtimeCredentials.carrierAccountId ?? null,
      metadata: { vpSubmission: submission, ...buildCarrierFailureMetadata(
        "VIETTEL_POST",
        appError,
        input.environment,
      ) },
      actorType: actor.actorType,
      actorId: actor.actorId,
    });

    if (actor.actorType === "USER" && actor.actorId) {
      await recordUserAuditLog({
        tenantId,
        actorUserId: actor.actorId,
        action: "SHIPMENT_EXECUTION_FAILED",
        resourceType: "Order",
        resourceId: order.id,
        metadata: {
          orderId: order.id,
          carrierCode: "VIETTEL_POST",
          errorCode: appError.code,
        },
      });
    }

    await finishVpSubmission(tenantId, order.id, submission.reference, order.status as "READY_TO_SHIP" | "FULFILLED");
    throw appError;
  }

  const successStatus = carrierResult.metadata?.safe?.creationVerified === false
    ? "EXCEPTION" : carrierResult.trackingNumber
    ? carrierResult.labelUrl
      ? "LABEL_READY"
      : "TRACKING_PENDING"
    : "TRACKING_PENDING";
  const shipment = await createDirectShipmentSuccessRecords({
    tenantId,
    orderId: order.id,
    items: order.items.map((item) => ({
      orderItemId: item.id,
      quantity: item.quantity,
    })),
    status: successStatus,
    carrierCode: "VIETTEL_POST",
    carrierAccountId: runtimeCredentials.carrierAccountId ?? null,
    carrierShipmentId: carrierResult.carrierShipmentId,
    trackingNumber: carrierResult.trackingNumber ?? null,
    labelUrl: carrierResult.labelUrl ?? null,
    metadata: { vpSubmission: submission, ...(carrierResult.metadata?.safe
      ? {
          carrier: {
            ...carrierResult.metadata.safe,
            environmentMode: input.environment,
          },
        }
      : {}) },
    actorType: actor.actorType,
    actorId: actor.actorId,
  });

  await finishVpSubmission(tenantId, order.id, submission.reference);
  const portalTrackingSync = await sendPortalTrackingUpdate({
    orderId: order.externalOrderId,
    tracking: successStatus === "EXCEPTION" ? null : shipment.trackingNumber,
    fulfillment: "Viettel Post",
    sourceChannel: order.sourceChannel,
  });
  if (portalTrackingSync.attempted) {
    await savePortalTrackingSyncState({
      tenantId,
      shipmentId: shipment.id,
      result: portalTrackingSync,
    });
  }

  if (actor.actorType === "USER" && actor.actorId) {
    await recordUserAuditLog({
      tenantId,
      actorUserId: actor.actorId,
      action: "SHIPMENT_EXECUTED",
      resourceType: "Shipment",
      resourceId: shipment.id,
      metadata: {
        shipmentId: shipment.id,
        carrierCode: "VIETTEL_POST",
        carrierShipmentId: carrierResult.carrierShipmentId,
        trackingNumber: carrierResult.trackingNumber ?? null,
      },
    });
    timing("auditRecorded", { action: "SHIPMENT_EXECUTED" });
  }

  return {
    shipment,
    carrierCode: "VIETTEL_POST",
    carrierAccountId: runtimeCredentials.carrierAccountId ?? null,
    orderId: order.id,
    orderStatus: "IN_PROCESSING",
    environment: input.environment,
  };
}

async function shipOrderWithGkeLogistics(
  tenantId: string,
  input: ShipOrderInput,
  actor: ShipmentActor,
): Promise<ShipOrderResult> {
  const order = await getDirectShipOrderPreparation(tenantId, input.orderId);
  if (!order) {
    throw new AppError("NOT_FOUND", "Order not found.", 404);
  }
  if (!DIRECT_SHIP_ORDER_STATUSES.includes(order.status as never)) {
    const message =
      order.status === "RECEIVED"
        ? "Đơn hàng đang ở trạng thái Chờ sản xuất / QC. Vui lòng bấm QC Pass (Sẵn sàng ship) trước khi tạo vận đơn."
        : "Order cannot be shipped from its current status.";
    throw new AppError("CONFLICT", message, 409, {
      orderStatus: order.status,
      allowedStatuses: [...DIRECT_SHIP_ORDER_STATUSES],
    });
  }
  if (!order.items.length) {
    throw new AppError("CONFLICT", "Order must have items.", 409);
  }

  await assertNoActiveShipmentForGke(tenantId, order.id);
  const draft = await createDraftShipment(
    tenantId,
    {
      orderId: input.orderId,
      items: order.items.map((item) => ({
        orderItemId: item.id,
        quantity: item.quantity,
      })),
    },
    actor,
  );
  const executed = await executeShipment(
    tenantId,
    draft.id,
    {
      carrierCode: "GKE_LOGISTICS",
      carrierAccountId: input.carrierAccountId ?? null,
      environment: input.environment,
      options: input.options,
    },
    actor,
  );

  return {
    shipment: {
      id: executed.shipment.id,
      orderId: executed.shipment.orderId,
      status: executed.shipment.status,
      carrierCode: executed.shipment.carrierCode,
      carrierAccountId: executed.shipment.carrierAccountId,
      carrierShipmentId: executed.shipment.carrierShipmentId,
      trackingNumber: executed.shipment.trackingNumber,
      labelUrl: executed.shipment.labelUrl,
      createdAt: executed.shipment.createdAt,
      updatedAt: executed.shipment.updatedAt,
    },
    carrierCode: executed.carrierCode,
    carrierAccountId: executed.carrierAccountId,
    orderId: input.orderId,
    orderStatus: "IN_PROCESSING",
    environment: input.environment,
  };
}

export async function shipOrderDirect(
  tenantId: string,
  input: ShipOrderInput,
  actor: ShipmentActor,
): Promise<ShipOrderResult> {
  if (input.carrierCode === "YUNEXPRESS_OMS") {
    throw new AppError(
      "CARRIER_ERROR",
      "Kết nối YunExpress đã bị tắt. Vui lòng sử dụng Viettel Post.",
      400,
    );
  }
  if (input.carrierCode === "GKE_LOGISTICS") {
    return shipOrderWithGkeLogistics(tenantId, input, actor);
  }
  return shipOrderWithViettelPost(tenantId, input, actor);
}

export async function shipOrdersBatchWithYun(
  tenantId: string,
  input: ShipOrdersBatchInput,
  actor: ShipmentActor,
): Promise<ShipOrdersBatchResult> {
  const results: ShipOrdersBatchResult["results"] = [];

  for (const orderId of input.orderIds) {
    try {
      const result = await shipOrderDirect(
        tenantId,
        {
          orderId,
          environment: input.environment,
          carrierCode: input.carrierCode ?? "VIETTEL_POST",
          carrierAccountId: input.carrierAccountId,
          options: input.optionsByOrderId?.[orderId],
        },
        actor,
      );
      results.push({
        orderId,
        success: result.shipment.status !== "EXCEPTION",
        shipment: result.shipment,
        ...(result.shipment.status === "EXCEPTION" ? { error: { code: "CARRIER_REVIEW_REQUIRED", message: "VP đã trả mã nhưng chưa xác minh được vận đơn. Cần đối soát trước khi gửi lại." } } : {}),
      });
    } catch (error) {
      const appError =
        error instanceof AppError ? error : mapCarrierErrorToAppError(error);
      results.push({
        orderId,
        success: false,
        error: {
          code: appError.code,
          message: appError.message,
          details: appError.details,
        },
      });
    }
  }

  return { results };
}

export const shipOrdersBatchDirect = shipOrdersBatchWithYun;

export async function confirmOrderShipped(
  tenantId: string,
  orderId: string,
  actor: ShipmentActor,
  input: ConfirmOrderShippedInput,
): Promise<ConfirmOrderShippedResult> {
  const shipment = await getLatestShipmentForOrder(tenantId, orderId);

  if (!shipment) {
    throw new AppError("NOT_FOUND", "Shipment not found.", 404);
  }

  if (shipment.carrierCode === "VIETTEL_POST" &&
      (!shipment.actualShipAt || !shipment.actualShipEvidence || !["IN_TRANSIT", "DELIVERED"].includes(shipment.status))) {
    throw new AppError("CONFLICT", "Viettel Post chưa xác nhận bàn giao hàng. Không thể xác nhận xuất kho.", 409);
  }

  const carrierMeta = asRecord(asRecord(shipment.metadata)?.carrier);
  const effectiveLabelUrl =
    shipment.labelUrl ||
    (typeof carrierMeta?.labelUrl === "string" ? carrierMeta.labelUrl : null);

  if (!effectiveLabelUrl && shipment.carrierCode !== "VIETTEL_POST") {
    throw new AppError("CONFLICT", "Shipment label is not available.", 409);
  }

  const costContext = await getOrderCostContext(tenantId, orderId);
  const estimate = calculateShipmentCostEstimate({
    actualWeightKg: input.actualPackage.weightKg,
    lengthCm: input.actualPackage.lengthCm,
    widthCm: input.actualPackage.widthCm,
    heightCm: input.actualPackage.heightCm,
    countryCode: costContext?.destinationCountry,
    shippingMethodCode:
      readShipmentMetadataString(shipment.metadata, "shippingMethodCode") ??
      costContext?.shippingService,
  });
  const shipmentCost = await upsertShipmentCostEstimate({
    tenantId,
    orderId,
    shipmentId: shipment.id,
    actualWeightKg: estimate.actualWeightKg,
    actualLengthCm: estimate.lengthCm,
    actualWidthCm: estimate.widthCm,
    actualHeightCm: estimate.heightCm,
    volumetricWeightKg: estimate.volumetricWeightKg,
    chargeableWeightKg: estimate.chargeableWeightKg,
    estimatedWeightKg: estimate.estimatedWeightKg,
    estimatedFee: estimate.estimatedFee,
    estimatedCurrency: estimate.estimatedCurrency,
    estimatedCountryCode: estimate.estimatedCountryCode,
    estimatedShippingMethodCode: estimate.estimatedShippingMethodCode,
    estimateSource: estimate.estimateSource,
  });

  await updateOrderWorkflowStatus({
    tenantId,
    orderId,
    status: "SHIPPED",
    note: effectiveLabelUrl
      ? "Shipment confirmed and label opened."
      : "Shipment package dimensions confirmed.",
    actorType: actor.actorType,
    actorId: actor.actorId,
  });

  return {
    orderId,
    orderStatus: "SHIPPED",
    labelUrl: effectiveLabelUrl,
    shipment,
    shipmentCost,
  };
}

export async function cancelOrderYunShipment(
  tenantId: string,
  orderId: string,
  actor: ShipmentActor,
): Promise<CancelOrderYunResult> {
  const timing = createSafeTimingLogger("cancelOrderYunShipment", {
    orderId,
  });
  const preparation = await getDirectCancelYunPreparation(tenantId, orderId);
  timing("cancelPreparationLoaded", {
    found: Boolean(preparation),
    orderStatus: preparation?.status ?? null,
    shipmentStatus: preparation?.shipment?.status ?? null,
    carrierCode: preparation?.shipment?.carrierCode ?? null,
  });

  if (!preparation) {
    throw new AppError("NOT_FOUND", "Order not found.", 404);
  }

  assertOrderCanBeCancelled(preparation);
  const shipment = preparation.shipment;

  if (!shipment) {
    throw new AppError("NOT_FOUND", "Shipment not found.", 404);
  }

  if (!shipment.carrierCode || shipment.carrierCode !== "YUNEXPRESS_OMS") {
    throw new AppError("CONFLICT", "Shipment is not a YunExpress shipment.", 409);
  }

  if (!shipment.carrierShipmentId) {
    throw new AppError("CONFLICT", "Shipment does not have a YunExpress waybill.", 409);
  }

  if (shipment.status === "CANCELLED") {
    throw new AppError("CONFLICT", "Shipment is already cancelled.", 409);
  }

  const environment = readShipmentEnvironment(shipment.metadata);
  const adapter = getCarrierAdapter("YUNEXPRESS_OMS");
  const runtimeCredentials = applyYunEnvironmentOverride(
    await resolveCarrierRuntimeCredentials(
      tenantId,
      "YUNEXPRESS_OMS",
      shipment.carrierAccountId,
    ),
    environment,
  );
  timing("credentialsResolved", {
    credentialSource: runtimeCredentials.source,
    environmentMode: environment,
  });

  let carrierResult;
  try {
    carrierResult = await adapter.cancelShipment(
      {
        tenantId,
        shipmentId: shipment.id,
        carrierCode: "YUNEXPRESS_OMS",
        carrierShipmentId: shipment.carrierShipmentId,
        reason: "Cancelled from fulfillment platform.",
      },
      {
        tenantId,
        credentials: runtimeCredentials,
      },
    );
    timing("carrierCancelCompleted");
  } catch (error) {
    throw mapCarrierErrorToAppError(error);
  }

  const updatedShipment = await cancelDirectYunShipmentRecords({
    tenantId,
    orderId,
    shipmentId: shipment.id,
    metadata: {
      carrier: {
        ...(carrierResult.metadata?.safe ?? {}),
        environmentMode: environment,
        cancelled: true,
      },
    },
    actorType: actor.actorType,
    actorId: actor.actorId,
  });
  timing("directCancelRecordsUpdated", {
    shipmentStatus: updatedShipment.status,
  });

  return {
    orderId,
    orderStatus: "CANCELLED",
    shipment: updatedShipment,
  };
}

export async function resetCancelledOrder(
  tenantId: string,
  orderId: string,
  actor: ShipmentActor,
  oldCarrierAccountId?: string,
): Promise<ResetCancelledOrderResult> {
  const order = await getOrderResetPreparation(tenantId, orderId);
  if (!order) throw new AppError("NOT_FOUND", "Order not found.", 404);
  if (!RESETTABLE_ORDER_STATUSES.includes(order.status as never)) {
    throw new AppError("CONFLICT", "Đơn không ở trạng thái cho phép reset để gửi lại.", 409);
  }
  await verifyVpResetClaim(order.metadata, async accountId => {
    const credentials = await resolveCarrierRuntimeCredentials(tenantId, "VIETTEL_POST", accountId);
    return lookupViettelPostOrderShipments({ tenantId, credentials }, order.externalOrderId, fetch, true);
  }, Date.now(), order.shipments.flatMap(s => s.carrierShipmentId ? [s.carrierShipmentId] : []));
  const verified = await verifyResetShipments(order.shipments, oldCarrierAccountId, async (shipment, accountId) => {
    const carrierCode = normalizeCarrierCode(shipment.carrierCode!);
    const credentials = await resolveCarrierRuntimeCredentials(tenantId, carrierCode, accountId);
    return getCarrierAdapter(carrierCode).getTracking({ tenantId, shipmentId: shipment.id, carrierCode,
      requireExactShipment: true,
      carrierShipmentId: shipment.carrierShipmentId, trackingNumber: shipment.trackingNumber,
      customerOrderNumber: order.externalOrderId,
    }, { tenantId, credentials });
  });
  const result = await resetCancelledOrderRecords({ tenantId, order, verified,
    actorType: actor.actorType, actorId: actor.actorId });
  return { orderId, orderStatus: result.order.status, shipment: result.shipment ?? undefined };
}

export async function prepareShipmentCarrierExecution(
  tenantId: string,
  input: PrepareShipmentCarrierExecutionInput,
): Promise<PrepareShipmentCarrierExecutionResult> {
  const shipment = await getTenantShipmentDetail(tenantId, input.shipmentId);
  const normalizedCarrierCode = normalizeCarrierCode(input.carrierCode);

  if (!isKnownCarrierCode(normalizedCarrierCode)) {
    throw new AppError("CARRIER_ERROR", "Carrier is not supported.", 400, {
      carrierCode: normalizedCarrierCode,
    });
  }

  return {
    shipment,
    carrierCode: normalizedCarrierCode,
    carrierAccountId: input.carrierAccountId ?? shipment.carrierAccountId,
    adapterRegistered: hasCarrierAdapter(normalizedCarrierCode),
    nextTask: "V2-032 — Shipment Execution Service",
  };
}

export async function preflightShipmentExecution(
  tenantId: string,
  shipmentId: string,
  input: PreflightShipmentExecutionInput,
): Promise<ShipmentExecutionPreflightResult> {
  const shipment = await getShipmentCarrierPreparation(tenantId, shipmentId);

  if (!shipment) {
    throw new AppError("NOT_FOUND", "Shipment not found.", 404);
  }

  if (!EXECUTABLE_SHIPMENT_STATUSES.includes(shipment.status as never)) {
    throw new AppError(
      "CONFLICT",
      "Shipment cannot be executed from its current status.",
      409,
      {
        shipmentStatus: shipment.status,
        allowedStatuses: [...EXECUTABLE_SHIPMENT_STATUSES],
      },
    );
  }

  if (shipment.items.length === 0) {
    throw new AppError("CONFLICT", "Shipment must have items.", 409);
  }

  const normalizedCarrierCode = normalizeCarrierCode(input.carrierCode);

  if (!isKnownCarrierCode(normalizedCarrierCode)) {
    throw new AppError("CARRIER_ERROR", "Carrier is not supported.", 400, {
      carrierCode: normalizedCarrierCode,
    });
  }

  const carrierInput = await applyVpDeclarations(buildCreateCarrierShipmentInputFromPreparation(
    tenantId,
    shipment,
    normalizedCarrierCode,
    input.carrierAccountId ?? shipment.carrierAccountId,
    input.options,
  ), input.options?.vpDeclarations);
  const carrierPreflight = await preflightCarrierShipmentCreation(carrierInput, {
    tenantId,
  });

  return {
    shipmentId: shipment.id,
    shipmentStatus: shipment.status,
    carrierCode: carrierPreflight.carrierCode,
    credentialSource: carrierPreflight.credentialSource,
    credentialConfigured: carrierPreflight.credentialConfigured,
    liveEnabled: carrierPreflight.liveEnabled,
    env: carrierPreflight.env,
    mappingPreview: carrierPreflight.mappingPreview,
    warnings: carrierPreflight.warnings,
  };
}

export async function executeShipment(
  tenantId: string,
  shipmentId: string,
  input: ExecuteShipmentInput,
  actor: ShipmentActor,
): Promise<ExecuteShipmentResult> {
  if (normalizeCarrierCode(input.carrierCode) === "VIETTEL_POST") {
    throw new AppError("CONFLICT", "Gửi VP từ trang Đơn hàng để xác minh hủy, giữ mã lần gửi và tránh tạo trùng.", 409);
  }
  const timing = createSafeTimingLogger("executeShipment", {
    shipmentId,
    carrierCode: input.carrierCode,
    environmentMode: input.environment ?? null,
  });
  const shipment = await getTenantShipmentDetail(tenantId, shipmentId);
  timing("shipmentLoaded", { shipmentStatus: shipment.status });

  if (!EXECUTABLE_SHIPMENT_STATUSES.includes(shipment.status as never)) {
    throw new AppError(
      "CONFLICT",
      "Shipment cannot be executed from its current status.",
      409,
      {
        shipmentStatus: shipment.status,
        allowedStatuses: [...EXECUTABLE_SHIPMENT_STATUSES],
      },
    );
  }

  const prepared = await prepareShipmentCarrierExecution(tenantId, {
    shipmentId,
    carrierCode: input.carrierCode,
    carrierAccountId: input.carrierAccountId,
  });
  timing("carrierPrepared", {
    carrierCode: prepared.carrierCode,
    adapterRegistered: prepared.adapterRegistered,
  });

  if (!prepared.adapterRegistered) {
    throw new AppError(
      "CARRIER_ERROR",
      "Carrier adapter is not implemented.",
      501,
      {
        carrierCode: prepared.carrierCode,
        retryable: false,
      },
    );
  }

  const adapter = getCarrierAdapter(prepared.carrierCode);
  const runtimeCredentials = applyYunEnvironmentOverride(
    await resolveCarrierRuntimeCredentials(
      tenantId,
      prepared.carrierCode,
      prepared.carrierAccountId,
    ),
    input.environment,
  );
  timing("credentialsResolved", {
    credentialSource: runtimeCredentials.source,
  });
  const resolvedCarrierAccountId =
    runtimeCredentials.carrierAccountId ?? prepared.carrierAccountId;
  const carrierPreparation = await getShipmentCarrierPreparation(tenantId, shipmentId);
  timing("carrierPreparationLoaded", { found: Boolean(carrierPreparation) });
  if (!carrierPreparation) {
    throw new AppError("NOT_FOUND", "Shipment not found.", 404);
  }
  const carrierInput = await applyVpDeclarations({
    ...buildCreateCarrierShipmentInputFromPreparation(
      tenantId,
      carrierPreparation,
      prepared.carrierCode,
      resolvedCarrierAccountId,
      input.options,
    ),
    carrierAccountId: resolvedCarrierAccountId,
  }, input.options?.vpDeclarations);
  const carrierContext = {
    tenantId,
    credentials: runtimeCredentials,
  };

  try {
    await adapter.assertCanCreateShipment?.(carrierInput, carrierContext);
    timing("carrierCreateAsserted");
  } catch (error) {
    throw mapCarrierErrorToAppError(error);
  }

  await updateShipmentExecutionStarted({
    tenantId,
    shipmentId,
    carrierCode: prepared.carrierCode,
    carrierAccountId: resolvedCarrierAccountId,
    actorType: actor.actorType,
    actorId: actor.actorId,
  });
  timing("shipmentMarkedCreating");

  let gkeAccepted = false;
  try {
    const result = await adapter.createShipment(carrierInput, carrierContext);
    gkeAccepted = prepared.carrierCode === "GKE_LOGISTICS" && Boolean(result.carrierShipmentId);
    timing("carrierCreateCompleted", {
      trackingPresent: Boolean(result.trackingNumber),
      labelPresent: Boolean(result.labelUrl),
    });
    const successStatus = result.metadata?.safe?.creationVerified === false
      ? "EXCEPTION" : result.trackingNumber
      ? result.labelUrl
        ? "LABEL_READY"
        : "TRACKING_PENDING"
      : "TRACKING_PENDING";
    const rawActualShipAt = result.metadata?.safe?.actualShipAt;
    const actualShipAt = ["VIETTEL_POST", "GKE_LOGISTICS"].includes(prepared.carrierCode) ? undefined :
      (typeof rawActualShipAt === "string" ? new Date(rawActualShipAt) : new Date());
    const updatedShipment = await updateShipmentExecutionSucceeded({
      tenantId,
      shipmentId,
      status: successStatus,
      carrierShipmentId: result.carrierShipmentId,
      trackingNumber: result.trackingNumber ?? null,
      labelUrl: result.labelUrl ?? null,
      actualShipAt,
      metadata: result.metadata?.safe
        ? {
            carrier: {
              ...result.metadata.safe,
              ...(input.environment
                ? { environmentMode: input.environment }
                : {}),
            },
          }
        : undefined,
      actorType: actor.actorType,
      actorId: actor.actorId,
    });
    timing("shipmentExecutionSucceeded", {
      shipmentStatus: updatedShipment.status,
      trackingPresent: Boolean(updatedShipment.trackingNumber),
      labelPresent: Boolean(updatedShipment.labelUrl),
    });

    if (actor.actorType === "USER" && actor.actorId) {
      await recordUserAuditLog({
        tenantId,
        actorUserId: actor.actorId,
        action: "SHIPMENT_EXECUTED",
        resourceType: "Shipment",
        resourceId: shipmentId,
        metadata: {
          shipmentId,
          carrierCode: prepared.carrierCode,
          carrierShipmentId: result.carrierShipmentId,
          trackingNumber: result.trackingNumber ?? null,
        },
      });
      timing("auditRecorded", { action: "SHIPMENT_EXECUTED" });
    }

    return {
      shipment: updatedShipment,
      carrierCode: prepared.carrierCode,
      carrierAccountId: resolvedCarrierAccountId,
    };
  } catch (error) {
    const appError = mapCarrierErrorToAppError(error);
    timing("carrierCreateFailed", {
      errorCode: appError.code,
      status: appError.status,
    });

    if (gkeAccepted) throw appError;
    await updateShipmentExecutionFailed({
      tenantId,
      shipmentId,
      metadata: {
        carrier: buildCarrierFailureMetadata(prepared.carrierCode, appError)
          .carrier,
      },
      actorType: actor.actorType,
      actorId: actor.actorId,
    });
    timing("shipmentExecutionFailed");

    if (actor.actorType === "USER" && actor.actorId) {
      await recordUserAuditLog({
        tenantId,
        actorUserId: actor.actorId,
        action: "SHIPMENT_EXECUTION_FAILED",
        resourceType: "Shipment",
        resourceId: shipmentId,
        metadata: {
          shipmentId,
          carrierCode: prepared.carrierCode,
          errorCode: appError.code,
        },
      });
      timing("auditRecorded", { action: "SHIPMENT_EXECUTION_FAILED" });
    }

    throw appError;
  }
}

function buildCarrierFailureMetadata(
  carrierCode: string,
  appError: AppError,
  environmentMode?: string,
): Prisma.InputJsonObject {
  const details = asRecord(appError.details);
  const safeMetadata = asRecord(details?.safeMetadata);

  return {
    carrier: {
      carrierCode,
      errorCode: appError.code,
      message: appError.message,
      retryable:
        typeof details?.retryable === "boolean" ? details.retryable : false,
      ...(safeMetadata ? { safeMetadata: toJsonObject(safeMetadata) } : {}),
      ...(environmentMode ? { environmentMode } : {}),
    },
  };
}

export async function syncShipmentTracking(
  tenantId: string,
  shipmentId: string,
  actor: ShipmentActor,
  options: { refreshCompleted?: boolean } = {},
): Promise<ShipmentTrackingSyncResult> {
  const shipment = await getTenantShipmentDetail(tenantId, shipmentId);
  if (shipment.status === "CANCELLED") {
    throw new AppError("CONFLICT", "Vận đơn đã hủy; không đồng bộ lại tracking cũ.", 409);
  }
  if (shipment.carrierCode === "GKE_LOGISTICS") {
    return syncShipmentYunTracking(tenantId, shipmentId, actor, { syncPortal: true });
  }
  const syncStep = getTrackingSyncStep({
    actualShipAt: shipment.actualShipAt,
    portalTrackingSyncState: shipment.portalTrackingSyncState,
  });

  if (syncStep === "complete" && !options.refreshCompleted) {
    return buildStoredTrackingSyncResult(shipment, "SYNCED");
  }

  if (syncStep === "portal" && !options.refreshCompleted) {
    const portalTrackingSyncState = await syncShipmentPortalTracking(
      tenantId,
      shipmentId,
      shipment,
    );
    const result = buildStoredTrackingSyncResult(
      shipment,
      portalTrackingSyncState === "SKIPPED" ? null : portalTrackingSyncState,
    );

    if (actor.actorType === "USER" && actor.actorId) {
      await recordUserAuditLog({
        tenantId,
        actorUserId: actor.actorId,
        action:
          portalTrackingSyncState === "SYNCED"
            ? "SHIPMENT_TRACKING_SYNCED"
            : "SHIPMENT_TRACKING_SYNC_FAILED",
        resourceType: "Shipment",
        resourceId: shipmentId,
        metadata: {
          shipmentId,
          syncTarget: "PORTAL",
          trackingNumberPresent: Boolean(shipment.trackingNumber),
          portalTrackingSyncState,
        },
      });
    }

    return result;
  }

  return syncShipmentYunTracking(tenantId, shipmentId, actor, {
    syncPortal: syncStep !== "complete",
  });
}

export async function getShipmentCarrierLabel(tenantId: string, shipmentId: string) {
  const shipment = await getTenantShipmentDetail(tenantId, shipmentId);
  if (!shipment.carrierCode || !shipment.carrierShipmentId) {
    throw new AppError("CONFLICT", "Shipment does not have a carrier order number.", 409);
  }
  const carrierCode = normalizeCarrierCode(shipment.carrierCode);
  if (!isKnownCarrierCode(carrierCode)) {
    throw new AppError("CARRIER_ERROR", "Carrier is not supported.", 400, { carrierCode });
  }
  const adapter = getCarrierAdapter(carrierCode);
  const credentials = await resolveCarrierRuntimeCredentials(
    tenantId,
    carrierCode,
    shipment.carrierAccountId,
  );
  return adapter.getLabel(
    {
      tenantId,
      shipmentId,
      carrierCode,
      carrierShipmentId: shipment.carrierShipmentId,
      trackingNumber: shipment.trackingNumber,
    },
    { tenantId, credentials },
  );
}

async function syncShipmentYunTracking(
  tenantId: string,
  shipmentId: string,
  actor: ShipmentActor,
  options: { syncPortal?: boolean } = {},
): Promise<ShipmentTrackingSyncResult> {
  const shipment = await getTenantShipmentDetail(tenantId, shipmentId);

  if (!shipment.carrierCode) {
    throw new AppError("CONFLICT", "Shipment does not have a carrier.", 409);
  }

  const normalizedCarrierCode = normalizeCarrierCode(shipment.carrierCode);
  if (!isKnownCarrierCode(normalizedCarrierCode)) {
    throw new AppError("CARRIER_ERROR", "Carrier is not supported.", 400, {
      carrierCode: normalizedCarrierCode,
    });
  }

  const customerOrderNumber = shipment.orderNumber ?? shipment.externalOrderId;
  if (
    !shipment.carrierShipmentId &&
    !shipment.trackingNumber &&
    !customerOrderNumber
  ) {
    throw new AppError(
      "CONFLICT",
      "Shipment does not have a tracking lookup key.",
      409,
    );
  }

  try {
    const adapter = getCarrierAdapter(normalizedCarrierCode);
    const runtimeCredentials = await resolveCarrierRuntimeCredentials(
      tenantId,
      normalizedCarrierCode,
      shipment.carrierAccountId,
    );
    const tracking = await adapter.getTracking(
      {
        tenantId,
        shipmentId,
        carrierCode: normalizedCarrierCode,
        carrierShipmentId: shipment.carrierShipmentId,
        trackingNumber: shipment.trackingNumber,
        customerOrderNumber,
      },
      {
        tenantId,
        credentials: runtimeCredentials,
      },
    );

    const statusDecision = chooseTrackingShipmentStatus(
      shipment,
      tracking.status ?? null,
      tracking.latestEvent?.eventTime ?? null,
    );
    const nextTrackingNumber =
      tracking.trackingNumber && tracking.trackingNumber !== shipment.trackingNumber
        ? tracking.trackingNumber
        : undefined;
    const nextCarrierShipmentId =
      tracking.carrierShipmentId && tracking.carrierShipmentId !== shipment.carrierShipmentId
        ? tracking.carrierShipmentId
        : undefined;
    const nextLabelUrl =
      tracking.labelUrl && tracking.labelUrl !== shipment.labelUrl
        ? tracking.labelUrl
        : undefined;
    const actualShipEvent = shipment.actualShipAt
      ? null
      : deriveActualShipEvent(tracking.events);

    const statusChanged = statusDecision.nextStatus !== shipment.status;
    const trackingNumberChanged = Boolean(nextTrackingNumber);
    const carrierShipmentIdChanged = Boolean(nextCarrierShipmentId);
    const actualShipAtChanged = Boolean(actualShipEvent);
    const updatedShipment = await updateShipmentTrackingSyncResult({
      tenantId,
      shipmentId,
      status: statusDecision.nextStatus,
      trackingNumber: nextTrackingNumber,
      carrierShipmentId: nextCarrierShipmentId,
      carrierName: tracking.provider?.carrierName,
      labelUrl: nextLabelUrl,
      carrierMetadata: tracking.metadata?.safe,
      actualShipAt: actualShipEvent?.eventTime,
      actualShipEvidence: actualShipEvent
        ? {
            ...actualShipEvent,
            eventTime: actualShipEvent.eventTime.toISOString(),
          }
        : undefined,
      statusChanged,
      emitLifecycleEvent:
        normalizedCarrierCode === "VIETTEL_POST" &&
        shouldEmitTrackingLifecycleEvent({
          statusChanged,
          trackingNumberChanged,
          carrierShipmentIdChanged,
          actualShipAtChanged,
        }),
      statusNote: statusDecision.note,
      actorType: actor.actorType,
      actorId: actor.actorId,
    });

    // Re-send when the carrier lookup resolves a name so legacy orders that
    // already received their tracking can backfill the missing carrier.
    let portalTrackingSyncState: ShipmentTrackingSyncResult["portalTrackingSyncState"] = null;
    if (
      options.syncPortal !== false &&
      normalizedCarrierCode !== "VIETTEL_POST" &&
      shouldSendPortalTrackingUpdate({
        trackingNumber: updatedShipment.trackingNumber,
        hadTrackingNumber: Boolean(shipment.trackingNumber),
        carrierName: tracking.provider?.carrierName,
        actualShipAt: updatedShipment.actualShipAt,
      })
    ) {
      const portalTrackingSync = await sendPortalTrackingUpdate({
        orderId: shipment.externalOrderId,
        tracking: updatedShipment.trackingNumber,
        carrier: tracking.provider?.carrierName,
        fulfillment: "LNG Group",
        sourceChannel: shipment.sourceChannel,
        actualShipAt: updatedShipment.actualShipAt,
        shipEvidence: toPortalShipEvidence(updatedShipment.actualShipEvidence),
      });
      if (portalTrackingSync.attempted) {
        await savePortalTrackingSyncState({
          tenantId,
          shipmentId,
          result: portalTrackingSync,
        });
        portalTrackingSyncState = portalTrackingSync.delivered ? "SYNCED" : "FAILED";
      }
      logShipmentTrackingFlow("portalTrackingSyncResult", portalTrackingSync);
    }

    if (actor.actorType === "USER" && actor.actorId) {
      await recordUserAuditLog({
        tenantId,
        actorUserId: actor.actorId,
        action: "SHIPMENT_TRACKING_SYNCED",
        resourceType: "Shipment",
        resourceId: shipmentId,
        metadata: {
          shipmentId,
          carrierCode: normalizedCarrierCode,
          previousStatus: shipment.status,
          nextStatus: updatedShipment.status,
          trackingNumberPresent: Boolean(updatedShipment.trackingNumber),
          eventsCount: tracking.events.length,
        },
      });
    }

    return {
      ...buildShipmentTrackingSyncResult(updatedShipment, tracking),
      portalTrackingSyncState,
    };
  } catch (error) {
    const appError =
      error instanceof AppError ? error : mapCarrierErrorToAppError(error);

    if (actor.actorType === "USER" && actor.actorId) {
      await recordUserAuditLog({
        tenantId,
        actorUserId: actor.actorId,
        action: "SHIPMENT_TRACKING_SYNC_FAILED",
        resourceType: "Shipment",
        resourceId: shipmentId,
        metadata: {
          shipmentId,
          carrierCode: normalizedCarrierCode,
          previousStatus: shipment.status,
          nextStatus: shipment.status,
          trackingNumberPresent: Boolean(shipment.trackingNumber),
          eventsCount: 0,
          errorCode: appError.code,
        },
      });
    }

    throw appError;
  }
}

async function resolveViettelPostSyncToken(tenantId: string): Promise<string> {
  try {
    const creds = await resolveCarrierRuntimeCredentials(tenantId, "VIETTEL_POST");
    if (creds && creds.payload && typeof creds.payload === "object") {
      const p = creds.payload as Record<string, unknown>;
      const clientId = typeof p.clientId === "string" ? p.clientId.trim() : "";
      const clientSecret = typeof p.clientSecret === "string" ? p.clientSecret.trim() : "";
      const authUrl = typeof p.authUrl === "string" && p.authUrl.trim() ? p.authUrl.trim() : "https://auth-global.viettelpost.vn";
      if (clientId && clientSecret) {
        const tokenRes = await fetch(`${authUrl.replace(/\/+$/, "")}/connect/token`, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            accept: "application/json",
          },
          body: new URLSearchParams({
            grant_type: "client_credentials",
            client_id: clientId,
            client_secret: clientSecret,
          }),
        });
        if (tokenRes.ok) {
          const body = (await tokenRes.json()) as Record<string, unknown>;
          if (body && typeof body.access_token === "string" && body.access_token) {
            return body.access_token;
          }
        }
      }
    }
  } catch {
    // fallback to env token
  }

  const token = process.env.VIETTEL_POST_BEARER_TOKEN?.trim();
  if (token) {
    return token;
  }

  throw new AppError(
    "CARRIER_ERROR",
    "Viettel Post access token is not configured.",
    503,
  );
}

export async function syncViettelPostTrackingBatch(
  tenantId: string,
  actor: ShipmentActor,
  options?: { cronNewTrackingOnly?: boolean },
) {
  const reconciliation = options?.cronNewTrackingOnly
    ? { reconciled: 0, reviewRequired: 0, failedAccounts: 0 }
    : await reconcileVpReplacements(tenantId, actor);
  const token = await resolveViettelPostSyncToken(tenantId).catch(() => null);
  if (!token && options?.cronNewTrackingOnly) throw new AppError("CARRIER_ERROR", "Viettel Post access token is not available.", 503);
  if (!token) return { ...(await syncViettelPostTrackingCandidates(tenantId, actor)), source: "fallback" as const, reconciliation };
  const creds = await resolveCarrierRuntimeCredentials(tenantId, "VIETTEL_POST").catch(() => null);
  const p = creds?.payload as Record<string, unknown> | undefined;
  const baseOrderUrl =
    typeof p?.orderUrl === "string" && p.orderUrl.trim()
      ? p.orderUrl.trim()
      : (process.env.VIETTEL_POST_ORDER_URL?.trim() || "https://api-global.viettelpost.vn");
  const searchUrl = resolveViettelPostOrderUrl(
    baseOrderUrl,
    `/api/partner/order/shipment?skipCount=0&maxResultCount=${options?.cronNewTrackingOnly ? 50 : 200}`,
  );

  const res = await fetch(searchUrl, {
    headers: {
      accept: "application/json",
      authorization: `Bearer ${token}`,
    },
  }).catch(() => null);

  if (!res || !res.ok) {
    if (options?.cronNewTrackingOnly) throw new AppError("CARRIER_ERROR", "Viettel Post account lookup failed.", 503);
    return { ...(await syncViettelPostTrackingCandidates(tenantId, actor)), source: "fallback" as const, reconciliation };
  }

  const data = await res.json();
  const vtpItems: Array<{
    id?: string;
    orderId?: string | null;
    shipmentCode?: string | null;
    vtpOrderNumber?: string | null;
    trackingCode?: string | null;
    trackingNumber?: string | null;
    labelUrl?: string | null;
    labelUrlVTP?: string | null;
    status?: number | null;
    dateCreate?: string | null;
    shipBy?: string | null;
  }> = (data?.data?.items ?? data?.items ?? []).filter((it: Record<string, unknown>) => Boolean(it.orderId));

  const externalOrderIds = [
    ...new Set(vtpItems.map((it) => it.orderId!).filter(Boolean)),
  ];

  const matchedOrders = await findOrdersForViettelPostSync(
    tenantId,
    externalOrderIds,
  );

  let updated = 0;
  let created = 0;
  let matched = 0;
  const selectedRecords = new Set<(typeof vtpItems)[number]>();
  const processedRecords = new Set<(typeof vtpItems)[number]>();
  const skippedReasons = new Map<(typeof vtpItems)[number], string>();

  for (const order of matchedOrders) {
    const orderRecords = vtpItems.filter((it) => it.orderId === order.externalOrderId || it.orderId === order.orderNumber);
    if (options?.cronNewTrackingOnly && order.shipments.some((shipment) => Boolean(shipment.trackingNumber?.trim()))) {
      for (const item of orderRecords) skippedReasons.set(item, "Bỏ qua: đơn đã có mã tracking.");
      continue;
    }
    const eligible = (it: (typeof vtpItems)[number]) => !order.shipments.some(s => s.status === "CANCELLED" && matchesViettelShipment(s, it)) && (!order.shipments.length || order.shipments.some(s => s.status !== "CANCELLED" && matchesViettelShipment(s, it)));
    const latest = options?.cronNewTrackingOnly ? selectLatestViettelRecord(orderRecords) : null;
    let verifiedLatest = true;
    if (options?.cronNewTrackingOnly && latest) {
      try {
        if (!creds || !order.externalOrderId) throw new Error("Cannot verify order");
        const allRecords = await lookupViettelPostOrderShipments({ tenantId, credentials: creds }, order.externalOrderId);
        const verified = selectLatestViettelRecord(allRecords);
        verifiedLatest = !!verified && Boolean((latest.id && verified.id === latest.id) || ((latest.vtpOrderNumber || latest.shipmentCode) && verified.shipmentCode === (latest.vtpOrderNumber || latest.shipmentCode)));
      } catch { verifiedLatest = false; }
    }
    const vtp = options?.cronNewTrackingOnly ? (latest && verifiedLatest && eligible(latest) ? latest : null) : orderRecords.find(eligible);
    if (options?.cronNewTrackingOnly) {
      for (const item of orderRecords) {
        if (!latest) skippedReasons.set(item, "Không xác định được bản ghi mới nhất; cần kiểm tra thời gian tạo.");
        else if (item !== latest) skippedReasons.set(item, "Bỏ qua bản ghi cũ hơn của cùng đơn.");
        else if (!verifiedLatest) skippedReasons.set(item, "Không xác minh được đây là bản ghi mới nhất của đơn; cần kiểm tra.");
        else if (!vtp) skippedReasons.set(item, "Bản ghi mới nhất không khớp vận đơn hiện có.");
      }
    }
    if (!vtp) continue;
    selectedRecords.add(vtp);

    const rawTracking = vtp.trackingCode || vtp.trackingNumber;
    const trackingNumber = normalizeViettelPostTrackingNumber(rawTracking) || "";
    const carrierShipmentId = vtp.vtpOrderNumber || vtp.shipmentCode;
    const labelUrl = vtp.labelUrl || vtp.labelUrlVTP;

    if (!trackingNumber && !carrierShipmentId) continue;

    const carrier = vtp.shipBy ? vtp.shipBy.toUpperCase() : "USPS";
    const carrierStatus = normalizeTrackingStatus(typeof vtp.status === "number" ? vtp.status : null);
    const status = carrierStatus === "RETURNED" ? "EXCEPTION" : carrierStatus;
    if (status === "UNKNOWN") continue;
    const lineShip = asRecord((vtp as Record<string, unknown>).lineShip);
    const lineShipName = typeof lineShip?.name === "string" ? lineShip.name : undefined;
    const lineShipCode = typeof lineShip?.code === "string" ? lineShip.code : undefined;
    const shippingMethod = carrier === "USPS" ? "USPS First Class" : (lineShipName || "Standard");

    const metadata = {
      safe: {
        ...(vtp.vtpOrderNumber ? { vtpOrderNumber: vtp.vtpOrderNumber } : {}),
        ...(vtp.shipmentCode ? { shipmentCode: vtp.shipmentCode } : {}),
        ...(labelUrl ? { labelUrl } : {}),
        carrierName: carrier,
        finalMileCarrier: carrier,
        shippingMethod,
        ...(lineShipCode ? { shippingMethodCode: lineShipCode } : {}),
        ...(lineShipName ? { shippingMethodName: lineShipName } : {}),
      },
      carrier: {
        finalMileCarrier: carrier,
        carrierName: carrier,
        shippingMethod,
        ...(vtp.vtpOrderNumber ? { vtpOrderNumber: vtp.vtpOrderNumber } : {}),
        ...(vtp.shipmentCode ? { shipmentCode: vtp.shipmentCode } : {}),
        ...(lineShipCode ? { shippingMethodCode: lineShipCode } : {}),
        ...(lineShipName ? { shippingMethodName: lineShipName } : {}),
      },
    };

    if (order.shipments.length > 0) {
      for (const s of order.shipments) {
        if (s.status === "CANCELLED" || s.carrierCode !== "VIETTEL_POST" || !creds?.carrierAccountId || s.carrierAccountId !== creds.carrierAccountId || !matchesViettelShipment(s, vtp)) continue;
        const needsUpdate =
          s.trackingNumber !== trackingNumber ||
          (carrierShipmentId && s.carrierShipmentId !== carrierShipmentId) ||
          (labelUrl && s.labelUrl !== labelUrl) ||
          s.status !== status ||
          !getFinalMileCarrier(s.metadata) ||
          !getShippingMethod(s.metadata);

        matched++;
        processedRecords.add(vtp);
        if (needsUpdate) {
          await linkViettelPostTrackingToShipment({
            tenantId,
            shipmentId: s.id,
            carrierShipmentId: carrierShipmentId || s.carrierShipmentId || "VTP",
            trackingNumber: trackingNumber || s.trackingNumber || "",
            labelUrl: labelUrl ?? undefined,
            status,
            metadata: {
              ...asRecord(s.metadata),
              safe: { ...asRecord(asRecord(s.metadata)?.safe), ...metadata.safe },
              carrier: { ...asRecord(asRecord(s.metadata)?.carrier), ...metadata.carrier },
            },
            actorType: actor.actorType,
            actorId: actor.actorId,
          });

          if (s.actualShipAt && ["IN_TRANSIT", "DELIVERED"].includes(status) && trackingNumber && trackingNumber !== s.trackingNumber) {
            await sendPortalTrackingUpdate({
              orderId: order.externalOrderId,
              tracking: trackingNumber,
              carrier,
              fulfillment: "Viettel Post",
              sourceChannel: order.sourceChannel,
              actualShipAt: s.actualShipAt ?? undefined,
            });
          }
          updated++;
        }
      }
    } else {
      await createViettelPostShipmentForOrder({
        tenantId,
        orderId: order.id,
        carrierShipmentId: carrierShipmentId || "VTP",
        trackingNumber: trackingNumber || "",
        labelUrl: labelUrl ?? undefined,
        status,
        items: order.items.map((it) => ({
          orderItemId: it.id,
          quantity: it.quantity,
        })),
        metadata,
        actorType: actor.actorType,
        actorId: actor.actorId,
      });
      created++;
      matched++;
      processedRecords.add(vtp);
    }
  }

  const unprocessedRecords = vtpItems.filter((item) => !processedRecords.has(item)).map((item) => {
    const orderExists = matchedOrders.some((order) => item.orderId === order.externalOrderId || item.orderId === order.orderNumber);
    let reason = "Bản ghi chưa được chọn để xử lý trong lượt này.";
    if (skippedReasons.has(item)) reason = skippedReasons.get(item)!;
    else if (!orderExists) reason = "Không tìm thấy đơn hàng tương ứng trong Fulfillment.";
    else if (selectedRecords.has(item)) {
      const tracking = normalizeViettelPostTrackingNumber(item.trackingCode || item.trackingNumber);
      if (!tracking && !item.vtpOrderNumber && !item.shipmentCode) reason = "Thiếu mã tracking và mã vận đơn Viettel.";
      else if (normalizeTrackingStatus(typeof item.status === "number" ? item.status : null) === "UNKNOWN") reason = "Trạng thái Viettel chưa được hỗ trợ.";
      else reason = "Không có vận đơn phù hợp với tài khoản Viettel đang đồng bộ.";
    }
    return { orderId: item.orderId || "", shipmentCode: item.vtpOrderNumber || item.shipmentCode || "", reason };
  });

  return {
    unprocessedRecords,
    ...(options?.cronNewTrackingOnly ? { selectionPolicy: "latest_in_page" as const } : {}),
    source: "batch" as const,
    matched,
    attempted: vtpItems.length,
    synced: updated + created,
    noActualShipEvent: 0,
    failed: 0,
    portalSynced: 0,
    portalFailed: 0,
    results: [] as Array<{
      shipmentId: string;
      outcome: "synced" | "no_actual_ship_event" | "failed" | "portal";
      portalTrackingSyncState?: "SYNCED" | "FAILED" | null;
      errorCode?: string;
    }>,
    updated,
    created,
    reconciliation,
  };
}

async function syncViettelPostTrackingCandidates(
  tenantId: string,
  actor: ShipmentActor,
) {
  const candidates = await listTrackingSyncCandidates(
    tenantId,
    TRACKING_SYNC_BATCH_LIMIT,
    "VIETTEL_POST",
  );

  let updated = 0;
  const results: Array<{
    shipmentId: string;
    outcome: "synced" | "no_actual_ship_event" | "failed" | "portal";
    portalTrackingSyncState?: "SYNCED" | "FAILED" | null;
    errorCode?: string;
  }> = [];

  for (const candidate of candidates) {
    try {
      const res = await syncShipmentTracking(tenantId, candidate.id, actor);
      results.push({
        shipmentId: candidate.id,
        outcome: "synced",
        portalTrackingSyncState: res.portalTrackingSyncState,
      });
      updated++;
    } catch (err) {
      results.push({
        shipmentId: candidate.id,
        outcome: "failed",
        errorCode: err instanceof Error ? err.message : "TRACKING_FAILED",
      });
    }
  }

  return {
    attempted: candidates.length,
    synced: updated,
    noActualShipEvent: 0,
    failed: results.filter((r) => r.outcome === "failed").length,
    portalSynced: 0,
    portalFailed: 0,
    results,
    updated,
    created: 0,
  };
}

export async function syncTrackingBatch(
  tenantId: string,
  actor: ShipmentActor,
  carrierCodeFilter?: string,
) {
  if (carrierCodeFilter === "VIETTEL_POST") {
    return syncViettelPostTrackingBatch(tenantId, actor);
  }

  const candidates = await listTrackingSyncCandidates(
    tenantId,
    TRACKING_SYNC_BATCH_LIMIT,
    carrierCodeFilter,
  );
  const results: Array<{
    shipmentId: string;
    outcome: "synced" | "no_actual_ship_event" | "failed" | "portal";
    portalTrackingSyncState?: "SYNCED" | "FAILED" | null;
    errorCode?: string;
  }> = [];

  for (const candidate of candidates) {
    if (candidate.step === "portal") {
      try {
        const portalTrackingSyncState = await syncShipmentPortalTracking(
          tenantId,
          candidate.id,
        );
        results.push({
          shipmentId: candidate.id,
          outcome: "portal",
          portalTrackingSyncState:
            portalTrackingSyncState === "SKIPPED" ? null : portalTrackingSyncState,
        });
      } catch {
        results.push({
          shipmentId: candidate.id,
          outcome: "portal",
          portalTrackingSyncState: "FAILED",
        });
      }
      continue;
    }

    try {
      const result = await syncShipmentTracking(tenantId, candidate.id, actor);
      results.push({
        shipmentId: candidate.id,
        outcome: classifyTrackingSyncBatchResult(result.shipment),
        portalTrackingSyncState: result.portalTrackingSyncState,
      });
    } catch (error) {
      results.push({
        shipmentId: candidate.id,
        outcome: "failed",
        errorCode: error instanceof AppError ? error.code : "CARRIER_ERROR",
      });
    }
  }

  return {
    attempted: candidates.length,
    synced: results.filter((result) => result.outcome === "synced").length,
    noActualShipEvent: results.filter(
      (result) => result.outcome === "no_actual_ship_event",
    ).length,
    failed: results.filter((result) => result.outcome === "failed").length,
    portalSynced: results.filter(
      (result) => result.portalTrackingSyncState === "SYNCED",
    ).length,
    portalFailed: results.filter(
      (result) => result.portalTrackingSyncState === "FAILED",
    ).length,
    results,
  };
}

export async function syncEtsyTrackingBatch(
  tenantId: string,
  actor: ShipmentActor,
): Promise<EtsyTrackingSyncBatchResult> {
  const candidates = await listEtsyTrackingSyncCandidates(
    tenantId,
    ETSY_TRACKING_SYNC_BATCH_LIMIT,
  );
  const result: EtsyTrackingSyncBatchResult = {
    attempted: candidates.length,
    yunSynced: 0,
    noActualShipEvent: 0,
    yunFailed: 0,
    portalSynced: 0,
    portalFailed: 0,
  };

  for (const candidate of candidates) {
    if (candidate.step === "portal") {
      const portalState = await syncShipmentPortalTracking(tenantId, candidate.id);
      if (portalState === "SYNCED") result.portalSynced += 1;
      if (portalState === "FAILED") result.portalFailed += 1;
      continue;
    }

    try {
      const synced = await syncShipmentTracking(tenantId, candidate.id, actor);
      if (!synced.shipment.actualShipAt) {
        result.noActualShipEvent += 1;
      } else {
        result.yunSynced += 1;
        if (synced.portalTrackingSyncState === "SYNCED") result.portalSynced += 1;
        if (synced.portalTrackingSyncState === "FAILED") result.portalFailed += 1;
      }
    } catch {
      result.yunFailed += 1;
    }
  }

  return result;
}

async function syncShipmentPortalTracking(
  tenantId: string,
  shipmentId: string,
  shipment = undefined as ShipmentDetail | undefined,
): Promise<"SYNCED" | "FAILED" | "SKIPPED"> {
  const currentShipment = shipment ?? (await getTenantShipmentDetail(tenantId, shipmentId));
  if (!currentShipment.actualShipAt || !currentShipment.trackingNumber) return "SKIPPED";

  const portalTrackingSync = await sendPortalTrackingUpdate({
    orderId: currentShipment.externalOrderId,
    tracking: currentShipment.trackingNumber,
    fulfillment: "LNG Group",
    sourceChannel: currentShipment.sourceChannel,
    actualShipAt: currentShipment.actualShipAt,
  });
  if (!portalTrackingSync.attempted) return "SKIPPED";

  await savePortalTrackingSyncState({
    tenantId,
    shipmentId,
    result: portalTrackingSync,
  });
  return portalTrackingSync.delivered ? "SYNCED" : "FAILED";
}

export async function resolveYunWebhookShipment(input: {
  waybillNumber?: string | null;
  trackingNumber?: string | null;
  customerOrderNumber?: string | null;
}) {
  return findYunWebhookShipment(input);
}

export async function applyYunWebhookTrackingUpdate(input: {
  shipment: ShipmentDetail;
  carrierStatus: CarrierNormalizedTrackingStatus | null;
  trackingNumber?: string | null;
  carrierShipmentId?: string | null;
  actualShipAt?: Date;
  actualShipEvidence?: Prisma.InputJsonValue;
}) {
  const nextTrackingNumber =
    !input.shipment.trackingNumber && input.trackingNumber
      ? input.trackingNumber
      : undefined;
  const nextCarrierShipmentId =
    !input.shipment.carrierShipmentId && input.carrierShipmentId
      ? input.carrierShipmentId
      : undefined;
  const statusDecision = chooseTrackingShipmentStatus(
    input.shipment,
    input.carrierStatus,
  );
  const actualShipAt = input.shipment.actualShipAt ? undefined : input.actualShipAt;

  const updatedShipment = await updateShipmentTrackingSyncResult({
    tenantId: input.shipment.tenantId,
    shipmentId: input.shipment.id,
    status: statusDecision.nextStatus,
    trackingNumber: nextTrackingNumber,
    carrierShipmentId: nextCarrierShipmentId,
    actualShipAt,
    actualShipEvidence: actualShipAt ? input.actualShipEvidence : undefined,
    statusChanged: statusDecision.nextStatus !== input.shipment.status,
    statusNote: statusDecision.note,
    actorType: "SYSTEM",
    actorId: "yun-webhook",
  });

  let portalTrackingSync = null;
  if (
    (!input.shipment.trackingNumber && updatedShipment.trackingNumber) ||
    actualShipAt
  ) {
    portalTrackingSync = await sendPortalTrackingUpdate({
      orderId: input.shipment.externalOrderId,
      tracking: updatedShipment.trackingNumber,
      fulfillment: "LNG Group",
      sourceChannel: input.shipment.sourceChannel,
      actualShipAt: updatedShipment.actualShipAt,
      shipEvidence: toPortalShipEvidence(updatedShipment.actualShipEvidence),
    });
  }

  return {
    shipment: updatedShipment,
    portalTrackingSync,
  };
}

function chooseTrackingShipmentStatus(
  shipment: Pick<ShipmentDetail, "status" | "statusHistory">,
  carrierStatus: CarrierNormalizedTrackingStatus | null,
  carrierEventAt: Date | null = null,
): { nextStatus: ShipmentDetail["status"]; note: string } {
  const currentStatus = shipment.status;
  if (!carrierStatus) {
    return {
      nextStatus: currentStatus,
      note: "Shipment tracking synced.",
    };
  }

  if (carrierStatus === "TRACKING_PENDING") {
    return {
      nextStatus: ["CREATED", "LABEL_READY", "TRACKING_PENDING"].includes(
        currentStatus,
      )
        ? "TRACKING_PENDING"
        : currentStatus,
      note: "Shipment tracking pending.",
    };
  }

  if (carrierStatus === "IN_TRANSIT") {
    const deliveredStatus = [...shipment.statusHistory]
      .reverse()
      .find((entry) => entry.status === "DELIVERED");
    return {
      nextStatus: currentStatus === "CANCELLED" ||
        !shouldApplyTrackingStatusTransition({
          currentStatus,
          carrierStatus,
          carrierEventAt,
          currentStatusRecordedAt: deliveredStatus?.createdAt ?? null,
        })
        ? currentStatus
        : "IN_TRANSIT",
      note: "Shipment tracking synced: in transit.",
    };
  }

  if (carrierStatus === "DELIVERED") {
    return {
      nextStatus: "DELIVERED",
      note: "Shipment tracking synced: delivered.",
    };
  }

  if (carrierStatus === "EXCEPTION") {
    return {
      nextStatus: ["DELIVERED", "CANCELLED"].includes(currentStatus)
        ? currentStatus
        : "EXCEPTION",
      note: "Shipment tracking synced: exception.",
    };
  }

  if (carrierStatus === "CANCELLED") {
    return {
      nextStatus: currentStatus === "DELIVERED" ? currentStatus : "CANCELLED",
      note: "Shipment tracking synced: cancelled.",
    };
  }

  if (carrierStatus === "RETURNED") {
    return {
      nextStatus: ["DELIVERED", "CANCELLED"].includes(currentStatus)
        ? currentStatus
        : "EXCEPTION",
      note: "Shipment tracking synced: returned.",
    };
  }

  if (carrierStatus === "UNKNOWN") {
    return {
      nextStatus: ["CREATED", "TRACKING_PENDING"].includes(currentStatus)
        ? "TRACKING_PENDING"
        : currentStatus,
      note: "Shipment tracking synced: status unknown.",
    };
  }

  return {
    nextStatus: currentStatus,
    note: "Shipment tracking synced.",
  };
}

function logShipmentTrackingFlow(step: string, metadata: Record<string, unknown>) {
  if (process.env.SHIPMENT_TRACKING_FLOW_DEBUG !== "true") {
    return;
  }

  console.info("[shipment-tracking-flow]", {
    step,
    ...metadata,
  });
}

function buildShipmentTrackingSyncResult(
  shipment: ShipmentDetail,
  tracking: GetCarrierTrackingResult,
): ShipmentTrackingSyncResult {
  return {
    shipment: {
      id: shipment.id,
      status: shipment.status,
      carrierCode: shipment.carrierCode,
      carrierShipmentId: shipment.carrierShipmentId,
      trackingNumber: shipment.trackingNumber,
      actualShipAt: shipment.actualShipAt,
      updatedAt: shipment.updatedAt,
    },
    tracking: {
      status: tracking.status ?? null,
      latestEvent: tracking.latestEvent
        ? {
            eventTime: tracking.latestEvent.eventTime,
            message: tracking.latestEvent.message ?? null,
            location: tracking.latestEvent.location ?? null,
          }
        : null,
      eventsCount: tracking.events.length,
    },
    portalTrackingSyncState: null,
  };
}

function buildStoredTrackingSyncResult(
  shipment: ShipmentDetail,
  portalTrackingSyncState: ShipmentTrackingSyncResult["portalTrackingSyncState"],
): ShipmentTrackingSyncResult {
  return {
    shipment: {
      id: shipment.id,
      status: shipment.status,
      carrierCode: shipment.carrierCode,
      carrierShipmentId: shipment.carrierShipmentId,
      trackingNumber: shipment.trackingNumber,
      actualShipAt: shipment.actualShipAt,
      updatedAt: shipment.updatedAt,
    },
    tracking: { status: null, latestEvent: null, eventsCount: 0 },
    portalTrackingSyncState,
  };
}

function toPortalShipEvidence(value: ShipmentDetail["actualShipEvidence"]) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : undefined;
}

function assertOrderCanBeCancelled(orderState: {
  status: string;
  statusHistory: Array<{ createdAt: Date }>;
}) {
  if (orderState.status === "IN_PROCESSING") {
    return;
  }

  if (orderState.status !== "SHIPPED") {
    throw new AppError(
      "CONFLICT",
      "Order cannot be cancelled from its current status.",
      409,
      {
        orderStatus: orderState.status,
        allowedStatuses: ["IN_PROCESSING", "SHIPPED"],
      },
    );
  }

  const shippedAt = orderState.statusHistory[0]?.createdAt;
  const windowExpiresAt = shippedAt
    ? new Date(shippedAt.getTime() + SHIPPED_CANCEL_WINDOW_MS)
    : null;

  if (!shippedAt || Date.now() > shippedAt.getTime() + SHIPPED_CANCEL_WINDOW_MS) {
    throw new AppError(
      "CONFLICT",
      "Shipped orders can only be cancelled within 30 minutes after confirmation.",
      409,
      {
        orderStatus: orderState.status,
        cancelWindowMinutes: 30,
        shippedAt: shippedAt?.toISOString() ?? null,
        cancelWindowExpiresAt: windowExpiresAt?.toISOString() ?? null,
      },
    );
  }
}

function buildCreateCarrierShipmentInputFromPreparation(
  tenantId: string,
  shipment: NonNullable<Awaited<ReturnType<typeof getShipmentCarrierPreparation>>>,
  carrierCode: string,
  carrierAccountId: string | null,
  options?: ExecuteShipmentInput["options"],
): CreateCarrierShipmentInput {
  const parcelOverrideByOrderItemId = new Map(
    options?.parcels
      ?.filter((parcel) => parcel.orderItemId)
      .map((parcel) => [parcel.orderItemId as string, parcel]) ?? [],
  );
  const parcelOverrideBySku = new Map(
    options?.parcels
      ?.filter((parcel) => parcel.sku)
      .map((parcel) => [parcel.sku as string, parcel]) ?? [],
  );

  return {
    tenantId,
    shipmentId: shipment.id,
    orderId: shipment.orderId,
    externalOrderId: shipment.order.externalOrderId,
    orderNumber: shipment.order.orderNumber,
    carrierCode,
    carrierAccountId,
    recipient: {
      name: buildReceiverNameOverride(options, shipment.order.recipientName),
      phone: options?.receiverPhone ?? shipment.order.recipientPhone ?? undefined,
      email: options?.receiverEmail ?? shipment.order.recipientEmail ?? undefined,
      line1:
        options?.receiverStreet ?? jsonString(shipment.order.recipientAddress, "line1"),
      line2: jsonString(shipment.order.recipientAddress, "line2"),
      city: options?.receiverCity ?? jsonString(shipment.order.recipientAddress, "city"),
      state: options?.receiverState ?? jsonString(shipment.order.recipientAddress, "state"),
      postalCode:
        options?.receiverZip ?? jsonString(shipment.order.recipientAddress, "postalCode"),
      country:
        options?.receiverCountryCode ??
        jsonString(shipment.order.recipientAddress, "country") ??
        shipment.order.destinationCountry ??
        undefined,
    },
    destinationCountry: shipment.order.destinationCountry,
    items: shipment.items.map((item) => ({
      ...buildCarrierShipmentItemInput(
        item,
        parcelOverrideByOrderItemId.get(item.orderItemId) ??
          (item.orderItem.sku
            ? parcelOverrideBySku.get(item.orderItem.sku)
            : undefined),
      ),
    })),
    metadata: {
      source: "shipment_execution_service",
      ...(options?.shippingMethodCode
        ? { shippingMethodCode: options.shippingMethodCode }
        : {}),
      ...(options?.sourceCode ? { sourceCode: options.sourceCode } : {}),
      ...(options?.receiverCompany
        ? { receiverCompany: options.receiverCompany }
        : {}),
      ...(options?.weight !== undefined ? { weight: options.weight } : {}),
      ...(options?.length !== undefined ? { length: options.length } : {}),
      ...(options?.width !== undefined ? { width: options.width } : {}),
      ...(options?.height !== undefined ? { height: options.height } : {}),
      ...(options?.sizeUnits ? { sizeUnits: options.sizeUnits } : {}),
      ...(options?.packageCount !== undefined
        ? { packageCount: options.packageCount }
        : {}),
      ...(options?.applicationType !== undefined
        ? { applicationType: options.applicationType }
        : {}),
      ...(options?.returnOption !== undefined
        ? { returnOption: options.returnOption }
        : {}),
      ...(options?.tariffPrepay !== undefined
        ? { tariffPrepay: options.tariffPrepay }
        : {}),
      ...(options?.insuranceOption !== undefined
        ? { insuranceOption: options.insuranceOption }
        : {}),
      ...(options?.iossNumber ? { iossNumber: options.iossNumber } : {}),
      ...(options?.hsCode ? { hsCode: options.hsCode } : {}),
    },
  };
}

function buildCreateCarrierShipmentInputFromDirectOrder(
  tenantId: string,
  order: NonNullable<Awaited<ReturnType<typeof getDirectShipOrderPreparation>>>,
  carrierCode: string,
  carrierAccountId: string | null,
  options?: ExecuteShipmentInput["options"],
): CreateCarrierShipmentInput {
  const parcelOverrideByOrderItemId = new Map(
    options?.parcels
      ?.filter((parcel) => parcel.orderItemId)
      .map((parcel) => [parcel.orderItemId as string, parcel]) ?? [],
  );
  const parcelOverrideBySku = new Map(
    options?.parcels
      ?.filter((parcel) => parcel.sku)
      .map((parcel) => [parcel.sku as string, parcel]) ?? [],
  );

  return {
    tenantId,
    shipmentId: order.id,
    orderId: order.id,
    externalOrderId: order.externalOrderId,
    orderNumber: order.orderNumber,
    carrierCode,
    carrierAccountId,
    recipient: {
      name: buildReceiverNameOverride(options, order.recipientName),
      phone: options?.receiverPhone ?? order.recipientPhone ?? undefined,
      email: options?.receiverEmail ?? order.recipientEmail ?? undefined,
      line1: options?.receiverStreet ?? jsonString(order.recipientAddress, "line1"),
      line2: jsonString(order.recipientAddress, "line2"),
      city: options?.receiverCity ?? jsonString(order.recipientAddress, "city"),
      state: options?.receiverState ?? jsonString(order.recipientAddress, "state"),
      postalCode: options?.receiverZip ?? jsonString(order.recipientAddress, "postalCode"),
      country:
        options?.receiverCountryCode ??
        jsonString(order.recipientAddress, "country") ??
        order.destinationCountry ??
        undefined,
    },
    destinationCountry: order.destinationCountry,
    items: order.items.map((item) =>
      buildCarrierShipmentItemInputFromOrderItem(
        item,
        parcelOverrideByOrderItemId.get(item.id) ??
          (item.sku ? parcelOverrideBySku.get(item.sku) : undefined),
      ),
    ),
    metadata: {
      source: "direct_order_ship",
      ...(options?.shippingMethodCode
        ? { shippingMethodCode: options.shippingMethodCode }
        : {}),
      ...(options?.sourceCode ? { sourceCode: options.sourceCode } : {}),
      ...(options?.receiverCompany
        ? { receiverCompany: options.receiverCompany }
        : {}),
      ...(options?.weight !== undefined ? { weight: options.weight } : {}),
      ...(options?.length !== undefined ? { length: options.length } : {}),
      ...(options?.width !== undefined ? { width: options.width } : {}),
      ...(options?.height !== undefined ? { height: options.height } : {}),
      ...(options?.sizeUnits ? { sizeUnits: options.sizeUnits } : {}),
      ...(options?.packageCount !== undefined
        ? { packageCount: options.packageCount }
        : {}),
      ...(options?.applicationType !== undefined
        ? { applicationType: options.applicationType }
        : {}),
      ...(options?.returnOption !== undefined
        ? { returnOption: options.returnOption }
        : {}),
      ...(options?.tariffPrepay !== undefined
        ? { tariffPrepay: options.tariffPrepay }
        : {}),
      ...(options?.insuranceOption !== undefined
        ? { insuranceOption: options.insuranceOption }
        : {}),
      ...(options?.iossNumber ? { iossNumber: options.iossNumber } : {}),
      ...(options?.hsCode ? { hsCode: options.hsCode } : {}),
    },
  };
}

function resolveDirectOrderDestinationCountry(
  order: NonNullable<Awaited<ReturnType<typeof getDirectShipOrderPreparation>>>,
  options?: ExecuteShipmentInput["options"],
) {
  return (
    options?.receiverCountryCode ??
    jsonString(order.recipientAddress, "country") ??
    order.destinationCountry ??
    null
  );
}

function buildCarrierShipmentItemInput(
  item: NonNullable<
    Awaited<ReturnType<typeof getShipmentCarrierPreparation>>
  >["items"][number],
  override: ShipParcelOverride | undefined,
) {
  return {
    shipmentItemId: item.id,
    orderItemId: item.orderItemId,
    externalItemId: item.orderItem.externalItemId,
    sku: item.orderItem.sku,
    name: item.orderItem.title ?? item.orderItem.name,
    quantity: item.quantity,
    weight: override?.unitWeight ?? decimalToNumber(item.orderItem.weight),
    declaredValue:
      override?.unitPrice ?? decimalToNumber(item.orderItem.declaredValue),
    eName: override?.eName,
    cName: override?.cName,
    currencyCode: override?.currencyCode,
    invoicePart: override?.invoicePart,
    invoiceUsage: override?.invoiceUsage,
    remark: override?.remark,
  };
}

function buildCarrierShipmentItemInputFromOrderItem(
  item: NonNullable<
    Awaited<ReturnType<typeof getDirectShipOrderPreparation>>
  >["items"][number],
  override: ShipParcelOverride | undefined,
) {
  return {
    shipmentItemId: item.id,
    orderItemId: item.id,
    externalItemId: item.externalItemId,
    sku: item.sku,
    name: item.title ?? item.name,
    quantity: item.quantity,
    weight: override?.unitWeight ?? decimalToNumber(item.weight),
    declaredValue: override?.unitPrice ?? decimalToNumber(item.declaredValue),
    eName: override?.eName,
    cName: override?.cName,
    currencyCode: override?.currencyCode,
    invoicePart: override?.invoicePart,
    invoiceUsage: override?.invoiceUsage,
    remark: override?.remark,
  };
}

function jsonString(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }

  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" && field.trim() ? field.trim() : undefined;
}

function readShipmentMetadataString(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }

  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" && field.trim() ? field.trim() : undefined;
}

function buildReceiverNameOverride(
  options: ExecuteShipmentInput["options"] | undefined,
  fallbackName: string | null,
) {
  const firstName = options?.receiverFirstName?.trim();
  const lastName = options?.receiverLastName?.trim();
  if (firstName && lastName) {
    return `${firstName} ${lastName}`;
  }
  if (firstName) {
    return `${firstName} ${firstName}`;
  }
  if (fallbackName?.trim()) {
    const parts = fallbackName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      return `${parts[0]} ${parts[0]}`;
    }
    return fallbackName.trim();
  }
  return undefined;
}

function decimalToNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (
    typeof value === "object" &&
    "toNumber" in value &&
    typeof value.toNumber === "function"
  ) {
    const numberValue = value.toNumber();
    return Number.isFinite(numberValue) ? numberValue : null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function applyYunEnvironmentOverride<T extends { payload: Record<string, unknown> }>(
  credentials: T,
  environment?: ShipmentYunEnvironment,
): T {
  if (!environment || (credentials as { carrierCode?: string }).carrierCode !== "YUNEXPRESS_OMS") {
    return credentials;
  }

  return {
    ...credentials,
    payload: {
      ...credentials.payload,
      baseUrl: environment === "live" ? YUN_LIVE_BASE_URL : YUN_TEST_BASE_URL,
      liveEnabled: true,
    },
  };
}

function readShipmentEnvironment(value: unknown): ShipmentYunEnvironment {
  const carrier =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>).carrier
      : undefined;
  const environment =
    typeof carrier === "object" && carrier !== null && !Array.isArray(carrier)
      ? (carrier as Record<string, unknown>).environmentMode
      : undefined;

  return environment === "live" ? "live" : "test";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toJsonObject(value: Record<string, unknown>): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;
}
