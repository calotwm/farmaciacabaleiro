import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { InsufficientStockError } from "@/modules/inventory/domain/errors";
import { type LotState, effectiveLotStatus } from "@/modules/inventory/domain/lot";
import { planAddition, planExit } from "@/modules/inventory/domain/movement-rules";
import { createPrismaStockTx } from "@/modules/inventory/infrastructure/prisma-stock-tx";
import { todayInTz } from "@/shared/domain/dates";
import type { DbClient } from "@/shared/infrastructure/db/types";
import type { SirfCancellationInput, SirfSaleInput } from "./contracts";
import { SIRF_SOURCE, createProductSyncContext, ensureSirfProduct } from "./product-sync";

type SaleWithItems = Prisma.ExternalSaleGetPayload<{
  include: { items: { include: { product: { select: { commercialName: true } } } } };
}>;

export class SirfSyncError extends Error {
  constructor(
    readonly code: "SALE_NOT_FOUND" | "PRODUCT_NOT_FOUND" | "SYSTEM_USER_MISSING",
    message: string,
  ) {
    super(message);
    this.name = "SirfSyncError";
  }
}

export interface StockShortage {
  productId: string;
  productName: string;
  requested: number;
  available: number;
}

export interface SaleSyncResult {
  id: string;
  status: "IMPORTED" | "PENDING_STOCK" | "CANCELLED";
  idempotent: boolean;
  shortages?: StockShortage[];
}

export interface CancellationSyncResult {
  status: "CANCELLED" | "IGNORED";
  idempotent: boolean;
}

export interface PendingRetryResult {
  attempted: number;
  imported: number;
  pending: number;
}

export interface SirfSalesServiceOptions {
  /** Defaults to SIRF_SYNC_USER_ID (route) or the oldest active admin. */
  actorUserId?: string;
}

function ticketLabel(sale: Pick<SaleWithItems, "ticketNumber" | "documentNumber" | "externalId">): string {
  if (sale.ticketNumber != null) return `Ticket ${sale.ticketNumber}`;
  if (sale.documentNumber != null) return `Comprobante ${sale.documentNumber}`;
  return `Venta ${sale.externalId}`;
}

/**
 * Imports SIRF tickets and annulments.
 *
 * A ticket is first stored as PENDING_STOCK with its items; then a second transaction plans FEFO exits
 * for every line and only writes them if all lines have enough stock. This keeps the sale visible even
 * when the web app's inventory has not been loaded yet, and makes a retry safe.
 */
export function createSirfSalesService(prisma: PrismaClient, options: SirfSalesServiceOptions = {}) {
  async function resolveActorId(): Promise<string> {
    if (options.actorUserId) {
      const user = await prisma.user.findUnique({ where: { id: options.actorUserId }, select: { id: true, active: true } });
      if (!user?.active) throw new SirfSyncError("SYSTEM_USER_MISSING", "SIRF_SYNC_USER_ID is not an active user");
      return user.id;
    }
    const user = await prisma.user.findFirst({
      where: { active: true, role: { name: "admin" } },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!user) throw new SirfSyncError("SYSTEM_USER_MISSING", "No active admin user to attribute SIRF movements to");
    return user.id;
  }

  async function createSale(input: SirfSaleInput): Promise<SaleWithItems> {
    const existing = await prisma.externalSale.findUnique({
      where: { source_externalId: { source: SIRF_SOURCE, externalId: input.externalId } },
      include: { items: { include: { product: { select: { commercialName: true } } } } },
    });
    if (existing) return existing;

    try {
      return await prisma.$transaction(
        async (tx) => {
          const context = await createProductSyncContext(tx);
          const items: Array<{
            externalItemId: string;
            productId: string;
            quantity: number;
            unitPrice: string;
            totalAmount: string;
          }> = [];

          for (const item of input.items) {
            const product = await ensureSirfProduct(tx, item, context);
            items.push({
              externalItemId: item.externalItemId,
              productId: product.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              totalAmount: item.totalAmount,
            });
          }

          return await tx.externalSale.create({
            data: {
              source: SIRF_SOURCE,
              externalId: input.externalId,
              status: "PENDING_STOCK",
              soldAt: input.soldAt,
              documentNumber: input.documentNumber ?? null,
              ticketNumber: input.ticketNumber ?? null,
              totalAmount: input.totalAmount,
              insuranceAmount: input.insuranceAmount,
              patientAmount: input.patientAmount,
              raw: { items: input.items.map((item) => item.externalItemId) },
              items: { create: items },
            },
            include: { items: { include: { product: { select: { commercialName: true } } } } },
          });
        },
        { timeout: 120_000, maxWait: 10_000 },
      );
    } catch (error) {
      // A concurrent retry won the unique (source, externalId) race: return the stored sale.
      if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002") {
        const raced = await prisma.externalSale.findUnique({
          where: { source_externalId: { source: SIRF_SOURCE, externalId: input.externalId } },
          include: { items: { include: { product: { select: { commercialName: true } } } } },
        });
        if (raced) return raced;
      }
      throw error;
    }
  }

  async function lockSaleStatus(tx: DbClient, saleId: string): Promise<"IMPORTED" | "PENDING_STOCK" | "CANCELLED" | null> {
    const rows = await tx.$queryRaw<Array<{ status: "IMPORTED" | "PENDING_STOCK" | "CANCELLED" }>>`
      SELECT status::text AS status
      FROM external_sales
      WHERE id = ${saleId}::uuid
      FOR UPDATE`;
    return rows[0]?.status ?? null;
  }

  async function applyStock(sale: SaleWithItems, actorId: string): Promise<SaleSyncResult> {
    return prisma.$transaction(
      async (tx) => {
        const status = await lockSaleStatus(tx, sale.id);
        if (status !== "PENDING_STOCK") {
          return { id: sale.id, status: status ?? sale.status, idempotent: true };
        }

        const fresh = await tx.externalSale.findUnique({
          where: { id: sale.id },
          include: { items: { include: { product: { select: { commercialName: true } } } } },
        });
        if (!fresh) throw new SirfSyncError("SALE_NOT_FOUND", "Sale disappeared while importing");

        const today = todayInTz(fresh.soldAt);
        const stock = createPrismaStockTx(tx);
        const lotsByProduct = new Map<string, LotState[]>();
        const plans: Array<{ item: (typeof fresh.items)[number]; plan: ReturnType<typeof planExit> }> = [];
        const shortages: StockShortage[] = [];
        const label = ticketLabel(fresh);

        for (const item of fresh.items) {
          let lots = lotsByProduct.get(item.productId);
          if (!lots) {
            const product = await stock.lockProduct(item.productId);
            if (!product) throw new SirfSyncError("PRODUCT_NOT_FOUND", `Product ${item.productId} not found`);
            lots = await stock.listLots(item.productId);
            lotsByProduct.set(item.productId, lots);
          }

          try {
            const plan = planExit(lots, item.quantity, today, null);
            // Apply the plan to the in-memory copy so the next line of the same product sees the reduction.
            for (const update of plan.updates) {
              const lot = lots.find((candidate) => candidate.id === update.lotId);
              if (lot) {
                lot.currentQuantity = update.currentQuantity;
                lot.blockedQuantity = update.blockedQuantity;
                lot.status = update.status;
              }
            }
            plans.push({ item, plan });
          } catch (error) {
            if (!(error instanceof InsufficientStockError)) throw error;
            shortages.push({
              productId: item.productId,
              productName: item.product.commercialName,
              requested: item.quantity,
              available: error.available,
            });
          }
        }

        if (shortages.length > 0) {
          return { id: fresh.id, status: "PENDING_STOCK" as const, idempotent: false, shortages };
        }

        for (const { item, plan } of plans) {
          await stock.updateLots(plan.updates);
          await stock.addMovements(
            plan.movements.map((movement) => ({
              type: movement.type,
              lotId: movement.lotId,
              productId: item.productId,
              quantity: movement.quantity,
              balanceAfter: movement.balanceAfter,
              reasonId: null,
              reasonText: `${label} (SIRF)`,
              userId: actorId,
              occurredAt: fresh.soldAt,
              referenceType: "sirf_sale",
              referenceId: fresh.externalId,
            })),
          );
          await tx.externalSaleAllocation.createMany({
            data: plan.movements.map((movement) => ({
              saleItemId: item.id,
              lotId: movement.lotId,
              quantity: movement.quantity,
            })),
          });
        }

        await tx.externalSale.update({ where: { id: fresh.id }, data: { status: "IMPORTED" } });
        return { id: fresh.id, status: "IMPORTED" as const, idempotent: false };
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  }

  async function syncSale(input: SirfSaleInput): Promise<SaleSyncResult> {
    const actorId = await resolveActorId();
    const sale = await createSale(input);
    return applyStock(sale, actorId);
  }

  async function syncCancellation(input: SirfCancellationInput): Promise<CancellationSyncResult> {
    const actorId = await resolveActorId();
    const sale = await prisma.externalSale.findUnique({
      where: { source_externalId: { source: SIRF_SOURCE, externalId: input.originalExternalId } },
      select: { id: true, status: true },
    });
    // A cancellation for a ticket sold before the integration started is not ours to undo.
    if (!sale) return { status: "IGNORED", idempotent: false };

    return prisma.$transaction(
      async (tx) => {
        const status = await lockSaleStatus(tx, sale.id);
        if (status === "CANCELLED") return { status: "CANCELLED" as const, idempotent: true };
        if (!status) return { status: "IGNORED" as const, idempotent: true };

        if (status === "IMPORTED") {
          const fresh = await tx.externalSale.findUnique({
            where: { id: sale.id },
            include: {
              items: {
                include: {
                  product: { select: { commercialName: true } },
                  allocations: true,
                },
              },
            },
          });
          if (!fresh) return { status: "IGNORED" as const, idempotent: true };

          const today = todayInTz(input.cancelledAt);
          const stock = createPrismaStockTx(tx);
          const lockedProducts = new Set<string>();
          const label = ticketLabel(fresh);

          for (const item of fresh.items) {
            if (!lockedProducts.has(item.productId)) {
              await stock.lockProduct(item.productId);
              lockedProducts.add(item.productId);
            }
            for (const allocation of item.allocations) {
              const lot = await stock.findLot(allocation.lotId);
              if (!lot) continue;
              // An expired lot can only receive count corrections; a normal adjustment is used otherwise.
              const type = effectiveLotStatus(lot, today) === "EXPIRED" ? "COUNT_CORRECTION_IN" : "ADJUSTMENT_IN";
              const plan = planAddition(lot, type, allocation.quantity, today);
              await stock.updateLots(plan.updates);
              await stock.addMovements(
                plan.movements.map((movement) => ({
                  type: movement.type,
                  lotId: movement.lotId,
                  productId: item.productId,
                  quantity: movement.quantity,
                  balanceAfter: movement.balanceAfter,
                  reasonId: null,
                  reasonText: `Anulación ${label} (SIRF)`,
                  userId: actorId,
                  occurredAt: input.cancelledAt,
                  referenceType: "sirf_cancellation",
                  referenceId: input.externalId,
                })),
              );
            }
          }
        }

        await tx.externalSale.update({
          where: { id: sale.id },
          data: {
            status: "CANCELLED",
            cancelledAt: input.cancelledAt,
            cancellationExternalId: input.externalId,
          },
        });
        return { status: "CANCELLED" as const, idempotent: false };
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  }

  /**
   * Retries sales that were stored without enough stock (e.g. the lots were loaded later).
   * Safe to call repeatedly: sales already imported are skipped by the status lock.
   */
  async function retryPendingSales(limit: number): Promise<PendingRetryResult> {
    const actorId = await resolveActorId();
    const pending = await prisma.externalSale.findMany({
      where: { source: SIRF_SOURCE, status: "PENDING_STOCK" },
      orderBy: [{ soldAt: "asc" }, { createdAt: "asc" }],
      take: limit,
      include: { items: { include: { product: { select: { commercialName: true } } } } },
    });

    let imported = 0;
    for (const sale of pending) {
      const result = await applyStock(sale, actorId);
      if (result.status === "IMPORTED") imported += 1;
    }
    return { attempted: pending.length, imported, pending: pending.length - imported };
  }

  return { syncSale, syncCancellation, retryPendingSales };
}

export type SirfSalesService = ReturnType<typeof createSirfSalesService>;