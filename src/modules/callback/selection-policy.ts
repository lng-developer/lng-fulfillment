import { readFileSync } from "node:fs";

export function parseLifecycleHoldList(content: string, tenantId: string): string[] {
  if (!tenantId || content.length > 1_000_000) throw new Error("Invalid lifecycle hold configuration");
  const value: unknown = JSON.parse(content);
  if (!value || typeof value !== "object" || !("tenantId" in value) || !("ids" in value) || value.tenantId !== tenantId || !Array.isArray(value.ids) || value.ids.length > 10_000 || value.ids.some((id: unknown) => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))) {
    throw new Error("Invalid lifecycle hold configuration");
  }
  return value.ids as string[];
}

export function loadLifecycleHoldPolicy() {
  const path = process.env.FULFILLMENT_LIFECYCLE_HOLD_FILE;
  if (!path) return undefined;
  const tenantId = process.env.TRACKING_CRON_TENANT_ID?.trim();
  if (!tenantId) throw new Error("Missing lifecycle tenant configuration");
  return { tenantId, ids: parseLifecycleHoldList(readFileSync(path, "utf8"), tenantId) };
}
