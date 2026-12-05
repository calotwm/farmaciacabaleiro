import type { Metadata } from "next";
import { SettingsSection } from "@/components/settings-section";
import { requirePermission } from "@/modules/auth/server";
import { RelaySettings } from "@/modules/scan/ui/relay-settings";

export const metadata: Metadata = { title: "Lector de la PC - Farmacia Cabaleiro" };
export const dynamic = "force-dynamic";

export default async function PcScannerPage() {
  await requirePermission("inventory.write");
  return (
    <SettingsSection
      title="Lector de la PC"
      description="Cuando escanean un producto en SIRF, la app muestra el menú: venta, fue chequeo, sumar o restar stock."
    >
      <RelaySettings />
    </SettingsSection>
  );
}
