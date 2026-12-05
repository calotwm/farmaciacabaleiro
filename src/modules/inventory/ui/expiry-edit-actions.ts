"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/modules/audit";
import { getClientIp, requirePermission } from "@/modules/auth/server";
import { toUserMessage } from "@/shared/application/user-message";
import { expiryFromMonthYear, fromDbDate, toDbDate } from "@/shared/domain/dates";
import { isDomainError } from "@/shared/domain/errors";
import { prisma } from "@/shared/infrastructure/db/prisma";

const REASON = "Corrección de vencimiento";

/**
 * Fixes the expiry of a stock row (a lot). If the product already has stock with the new expiry,
 * the units are moved there with an ADJUSTMENT_OUT / ADJUSTMENT_IN pair (movements are append-only,
 * so history is kept); otherwise the date is simply changed.
 */
export async function editExpiryAction(lotId: string, monthYear: string): Promise<{ ok: boolean; message: string }> {
  try {
    const actor = await requirePermission("inventory.write");
    const expiry = expiryFromMonthYear(monthYear);
    if (!expiry) return { ok: false, message: "Ingresá el vencimiento como MM/AA o MM/AAAA." };

    const result = await prisma.$transaction(async (tx) => {
      const source = await tx.lot.findUnique({ where: { id: lotId } });
      if (!source) return { ok: false as const, message: "No se encontró ese vencimiento." };
      // Same lock the stock operations take: serializes every change on this product.
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${source.productId}::uuid FOR NO KEY UPDATE`;
      const lot = await tx.lot.findUniqueOrThrow({ where: { id: lotId } });
      const before = fromDbDate(lot.expiryDate);
      if (before === expiry) return { ok: false as const, message: "Ya tiene ese vencimiento." };

      const target = await tx.lot.findUnique({
        where: { productId_lotNumber_expiryDate: { productId: lot.productId, lotNumber: lot.lotNumber, expiryDate: toDbDate(expiry) } },
      });
      if (!target) {
        await tx.lot.update({ where: { id: lot.id }, data: { expiryDate: toDbDate(expiry) } });
        return { ok: true as const, productId: lot.productId, before, merged: false, quantity: lot.currentQuantity };
      }

      if (lot.blockedQuantity > 0) {
        return { ok: false as const, message: "Ese vencimiento tiene unidades bloqueadas: desbloquealas antes de cambiarlo." };
      }
      const quantity = lot.currentQuantity;
      if (quantity > 0) {
        const at = new Date();
        await tx.lot.update({ where: { id: lot.id }, data: { currentQuantity: 0 } });
        await tx.lot.update({ where: { id: target.id }, data: { currentQuantity: target.currentQuantity + quantity } });
        await tx.stockMovement.createMany({
          data: [
            { type: "ADJUSTMENT_OUT", lotId: lot.id, productId: lot.productId, quantity, balanceAfter: 0, reasonText: REASON, userId: actor.id, occurredAt: at },
            {
              type: "ADJUSTMENT_IN",
              lotId: target.id,
              productId: lot.productId,
              quantity,
              balanceAfter: target.currentQuantity + quantity,
              reasonText: REASON,
              userId: actor.id,
              occurredAt: at,
            },
          ],
        });
      }
      return { ok: true as const, productId: lot.productId, before, merged: true, quantity };
    });

    if (!result.ok) return result;
    await recordAudit({
      actorId: actor.id,
      action: "stock.expiry_edit",
      entityType: "lot",
      entityId: lotId,
      before: { expiryDate: result.before },
      after: { expiryDate: expiry, merged: result.merged, quantity: result.quantity },
      ip: await getClientIp(),
    });
    for (const path of ["/", "/vencimientos", "/vencimientos/retirar", "/movimientos", `/productos/${result.productId}`]) revalidatePath(path);
    const [year, month] = expiry.split("-");
    return { ok: true, message: `Vencimiento cambiado a ${month}/${year}${result.merged ? " (se sumó al stock que ya había con esa fecha)" : ""}` };
  } catch (error) {
    if (!isDomainError(error)) console.error(error);
    return { ok: false, message: toUserMessage(error) };
  }
}
