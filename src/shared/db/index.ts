import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  shipmentQueryPrisma?: PrismaClient;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

// Supabase's session pooler supports Prisma's prepared statements and avoids
// the per-query transaction wrapper needed by its transaction pooler.
export function getShipmentSessionPoolerUrl(
  databaseUrl: string | undefined,
  enabled: boolean,
): string | undefined {
  if (!enabled || !databaseUrl) return undefined;
  try {
    const url = new URL(databaseUrl);
    if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") return undefined;
    const isSupabaseTransactionPooler = url.hostname.endsWith(".pooler.supabase.com") && url.port === "6543";
    const isLoopback = process.env.APP_ENV === "test" &&
      ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
    if (!isSupabaseTransactionPooler && !isLoopback) return undefined;
    if (isSupabaseTransactionPooler) url.port = "5432";
    url.searchParams.delete("pgbouncer");
    url.searchParams.set("connection_limit", "2");
    url.searchParams.set("pool_timeout", "2");
    url.searchParams.set("connect_timeout", "3");
    url.searchParams.set("max_idle_connection_lifetime", "14400");
    return url.toString();
  } catch {
    return undefined;
  }
}

function shipmentQueryClient(): PrismaClient {
  if (process.env.SHIPMENT_SESSION_POOLER_ENABLED !== "true") return prisma;
  if (globalForPrisma.shipmentQueryPrisma) return globalForPrisma.shipmentQueryPrisma;
  const url = getShipmentSessionPoolerUrl(process.env.DATABASE_URL, true);
  if (!url) return prisma;
  globalForPrisma.shipmentQueryPrisma = new PrismaClient({ datasources: { db: { url } } });
  return globalForPrisma.shipmentQueryPrisma;
}

const shipmentConnectionErrors = new Set([
  "P1000", "P1001", "P1002", "P1017", "P2024", "P2037",
]);
const shipmentConnectionSqlStates = new Set(["57P01", "57P02", "57P03", "57P05", "53300"]);
const sessionCapacityMarker = "MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size";

// Prisma does not qualify identifiers in raw queries. Quote the configured
// schema so a pooler's backend search_path cannot select another schema.
export function getDatabaseSchemaIdentifier(): Prisma.Sql {
  let url: URL;
  try {
    url = new URL(process.env.DATABASE_URL ?? "");
  } catch {
    throw new Error("Invalid database configuration.");
  }
  const schema = url.searchParams.getAll("schema").at(-1) ?? "public";
  if (!schema || schema.includes("\u0000")) throw new Error("Invalid database schema.");
  return Prisma.raw(`"${schema.replaceAll('"', '""')}"`);
}

// The optimized pool is limited to the shipment request. On connection
// failures, use the existing pool so the endpoint remains available.
export async function withShipmentQueryClient<T>(
  query: (client: PrismaClient) => PromiseLike<T>,
): Promise<T> {
  const client = shipmentQueryClient();
  if (client === prisma) return query(prisma);
  try {
    return await query(client);
  } catch (error) {
    const details = error as {
      name?: string; code?: string; errorCode?: string; message?: string;
      meta?: { code?: string; message?: string };
    } | null;
    const code = details?.code ?? details?.errorCode ?? "";
    const sqlState = code === "P2010" ? details?.meta?.code ?? "" : "";
    const connectionSqlState = /^08[A-Z0-9]{3}$/.test(sqlState) || shipmentConnectionSqlStates.has(sqlState);
    const sessionCapacity = (details?.message ?? "").includes(sessionCapacityMarker) ||
      (details?.meta?.message ?? "").includes(sessionCapacityMarker);
    const unreachableOnInitialization = details?.name === "PrismaClientInitializationError" && !code &&
      (details.message ?? "").includes("Can't reach database server at");
    if (!shipmentConnectionErrors.has(code) && !connectionSqlState && !sessionCapacity && !unreachableOnInitialization) throw error;
    return query(prisma);
  }
}
