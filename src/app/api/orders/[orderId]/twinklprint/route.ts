import type { TenantRole } from "@prisma/client";
import { readTwinklprintOrder, runTwinklprintOrderAction } from "@/modules/shipment/twinklprint-service";
import { error as errorResponse, ok } from "@/shared/api-response";
import { requireTenantActor } from "@/shared/auth/context";
import { AppError } from "@/shared/errors";
import { RATE_LIMIT_POLICIES, assertSameOriginRequest, buildRateLimitKey, getClientIp, rateLimitOrThrow } from "@/shared/security";

const ROLES: TenantRole[] = ["OWNER", "ADMIN", "OPERATOR"];
type Context = { params: Promise<{ orderId: string }> };

export const maxDuration = 45;

export async function GET(_request: Request, { params }: Context) {
  try {
    const { tenantId } = await requireTenantActor(ROLES);
    const { orderId } = await params;
    return ok(await readTwinklprintOrder(tenantId, orderId));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { tenantId, actorUserId } = await requireTenantActor(ROLES);
    assertSameOriginRequest(request);
    rateLimitOrThrow({
      key: buildRateLimitKey("dashboard:orders:twinklprint", getClientIp(request), actorUserId, tenantId),
      ...RATE_LIMIT_POLICIES.dashboardMutation,
    });
    const { orderId } = await params;
    const body = await request.json().catch(() => {
      throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON.", 400);
    });
    return ok(await runTwinklprintOrderAction(tenantId, orderId, actorUserId, body));
  } catch (error) {
    return handleError(error);
  }
}

function handleError(error: unknown) {
  if (error instanceof AppError) return errorResponse(error.code, error.message, error.status, error.details);
  return errorResponse("INTERNAL_ERROR", "Internal server error.", 500);
}
