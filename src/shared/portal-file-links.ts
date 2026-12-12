import type { Prisma } from "@prisma/client";

export function buildPortalFileLinks(value: Prisma.JsonValue | null): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const links = new Map<string, string>();
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string" && entry.trim()) links.set(key, entry);
  }
  if (Array.isArray(value.assets)) {
    value.assets.forEach((asset, index) => {
      if (!asset || typeof asset !== "object" || Array.isArray(asset)) return;
      const [url, slotKey, slotLabel] = [asset.url, asset.slotKey, asset.slotLabel].map(
        (entry) => typeof entry === "string" ? entry.trim() : "",
      );
      const key = slotKey || slotLabel || `asset-${index + 1}`;
      if (url && !links.has(key)) links.set(key, url);
    });
  }
  return Object.fromEntries(links);
}
