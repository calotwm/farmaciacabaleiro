"use client";

import { CalendarClock, House, Package, ArrowLeftRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScanFab } from "@/modules/scan/ui/scan-provider";
import { cn } from "@/shared/lib/utils";
import { isActive } from "./nav-items";

const LEFT = [
  { href: "/", label: "Inicio", icon: House },
  { href: "/productos", label: "Productos", icon: Package },
];
const RIGHT = [
  { href: "/movimientos", label: "Movim.", icon: ArrowLeftRight },
  { href: "/vencimientos", label: "Vencim.", icon: CalendarClock },
];

/** Phone bottom bar with the scan button raised in the middle. */
export function MobileTabBar() {
  const pathname = usePathname();
  const tab = ({ href, label, icon: Icon }: (typeof LEFT)[number]) => {
    const active = isActive(pathname, href);
    return (
      <Link key={href} href={href} className={cn("grid flex-1 justify-items-center gap-0.5 py-2 text-[0.6875rem]", active ? "text-primary font-medium" : "text-muted-foreground")}>
        <Icon className="size-5" aria-hidden="true" />
        {label}
      </Link>
    );
  };
  return (
    <nav aria-label="Accesos rápidos" className="bg-card fixed inset-x-0 bottom-0 z-30 flex items-start border-t pb-[env(safe-area-inset-bottom)] md:hidden">
      {LEFT.map(tab)}
      <div className="flex flex-1 justify-center">
        <ScanFab />
      </div>
      {RIGHT.map(tab)}
    </nav>
  );
}
