import { listRestorableCarrierCredentials, restoreCarrierCredential } from "@/modules/carrier";
import { ok, error as errorResponse } from "@/shared/api-response";
import { getCurrentUserWithTenants } from "@/shared/auth/context";
import { AppError } from "@/shared/errors";
import { RATE_LIMIT_POLICIES, assertSameOriginRequest, buildRateLimitKey, getClientIp, rateLimitOrThrow } from "@/shared/security";

type Context = { params: Promise<{ carrierAccountId: string }> };

async function tenantContext() {
  const context = await getCurrentUserWithTenants();
  if (!context) throw new AppError("UNAUTHORIZED", "Authentication required.", 401);
  const tenant = context.tenants.find((membership) => membership.membershipStatus === "ACTIVE");
  if (!tenant) throw new AppError("FORBIDDEN", "Tenant access denied.", 403);
  return { tenantId: tenant.tenantId, actorUserId: context.user.id };
}

function respondError(error: unknown) {
  if (error instanceof AppError) return errorResponse(error.code, error.message, error.status, error.details);
  return errorResponse("INTERNAL_ERROR", "Internal server error.", 500);
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const { carrierAccountId } = await params;
    const context = await tenantContext();
    return ok(await listRestorableCarrierCredentials(context.tenantId, carrierAccountId, context.actorUserId));
  } catch (error) { return respondError(error); }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { carrierAccountId } = await params;
    const context = await tenantContext();
    assertSameOriginRequest(request);
    rateLimitOrThrow({ key: buildRateLimitKey("dashboard:carrier-credentials:restore", getClientIp(request), context.actorUserId, context.tenantId), ...RATE_LIMIT_POLICIES.dashboardMutation });
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || !("credentialId" in body) || typeof body.credentialId !== "string" || body.credentialId.length > 200 || !("expectedActiveId" in body) || typeof body.expectedActiveId !== "string") {
      throw new AppError("VALIDATION_ERROR", "Credential IDs are required.", 400);
    }
    await restoreCarrierCredential(context.tenantId, carrierAccountId, body.credentialId, body.expectedActiveId, context.actorUserId);
    return ok({ restored: true });
  } catch (error) { return respondError(error); }
}
