import { AppError } from "@/shared/errors";

export const CRON_INTERVALS = [15, 30, 60, 120, 360, 720, 1440] as const;
export type CronConfig = { enabled: boolean; intervalMinutes: number };

export function validateCronConfig(input: unknown): CronConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new AppError("VALIDATION_ERROR", "Cấu hình không hợp lệ.", 400);
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["enabled", "intervalMinutes"].includes(key)) || typeof value.enabled !== "boolean" || typeof value.intervalMinutes !== "number" || !CRON_INTERVALS.includes(value.intervalMinutes as typeof CRON_INTERVALS[number])) {
    throw new AppError("VALIDATION_ERROR", "Cấu hình không hợp lệ.", 400);
  }
  return { enabled: value.enabled, intervalMinutes: value.intervalMinutes };
}
