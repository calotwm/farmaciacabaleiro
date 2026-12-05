import type { Metadata } from "next";
import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { hasPermission } from "@/modules/auth/domain/permissions";
import { getCurrentUser } from "@/modules/auth/server";
import { getInventoryModule } from "@/modules/inventory/composition";
import { PrintButton } from "@/modules/inventory/ui/print-button";
import { WriteOffButton } from "@/modules/inventory/ui/write-off-button";
import { type SearchParams } from "@/shared/application/list-query";
import { type CalendarDate, daysInCalendarMonth, daysUntil, formatDate } from "@/shared/domain/dates";
import { cn } from "@/shared/lib/utils";

export const metadata: Metadata = { title: "Retirar de góndola - Farmacia Cabaleiro" };

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Last day of the month `offset` months after the one of `today`. */
function endOfMonth(today: CalendarDate, offset: number): { date: CalendarDate; label: string } {
  const [year, month] = today.split("-").map(Number) as [number, number];
  const index = month - 1 + offset;
  const y = year + Math.floor(index / 12);
  const m = (index % 12) + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${y}-${pad(m)}-${pad(daysInCalendarMonth(y, m))}`, label: `${MONTHS[m - 1]} ${y}` };
}

/**
 * Printable checklist of what has to come off the shelf: everything expired that still has stock,
 * plus what expires this month (or through next month with ?hasta=proximo).
 */
export default async function RemoveFromShelfPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory.read")) return <AccessDenied message="No tenés permiso para ver los vencimientos." />;

  const sp = await searchParams;
  const throughNext = sp.hasta === "proximo";
  const { stockQueries } = getInventoryModule();
  const probe = await stockQueries.listLots(user, { status: "ALL", withStock: true, sort: "expiry", dir: "asc", page: 1, pageSize: 1 });
  const until = endOfMonth(probe.today, throughNext ? 1 : 0);
  const list = await stockQueries.listLots(user, {
    status: "ALL",
    withStock: true,
    expiryTo: until.date,
    sort: "expiry",
    dir: "asc",
    page: 1,
    pageSize: 500,
  });
  const today = list.today;
  const canWriteOff = hasPermission(user, "inventory.writeoff");
  const units = list.items.reduce((sum, lot) => sum + lot.currentQuantity, 0);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Retirar de góndola</h1>
          <p className="text-muted-foreground text-sm">
            Vencidos y lo que vence hasta fin de {until.label} · {list.items.length} productos · {units.toLocaleString("es-AR")} unidades · {formatDate(today)}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <div className="bg-muted flex rounded-lg p-1 text-sm">
            <Link href="/vencimientos/retirar" className={cn("rounded-md px-3 py-1.5", !throughNext && "bg-card font-medium shadow-sm")}>
              Este mes
            </Link>
            <Link href="/vencimientos/retirar?hasta=proximo" className={cn("rounded-md px-3 py-1.5", throughNext && "bg-card font-medium shadow-sm")}>
              Hasta el mes que viene
            </Link>
          </div>
          <PrintButton />
        </div>
      </div>

      <Table framed>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8"><span className="sr-only">Retirado</span></TableHead>
            <TableHead>Producto</TableHead>
            <TableHead>Vence</TableHead>
            <TableHead className="text-right">Cantidad</TableHead>
            <TableHead>Ubicación</TableHead>
            {canWriteOff ? <TableHead className="print:hidden"><span className="sr-only">Acciones</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={canWriteOff ? 6 : 5} className="text-muted-foreground py-10 text-center">
                No hay nada para retirar hasta fin de {until.label}.
              </TableCell>
            </TableRow>
          ) : (
            list.items.map((lot) => {
              const expired = daysUntil(lot.expiryDate, today) < 0;
              return (
                <TableRow key={lot.id}>
                  <TableCell>
                    <span className="border-foreground/40 block size-4 rounded-sm border" aria-hidden="true" />
                  </TableCell>
                  <TableCell className="font-medium">
                    <Link href={`/productos/${lot.productId}`} className="underline-offset-4 hover:underline">
                      {lot.productName}
                    </Link>
                  </TableCell>
                  <TableCell className={cn("tabular-nums", expired && "text-danger-soft-foreground font-semibold")}>
                    {formatDate(lot.expiryDate).slice(3)}
                    {expired ? " · vencido" : ""}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{lot.currentQuantity}</TableCell>
                  <TableCell className="text-muted-foreground">{lot.location ?? "-"}</TableCell>
                  {canWriteOff ? (
                    <TableCell className="text-right print:hidden">
                      <WriteOffButton lotId={lot.id} productName={lot.productName} quantity={lot.currentQuantity} />
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
      <p className="text-muted-foreground text-xs print:hidden">
        Al retirar un producto vencido, tocá &quot;Dar de baja&quot; para descontarlo del stock.
      </p>
    </div>
  );
}
