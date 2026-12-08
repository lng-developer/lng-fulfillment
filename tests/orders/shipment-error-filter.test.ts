import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { prisma } from "@/shared/db";
import { validateOrderListQuery } from "@/modules/order/validation";
import { listOrders, countOrders, listOrderDetailPage, listOrdersForExport } from "@/modules/order/repository";

test("latest shipment errors compose with tenant scope, filters, pagination and export", async () => {
  assert.equal(validateOrderListQuery(new URLSearchParams()).hasShipmentError, undefined);
  assert.equal(validateOrderListQuery(new URLSearchParams("hasShipmentError=false")).hasShipmentError, false);
  assert.throws(() => validateOrderListQuery(new URLSearchParams("hasShipmentError=yes")), /hasShipmentError must be true or false/);
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE "Shipment" (id TEXT, orderId TEXT, tenantId TEXT, status TEXT, createdAt INTEGER);
    INSERT INTO "Shipment" VALUES
      ('1','failed','tenant','FAILED_CREATE',1),
      ('2','exception','tenant','EXCEPTION',1),
      ('3','recovered','tenant','FAILED_CREATE',1),
      ('4','recovered','tenant','TRACKING_PENDING',2),
      ('5','cancelled','tenant','FAILED_CREATE',1),
      ('6','cancelled','tenant','CANCELLED',2),
      ('7','other','other-tenant','FAILED_CREATE',1),
      ('8','tied','tenant','FAILED_CREATE',2),
      ('9','tied','tenant','LABEL_READY',2);`);
  const originalRaw = prisma.$queryRaw;
  const originalFind = prisma.order.findMany;
  const originalCount = prisma.order.count;
  const predicates: Array<Record<string, unknown>> = [];
  let rawCalls = 0;
  // Execute the production window query against local fixtures; no network or real DB.
  prisma.$queryRaw = (async (strings: TemplateStringsArray, ...values: string[]) => {
    rawCalls++;
    assert.deepEqual(values, ["tenant"]);
    return db.prepare(strings.join("?")).all(...values);
  }) as unknown as typeof originalRaw;
  prisma.order.findMany = (async ({ where }: { where: Record<string, unknown> }) => {
    predicates.push(where);
    return [];
  }) as unknown as typeof originalFind;
  prisma.order.count = (async ({ where }: { where: Record<string, unknown> }) => {
    predicates.push(where);
    return 0;
  }) as unknown as typeof originalCount;
  try {
    const query = validateOrderListQuery(new URLSearchParams("hasShipmentError=true&pendingVp=true&sourceChannel=AMAZON&search=111&page=2&pageSize=10"));
    await listOrders("tenant", query);
    await countOrders("tenant", query);
    await listOrderDetailPage("tenant", query);
    await listOrdersForExport("tenant", query);
    assert.equal(rawCalls, 4);
    for (const where of predicates) {
      assert.deepEqual(where, predicates[0]);
      assert.equal(where.tenantId, "tenant");
      assert.deepEqual(where.id, { in: ["exception", "failed"] });
      assert.equal(where.sourceChannel, "AMAZON");
      assert.ok(where.AND, "pending VP still applies");
      assert.ok(where.OR, "search still applies");
    }
    await listOrders("tenant", { ...query, hasShipmentError: false });
    assert.equal(rawCalls, 4, "disabled filter skips the shipment query");
    assert.equal(predicates.at(-1)?.id, undefined);
    db.exec('DELETE FROM "Shipment"');
    await countOrders("tenant", query);
    assert.deepEqual(predicates.at(-1)?.id, { in: [] }, "no errors must match no orders");
  } finally {
    prisma.$queryRaw = originalRaw;
    prisma.order.findMany = originalFind;
    prisma.order.count = originalCount;
    db.close();
  }
});
