import { DEFAULT_PAGE_SIZE } from "@/shared/application/list-query";
import { prisma } from "@/shared/infrastructure/db/prisma";

export const EXTERNAL_SALE_STATUSES = ["IMPORTED", "PENDING_STOCK", "CANCELLED"] as const;
export type ExternalSaleStatus = (typeof EXTERNAL_SALE_STATUSES)[number];

export const EXTERNAL_SALE_STATUS_LABELS: Record<ExternalSaleStatus, string> = {
  IMPORTED: "Importada",
  PENDING_STOCK: "Pendiente de stock",
  CANCELLED: "Anulada",
};

export interface ExternalSaleRow {
  id: string;
  soldAt: Date;
  ticketNumber: number | null;
  documentNumber: number | null;
  status: ExternalSaleStatus;
  totalAmount: string;
  insuranceAmount: string;
  patientAmount: string;
  itemCount: number;
}

/** Read side of the SIRF integration: the imported tickets, newest first. */
export async function listExternalSales(
  page: number,
  pageSize: number = DEFAULT_PAGE_SIZE,
  status?: ExternalSaleStatus,
): Promise<{ items: ExternalSaleRow[]; total: number }> {
  const where = status ? { status } : {};
  const [rows, total] = await Promise.all([
    prisma.externalSale.findMany({
      where,
      orderBy: [{ soldAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { items: true } } },
    }),
    prisma.externalSale.count({ where }),
  ]);

  return {
    total,
    items: rows.map((row) => ({
      id: row.id,
      soldAt: row.soldAt,
      ticketNumber: row.ticketNumber,
      documentNumber: row.documentNumber,
      status: row.status,
      totalAmount: row.totalAmount.toString(),
      insuranceAmount: row.insuranceAmount.toString(),
      patientAmount: row.patientAmount.toString(),
      itemCount: row._count.items,
    })),
  };
}
