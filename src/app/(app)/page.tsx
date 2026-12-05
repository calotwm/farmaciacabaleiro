import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { getAlertsModule } from "@/modules/alerts/composition";
import { hasPermission } from "@/modules/auth/domain/permissions";
import { getCurrentUser } from "@/modules/auth/server";
import { getDashboardModule } from "@/modules/dashboard/composition";
import { EXPIRING_HORIZON_DAYS, buildExpiringLots } from "@/modules/dashboard/domain/expiring-lots";
import { buildStockCards } from "@/modules/dashboard/domain/kpi-cards";
import { LatestMovements } from "@/modules/dashboard/ui/dashboard-lists";
import { ExpiredLotsPanel, UpcomingExpirationsPanel } from "@/modules/dashboard/ui/expiring-lots-panel";
import { KpiStrip } from "@/modules/dashboard/ui/kpi-strip";
import { LowStockPanel } from "@/modules/dashboard/ui/low-stock-panel";
import { readGeneralSettings } from "@/modules/settings/infrastructure/read-general-settings";
import { formatDate, todayInTz } from "@/shared/domain/dates";
import { prisma } from "@/shared/infrastructure/db/prisma";

export const metadata: Metadata = { title: "Inicio - Farmacia Cabaleiro" };
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) return null;

  // Fallback for the daily GitHub Actions trigger: runs at most once per AR day; never blocks the page.
  await getAlertsModule()
    .dailyAlerts.runDailyAlertsIfDue()
    .catch((error: unknown) => console.error("Daily alerts fallback failed", error));

  const { reads } = getDashboardModule();
  const now = new Date();
  const today = todayInTz(now);
  const canSeeStock = hasPermission(user, "inventory.read");

  const settings = await readGeneralSettings(prisma);
  const [stock, movements, upcoming, expired, lowStock] = await Promise.all([
    canSeeStock ? reads.stockKpis(today, settings.expiryThresholds) : null,
    canSeeStock ? reads.latestMovements(6) : [],
    canSeeStock ? reads.upcomingLots(today, EXPIRING_HORIZON_DAYS, 8) : null,
    canSeeStock ? reads.expiredLots(today, 5) : null,
    canSeeStock ? reads.lowStockProducts(today, 6) : [],
  ]);

  const hour = Number(new Intl.DateTimeFormat("es-AR", { hour: "numeric", hour12: false, timeZone: "America/Argentina/Buenos_Aires" }).format(now));
  const greeting = hour < 13 ? "Buen día" : hour < 20 ? "Buenas tardes" : "Buenas noches";
  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name;
  const stockCards = stock ? buildStockCards(stock, today).filter((card) => ["products", "low", "expiring", "expired"].includes(card.id)) : [];

  return (
    <div className="grid gap-6">
      <PageHeader
        title={`${greeting}, ${firstName}`}
        description={formatDate(today)}
        actions={
          hasPermission(user, "inventory.write") ? (
            <Button asChild variant="outline">
              <Link href="/movimientos/nuevo">Nuevo movimiento</Link>
            </Button>
          ) : null
        }
      />
      {stock ? <KpiStrip label="Inventario" cards={stockCards} /> : null}
      {upcoming ? (
        <UpcomingExpirationsPanel items={buildExpiringLots(upcoming.rows, today)} total={upcoming.total} horizonDays={EXPIRING_HORIZON_DAYS} />
      ) : null}
      {expired && expired.total > 0 ? <ExpiredLotsPanel items={buildExpiringLots(expired.rows, today)} total={expired.total} /> : null}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {stock ? <LowStockPanel rows={lowStock} total={stock.lowStock + stock.outOfStock} /> : null}
        {canSeeStock ? <LatestMovements movements={movements} /> : null}
      </div>
    </div>
  );
}
