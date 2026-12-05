import { z } from "zod";
import { normalizeBarcode } from "@/shared/domain/barcode";

/** Payloads sent by scripts/sirf-agent.ps1. Amounts arrive as decimal strings. */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));

const money = z
  .union([z.string(), z.number()])
  .transform((value) => (typeof value === "number" ? value.toFixed(2) : value.trim().replace(",", ".")))
  .refine((value) => /^\d{1,12}(\.\d{1,2})?$/.test(value), "Invalid amount")
  .transform((value) => {
    const [integer, decimals = ""] = value.split(".");
    return `${integer}.${decimals.padEnd(2, "0")}`;
  });

const barcode = z
  .string()
  .nullish()
  .transform((value) => normalizeBarcode(value ?? ""))
  .refine((value) => value.length <= 64, "Barcode is too long")
  .transform((value) => (value ? value : null));

const externalId = z.union([z.string(), z.number()]).transform((value) => String(value).trim()).pipe(z.string().min(1).max(64));

/** One SIRF `presentacion` (a sellable package) with the data needed to create or refresh a product. */
export const sirfProductSchema = z.object({
  presentacionId: z.coerce.number().int().positive(),
  producto: z.string().trim().min(1).max(200),
  presentacion: optionalText(200),
  codigoBarra: barcode,
  precioPublico: money.default("0.00"),
  laboratorio: optionalText(120),
  droga: optionalText(200),
  concentracion: optionalText(120),
  formaFarmaceutica: optionalText(120),
  categoria: optionalText(80),
});

export type SirfProductInput = z.output<typeof sirfProductSchema>;

export const sirfCatalogRequestSchema = z.object({
  presentations: z.array(sirfProductSchema).min(1).max(200),
});

export type SirfCatalogRequest = z.output<typeof sirfCatalogRequestSchema>;

export const sirfSaleItemSchema = sirfProductSchema.extend({
  externalItemId: externalId,
  quantity: z.coerce.number().int().positive().max(1_000_000),
  unitPrice: money,
  totalAmount: money,
});

export type SirfSaleItemInput = z.output<typeof sirfSaleItemSchema>;

export const sirfSaleSchema = z.object({
  externalId,
  soldAt: z.coerce.date(),
  documentNumber: z.coerce.number().int().nonnegative().nullish(),
  ticketNumber: z.coerce.number().int().nonnegative().nullish(),
  totalAmount: money,
  insuranceAmount: money.default("0.00"),
  patientAmount: money.default("0.00"),
  items: z.array(sirfSaleItemSchema).min(1).max(500),
});

export type SirfSaleInput = z.output<typeof sirfSaleSchema>;

export const sirfCancellationSchema = z.object({
  externalId,
  originalExternalId: externalId,
  cancelledAt: z.coerce.date(),
  ticketNumber: z.coerce.number().int().nonnegative().nullish(),
});

export type SirfCancellationInput = z.output<typeof sirfCancellationSchema>;

export const sirfSalesRequestSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("sale"), sale: sirfSaleSchema }),
  z.object({ type: z.literal("cancellation"), cancellation: sirfCancellationSchema }),
]);

export type SirfSalesRequest = z.output<typeof sirfSalesRequestSchema>;
