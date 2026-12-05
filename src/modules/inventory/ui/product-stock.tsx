import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { daysUntil, formatDate, toMonthYear } from "@/shared/domain/dates";
import type { ProductStock } from "../application/stock-queries";
import { EditExpiryButton } from "./edit-expiry-button";
import { WriteOffButton } from "./write-off-button";
import { LotStatusBadges, daysLeftLabel } from "./lot-status-badges";

const CARDS = [
  { key: "physical", label: "Stock físico", hint: "Todo lo que hay en el depósito" },
  { key: "available", label: "Disponible", hint: "Se puede dispensar" },
  { key: "blocked", label: "Bloqueado", hint: "Cuarentena o unidades retenidas" },
  { key: "expired", label: "Vencido", hint: "Solo se puede dar de baja o devolver" },
] as const;

/** Presentational: the four stock figures derived from the lots, and the lots in FEFO order. */
export function ProductStockSection({
  stock,
  productId,
  productName,
  thresholds,
  canWriteOff = false,
  canEditExpiry = false,
}: {
  stock: ProductStock;
  productId: string;
  productName?: string;
  thresholds?: readonly number[];
  canWriteOff?: boolean;
  canEditExpiry?: boolean;
}) {
  return (
    <section className="grid gap-4" aria-labelledby="stock-heading">
      <h2 id="stock-heading" className="text-lg font-medium">
        Stock
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CARDS.map((card) => (
          <Card key={card.key} data-testid={`stock-${card.key}`}>
            <CardHeader>
              <CardTitle className="text-muted-foreground text-sm font-medium">{card.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums">{stock.breakdown[card.key]}</p>
              <p className="text-muted-foreground text-xs">{card.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Table>
        <caption className="sr-only">Stock por vencimiento, del que vence primero al que vence último</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Vencimiento</TableHead>
            <TableHead>Días restantes</TableHead>
            <TableHead>Cantidad</TableHead>
            <TableHead>Bloqueado</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>Orden de uso</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {stock.lots.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-muted-foreground text-center">
                Este producto no tiene stock.
              </TableCell>
            </TableRow>
          ) : (
            stock.lots.map((lot) => (
              <TableRow key={lot.id}>
                <TableCell className="font-medium whitespace-nowrap">
                  {formatDate(lot.expiryDate)}
                  {canEditExpiry ? <EditExpiryButton lotId={lot.id} current={toMonthYear(lot.expiryDate)} /> : null}
                </TableCell>
                <TableCell>{daysLeftLabel(daysUntil(lot.expiryDate, stock.today))}</TableCell>
                <TableCell>{lot.currentQuantity}</TableCell>
                <TableCell>{lot.blockedQuantity}</TableCell>
                <TableCell>
                  <LotStatusBadges lot={lot} today={stock.today} thresholds={thresholds} />
                </TableCell>
                <TableCell>
                  {lot.id === stock.firstUsableLotId ? <Badge>Usar primero</Badge> : null}
                  {canWriteOff && daysUntil(lot.expiryDate, stock.today) < 0 ? (
                    <WriteOffButton lotId={lot.id} productName={productName ?? "este producto"} quantity={lot.currentQuantity} />
                  ) : null}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      <p className="text-sm">
        <Link href={`/movimientos?productId=${productId}`} className="underline underline-offset-4">
          Ver movimientos
        </Link>
      </p>
    </section>
  );
}
