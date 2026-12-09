import { getShippedProductReport } from "@/modules/product-report/service";
import { ok, error as errorResponse } from "@/shared/api-response";
import { requireTenantActor } from "@/shared/auth/context";
import { AppError } from "@/shared/errors";

export async function GET(request: Request) {
  try {
    const actor = await requireTenantActor(["OWNER", "ADMIN", "OPERATOR", "VIEWER"]);
    const params = new URL(request.url).searchParams;
    const report = await getShippedProductReport(actor.tenantId, {
      month: params.get("month"),
      from: params.get("from")?.trim() || undefined,
      to: params.get("to")?.trim() || undefined,
      style: params.get("style")?.trim() || undefined,
      size: params.get("size")?.trim() || undefined,
      color: params.get("color")?.trim() || undefined,
    });
    return ok({ report });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.status, error.details);
    }
    return errorResponse("INTERNAL_ERROR", "Internal server error.", 500);
  }
}
