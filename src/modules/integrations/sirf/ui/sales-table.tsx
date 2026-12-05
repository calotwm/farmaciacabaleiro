import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/shared/domain/dates";
import { formatMoney } from "@/shared/domain/money";
import {
  EXTERNAL_SALE_STATUS_LABELS,
  type ExternalSaleRow,
  type ExternalSaleStatus,
} from "../sales-queries";

const STATUS_VARIANTS: Record<ExternalSaleStatus, "success" | "warning" | "danger"> = {
  IMPORTED: "success",
  PENDING_STOCK: "warning",
  CANCELLED: "danger",
};

function documentLabel(sale: ExternalSaleRow): string {
  if (sale.ticketNumber != null) return `Ticket ${sale.ticketNumber}`;
  if (sale.documentNumber != null) return `Comprobante ${sale.documentNumber}`;
  return "-";
}

/** Read-only list of the tickets imported from SIRF. */
export function SalesTable({ sales }: { sales: ExternalSaleRow[] }) {
  return (
    <Table framed>
      <TableHeader>
        <TableRow>
          <TableHead>Fecha</TableHead>
          <TableHead>Comprobante</TableHead>
          <TableHead>Estado</TableHead>
          <TableHead className="text-right">Ítems</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead className="text-right">Obra social</TableHead>
          <TableHead className="text-right">Afiliado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sales.length === 0 ? (
          <TableRow>
            <TableCell colSpan={7} className="text-muted-foreground text-center">
              Todavía no hay ventas importadas.
            </TableCell>
          </TableRow>
        ) : (
          sales.map((sale) => (
            <TableRow key={sale.id}>
              <TableCell className="whitespace-nowrap">{formatDateTime(sale.soldAt)}</TableCell>
              <TableCell>{documentLabel(sale)}</TableCell>
              <TableCell>
                <Badge variant={STATUS_VARIANTS[sale.status]}>{EXTERNAL_SALE_STATUS_LABELS[sale.status]}</Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">{sale.itemCount}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(sale.totalAmount)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(sale.insuranceAmount)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(sale.patientAmount)}</TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
