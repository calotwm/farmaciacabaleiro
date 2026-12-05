"use client";

import { Check, Loader2, Pencil, X } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatExpiryTyping } from "@/shared/domain/dates";
import { editExpiryAction } from "./expiry-edit-actions";

/** Pencil button that turns into an inline MM/AA field to fix the expiry of a stock row. */
export function EditExpiryButton({ lotId, current }: { lotId: string; current: string }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(current);
  const [pending, startTransition] = useTransition();

  if (!editing) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="print:hidden"
        aria-label="Editar vencimiento"
        title="Editar vencimiento"
        onClick={() => {
          setValue(current);
          setEditing(true);
        }}
      >
        <Pencil className="size-4" />
      </Button>
    );
  }

  const save = () =>
    startTransition(async () => {
      const result = await editExpiryAction(lotId, value);
      if (result.ok) {
        toast.success(result.message);
        setEditing(false);
      } else toast.error(result.message);
    });

  return (
    <form
      className="inline-flex items-center gap-1 print:hidden"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Input
        autoFocus
        inputMode="numeric"
        placeholder="MM/AA"
        aria-label="Nuevo vencimiento"
        data-wedge="ignore"
        className="h-8 w-24"
        value={value}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setValue(formatExpiryTyping(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === "Escape") setEditing(false);
        }}
      />
      <Button type="submit" size="sm" disabled={pending} aria-label="Guardar vencimiento">
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={pending} aria-label="Cancelar" onClick={() => setEditing(false)}>
        <X className="size-4" />
      </Button>
    </form>
  );
}
