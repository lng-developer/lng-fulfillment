import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { after, before, test } from "node:test";
import { PrismaClient, type TenantRole } from "@prisma/client";

const databaseUrl = process.env.TEST_DATABASE_URL;
const database = databaseUrl ? new URL(databaseUrl) : null;
if (
  process.env.APP_ENV !== "test" ||
  process.env.NODE_ENV === "production" ||
  !database ||
  !["127.0.0.1", "localhost", "::1"].includes(database.hostname) ||
  database.pathname !== "/shipment_test" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error("Shipment integration tests require the isolated local shipment_test database.");
}

const prisma = new PrismaClient({
  datasources: { db: { url: databaseUrl } },
  log: [{ emit: "event", level: "query" }],
});
(globalThis as typeof globalThis & { prisma: PrismaClient }).prisma = prisma;

const prefix = `shipment_perf_${randomUUID().replaceAll("-", "")}`;
const ids = {
  tenantA: `${prefix}_tenant_a`, tenantB: `${prefix}_tenant_b`,
  tenantEmpty: `${prefix}_tenant_empty`, tenantDisabled: `${prefix}_tenant_disabled`,
  orderA1: `${prefix}_order_a1`, orderA2: `${prefix}_order_a2`, orderB: `${prefix}_order_b`,
  itemA: `${prefix}_item_a`, itemB: `${prefix}_item_b`,
  shipmentA1New: `${prefix}_shipment_a1_new`, shipmentA1Old: `${prefix}_shipment_a1_old`, shipmentA1Other: `${prefix}_shipment_a1_other`,
  shipmentA2: `${prefix}_shipment_a2`, shipmentB: `${prefix}_shipment_b`,
  shipmentCross: `${prefix}_shipment_cross`,
  user: `${prefix}_user`, otherUser: `${prefix}_other_user`, tiedUser: `${prefix}_tied_user`, disabledUser: `${prefix}_disabled_user`,
  noMembershipUser: `${prefix}_no_membership_user`, disabledTenantUser: `${prefix}_disabled_tenant_user`,
};
const tenants = [ids.tenantA, ids.tenantB, ids.tenantEmpty, ids.tenantDisabled];
const users = [ids.user, ids.otherUser, ids.tiedUser, ids.disabledUser, ids.noMembershipUser, ids.disabledTenantUser];
const tokens = {
  valid: `${prefix}_valid`, old: `${prefix}_old`, expired: `${prefix}_expired`,
  disabled: `${prefix}_disabled`, noMembership: `${prefix}_no_membership`,
  disabledTenant: `${prefix}_disabled_tenant`, other: `${prefix}_other`, tied: `${prefix}_tied`,
};
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const day = (n: number) => new Date(`2026-01-${String(n).padStart(2, "0")}T00:00:00.000Z`);
let listTenantShipments: typeof import("@/modules/shipment/service").listTenantShipments;
let getCurrentTenantAccessSession: typeof import("@/modules/identity/service").getCurrentTenantAccessSession;
let listShipments: typeof import("@/modules/shipment/repository").listShipments;
let countShipments: typeof import("@/modules/shipment/repository").countShipments;
let queries: { query: string; params: string }[] | null = null;
prisma.$on("query", (event) => { if (queries) queries.push({ query: event.query, params: event.params }); });
const sessionPrisma = process.env.SHIPMENT_SESSION_POOLER_ENABLED === "true"
  ? new PrismaClient({ datasources: { db: { url: databaseUrl } }, log: [{ emit: "event", level: "query" }] })
  : null;
if (sessionPrisma) {
  (globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient }).shipmentQueryPrisma = sessionPrisma;
  sessionPrisma.$on("query", (event) => { if (queries) queries.push({ query: event.query, params: event.params }); });
}

before(async () => {
  ({ listTenantShipments } = await import("@/modules/shipment/service"));
  ({ getCurrentTenantAccessSession } = await import("@/modules/identity/service"));
  ({ listShipments, countShipments } = await import("@/modules/shipment/repository"));
  await prisma.tenant.createMany({ data: [
    { id: ids.tenantA, name: "A", slug: `${prefix}-a` },
    { id: ids.tenantB, name: "B", slug: `${prefix}-b` },
    { id: ids.tenantEmpty, name: "Empty", slug: `${prefix}-empty` },
    { id: ids.tenantDisabled, name: "Disabled", slug: `${prefix}-disabled`, status: "DISABLED" },
  ] });
  await prisma.user.createMany({ data: [
    { id: ids.user, email: `${prefix}-a@example.invalid`, passwordHash: "synthetic-hash" },
    { id: ids.otherUser, email: `${prefix}-b@example.invalid`, passwordHash: "synthetic-hash" },
    { id: ids.tiedUser, email: `${prefix}-tied@example.invalid`, passwordHash: "synthetic-hash" },
    { id: ids.disabledUser, email: `${prefix}-disabled@example.invalid`, passwordHash: "synthetic-hash", status: "DISABLED" },
    { id: ids.noMembershipUser, email: `${prefix}-none@example.invalid`, passwordHash: "synthetic-hash" },
    { id: ids.disabledTenantUser, email: `${prefix}-tenant-disabled@example.invalid`, passwordHash: "synthetic-hash" },
  ] });
  await prisma.tenantMembership.createMany({ data: [
    { tenantId: ids.tenantDisabled, userId: ids.user, role: "OWNER", status: "ACTIVE", createdAt: day(1) },
    { tenantId: ids.tenantB, userId: ids.user, role: "ADMIN", status: "DISABLED", createdAt: day(2) },
    { tenantId: ids.tenantA, userId: ids.user, role: "VIEWER", status: "ACTIVE", createdAt: day(3) },
    { tenantId: ids.tenantEmpty, userId: ids.user, role: "OWNER", status: "ACTIVE", createdAt: day(4) },
    { tenantId: ids.tenantA, userId: ids.disabledUser, role: "OWNER", status: "ACTIVE" },
    { tenantId: ids.tenantB, userId: ids.otherUser, role: "VIEWER", status: "ACTIVE" },
    { tenantId: ids.tenantA, userId: ids.tiedUser, role: "OWNER", status: "ACTIVE", createdAt: day(1) },
    { tenantId: ids.tenantB, userId: ids.tiedUser, role: "VIEWER", status: "ACTIVE", createdAt: day(1) },
    { tenantId: ids.tenantDisabled, userId: ids.disabledTenantUser, role: "OWNER", status: "ACTIVE" },
  ] });
  const future = new Date(Date.now() + 60 * 60 * 1000);
  const now = new Date();
  await prisma.session.createMany({ data: [
    { userId: ids.user, tokenHash: hash(tokens.valid), expiresAt: future, lastUsedAt: now },
    { userId: ids.otherUser, tokenHash: hash(tokens.other), expiresAt: future, lastUsedAt: now },
    { userId: ids.tiedUser, tokenHash: hash(tokens.tied), expiresAt: future, lastUsedAt: now },
    { userId: ids.user, tokenHash: hash(tokens.old), expiresAt: future, lastUsedAt: new Date(Date.now() - 600_000) },
    { userId: ids.user, tokenHash: hash(tokens.expired), expiresAt: new Date(Date.now() - 60_000), lastUsedAt: now },
    { userId: ids.disabledUser, tokenHash: hash(tokens.disabled), expiresAt: future, lastUsedAt: now },
    { userId: ids.noMembershipUser, tokenHash: hash(tokens.noMembership), expiresAt: future, lastUsedAt: now },
    { userId: ids.disabledTenantUser, tokenHash: hash(tokens.disabledTenant), expiresAt: future, lastUsedAt: now },
  ] });
  await prisma.order.createMany({ data: [
    { id: ids.orderA1, tenantId: ids.tenantA, externalOrderId: `${prefix}-A1`, orderNumber: "A-001", sourceChannel: "AMAZON", rawPayload: {} },
    { id: ids.orderA2, tenantId: ids.tenantA, externalOrderId: `${prefix}-A2`, orderNumber: "A-002", sourceChannel: "ETSY", rawPayload: {} },
    { id: ids.orderB, tenantId: ids.tenantB, externalOrderId: `${prefix}-B`, orderNumber: "B-SECRET", sourceChannel: "ETSY", rawPayload: {} },
  ] });
  await prisma.orderItem.createMany({ data: [
    { id: ids.itemA, tenantId: ids.tenantA, orderId: ids.orderA1, quantity: 1 },
    { id: ids.itemB, tenantId: ids.tenantB, orderId: ids.orderB, quantity: 1 },
  ] });
  await prisma.shipment.createMany({ data: [
    { id: ids.shipmentA1New, tenantId: ids.tenantA, orderId: ids.orderA1, status: "TRACKING_PENDING", carrierCode: "VIETTEL_POST", createdAt: day(5), updatedAt: day(6) },
    { id: ids.shipmentA1Old, tenantId: ids.tenantA, orderId: ids.orderA1, status: "CANCELLED", carrierCode: "VIETTEL_POST", trackingNumber: "OLD-TRACKING", metadata: { safe: { shipmentCode: "VP-HISTORY-123" } }, createdAt: day(1), updatedAt: day(9) },
    { id: ids.shipmentA1Other, tenantId: ids.tenantA, orderId: ids.orderA1, status: "FAILED_CREATE", carrierCode: "YUNEXPRESS_OMS", createdAt: day(3), updatedAt: day(3) },
    { id: ids.shipmentA2, tenantId: ids.tenantA, orderId: ids.orderA2, status: "CREATED", carrierCode: "YUNEXPRESS_OMS", createdAt: day(4), updatedAt: day(7) },
    { id: ids.shipmentB, tenantId: ids.tenantB, orderId: ids.orderB, status: "CREATED", carrierCode: "VIETTEL_POST", createdAt: day(6), updatedAt: day(6) },
    // The schema permits inconsistent foreign keys: neither these rows nor their
    // related order/item data may leak through a tenant-A list.
    { id: ids.shipmentCross, tenantId: ids.tenantA, orderId: ids.orderB, status: "CANCELLED", carrierCode: "VIETTEL_POST", carrierShipmentId: "CROSS-TENANT-CODE", createdAt: day(8), updatedAt: day(8) },
  ] });
  await prisma.shipmentItem.createMany({ data: [
    { tenantId: ids.tenantA, shipmentId: ids.shipmentA1New, orderItemId: ids.itemA, quantity: 1 },
    { tenantId: ids.tenantB, shipmentId: ids.shipmentA1New, orderItemId: ids.itemB, quantity: 1 },
  ] });
});

after(async () => {
  await prisma.shipmentItem.deleteMany({ where: { tenantId: { in: tenants } } });
  await prisma.shipment.deleteMany({ where: { tenantId: { in: tenants } } });
  await prisma.orderItem.deleteMany({ where: { tenantId: { in: tenants } } });
  await prisma.order.deleteMany({ where: { tenantId: { in: tenants } } });
  await prisma.session.deleteMany({ where: { userId: { in: users } } });
  await prisma.tenantMembership.deleteMany({ where: { tenantId: { in: tenants }, userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
  await prisma.$disconnect();
  await sessionPrisma?.$disconnect();
});

const grouped = { groupByOrder: true, page: 1, pageSize: 20, sortBy: "createdAt" as const, sortOrder: "desc" as const };
const optimizedAuth = (token: string | undefined, roles?: TenantRole[]) =>
  (getCurrentTenantAccessSession as unknown as (token: string | undefined, roles: TenantRole[] | undefined, options: { singleQuery: boolean }) => Promise<{ actorUserId: string; tenantId: string; role: TenantRole }>)(token, roles, { singleQuery: true });
const readQueryCount = () => (queries ?? []).filter(({ query }) => /^\s*(SELECT|WITH)\b/i.test(query)).length;
const hasCode = (code: string) => (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === code);

test("the shipment session pooler keeps the same database and limits its connections", async () => {
  const shared = await import("@/shared/db") as unknown as {
    getShipmentSessionPoolerUrl?: (url: string | undefined, enabled: boolean) => string | undefined;
  };
  const derive = shared.getShipmentSessionPoolerUrl;
  assert.equal(typeof derive, "function");
  if (!derive) return;

  const original = "postgresql://test-user:test-password@aws-0-ap-northeast-1.pooler.supabase.com:6543/testdb?pgbouncer=true&schema=public&sslmode=require";
  assert.equal(derive(original, false), undefined);
  const session = new URL(derive(original, true)!);
  assert.equal(session.hostname, "aws-0-ap-northeast-1.pooler.supabase.com");
  assert.equal(session.port, "5432");
  assert.equal(session.username, "test-user");
  assert.equal(session.password, "test-password");
  assert.equal(session.pathname, "/testdb");
  assert.equal(session.searchParams.get("schema"), "public");
  assert.equal(session.searchParams.get("sslmode"), "require");
  assert.equal(session.searchParams.has("pgbouncer"), false);
  assert.equal(session.searchParams.get("connection_limit"), "2");
  assert.equal(session.searchParams.get("pool_timeout"), "2");
  assert.equal(session.searchParams.get("connect_timeout"), "3");
  assert.equal(session.searchParams.get("max_idle_connection_lifetime"), "14400");
  assert.equal(derive("postgresql://u:p@aws.pooler.supabase.com.attacker.invalid:6543/db", true), undefined);
  assert.equal(derive("postgresql://u:p@example.invalid:6543/db", true), undefined);
  assert.equal(derive("not-a-url", true), undefined);
  const local = new URL(derive(databaseUrl, true)!);
  assert.equal(local.host, database!.host);
  assert.equal(local.pathname, database!.pathname);
  const previousAppEnv = process.env.APP_ENV;
  try {
    process.env.APP_ENV = "production";
    assert.equal(derive(databaseUrl, true), undefined);
  } finally {
    process.env.APP_ENV = previousAppEnv;
  }
});

test("the dedicated pool preserves authorization and tenant isolation", async () => {
  const fastClient = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
    log: [{ emit: "event", level: "query" }],
  });
  let fastReads = 0;
  let fastWrites = 0;
  fastClient.$on("query", (event) => {
    if (/^\s*(SELECT|WITH)\b/i.test(event.query)) fastReads++;
    if (/^\s*UPDATE\b/i.test(event.query)) fastWrites++;
  });
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  state.shipmentQueryPrisma = fastClient;
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    const a = await optimizedAuth(tokens.valid);
    const b = await optimizedAuth(tokens.other);
    const [listA, listB] = await Promise.all([
      listTenantShipments(a.tenantId, grouped),
      listTenantShipments(b.tenantId, grouped),
    ]);
    assert.deepEqual(listA.shipments.map((row) => row.id), [ids.shipmentA1New, ids.shipmentA2]);
    assert.deepEqual(listB.shipments.map((row) => row.id), [ids.shipmentB]);
    assert.equal(listA.shipments[0].itemCount, 1);
    await optimizedAuth(tokens.old);
    assert.equal(fastReads, 5);
    assert.equal(fastWrites, 1);
    await listTenantShipments(a.tenantId, { ...grouped, groupByOrder: false });
    assert.equal(fastReads, 5, "other shipment paths continue to use the original pool");
  } finally {
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
    await fastClient.$disconnect();
  }
});

test("the shipment pool retains an idle connection beyond a short expiry", { timeout: 15_000 }, async () => {
  const { getShipmentSessionPoolerUrl } = await import("@/shared/db");
  const retainedUrl = new URL(getShipmentSessionPoolerUrl(databaseUrl, true)!);
  retainedUrl.searchParams.set("connection_limit", "1");
  const expiringUrl = new URL(retainedUrl);
  expiringUrl.searchParams.set("max_idle_connection_lifetime", "1");
  const retained = new PrismaClient({ datasources: { db: { url: retainedUrl.toString() } } });
  const expiring = new PrismaClient({ datasources: { db: { url: expiringUrl.toString() } } });
  const backendPid = async (client: PrismaClient) =>
    (await client.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;
  try {
    const [retainedBefore, expiringBefore] = await Promise.all([backendPid(retained), backendPid(expiring)]);
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const [retainedAfter, expiringAfter] = await Promise.all([backendPid(retained), backendPid(expiring)]);
    assert.equal(retainedAfter, retainedBefore);
    assert.notEqual(expiringAfter, expiringBefore);
  } finally {
    await Promise.all([retained.$disconnect(), expiring.$disconnect()]);
  }
});

test("a failed session pooler falls back to the existing tenant-scoped database", async () => {
  const unavailableUrl = new URL(databaseUrl!);
  unavailableUrl.port = "1";
  unavailableUrl.searchParams.set("connect_timeout", "1");
  const unavailable = new PrismaClient({ datasources: { db: { url: unavailableUrl.toString() } } });
  let attempts = 0;
  const instrumented = new Proxy(unavailable, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "$queryRaw") return (...args: unknown[]) => {
        attempts++;
        return (value as (...items: unknown[]) => unknown).apply(target, args);
      };
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  state.shipmentQueryPrisma = instrumented;
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    const result = await listTenantShipments(ids.tenantA, grouped);
    assert.equal(attempts, 1);
    assert.deepEqual(result.shipments.map((row) => row.id), [ids.shipmentA1New, ids.shipmentA2]);
    assert.equal(result.shipments[0].itemCount, 1);
  } finally {
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
    await unavailable.$disconnect();
  }
});

test("the session pool does not hide non-connection query errors", async () => {
  const fastClient = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  let fallbackReads = 0;
  let observeFallback = true;
  prisma.$on("query", () => { if (observeFallback) fallbackReads++; });
  state.shipmentQueryPrisma = fastClient;
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    const { withShipmentQueryClient } = await import("@/shared/db");
    await assert.rejects(() => withShipmentQueryClient((client) => client.$queryRaw`SELECT 1 / 0`));
    assert.equal(fallbackReads, 0);
  } finally {
    observeFallback = false;
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
    await fastClient.$disconnect();
  }
});

test("raw-query connection SQLSTATEs use the existing pool without masking other errors", async () => {
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  let sqlState = "08006";
  let message = "synthetic query failure";
  let attempts = 0;
  const failing = new Proxy(prisma, {
    get(target, property) {
      if (property === "$queryRaw") return () => {
        attempts++;
        return Promise.reject(Object.assign(new Error(message), {
          code: "P2010", meta: { code: sqlState, message },
        }));
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  state.shipmentQueryPrisma = failing;
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    for (sqlState of ["08006", "57P01", "57P05", "53300"]) {
      const result = await listTenantShipments(ids.tenantA, grouped);
      assert.deepEqual(result.shipments.map((row) => row.id), [ids.shipmentA1New, ids.shipmentA2]);
    }
    sqlState = "XX000";
    await assert.rejects(() => listTenantShipments(ids.tenantA, grouped), hasCode("P2010"));
    message = "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size";
    const result = await listTenantShipments(ids.tenantA, grouped);
    assert.deepEqual(result.shipments.map((row) => row.id), [ids.shipmentA1New, ids.shipmentA2]);
    assert.equal(attempts, 6);
  } finally {
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
  }
});

test("a known session-pool capacity initialization error falls back", async () => {
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  const failure = Object.assign(new Error("MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size"), {
    name: "PrismaClientInitializationError",
  });
  let attempts = 0;
  state.shipmentQueryPrisma = new Proxy(prisma, {
    get(target, property) {
      if (property === "$queryRaw") return () => { attempts++; return Promise.reject(failure); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    const result = await listTenantShipments(ids.tenantA, grouped);
    assert.equal(attempts, 1);
    assert.deepEqual(result.shipments.map((row) => row.id), [ids.shipmentA1New, ids.shipmentA2]);
  } finally {
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
  }
});

test("non-connection initialization failures are not hidden by fallback", async () => {
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  const failure = Object.assign(new Error("synthetic invalid configuration"), {
    name: "PrismaClientInitializationError", errorCode: "P1012",
  });
  state.shipmentQueryPrisma = new Proxy(prisma, {
    get(target, property) {
      if (property === "$queryRaw") return () => Promise.reject(failure);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    await assert.rejects(() => listTenantShipments(ids.tenantA, grouped), (error) => error === failure);
  } finally {
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
  }
});

test("a query operation timeout is not mistaken for a connection error", async () => {
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  const failure = Object.assign(new Error("synthetic query timeout"), { code: "P1008" });
  state.shipmentQueryPrisma = new Proxy(prisma, {
    get(target, property) {
      if (property === "$queryRaw") return () => Promise.reject(failure);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    await assert.rejects(() => listTenantShipments(ids.tenantA, grouped), (error) => error === failure);
  } finally {
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
  }
});

test("shipment authentication and data use the configured schema despite search_path changes", async () => {
  const url = new URL(databaseUrl!);
  url.searchParams.set("connection_limit", "1");
  const differentSearchPath = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const state = globalThis as typeof globalThis & { shipmentQueryPrisma?: PrismaClient };
  const previousClient = state.shipmentQueryPrisma;
  const previousFlag = process.env.SHIPMENT_SESSION_POOLER_ENABLED;
  state.shipmentQueryPrisma = differentSearchPath;
  process.env.SHIPMENT_SESSION_POOLER_ENABLED = "true";
  try {
    await differentSearchPath.$executeRawUnsafe("SET search_path TO pg_catalog");
    const actor = await optimizedAuth(tokens.valid);
    assert.equal(actor.tenantId, ids.tenantA);
    const result = await listTenantShipments(actor.tenantId, { ...grouped, status: "CANCELLED" });
    assert.deepEqual(result.shipments.map((row) => row.id), [ids.shipmentA1New]);
    assert.equal(result.shipments[0].itemCount, 1);
  } finally {
    if (previousFlag === undefined) delete process.env.SHIPMENT_SESSION_POOLER_ENABLED;
    else process.env.SHIPMENT_SESSION_POOLER_ENABLED = previousFlag;
    state.shipmentQueryPrisma = previousClient;
    await differentSearchPath.$disconnect();
  }
});

test("configured database schema is quoted as one SQL identifier", async () => {
  const shared = await import("@/shared/db") as unknown as {
    getDatabaseSchemaIdentifier?: () => { sql: string };
  };
  assert.equal(typeof shared.getDatabaseSchemaIdentifier, "function");
  if (!shared.getDatabaseSchemaIdentifier) return;
  const previousUrl = process.env.DATABASE_URL;
  try {
    const url = new URL(databaseUrl!);
    url.searchParams.set("schema", 'tenant"; DROP SCHEMA public; --');
    process.env.DATABASE_URL = url.toString();
    assert.equal(shared.getDatabaseSchemaIdentifier().sql, '"tenant""; DROP SCHEMA public; --"');
    url.searchParams.delete("schema");
    url.searchParams.append("schema", "first");
    url.searchParams.append("schema", "second");
    process.env.DATABASE_URL = url.toString();
    assert.equal(shared.getDatabaseSchemaIdentifier().sql, '"second"');
    url.searchParams.set("schema", "");
    process.env.DATABASE_URL = url.toString();
    assert.throws(() => shared.getDatabaseSchemaIdentifier!());
    url.searchParams.set("schema", "bad\u0000schema");
    process.env.DATABASE_URL = url.toString();
    assert.throws(() => shared.getDatabaseSchemaIdentifier!());
  } finally {
    process.env.DATABASE_URL = previousUrl;
  }
});

test("the common grouped list uses one database read", async () => {
  queries = [];
  const result = await listTenantShipments(ids.tenantA, grouped);
  const reads = readQueryCount();
  queries = null;
  assert.equal(result.meta.pagination.totalItems, 2);
  assert.equal(reads, 1);
});

test("status, source, order, and carrier filters use one database read", async () => {
  const cases = [
    { ...grouped, status: "CANCELLED" as const },
    { ...grouped, sourceChannel: "ETSY" as const },
    { ...grouped, orderId: ids.orderA1 },
    { ...grouped, status: "CANCELLED" as const, carrierCode: "VIETTEL_POST" },
  ];
  for (const query of cases) {
    queries = [];
    await listTenantShipments(ids.tenantA, query);
    const reads = readQueryCount();
    queries = null;
    assert.equal(reads, 1);
  }
});

test("the grouped list isolates related orders and item counts across tenants", async () => {
  const result = await listTenantShipments(ids.tenantA, grouped);
  assert.deepEqual(result.shipments.map((row) => row.id), [ids.shipmentA1New, ids.shipmentA2]);
  assert.equal(result.shipments[0].itemCount, 1);
  assert.deepEqual(result.shipments[0].history?.map((row) => row.id), [ids.shipmentA1Other, ids.shipmentA1Old]);
  assert.equal(result.meta.pagination.totalItems, 2);
  const other = await listTenantShipments(ids.tenantB, grouped);
  assert.deepEqual(other.shipments.map((row) => row.id), [ids.shipmentB]);
});

test("group pagination, history, carrier filter, and empty pages remain correct", async () => {
  const first = await listTenantShipments(ids.tenantA, { ...grouped, pageSize: 1 });
  const second = await listTenantShipments(ids.tenantA, { ...grouped, pageSize: 1, page: 2 });
  const empty = await listTenantShipments(ids.tenantA, { ...grouped, pageSize: 1, page: 10 });
  assert.deepEqual(first.shipments.map((row) => row.id), [ids.shipmentA1New]);
  assert.deepEqual(second.shipments.map((row) => row.id), [ids.shipmentA2]);
  assert.deepEqual(empty.shipments, []);
  assert.equal(empty.meta.pagination.totalItems, 2);
  const carrier = await listTenantShipments(ids.tenantA, { ...grouped, carrierCode: "VIETTEL_POST" });
  assert.deepEqual(carrier.shipments.map((row) => row.id), [ids.shipmentA1New]);
  assert.deepEqual(carrier.shipments[0].history?.map((row) => row.id), [ids.shipmentA1Old]);
  assert.equal(carrier.meta.pagination.totalItems, 1);
});

test("optimized pages match the scoped existing path for filters and sorts", async () => {
  const cases = [
    grouped,
    { ...grouped, pageSize: 1, page: 1 },
    { ...grouped, pageSize: 1, page: 2 },
    { ...grouped, pageSize: 1, page: 99 },
    { ...grouped, sortOrder: "asc" as const },
    { ...grouped, sortBy: "updatedAt" as const, sortOrder: "asc" as const },
    { ...grouped, carrierCode: "VIETTEL_POST" },
    { ...grouped, status: "CANCELLED" as const },
    { ...grouped, sourceChannel: "ETSY" as const },
    { ...grouped, orderId: ids.orderA1 },
    { ...grouped, status: "CANCELLED" as const, carrierCode: "VIETTEL_POST" },
  ];
  for (const query of cases) {
    const actual = await listTenantShipments(ids.tenantA, query);
    const [expected, total] = await Promise.all([listShipments(ids.tenantA, query), countShipments(ids.tenantA, query)]);
    assert.deepEqual(actual.shipments, expected);
    assert.equal(actual.meta.pagination.totalItems, total);
  }
});

test("equal timestamps preserve order and shipment tie-breakers across pages", async () => {
  const orderA = `${prefix}_tie_order_a`, orderB = `${prefix}_tie_order_b`;
  const shipmentA = `${prefix}_tie_shipment_a`, shipmentZ = `${prefix}_tie_shipment_z`, shipmentB = `${prefix}_tie_shipment_b`;
  try {
    await prisma.order.createMany({ data: [
      { id: orderA, tenantId: ids.tenantA, externalOrderId: `${prefix}-tie-a`, rawPayload: {} },
      { id: orderB, tenantId: ids.tenantA, externalOrderId: `${prefix}-tie-b`, rawPayload: {} },
    ] });
    await prisma.shipment.createMany({ data: [
      { id: shipmentA, tenantId: ids.tenantA, orderId: orderA, createdAt: day(10), updatedAt: day(10) },
      { id: shipmentZ, tenantId: ids.tenantA, orderId: orderA, createdAt: day(10), updatedAt: day(10) },
      { id: shipmentB, tenantId: ids.tenantA, orderId: orderB, createdAt: day(10), updatedAt: day(10) },
    ] });
    const first = await listTenantShipments(ids.tenantA, { ...grouped, pageSize: 1 });
    const second = await listTenantShipments(ids.tenantA, { ...grouped, pageSize: 1, page: 2 });
    assert.deepEqual(first.shipments.map((row) => row.id), [shipmentZ]);
    assert.deepEqual(first.shipments[0].history?.map((row) => row.id), [shipmentA]);
    assert.deepEqual(second.shipments.map((row) => row.id), [shipmentB]);
    assert.equal(first.meta.pagination.totalItems, 4);
    assert.deepEqual(first.shipments, await listShipments(ids.tenantA, { ...grouped, pageSize: 1 }));
    assert.deepEqual(second.shipments, await listShipments(ids.tenantA, { ...grouped, pageSize: 1, page: 2 }));
  } finally {
    await prisma.shipment.deleteMany({ where: { tenantId: ids.tenantA, id: { in: [shipmentA, shipmentZ, shipmentB] } } });
    await prisma.order.deleteMany({ where: { tenantId: ids.tenantA, id: { in: [orderA, orderB] } } });
  }
});

test("sort order, filtered history, and ungrouped reads remain tenant-scoped", async () => {
  const sorted = await listTenantShipments(ids.tenantA, { ...grouped, sortOrder: "asc" });
  assert.deepEqual(sorted.shipments.map((row) => row.id), [ids.shipmentA2, ids.shipmentA1New]);
  const updated = await listTenantShipments(ids.tenantA, { ...grouped, sortBy: "updatedAt", sortOrder: "asc" });
  assert.deepEqual(updated.shipments.map((row) => row.id), [ids.shipmentA2, ids.shipmentA1New]);
  const status = await listTenantShipments(ids.tenantA, { ...grouped, status: "CANCELLED" });
  assert.deepEqual(status.shipments.map((row) => row.id), [ids.shipmentA1New]);
  assert.deepEqual(status.shipments[0].history?.map((row) => row.id), [ids.shipmentA1Other, ids.shipmentA1Old]);
  const historySearch = await listTenantShipments(ids.tenantA, { ...grouped, search: "  #vp-history-123  " });
  assert.deepEqual(historySearch.shipments.map((row) => row.id), [ids.shipmentA1New]);
  assert.deepEqual(historySearch.shipments[0].history?.map((row) => row.id), [ids.shipmentA1Other, ids.shipmentA1Old]);
  const search = await listTenantShipments(ids.tenantA, { ...grouped, search: "CROSS-TENANT-CODE" });
  assert.equal(search.meta.pagination.totalItems, 0);
  assert.deepEqual(search.shipments, []);
  const source = await listTenantShipments(ids.tenantA, { ...grouped, sourceChannel: "ETSY" });
  assert.deepEqual(source.shipments.map((row) => row.id), [ids.shipmentA2]);
  const order = await listTenantShipments(ids.tenantA, { ...grouped, orderId: ids.orderB });
  assert.deepEqual(order.shipments, []);
  const ungrouped = await listTenantShipments(ids.tenantA, { ...grouped, groupByOrder: false });
  assert.equal(ungrouped.shipments.some((row) => row.id === ids.shipmentCross), false);
  assert.equal(ungrouped.shipments.find((row) => row.id === ids.shipmentA1New)?.itemCount, 1);
  const injected = await listTenantShipments("' OR TRUE --", grouped);
  assert.deepEqual(injected.shipments, []);
  assert.equal(injected.meta.pagination.totalItems, 0);
});

test("optimized auth resolves one eligible tenant in one database read", async () => {
  queries = [];
  const actor = await optimizedAuth(tokens.valid);
  const reads = readQueryCount();
  queries = null;
  assert.deepEqual(actor, { actorUserId: ids.user, tenantId: ids.tenantA, role: "VIEWER" });
  assert.equal(reads, 1);
});

test("optimized reads return enums as text to avoid pooler type-discovery round trips", async () => {
  queries = [];
  await optimizedAuth(tokens.valid);
  const authQuery = queries.find(({ query }) => /^\s*SELECT\b/i.test(query));
  queries = [];
  await listTenantShipments(ids.tenantA, grouped);
  const listQuery = queries.find(({ query }) => /^\s*WITH\b/i.test(query));
  queries = null;
  assert.ok(authQuery && listQuery);
  const withoutTerminator = (query: string) => query.trim().replace(/;$/, "");
  const authTypes = await prisma.$queryRawUnsafe<{ userStatus: string; membershipRole: string; membershipStatus: string }[]>(
    `SELECT pg_typeof(q."userStatus")::text AS "userStatus", pg_typeof(q."membershipRole")::text AS "membershipRole", pg_typeof(q."membershipStatus")::text AS "membershipStatus" FROM (${withoutTerminator(authQuery.query)}) q`,
    ...JSON.parse(authQuery.params),
  );
  const listTypes = await prisma.$queryRawUnsafe<{ status: string; sourceChannel: string }[]>(
    `SELECT pg_typeof(q."status")::text AS "status", pg_typeof(q."sourceChannel")::text AS "sourceChannel" FROM (${withoutTerminator(listQuery.query)}) q WHERE q."id" IS NOT NULL LIMIT 1`,
    ...JSON.parse(listQuery.params),
  );
  assert.deepEqual(authTypes[0], { userStatus: "text", membershipRole: "text", membershipStatus: "text" });
  assert.deepEqual(listTypes[0], { status: "text", sourceChannel: "text" });
});

test("tied first memberships retain the existing tenant selection", async () => {
  const original = await getCurrentTenantAccessSession(tokens.tied);
  queries = [];
  const actor = await optimizedAuth(tokens.tied);
  const reads = readQueryCount();
  queries = null;
  assert.deepEqual(actor, original);
  assert.ok(reads > 1, "ambiguous memberships must use the existing lookup");
});

test("optimized auth preserves expiry, user, membership, tenant, and role checks", async () => {
  await assert.rejects(() => optimizedAuth(undefined), hasCode("UNAUTHORIZED"));
  await assert.rejects(() => optimizedAuth(`${prefix}_unknown`), hasCode("UNAUTHORIZED"));
  await assert.rejects(() => optimizedAuth(tokens.expired), hasCode("UNAUTHORIZED"));
  await assert.rejects(() => optimizedAuth(tokens.disabled), hasCode("UNAUTHORIZED"));
  await assert.rejects(() => optimizedAuth(tokens.noMembership), hasCode("FORBIDDEN"));
  await assert.rejects(() => optimizedAuth(tokens.disabledTenant), hasCode("FORBIDDEN"));
  await assert.rejects(() => optimizedAuth(tokens.valid, ["OWNER"]), hasCode("FORBIDDEN"));
  assert.equal(await prisma.session.count({ where: { tokenHash: hash(tokens.expired) } }), 0);
  await optimizedAuth(tokens.old);
  const refreshed = await prisma.session.findUnique({ where: { tokenHash: hash(tokens.old) }, select: { lastUsedAt: true } });
  assert.ok(refreshed?.lastUsedAt && refreshed.lastUsedAt.getTime() > Date.now() - 60_000);
});

test("the built GET route enforces authentication and isolates both tenants", {
  skip: process.env.SHIPMENT_HTTP_TEST !== "1",
  timeout: 60_000,
}, async () => {
  const port = await new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      if (!address || typeof address === "string") return reject(new Error("No test port available."));
      probe.close(() => resolve(address.port));
    });
  });
  const server = spawn(process.execPath, [join(process.cwd(), "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port)], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: "production", APP_ENV: "test", YUN_OMS_LIVE_ENABLED: "false" },
    stdio: "ignore",
    windowsHide: true,
  });
  const origin = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 120 && !ready; i++) {
      if (server.exitCode !== null) throw new Error("The local test server exited before becoming ready.");
      try { ready = (await fetch(`${origin}/api/health`)).ok; } catch { /* waiting for local startup */ }
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.equal(ready, true, "The local test server did not start.");
    const path = "/api/shipments?page=1&pageSize=20&sortBy=createdAt&sortOrder=desc&groupByOrder=true";
    const request = (token?: string, suffix = "") => fetch(`${origin}${path}${suffix}`, {
      headers: token ? { cookie: `lng_fp_session=${token}` } : {},
    });
    assert.equal((await request()).status, 401);
    assert.equal((await request(tokens.valid, `&tenantId=${ids.tenantB}`)).status, 400);
    const responseA = await request(tokens.valid);
    assert.equal(responseA.status, 200);
    assert.match(responseA.headers.get("server-timing") ?? "", /^auth;dur=\d+(?:\.\d+)?, shipment;dur=\d+(?:\.\d+)?$/);
    const bodyA = await responseA.json() as { data: { shipments: { id: string; itemCount: number }[] }; meta: { pagination: { totalItems: number } } };
    assert.deepEqual(bodyA.data.shipments.map((row) => row.id), [ids.shipmentA1New, ids.shipmentA2]);
    assert.equal(bodyA.data.shipments[0].itemCount, 1);
    assert.equal(bodyA.meta.pagination.totalItems, 2);
    const responseB = await request(tokens.other);
    assert.equal(responseB.status, 200);
    const bodyB = await responseB.json() as { data: { shipments: { id: string }[] } };
    assert.deepEqual(bodyB.data.shipments.map((row) => row.id), [ids.shipmentB]);
  } finally {
    server.kill();
  }
});
