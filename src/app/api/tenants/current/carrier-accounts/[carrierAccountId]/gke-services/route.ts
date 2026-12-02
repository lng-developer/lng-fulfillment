import { listGkeLogisticsServicesForAccount } from "@/modules/carrier";
import { ok, error as errorResponse } from "@/shared/api-response";
import { getCurrentUserWithTenants } from "@/shared/auth/context";
import { AppError } from "@/shared/errors";
import {
  RATE_LIMIT_POLICIES,
  assertSameOriginRequest,
  buildRateLimitKey,
  getClientIp,
  rateLimitOrThrow,
} from "@/shared/security";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ carrierAccountId: string }> },
) {
  try {
    const { carrierAccountId } = await params;
    const context = await requireCurrentTenantContext();
    assertSameOriginRequest(request);
    rateLimitOrThrow({
      key: buildRateLimitKey(
        "dashboard:carrier-credentials:gke-services",
        getClientIp(request),
        context.actorUserId,
        context.tenantId,
      ),
      ...RATE_LIMIT_POLICIES.dashboardMutation,
    });

    const body = (await request.json().catch(() => ({}))) as {
      username?: unknown;
      password?: unknown;
      baseUrl?: unknown;
    };

    const services = await listGkeLogisticsServicesForAccount(
      context.tenantId,
      carrierAccountId,
      context.actorUserId,
      body,
    );

    return ok({ services });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.status, error.details);
    }
    return errorResponse("INTERNAL_ERROR", "Internal server error.", 500);
  }
}

async function requireCurrentTenantContext() {
  const context = await getCurrentUserWithTenants();
  if (!context) {
    throw new AppError("UNAUTHORIZED", "Authentication required.", 401);
  }
  const tenant = context.tenants.find(
    (membership) => membership.membershipStatus === "ACTIVE",
  );
  if (!tenant) {
    throw new AppError("FORBIDDEN", "Tenant access denied.", 403);
  }
  return {
    actorUserId: context.user.id,
    tenantId: tenant.tenantId,
  };
}
