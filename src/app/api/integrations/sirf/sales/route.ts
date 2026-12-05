import { sirfSalesRequestSchema } from "@/modules/integrations/sirf/contracts";
import { SirfSyncError, createSirfSalesService } from "@/modules/integrations/sirf/sales-service";
import { getServerEnv } from "@/shared/config/env";
import { isAuthorizedBearer } from "@/shared/infrastructure/bearer-auth";
import { prisma } from "@/shared/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

function errorResponse(error: unknown): Response {
  if (error instanceof SirfSyncError) {
    const status = error.code === "SYSTEM_USER_MISSING" ? 503 : 409;
    return Response.json({ error: error.message, code: error.code }, { status });
  }
  console.error("SIRF sales sync failed", error);
  return Response.json({ error: "SIRF sales sync failed" }, { status: 500 });
}

/** POST /api/integrations/sirf/sales — one ticket or one annulment from the local agent. */
export async function POST(request: Request): Promise<Response> {
  const env = getServerEnv();
  const secret = env.SIRF_SYNC_SECRET;
  if (!secret) return Response.json({ error: "SIRF_SYNC_SECRET is not configured" }, { status: 503 });
  if (!isAuthorizedBearer(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  }

  const body = await request.json().catch(() => null);
  const parsed = sirfSalesRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid sales payload", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    const service = createSirfSalesService(prisma, { actorUserId: env.SIRF_SYNC_USER_ID });
    if (parsed.data.type === "sale") return Response.json(await service.syncSale(parsed.data.sale));
    return Response.json(await service.syncCancellation(parsed.data.cancellation));
  } catch (error) {
    return errorResponse(error);
  }
}
