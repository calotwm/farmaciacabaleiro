"use client";

import { Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { NAV_ITEMS, isActive } from "./nav-items";

/** Breadcrumb-style title of the current section. */
export function TopBarTitle() {
  const pathname = usePathname();
  const current = NAV_ITEMS.filter((item) => isActive(pathname, item.href)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <p className="min-w-0 truncate text-sm">
      <span className="text-muted-foreground hidden sm:inline">Farmacia › </span>
      <span className="font-medium">{current?.label ?? "Farmacia Cabaleiro"}</span>
    </p>
  );
}

/** Product search: a plain GET form to the products list (`?q=`). */
export function TopBarSearch() {
  return (
    <form action="/productos" role="search" className="relative hidden w-full max-w-xs sm:block lg:max-w-sm">
      <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden="true" />
      <input
        type="search"
        name="q"
        aria-label="Buscar productos"
        placeholder="Buscar productos…"
        className="bg-muted placeholder:text-muted-foreground focus-visible:ring-ring/30 h-9 w-full rounded-lg border pr-3 pl-9 text-sm outline-none focus-visible:ring-[3px]"
      />
    </form>
  );
}
