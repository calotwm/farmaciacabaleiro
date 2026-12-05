"use client";

import { Download, Loader2 } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RELAY_LISTEN_KEY, RELAY_LISTEN_EVENT } from "./relay-listen";
import { createRelayScriptAction } from "./relay-actions";

/** Turns this browser into the receiver of the PC scanner, and downloads the script for Windows. */
export function RelaySettings() {
  const [listening, setListening] = useState(false);
  const [pending, startTransition] = useTransition();
  useEffect(() => setListening(localStorage.getItem(RELAY_LISTEN_KEY) === "1"), []);

  const toggle = (value: boolean) => {
    localStorage.setItem(RELAY_LISTEN_KEY, value ? "1" : "0");
    setListening(value);
    window.dispatchEvent(new Event(RELAY_LISTEN_EVENT));
    toast.success(value ? "Este navegador va a mostrar el menú cuando escaneen en SIRF." : "Este navegador ya no recibe los escaneos de la PC.");
  };

  const download = () =>
    startTransition(async () => {
      const result = await createRelayScriptAction();
      if (!result.ok) return void toast.error(result.message);
      const blob = new Blob([`﻿${result.script.replace(/\n/g, "\r\n")}`], { type: "text/plain;charset=utf-8" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "lector-farmacia.ahk";
      link.click();
      URL.revokeObjectURL(link.href);
      toast.success("Script descargado. Si tenías uno anterior, reemplazalo: la clave vieja dejó de funcionar.");
    });

  return (
    <div className="grid max-w-2xl gap-4">
      <div className="bg-card grid gap-3 rounded-xl border p-5">
        <h3 className="text-sm font-semibold">1. Este navegador recibe los escaneos</h3>
        <p className="text-muted-foreground text-sm">Activalo solo en la PC de la caja, no en el celular.</p>
        <label className="flex items-center gap-3 text-sm font-medium">
          <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={listening} onChange={(event) => toggle(event.target.checked)} />
          {listening ? "Activado en este navegador" : "Desactivado en este navegador"}
        </label>
      </div>
      <div className="bg-card grid gap-3 rounded-xl border p-5">
        <h3 className="text-sm font-semibold">2. Script para Windows</h3>
        <ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
          <li>
            Instalá AutoHotkey v2 desde{" "}
            <a href="https://www.autohotkey.com" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              autohotkey.com
            </a>
            .
          </li>
          <li>Descargá el script y abrilo con doble clic. Aparece una “H” verde al lado del reloj.</li>
          <li>Para que arranque solo: Win+R, escribí <code>shell:startup</code> y copiá el archivo ahí.</li>
          <li>Dejá la app abierta en el navegador. Al escanear en SIRF, la app pasa adelante con el menú y, al terminar, vuelve a SIRF.</li>
        </ol>
        <div>
          <Button type="button" onClick={download} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Descargar script
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">Cada descarga genera una clave nueva y anula la anterior. El script usa tu usuario.</p>
      </div>
    </div>
  );
}
