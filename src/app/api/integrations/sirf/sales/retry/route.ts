import { z } from "zod";
import { createSirfSalesService } from "@/modules/integrations/sirf/sales-service";
import { getServerEnv } from "@/shared/config/env";
import { isAuthorizedBearer } from "@/shared/infrastructure/bearer-auth";
import { prisma } from "@/shared/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** POST /api/integrations/sirf/sales/retry — retries PENDING_STOCK sales once stock is available. */
export async function POST(request: Request): Promise<Response> {
  const env = getServerEnv();
  const secret = env.SIRF_SYNC_SECRET;
  if (!secret) return Response.json({ error: "SIRF_SYNC_SECRET is not configured" }, { status: 503 });
  if (!isAuthorizedBearer(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = bodySchema.safeParse(body ?? {});
  if (!parsed.success) {
    return Response.json({ error: "Invalid retry payload", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    const service = createSirfSalesService(prisma, { actorUserId: env.SIRF_SYNC_USER_ID });
    return Response.json(await service.retryPendingSales(parsed.data.limit));
  } catch (error) {
    console.error("SIRF pending retry failed", error);
    return Response.json({ error: "SIRF pending retry failed" }, { status: 500 });
  }
}
