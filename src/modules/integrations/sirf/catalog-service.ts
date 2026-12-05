import type { PrismaClient } from "@/generated/prisma/client";
import type { SirfCatalogRequest } from "./contracts";
import { createProductSyncContext, ensureSirfProduct } from "./product-sync";

export interface CatalogSyncResult {
  processed: number;
  created: number;
  updated: number;
  linked: number;
}

/**
 * Imports one catalog batch in a single transaction. Re-running the same batch is safe:
 * the external mapping and the `SIRF-<id>` code make every item idempotent.
 */
export async function syncSirfCatalog(prisma: PrismaClient, input: SirfCatalogRequest): Promise<CatalogSyncResult> {
  return prisma.$transaction(
    async (tx) => {
      const context = await createProductSyncContext(tx);
      let created = 0;
      let updated = 0;
      let linked = 0;

      for (const presentation of input.presentations) {
        const result = await ensureSirfProduct(tx, presentation, context);
        if (result.created) created += 1;
        else if (result.linked) linked += 1;
        else updated += 1;
      }

      return { processed: input.presentations.length, created, updated, linked };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
