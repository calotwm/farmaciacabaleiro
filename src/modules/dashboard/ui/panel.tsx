import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

/** Bordered section with a ruled header (title, optional count and a "see all" link). Shared by the dashboard lists. */
export function Panel({
  id,
  title,
  count,
  href,
  hrefLabel = "Ver todos",
  children,
  className,
}: {
  id: string;
  title: string;
  /** Total behind the list, shown next to the title. */
  count?: number;
  href?: string;
  hrefLabel?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("bg-muted/60 grid content-start overflow-hidden rounded-xl border p-1", className)}>
      <div className="flex items-baseline justify-between gap-3 px-3 pt-2 pb-2.5">
        <h2 id={id} className="text-muted-foreground font-mono text-xs font-medium tracking-wider uppercase">
          {title}
          {count !== undefined ? <span className="text-muted-foreground ml-2 font-normal tabular-nums">{count.toLocaleString("es-AR")}</span> : null}
        </h2>
        {href ? (
          <Link href={href} className="text-primary text-xs font-medium underline-offset-4 hover:underline">
            {hrefLabel}
          </Link>
        ) : null}
      </div>
      <div className="bg-card overflow-hidden rounded-lg border">{children}</div>
    </section>
  );
}

/** Quiet empty/ok message inside a panel. */
export function PanelMessage({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "ok" }) {
  return <p className={cn("px-4 py-6 text-sm", tone === "ok" ? "text-success-soft-foreground" : "text-muted-foreground")}>{children}</p>;
}
