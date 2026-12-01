import type { TenantRole } from "@prisma/client";
import { getShipmentCarrierLabel } from "@/modules/shipment";
import { ok, error as errorResponse } from "@/shared/api-response";
import { getCurrentUserWithTenants } from "@/shared/auth/context";
import { AppError } from "@/shared/errors";
import { buildRateLimitKey, getClientIp, rateLimitOrThrow } from "@/shared/security";

const LABEL_ROLES: TenantRole[] = ["OWNER", "ADMIN", "OPERATOR"];

export async function GET(
  request: Request,
  { params }: { params: Promise<{ shipmentId: string }> },
) {
  try {
    const context = await requireTenantContext();
    rateLimitOrThrow({
      key: buildRateLimitKey(
        "dashboard:shipments:label",
        getClientIp(request),
        context.actorUserId,
        context.tenantId,
      ),
      limit: 10,
      windowMs: 60_000,
    });
    const { shipmentId } = await params;
    const label = await getShipmentCarrierLabel(context.tenantId, shipmentId);
    if (label.labelData) {
      const base64 = label.labelData.replace(/^data:application\/pdf;base64,/, "");
      return new Response(Buffer.from(base64, "base64"), {
        headers: {
          "content-type": label.mimeType ?? "application/pdf",
          "content-disposition": `inline; filename="gke-${shipmentId}.pdf"`,
          "cache-control": "private, no-store",
        },
      });
    }
    if (label.labelUrl) return Response.redirect(label.labelUrl, 302);
    return ok({ labelAvailable: false });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.status, error.details);
    }
    return errorResponse("INTERNAL_ERROR", "Internal server error.", 500);
  }
}

async function requireTenantContext() {
  const context = await getCurrentUserWithTenants();
  if (!context) throw new AppError("UNAUTHORIZED", "Authentication required.", 401);
  const tenant = context.tenants.find((membership) => membership.membershipStatus === "ACTIVE");
  if (!tenant || !LABEL_ROLES.includes(tenant.role)) {
    throw new AppError("FORBIDDEN", "Insufficient tenant role.", 403);
  }
  return { actorUserId: context.user.id, tenantId: tenant.tenantId };
}
