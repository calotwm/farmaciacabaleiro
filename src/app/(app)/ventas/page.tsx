import type { Metadata } from "next";
import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/modules/auth/domain/permissions";
import { getCurrentUser } from "@/modules/auth/server";
import {
  EXTERNAL_SALE_STATUSES,
  type ExternalSaleStatus,
  listExternalSales,
} from "@/modules/integrations/sirf/sales-queries";
import { SalesTable } from "@/modules/integrations/sirf/ui/sales-table";
import {
  DEFAULT_PAGE_SIZE,
  buildHref,
  firstParam,
  parsePage,
  type SearchParams,
} from "@/shared/application/list-query";

export const metadata: Metadata = { title: "Ventas - Farmacia Cabaleiro" };

const FILTERS: ReadonlyArray<{ value: ExternalSaleStatus | undefined; label: string }> = [
  { value: undefined, label: "Todas" },
  { value: "PENDING_STOCK", label: "Pendientes" },
  { value: "IMPORTED", label: "Importadas" },
  { value: "CANCELLED", label: "Anuladas" },
];

export default async function SalesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user, "inventory.read")) return <AccessDenied message="No tenés permiso para ver las ventas." />;

  const sp = await searchParams;
  const requested = firstParam(sp.estado);
  const status = EXTERNAL_SALE_STATUSES.find((value) => value === requested);
  const page = parsePage(sp.page);
  const { items, total } = await listExternalSales(page, DEFAULT_PAGE_SIZE, status);

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Ventas"
        description="Tickets importados desde SIRF. Una venta queda pendiente hasta que la web tenga stock suficiente cargado en lotes."
      />
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <Button
            key={filter.value ?? "all"}
            asChild
            size="sm"
            variant={status === filter.value ? "default" : "outline"}
          >
            <Link href={buildHref("/ventas", { estado: filter.value })}>{filter.label}</Link>
          </Button>
        ))}
      </div>
      <SalesTable sales={items} />
      <Pagination
        basePath="/ventas"
        params={{ estado: status }}
        page={page}
        pageSize={DEFAULT_PAGE_SIZE}
        total={total}
      />
    </div>
  );
}
