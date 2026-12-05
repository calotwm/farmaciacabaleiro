import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  House,
  type LucideIcon,
  Package,
  Settings,
  Truck,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

/** Sidebar sections, daily work first. */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Principal",
    items: [
      { href: "/", label: "Inicio", icon: House },
      { href: "/productos", label: "Productos", icon: Package },
      { href: "/movimientos", label: "Movimientos", icon: ArrowLeftRight },
      { href: "/vencimientos", label: "Vencimientos", icon: CalendarClock },
    ],
  },
  {
    label: "Stock",
    items: [
      { href: "/lotes", label: "Lotes", icon: Boxes },
      { href: "/conteos", label: "Conteos", icon: ClipboardList },
      { href: "/reportes", label: "Reportes", icon: BarChart3 },
    ],
  },
  {
    label: "Compras",
    items: [
      { href: "/proveedores", label: "Proveedores", icon: Truck },
      { href: "/entregas", label: "Entregas", icon: CalendarDays },
      { href: "/recepciones", label: "Recepciones", icon: ClipboardCheck },
    ],
  },
  {
    label: "Sistema",
    items: [{ href: "/configuracion", label: "Configuración", icon: Settings }],
  },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
