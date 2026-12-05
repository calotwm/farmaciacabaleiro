import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { type CalendarDate, daysUntil, formatDate, toMonthYear } from "@/shared/domain/dates";
import { cn } from "@/shared/lib/utils";
import type { LotListItem } from "../application/ports";
import { LotStatusBadges, daysLeftLabel } from "./lot-status-badges";
import { EditExpiryButton } from "./edit-expiry-button";
import { WriteOffButton } from "./write-off-button";

/** Presentational: one page of lots ordered by expiry, with the days left emphasised when urgent (<= 7 days or expired). */
export function ExpirationsTable({
  lots,
  today,
  thresholds,
  emptyMessage,
  canWriteOff = false,
  canEditExpiry = false,
}: {
  lots: LotListItem[];
  today: CalendarDate;
  thresholds?: readonly number[];
  emptyMessage: string;
  /** Shows "Dar de baja" on expired rows. */
  canWriteOff?: boolean;
  /** Shows a pencil to fix the expiry. */
  canEditExpiry?: boolean;
}) {
  return (
    <>
      <Table framed>
        <TableHeader>
          <TableRow>
            <TableHead>Producto</TableHead>
            <TableHead>Vence</TableHead>
            <TableHead>Restan</TableHead>
            <TableHead className="text-right">Unidades</TableHead>
            <TableHead>Estado</TableHead>
            {canWriteOff ? <TableHead><span className="sr-only">Acciones</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lots.length === 0 ? (
            <TableRow>
              <TableCell colSpan={canWriteOff ? 6 : 5} className="text-muted-foreground py-10 text-center whitespace-normal">
                {emptyMessage}
              </TableCell>
            </TableRow>
          ) : (
            lots.map((lot) => {
              const days = daysUntil(lot.expiryDate, today);
              return (
                <TableRow key={lot.id}>
                  <TableCell className="max-w-64 truncate font-medium">
                    <Link href={`/productos/${lot.productId}`} className="underline-offset-4 hover:underline">
                      {lot.productName}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDate(lot.expiryDate)}
                    {canEditExpiry ? <EditExpiryButton lotId={lot.id} current={toMonthYear(lot.expiryDate)} /> : null}
                  </TableCell>
                  <TableCell className={cn(days <= 7 && "text-danger-soft-foreground font-semibold")}>{daysLeftLabel(days)}</TableCell>
                  <TableCell className="text-right">{lot.currentQuantity.toLocaleString("es-AR")}</TableCell>
                  <TableCell>
                    <LotStatusBadges lot={lot} today={today} thresholds={thresholds} />
                  </TableCell>
                  {canWriteOff ? (
                    <TableCell className="text-right">
                      {days < 0 ? <WriteOffButton lotId={lot.id} productName={lot.productName} quantity={lot.currentQuantity} /> : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </>
  );
}
