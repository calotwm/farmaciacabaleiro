import { syncSirfCatalog } from "@/modules/integrations/sirf/catalog-service";
import { sirfCatalogRequestSchema } from "@/modules/integrations/sirf/contracts";
import { getServerEnv } from "@/shared/config/env";
import { isAuthorizedBearer } from "@/shared/infrastructure/bearer-auth";
import { prisma } from "@/shared/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

/** POST /api/integrations/sirf/catalog — one batch of active SIRF presentations. */
export async function POST(request: Request): Promise<Response> {
  const secret = getServerEnv().SIRF_SYNC_SECRET;
  if (!secret) return Response.json({ error: "SIRF_SYNC_SECRET is not configured" }, { status: 503 });
  if (!isAuthorizedBearer(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  }

  const body = await request.json().catch(() => null);
  const parsed = sirfCatalogRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid catalog payload", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    return Response.json(await syncSirfCatalog(prisma, parsed.data));
  } catch (error) {
    console.error("SIRF catalog sync failed", error);
    return Response.json({ error: "SIRF catalog sync failed" }, { status: 500 });
  }
}
