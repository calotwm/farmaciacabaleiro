"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/shared/lib/utils";
import { NAV_GROUPS, isActive } from "./nav-items";

/** Grouped nav: quiet gray labels; the active item is a white pill with a hairline border. */
export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Principal" className="grid gap-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="grid gap-0.5">
          <p className="text-muted-foreground px-3 pb-1 text-[0.6875rem] font-medium">{group.label}</p>
          {group.items.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring flex items-center gap-2.5 rounded-lg border px-3 py-1.5 text-[0.8125rem] outline-none transition-colors focus-visible:ring-2",
                  active
                    ? "bg-card text-foreground border-border font-medium shadow-[0_1px_2px_oklch(0.2_0_0/0.05)]"
                    : "text-muted-foreground hover:text-foreground border-transparent",
                )}
              >
                <Icon className={cn("size-4", active ? "text-primary" : "")} aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
