import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { createTwinklprintAdapter } from "@/integrations/twinklprint/adapter";
import { validateCarrierCredentialSaveInput } from "@/modules/carrier";
import { listTenantShipments, syncTrackingBatch } from "@/modules/shipment/service";
import { validateShipmentListQuery, validateShipOrderInput } from "@/modules/shipment/validation";
import { buildTwinklprintPayload } from "@/modules/shipment/twinklprint-mapping";
import { finishTwinklprintSubmission, startTwinklprintSubmission } from "@/modules/shipment/twinklprint-repository";
import { readTwinklprintOrder, runTwinklprintOrderAction, submitTwinklprintOrder } from "@/modules/shipment/twinklprint-service";
import { prisma } from "@/shared/db";

const reference = "TP-order-1";
const vendorId = "083410e7-b560-4a00-8d3a-de19cce26524";
const updatedAt = new Date(0);
const order = {
  status: "RECEIVED",
  updatedAt,
  shipments: [],
  recipientName: "Alex Example",
  recipientPhone: "+1 2025550199",
  destinationCountry: "US",
  recipientAddress: { line1: "123 Test Ave", line2: "Apt 4", city: "Los Angeles", state: "CA", postalCode: "90001" },
  items: [{ id: "item-1", quantity: 2, fulfillmentFile: { assets: [
    { slotKey: "front", url: "https://files.example.test/front.png" },
    { slotKey: "frontMockup", url: "https://files.example.test/mockup.png" },
  ] } }],
};
const mapping = { orderItemId: "item-1", sku: "print-sku-1", printTech: "DTG Print", frontSlot: "front", frontMockupSlot: "frontMockup", frontSize: "14x16" };
const orderInput = { carrierAccountId: "account-1", shippingMethod: "Standard", items: [mapping] };

test("maps the recipient and resolves artwork and quantity from the stored order", () => {
  const result = buildTwinklprintPayload(order, reference, { ...orderInput, items: [{ ...mapping, quantity: 99 }] });
  assert.equal(result.OrderId, reference);
  assert.equal(result.AddressLine2, "Apt 4");
  assert.equal(result.CountryCode, "US");
  assert.deepEqual(result.items, [{
    sku: "PRINT-SKU-1", quantity: 2, print_tech: "DTG Print", front_url: "https://files.example.test/front.png",
    mockup_front_url: "https://files.example.test/mockup.png", print_size_front: "14x16",
  }]);
});

test("maps a PDF label without sending recipient details", () => {
  const result = buildTwinklprintPayload({ ...order, recipientAddress: null }, reference, {
    items: [mapping], labelLink: "https://labels.example.test/order.pdf?signature=sample",
  });
  assert.equal(result.label_link, "https://labels.example.test/order.pdf?signature=sample");
  assert.equal(result.AddressLine1, undefined);
  assert.equal(result.Phone, undefined);
});

test("rejects foreign items, unknown slots, missing print size and insecure label URLs", () => {
  assert.throws(() => buildTwinklprintPayload(order, reference, { ...orderInput, items: [{ ...mapping, orderItemId: "foreign-item" }] }), /không thuộc đơn/);
  assert.throws(() => buildTwinklprintPayload(order, reference, { ...orderInput, items: [{ ...mapping, frontSlot: "toString" }] }), /không thuộc sản phẩm/);
  assert.throws(() => buildTwinklprintPayload(order, reference, { ...orderInput, items: [{ ...mapping, frontSize: "" }] }), /cần nhập khổ in/);
  assert.throws(() => buildTwinklprintPayload(order, reference, { labelLink: "http://labels.example.test/order.pdf", items: [mapping] }), /HTTPS/);
});

test("creates a single order without placing it or following redirects", async () => {
  const payload = buildTwinklprintPayload(order, reference, orderInput);
  let calls = 0;
  const adapter = createTwinklprintAdapter("mock.jwt.signature", async (url, init) => {
    calls++;
    assert.equal(url, "https://pubapi.twinklprint.com/api/v4/orders/single_order");
    assert.equal(init?.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer mock.jwt.signature");
    assert.deepEqual(JSON.parse(String(init.body)), JSON.parse(JSON.stringify(payload)));
    return response({ id: vendorId, order_id: reference, cost: 12.5 });
  });
  assert.deepEqual(await submitTwinklprintOrder(adapter, payload), {
    status: "CREATED", vendorId, vendorStatus: null, estimatedCost: 12.5, message: null,
  });
  assert.equal(calls, 1);
});

test("reconciles a timeout and a duplicate response by exact business identifier", async () => {
  const payload = buildTwinklprintPayload(order, reference, orderInput);
  for (const first of [null, 400]) {
    const methods: Array<string | undefined> = [];
    const adapter = createTwinklprintAdapter("mock.jwt.signature", async (url, init) => {
      methods.push(init?.method);
      if (init?.method === "POST") {
        if (!first) throw new Error("Test timeout");
        return new Response(null, { status: first });
      }
      assert.equal(url, `https://pubapi.twinklprint.com/api/v4/orders/${reference}`);
      return response({ id: vendorId, OrderId: reference, Status: "Test", total: 12.5 });
    });
    assert.equal((await submitTwinklprintOrder(adapter, payload)).vendorStatus, "Test");
    assert.deepEqual(methods, ["POST", "GET"]);
  }
});

test("keeps ambiguous results for review and allows validation corrections after an exact 404", async () => {
  const payload = buildTwinklprintPayload(order, reference, orderInput);
  const wrongOrder = createTwinklprintAdapter("mock.jwt.signature", async () => response({ id: vendorId, order_id: "other", OrderId: "other" }));
  const rejected = createTwinklprintAdapter("mock.jwt.signature", async (_url, init) => new Response(null, { status: init?.method === "POST" ? 400 : 404 }));
  assert.equal((await submitTwinklprintOrder(wrongOrder, payload)).status, "EXCEPTION");
  assert.equal((await submitTwinklprintOrder(rejected, payload)).status, "FAILED_CREATE");
});

test("scopes order and carrier account lookups to the authenticated tenant", async () => {
  const findOrder = prisma.order.findFirst;
  const findAccount = prisma.carrierAccount.findFirst;
  let orderReads = 0;
  let accountReads = 0;
  prisma.order.findFirst = (async (args: Prisma.OrderFindFirstArgs) => {
    orderReads++;
    assert.equal(args.where?.tenantId, "tenant-a");
    return args.where?.id === "order-1" ? order : null;
  }) as unknown as typeof findOrder;
  prisma.carrierAccount.findFirst = (async (args: Prisma.CarrierAccountFindFirstArgs) => {
    accountReads++;
    assert.deepEqual(args.where, { id: "account-1", tenantId: "tenant-a" });
    return null;
  }) as unknown as typeof findAccount;
  try {
    await assert.rejects(readTwinklprintOrder("tenant-a", "foreign-order"), { status: 404 });
    await assert.rejects(runTwinklprintOrderAction("tenant-a", "order-1", "actor", { ...orderInput, action: "create" }), { status: 404 });
    assert.equal(orderReads, 2);
    assert.equal(accountReads, 1);
  } finally {
    prisma.order.findFirst = findOrder;
    prisma.carrierAccount.findFirst = findAccount;
  }
});

test("preflights stored order data without carrier credentials while creation requires an account", async (t) => {
  const findOrder = prisma.order.findFirst;
  const findAccount = prisma.carrierAccount.findFirst;
  const outbound = t.mock.method(globalThis, "fetch", async () => { throw new Error("Preflight must stay local."); });
  prisma.order.findFirst = (async () => ({ ...order, status: "READY_TO_SHIP" })) as unknown as typeof findOrder;
  prisma.carrierAccount.findFirst = (async () => null) as unknown as typeof findAccount;
  try {
    const input = { ...orderInput, carrierAccountId: "", action: "preflight" };
    const preview = { preflight: { reference, itemCount: 1, liveEnabled: false } };
    assert.deepEqual(await runTwinklprintOrderAction("tenant-a", "order-1", "actor", input), preview);
    assert.deepEqual(await runTwinklprintOrderAction("tenant-a", "order-1", "actor", { ...input, carrierAccountId: "account-1" }), preview);
    await assert.rejects(runTwinklprintOrderAction("tenant-a", "order-1", "actor", { ...input, action: "create" }), { status: 400 });
    assert.equal(outbound.mock.callCount(), 0);
  } finally {
    prisma.order.findFirst = findOrder;
    prisma.carrierAccount.findFirst = findAccount;
  }
});

test("uses a conditional claim before creating the attempt", async () => {
  const original = prisma.$transaction;
  let claims = 0;
  let attempts = 0;
  prisma.$transaction = (async (run: (tx: unknown) => Promise<unknown>) => run({
    order: { updateMany: async ({ where }: Prisma.OrderUpdateManyArgs) => {
      assert.deepEqual(where, { tenantId: "tenant-a", id: "order-1", status: "RECEIVED", updatedAt });
      return { count: ++claims === 1 ? 1 : 0 };
    } },
    orderStatusHistory: { create: async () => ({}) },
    shipment: {
      findFirst: async ({ where }: Prisma.ShipmentFindFirstArgs) => { assert.equal(where?.tenantId, "tenant-a"); return null; },
      create: async ({ data }: Prisma.ShipmentCreateArgs) => { attempts++; return data; },
    },
  })) as typeof prisma.$transaction;
  try {
    const start = () => startTwinklprintSubmission({ tenantId: "tenant-a", orderId: "order-1", actorId: "actor",
      carrierAccountId: "account-1", orderUpdatedAt: updatedAt, orderStatus: "RECEIVED", items: [{ orderItemId: "item-1", quantity: 2 }] });
    const results = await Promise.allSettled([start(), start()]);
    assert.deepEqual(results.map((result) => result.status), ["fulfilled", "rejected"]);
    assert.equal(attempts, 1);
  } finally {
    prisma.$transaction = original;
  }
});

test("a rejected submission restores the order's QC-passed status", async () => {
  const original = prisma.$transaction;
  const orderStatuses: unknown[] = [];
  const historyStatuses: unknown[] = [];
  const previous = {
    id: "shipment-1", status: "CREATING" as const, carrierAccountId: "account-1", carrierShipmentId: null, updatedAt,
    metadata: { twinklprint: { previousOrderStatus: "READY_TO_SHIP" } },
  };
  prisma.$transaction = (async (run: (tx: unknown) => Promise<unknown>) => run({
    order: { updateMany: async ({ where, data }: Prisma.OrderUpdateManyArgs) => {
      assert.deepEqual(where, { tenantId: "tenant-a", id: "order-1", status: "IN_PROCESSING" });
      orderStatuses.push(data.status);
      return { count: 1 };
    } },
    orderStatusHistory: { create: async ({ data }: Prisma.OrderStatusHistoryCreateArgs) => { historyStatuses.push(data.status); } },
    shipmentStatusHistory: { create: async () => ({}) },
    shipment: {
      updateMany: async ({ data }: Prisma.ShipmentUpdateManyArgs) => {
        assert.deepEqual(data.metadata, { twinklprint: {
          previousOrderStatus: "READY_TO_SHIP", vendorStatus: null, estimatedCost: null, message: "Rejected",
        } });
        return { count: 1 };
      },
      findFirst: async () => ({ ...previous, status: "FAILED_CREATE" }),
    },
  })) as typeof prisma.$transaction;
  try {
    await finishTwinklprintSubmission({ tenantId: "tenant-a", orderId: "order-1", actorId: "actor", previous,
      status: "FAILED_CREATE", vendorStatus: null, estimatedCost: null, message: "Rejected" });
    assert.deepEqual(orderStatuses, ["READY_TO_SHIP"]);
    assert.deepEqual(historyStatuses, ["READY_TO_SHIP"]);
  } finally {
    prisma.$transaction = original;
  }
});

test("creation defaults off and cannot fall through to the Viettel Post endpoint", () => {
  const parsed = validateCarrierCredentialSaveInput({ credentialType: "API_KEY", mode: "encryptedPayload", credentials: { token: "mock.jwt.signature" } });
  assert.equal(parsed.mode === "encryptedPayload" && parsed.credentialType === "API_KEY" && parsed.credentials.liveEnabled, false);
  assert.throws(() => validateShipOrderInput("order-1", { carrierCode: "TWINKLPRINT" }), { status: 400 });
});

test("loads the grouped Twinklprint shipment tab with tenant and carrier filters", async () => {
  const query = validateShipmentListQuery(new URLSearchParams({ carrierCode: "TWINKLPRINT", groupByOrder: "true" }));
  const groupBy = prisma.shipment.groupBy;
  const findMany = prisma.shipment.findMany;
  const count = prisma.order.count;
  const where = { tenantId: "tenant-a", carrierCode: "TWINKLPRINT" };
  const row = {
    id: "shipment-1", orderId: "order-1", status: "CREATED", carrierCode: "TWINKLPRINT",
    carrierAccountId: "account-1", carrierShipmentId: vendorId, trackingNumber: null,
    actualShipAt: null, metadata: null, labelUrl: null, createdAt: updatedAt, updatedAt,
    order: { orderNumber: "ORD-1", externalOrderId: "ext-1", sourceChannel: "MANUAL" },
    _count: { items: 1 },
  };
  let hasShipment = true;
  prisma.shipment.groupBy = (async (args: Prisma.ShipmentGroupByArgs) => {
    assert.deepEqual(args.where, where);
    return hasShipment ? [{ orderId: "order-1" }] : [];
  }) as unknown as typeof groupBy;
  prisma.shipment.findMany = (async (args: Prisma.ShipmentFindManyArgs) => {
    assert.equal(hasShipment, true);
    assert.deepEqual(args.where, { ...where, orderId: { in: ["order-1"] } });
    return [row];
  }) as unknown as typeof findMany;
  prisma.order.count = (async (args: Prisma.OrderCountArgs) => {
    assert.deepEqual(args.where, { tenantId: "tenant-a", shipments: { some: where } });
    return hasShipment ? 1 : 0;
  }) as unknown as typeof count;
  try {
    assert.equal((await listTenantShipments("tenant-a", query)).shipments[0]?.id, row.id);
    hasShipment = false;
    const empty = await listTenantShipments("tenant-a", query);
    assert.deepEqual(empty.shipments, []);
    assert.equal(empty.meta.pagination.totalItems, 0);
  } finally {
    prisma.shipment.groupBy = groupBy;
    prisma.shipment.findMany = findMany;
    prisma.order.count = count;
  }
});

test("rejects Twinklprint batch tracking before it can use another carrier's workflow", async () => {
  await assert.rejects(syncTrackingBatch("tenant-a", { actorType: "SYSTEM" }, "TWINKLPRINT"), { status: 409 });
});

function response(data: unknown) {
  return Response.json({ statusCode: 200, data });
}
