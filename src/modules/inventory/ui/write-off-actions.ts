"use server";

import { revalidatePath } from "next/cache";
import { getClientIp, requireUser } from "@/modules/auth/server";
import { toUserMessage } from "@/shared/application/user-message";
import { isDomainError } from "@/shared/domain/errors";
import { getInventoryModule } from "../composition";

/**
 * "Dar de baja" with one tap: writes off everything left of an expiry (lot) with the reason
 * "Vencimiento". Goes through the regular use case (permission inventory.writeoff, audit).
 */
export async function writeOffExpiredAction(lotId: string): Promise<{ ok: boolean; message: string }> {
  try {
    const actor = await requireUser();
    const { stockQueries, stockOperations } = getInventoryModule();
    const { lot } = await stockQueries.getLot(actor, lotId);
    if (lot.currentQuantity <= 0) return { ok: false, message: "Ya no queda stock de ese vencimiento." };
    await stockOperations.registerMovement(
      actor,
      { type: "WRITE_OFF", productId: lot.productId, lotId: lot.id, quantity: lot.currentQuantity, reasonId: null, reasonText: "Vencimiento" },
      await getClientIp(),
    );
    for (const path of ["/", "/vencimientos", "/vencimientos/retirar", "/movimientos", `/productos/${lot.productId}`]) revalidatePath(path);
    return { ok: true, message: `Baja de ${lot.currentQuantity} u. de ${lot.productName}` };
  } catch (error) {
    if (!isDomainError(error)) console.error(error);
    return { ok: false, message: toUserMessage(error) };
  }
}
