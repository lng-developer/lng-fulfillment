import { getCronControl, requestCronRun, updateCronControl } from "@/modules/cron-control/service";
import { ok, error as errorResponse } from "@/shared/api-response";
import { requireTenantActor } from "@/shared/auth/context";
import { AppError } from "@/shared/errors";
import { assertSameOriginRequest, buildRateLimitKey, getClientIp, rateLimitOrThrow, RATE_LIMIT_POLICIES } from "@/shared/security";

function handle(error: unknown) {
  return error instanceof AppError ? errorResponse(error.code, error.message, error.status, error.details) : errorResponse("INTERNAL_ERROR", "Không thể truy cập cấu hình cron.", 500);
}

export async function GET() {
  try { const context = await requireTenantActor(["OWNER", "ADMIN"]); return ok(await getCronControl(context.tenantId)); } catch (error) { return handle(error); }
}

export async function PATCH(request: Request) {
  try {
    const context = await requireTenantActor(["OWNER", "ADMIN"]);
    assertSameOriginRequest(request);
    rateLimitOrThrow({ key: buildRateLimitKey("tracking-cron:config", context.tenantId, context.actorUserId, getClientIp(request)), ...RATE_LIMIT_POLICIES.dashboardMutation });
    const body = await request.json().catch(() => { throw new AppError("VALIDATION_ERROR", "Dữ liệu không hợp lệ.", 400); });
    return ok(await updateCronControl(context.tenantId, context.actorUserId, body));
  } catch (error) { return handle(error); }
}

export async function POST(request: Request) {
  try {
    const context = await requireTenantActor(["OWNER", "ADMIN"]);
    assertSameOriginRequest(request);
    rateLimitOrThrow({ key: buildRateLimitKey("tracking-cron:run", context.tenantId, context.actorUserId, getClientIp(request)), ...RATE_LIMIT_POLICIES.dashboardMutation });
    return ok(await requestCronRun(context.tenantId, context.actorUserId));
  } catch (error) { return handle(error); }
}
