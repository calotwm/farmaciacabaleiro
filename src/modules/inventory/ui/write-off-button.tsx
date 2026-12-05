"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { writeOffExpiredAction } from "./write-off-actions";

/** One-tap write-off of what is left of an expiry, after a confirmation. */
export function WriteOffButton({ lotId, productName, quantity, size = "sm" }: { lotId: string; productName: string; quantity: number; size?: "sm" | "default" }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      disabled={pending || quantity <= 0}
      className="print:hidden"
      onClick={() => {
        if (!window.confirm(`¿Dar de baja ${quantity} u. de ${productName} por vencimiento? No se puede deshacer.`)) return;
        startTransition(async () => {
          const result = await writeOffExpiredAction(lotId);
          if (result.ok) toast.success(result.message);
          else toast.error(result.message);
        });
      }}
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />} Dar de baja
    </Button>
  );
}
