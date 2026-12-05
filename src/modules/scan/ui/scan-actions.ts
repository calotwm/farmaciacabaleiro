"use server";

import { revalidatePath } from "next/cache";
import { hasPermission } from "@/modules/auth/domain/permissions";
import { getClientIp, requireUser } from "@/modules/auth/server";
import { productInputSchema } from "@/modules/catalog/application/product-input";
import type { ProductRecord } from "@/modules/catalog/application/ports";
import { getCatalogModule } from "@/modules/catalog/composition";
import { getInventoryModule } from "@/modules/inventory/composition";
import { parseExpiryInput } from "@/modules/inventory/application/movement-input";
import { toUserMessage } from "@/shared/application/user-message";
import { normalizeBarcode } from "@/shared/domain/barcode";
import { isDomainError } from "@/shared/domain/errors";

/**
 * Server side of the scan flow (phone camera or the PC's USB scanner): look a barcode up, then
 * run one of three quick actions on it: add stock, remove stock, sale. Prices are not handled here.
 * Every write goes through the regular catalog/inventory services (permissions, FEFO, audit).
 */

export interface ScannedProduct {
  id: string;
  name: string;
  barcode: string | null;
  detail: string | null;
  unitName: string;
  available: number;
  nextExpiry: string | null;
}

export interface ScanPermissions {
  canWriteStock: boolean;
  canEditProduct: boolean;
}

export type LookupResult =
  | { status: "found"; product: ScannedProduct; can: ScanPermissions }
  | { status: "missing"; barcode: string; can: ScanPermissions; categories: Option[]; units: Option[] }
  | { status: "error"; message: string };

export interface Option {
  id: string;
  name: string;
}

export type ActionResult = { ok: true; message: string; product: ScannedProduct } | { ok: false; message: string };

function permissionsOf(actor: Awaited<ReturnType<typeof requireUser>>): ScanPermissions {
  return { canWriteStock: hasPermission(actor, "inventory.write"), canEditProduct: hasPermission(actor, "products.write") };
}

async function describe(actor: Awaited<ReturnType<typeof requireUser>>, product: ProductRecord): Promise<ScannedProduct> {
  const stock = await getInventoryModule().stockQueries.getProductStock(actor, product.id);
  const usable = stock.lots.find((lot) => lot.expiryDate >= stock.today);
  const detail = [product.concentration, product.contentPerPackage ?? product.presentation].filter(Boolean).join(" · ") || null;
  return {
    id: product.id,
    name: product.commercialName,
    barcode: product.barcode,
    detail,
    unitName: product.unitName,
    available: stock.breakdown.available,
    nextExpiry: usable?.expiryDate ?? null,
  };
}

function failure(error: unknown): { ok: false; message: string } {
  if (!isDomainError(error)) console.error(error);
  return { ok: false, message: toUserMessage(error) };
}

function refresh(productId: string) {
  revalidatePath("/");
  revalidatePath("/productos");
  revalidatePath(`/productos/${productId}`);
  revalidatePath("/movimientos");
  revalidatePath("/lotes");
}

export async function lookupBarcodeAction(raw: string): Promise<LookupResult> {
  const barcode = normalizeBarcode(raw);
  if (!barcode || barcode.length > 64) return { status: "error", message: "Código inválido." };
  try {
    const actor = await requireUser();
    const can = permissionsOf(actor);
    const { catalogService, taxonomyService } = getCatalogModule();
    const product = await catalogService.findByBarcode(actor, barcode);
    if (product && product.status !== "ARCHIVED") return { status: "found", product: await describe(actor, product), can };

    const [categories, units] = await Promise.all([taxonomyService.list(actor, "category"), taxonomyService.list(actor, "unit")]);
    const active = (items: { id: string; name: string; active: boolean }[]) =>
      items.filter((item) => item.active).map(({ id, name }) => ({ id, name }));
    return { status: "missing", barcode, can, categories: active(categories), units: active(units) };
  } catch (error) {
    return { status: "error", message: failure(error).message };
  }
}

/** Sumar stock: an ENTRY into the product's stock for that expiry month (lot numbers are not tracked: "S/L"). */
export async function addStockAction(input: { productId: string; quantity: number; expiry: string; lotNumber: string }): Promise<ActionResult> {
  const expiryDate = parseExpiryInput(input.expiry.trim());
  if (!expiryDate) return { ok: false, message: "Ingresá el vencimiento como MM/AA o MM/AAAA." };
  try {
    const actor = await requireUser();
    await getInventoryModule().stockOperations.registerMovement(
      actor,
      {
        type: "ENTRY",
        productId: input.productId,
        quantity: input.quantity,
        lotNumber: input.lotNumber.trim() || "S/L",
        expiryDate,
        unitCost: null,
        supplierId: null,
        invoiceNumber: null,
        location: null,
        notes: null,
        reasonId: null,
        reasonText: "Carga por escaneo",
      },
      await getClientIp(),
    );
    refresh(input.productId);
    const product = await getProductAfterChange(actor, input.productId);
    return { ok: true, message: `+${input.quantity} cargado`, product };
  } catch (error) {
    return failure(error);
  }
}

/** Restar stock or Venta: an EXIT taken FEFO from the usable lots. */
export async function removeStockAction(input: { productId: string; quantity: number; kind: "SALE" | "REMOVE" }): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    await getInventoryModule().stockOperations.registerMovement(
      actor,
      {
        type: "EXIT",
        productId: input.productId,
        quantity: input.quantity,
        lotId: null,
        reasonId: null,
        reasonText: input.kind === "SALE" ? "Venta" : "Resta por escaneo",
      },
      await getClientIp(),
    );
    refresh(input.productId);
    const product = await getProductAfterChange(actor, input.productId);
    return { ok: true, message: input.kind === "SALE" ? `Venta registrada (${input.quantity})` : `-${input.quantity} descontado`, product };
  } catch (error) {
    return failure(error);
  }
}

async function getProductAfterChange(actor: Awaited<ReturnType<typeof requireUser>>, productId: string) {
  return describe(actor, await getCatalogModule().catalogService.getProduct(actor, productId));
}

/** Unknown barcode: register the product with the minimum fields, then continue with the menu. */
export async function quickCreateProductAction(input: {
  barcode: string;
  name: string;
  categoryId: string;
  unitId: string;
}): Promise<ActionResult> {
  const parsed = productInputSchema.safeParse({
    barcode: input.barcode,
    commercialName: input.name,
    categoryId: input.categoryId,
    unitId: input.unitId,
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisá los datos." };
  try {
    const actor = await requireUser();
    const created = await getCatalogModule().catalogService.createProduct(actor, parsed.data, await getClientIp());
    refresh(created.id);
    return { ok: true, message: "Producto creado", product: await describe(actor, created) };
  } catch (error) {
    return failure(error);
  }
}
