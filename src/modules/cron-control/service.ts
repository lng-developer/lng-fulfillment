import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AppError } from "@/shared/errors";
import { recordUserAuditLog } from "@/modules/audit";
import { validateCronConfig, type CronConfig } from "./config";
import { launchTrackingRunner } from "./launch-runner";

type StoredConfig = CronConfig & { runRequestedAt?: string };

function directory(tenantId: string) {
  const dir = process.env.TRACKING_CRON_CONTROL_DIR?.trim();
  if (!dir || !process.env.TRACKING_CRON_TENANT_ID || process.env.TRACKING_CRON_TENANT_ID !== tenantId) {
    throw new AppError("FORBIDDEN", "Cron không khả dụng cho tenant này.", 403);
  }
  return dir;
}

async function readConfig(dir: string): Promise<StoredConfig> {
  const raw = JSON.parse(await readFile(join(dir, "tracking-config.json"), "utf8")) as Record<string, unknown>;
  const config = validateCronConfig({ enabled: raw.enabled, intervalMinutes: raw.intervalMinutes });
  if (raw.runRequestedAt !== undefined && (typeof raw.runRequestedAt !== "string" || !Number.isFinite(Date.parse(raw.runRequestedAt)))) throw new Error("Invalid cron request time");
  return { ...config, ...(typeof raw.runRequestedAt === "string" ? { runRequestedAt: raw.runRequestedAt } : {}) };
}

async function save(dir: string, value: StoredConfig) {
  const temporary = join(dir, `.tracking-config-${randomUUID()}.tmp`);
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  await rename(temporary, join(dir, "tracking-config.json"));
}

export async function getCronControl(tenantId: string) {
  const dir = directory(tenantId);
  const config = await readConfig(dir);
  let lastRun: { startedAt: string; finishedAt?: string; httpStatus?: number; outcome: string; attempted?: number; synced?: number; failed?: number; matched?: number; updated?: number; created?: number; failedAccounts?: number; reviewRequired?: number; metricsVersion?: number; source?: string; selectionPolicy?: string; unprocessedRecords?: { orderId: string; shipmentCode: string; reason: string }[] } | null = null;
  try {
    const data: unknown = JSON.parse(await readFile(join(dir, "tracking-status.json"), "utf8"));
    if (data && typeof data === "object") {
      const row = data as Record<string, unknown>;
      if (typeof row.startedAt === "string" && typeof row.outcome === "string") {
        lastRun = { startedAt: row.startedAt, outcome: row.outcome, ...(typeof row.finishedAt === "string" ? { finishedAt: row.finishedAt } : {}), ...(typeof row.httpStatus === "number" ? { httpStatus: row.httpStatus } : {}), ...(typeof row.attempted === "number" ? { attempted: row.attempted } : {}), ...(typeof row.synced === "number" ? { synced: row.synced } : {}), ...(typeof row.failed === "number" ? { failed: row.failed } : {}), ...Object.fromEntries(["matched", "updated", "created", "failedAccounts", "reviewRequired", "metricsVersion"].filter((key) => typeof row[key] === "number").map((key) => [key, row[key]])), ...(typeof row.source === "string" ? { source: row.source } : {}), ...(row.selectionPolicy === "latest_in_page" ? { selectionPolicy: row.selectionPolicy } : {}), ...(Array.isArray(row.unprocessedRecords) ? { unprocessedRecords: row.unprocessedRecords.filter((item: unknown): item is { orderId: string; shipmentCode: string; reason: string } => !!item && typeof item === "object" && typeof (item as Record<string, unknown>).orderId === "string" && typeof (item as Record<string, unknown>).shipmentCode === "string" && typeof (item as Record<string, unknown>).reason === "string").slice(0, 200).map(({ orderId, shipmentCode, reason }) => ({ orderId, shipmentCode, reason })) } : {}) };
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return { config: { enabled: config.enabled, intervalMinutes: config.intervalMinutes, ...(config.runRequestedAt ? { runRequestedAt: config.runRequestedAt } : {}) }, lastRun };
}

export async function updateCronControl(tenantId: string, actorUserId: string, input: unknown) {
  const dir = directory(tenantId);
  const config = validateCronConfig(input);
  const previous = await readConfig(dir);
  await recordUserAuditLog({ tenantId, actorUserId, action: "VIETTEL_TRACKING_CRON_CONFIG_CHANGE_REQUESTED", resourceType: "TrackingCron", metadata: config });
  await save(dir, { ...config, ...(previous.runRequestedAt ? { runRequestedAt: previous.runRequestedAt } : {}) });
  return getCronControl(tenantId);
}

export async function requestCronRun(tenantId: string, actorUserId: string) {
  const dir = directory(tenantId);
  const config = await readConfig(dir);
  if (!config.enabled) throw new AppError("CONFLICT", "Hãy bật lịch trước khi chạy.", 409);
  await recordUserAuditLog({ tenantId, actorUserId, action: "VIETTEL_TRACKING_CRON_RUN_REQUESTED", resourceType: "TrackingCron" });
  await save(dir, { ...config, runRequestedAt: new Date().toISOString() });
  await launchTrackingRunner(dir, process.cwd());
  return getCronControl(tenantId);
}
