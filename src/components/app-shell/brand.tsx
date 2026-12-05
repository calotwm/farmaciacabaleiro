import { Cross } from "lucide-react";

/** Wordmark: green pharmacy cross tile next to the name; shared by the sidebar and the mobile drawer. */
export function Brand() {
  return (
    <div className="bg-card flex items-center gap-2.5 rounded-xl border p-2.5">
      <span className="bg-primary text-primary-foreground grid size-8 shrink-0 place-items-center rounded-lg">
        <Cross className="size-4" strokeWidth={3} aria-hidden="true" />
      </span>
      <div className="min-w-0 leading-tight">
        <p className="text-muted-foreground text-[0.6875rem]">Farmacia</p>
        <p className="truncate text-sm font-semibold">Cabaleiro</p>
      </div>
    </div>
  );
}
