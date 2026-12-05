import type { DbClient } from "@/shared/infrastructure/db/types";
import type { SirfProductInput } from "./contracts";

export const SIRF_SOURCE = "SIRF";

export interface ProductSyncContext {
  unitId: string;
  /** Category name -> id, filled lazily (seed already has the usual ones). */
  categoryIds: Map<string, string>;
}

/** Ensures the fallback unit/category exist and returns a per-request cache. */
export async function createProductSyncContext(tx: DbClient): Promise<ProductSyncContext> {
  const [unit, category] = await Promise.all([
    tx.unit.upsert({ where: { name: "Unidad" }, update: {}, create: { name: "Unidad" } }),
    tx.category.upsert({ where: { name: "Medicamento" }, update: {}, create: { name: "Medicamento" } }),
  ]);
  return { unitId: unit.id, categoryIds: new Map([["Medicamento", category.id]]) };
}

/** SIRF's product type -> one of the app's categories. */
export function categoryNameFor(input: Pick<SirfProductInput, "categoria">): string {
  const value = input.categoria?.toLocaleLowerCase("es-AR") ?? "";
  if (value.includes("perfum")) return "Perfumería";
  if (value.includes("higiene")) return "Higiene";
  if (value.includes("suplement")) return "Suplemento";
  if (value.includes("accesorio")) return "Otro";
  return "Medicamento";
}

async function categoryIdFor(tx: DbClient, context: ProductSyncContext, name: string): Promise<string> {
  const cached = context.categoryIds.get(name);
  if (cached) return cached;
  const category = await tx.category.upsert({ where: { name }, update: {}, create: { name } });
  context.categoryIds.set(name, category.id);
  return category.id;
}

export interface EnsureProductResult {
  productId: string;
  created: boolean;
  linked: boolean;
}

/**
 * Resolves (or creates) the local product for one SIRF presentation and records the external mapping.
 * Resolution order: existing SIRF mapping -> internal `SIRF-<id>` code -> barcode -> new product.
 * The barcode is only written when it does not already belong to a different product.
 */
export async function ensureSirfProduct(
  tx: DbClient,
  input: SirfProductInput,
  context: ProductSyncContext,
): Promise<EnsureProductResult> {
  const externalId = String(input.presentacionId);
  const canonicalCode = `SIRF-${externalId}`;
  const categoryId = await categoryIdFor(tx, context, categoryNameFor(input));

  const mapping = await tx.externalProduct.findUnique({
    where: { source_externalId: { source: SIRF_SOURCE, externalId } },
    select: { productId: true },
  });
  if (mapping) {
    // Never steal a barcode another product already owns: that would break the unique index.
    const barcodeOwner = input.codigoBarra
      ? await tx.product.findUnique({ where: { barcode: input.codigoBarra }, select: { id: true } })
      : null;
    const canWriteBarcode = !input.codigoBarra || !barcodeOwner || barcodeOwner.id === mapping.productId;
    await tx.product.update({
      where: { id: mapping.productId },
      data: {
        commercialName: input.producto,
        presentation: input.presentacion,
        activeIngredient: input.droga,
        laboratory: input.laboratorio,
        concentration: input.concentracion,
        pharmaceuticalForm: input.formaFarmaceutica,
        salePrice: input.precioPublico,
        ...(canWriteBarcode && input.codigoBarra ? { barcode: input.codigoBarra } : {}),
      },
    });
    await tx.externalProduct.update({
      where: { source_externalId: { source: SIRF_SOURCE, externalId } },
      data: { lastSyncedAt: new Date() },
    });
    return { productId: mapping.productId, created: false, linked: false };
  }

  const [byCode, byBarcode] = await Promise.all([
    tx.product.findUnique({ where: { code: canonicalCode }, select: { id: true, code: true } }),
    input.codigoBarra ? tx.product.findUnique({ where: { barcode: input.codigoBarra }, select: { id: true, code: true } }) : null,
  ]);

  const existing = byCode ?? byBarcode;
  if (existing) {
    const canWriteBarcode = !input.codigoBarra || !byBarcode || byBarcode.id === existing.id;
    const canonical = existing.code === canonicalCode;
    await tx.product.update({
      where: { id: existing.id },
      data: {
        commercialName: input.producto,
        presentation: input.presentacion,
        activeIngredient: input.droga,
        laboratory: input.laboratorio,
        concentration: input.concentracion,
        pharmaceuticalForm: input.formaFarmaceutica,
        salePrice: input.precioPublico,
        ...(canonical ? { categoryId, unitId: context.unitId } : {}),
        ...(canWriteBarcode && input.codigoBarra ? { barcode: input.codigoBarra } : {}),
      },
    });
    await tx.externalProduct.create({
      data: { source: SIRF_SOURCE, externalId, productId: existing.id },
    });
    return { productId: existing.id, created: false, linked: true };
  }

  const created = await tx.product.create({
    data: {
      code: canonicalCode,
      commercialName: input.producto,
      presentation: input.presentacion,
      activeIngredient: input.droga,
      laboratory: input.laboratorio,
      barcode: input.codigoBarra,
      categoryId,
      unitId: context.unitId,
      concentration: input.concentracion,
      pharmaceuticalForm: input.formaFarmaceutica,
      salePrice: input.precioPublico,
      status: "ACTIVE",
      notes: "Importado de SIRF",
    },
    select: { id: true },
  });
  await tx.externalProduct.create({
    data: { source: SIRF_SOURCE, externalId, productId: created.id },
  });
  return { productId: created.id, created: true, linked: false };
}
