import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  ClipboardList,
  House,
  type LucideIcon,
  Package,
  Receipt,
  Settings,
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
      { href: "/ventas", label: "Ventas", icon: Receipt },
      { href: "/vencimientos", label: "Vencimientos", icon: CalendarClock },
    ],
  },
  {
    label: "Stock",
    items: [
      { href: "/conteos", label: "Conteos", icon: ClipboardList },
      { href: "/reportes", label: "Reportes", icon: BarChart3 },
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
