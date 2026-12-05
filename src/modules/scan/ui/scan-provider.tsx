"use client";

import { ArrowLeft, Eye, Loader2, Minus, Plus, ScanBarcode, ShoppingCart, Zap } from "lucide-react";
import { type FormEvent, type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatDate, formatExpiryTyping } from "@/shared/domain/dates";
import { normalizeBarcode, parseGs1 } from "@/shared/domain/barcode";
import { cn } from "@/shared/lib/utils";
import { RELAY_TITLE_MARKER } from "../domain/relay-script";
import { DEFAULT_WEDGE_OPTIONS, WedgeDetector, type WedgeFeedResult } from "../domain/wedge-detector";
import { CameraScanner, type ScanHint } from "./camera-scanner";
import { RELAY_LISTEN_EVENT, RELAY_LISTEN_KEY } from "./relay-listen";
import {
  type ActionResult,
  type LookupResult,
  type Option,
  type ScanPermissions,
  type ScannedProduct,
  addStockAction,
  lookupBarcodeAction,
  quickCreateProductAction,
  removeStockAction,
  suggestProductNameAction,
} from "./scan-actions";

type View =
  | { name: "camera" }
  | { name: "loading"; code: string }
  | { name: "menu"; product: ScannedProduct; can: ScanPermissions; last?: string; expiryHint?: string | null }
  | { name: "add" | "remove" | "sale"; product: ScannedProduct; can: ScanPermissions; quick?: boolean; expiryHint?: string | null }
  | (Extract<LookupResult, { status: "missing" }> & { name: "create"; expiryHint?: string | null })
  | { name: "error"; message: string };

interface ScanContextValue {
  /** Opens the camera, or jumps straight to a code (USB scanner / typed). */
  openScanner: (code?: string) => void;
}

const ScanContext = createContext<ScanContextValue>({ openScanner: () => {} });
export const useScanner = () => useContext(ScanContext);

/** Inputs that handle scanner input themselves (barcode fields): the global listener leaves them alone. */
function handlesScansItself(target: EventTarget | null) {
  return target instanceof HTMLElement && target.closest("[data-wedge='ignore']") !== null;
}

/** The scanner typed into a text field before we knew it was a scan: take those characters back out. */
function removeTypedCode(target: EventTarget | null, typed: string) {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  if (!target.value.endsWith(typed)) return;
  const proto = target instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(target, target.value.slice(0, -typed.length));
  target.dispatchEvent(new Event("input", { bubbles: true }));
}

const QUICK_MODE_KEY = "scan:quick-mode";

export function ScanProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ name: "camera" });
  const [, startTransition] = useTransition();
  // Carga rápida: every scan goes straight to "Sumar stock" with the last expiry, then back to scanning.
  const [quick, setQuickState] = useState(false);
  const quickRef = useRef(false);
  useEffect(() => {
    quickRef.current = localStorage.getItem(QUICK_MODE_KEY) === "1";
    setQuickState(quickRef.current);
  }, []);
  const setQuick = useCallback((value: boolean) => {
    quickRef.current = value;
    setQuickState(value);
    localStorage.setItem(QUICK_MODE_KEY, value ? "1" : "0");
  }, []);

  // Scans relayed from the billing program (SIRF) on the shop PC: close the sheet once handled, so the
  // PC script can return to SIRF.
  const [fromRelay, setFromRelay] = useState(false);

  const lookup = useCallback((code: string, hint?: ScanHint, relayed = false) => {
    setFromRelay(relayed);
    setOpen(true);
    setView({ name: "loading", code });
    const expiryHint = hint?.expiry ?? null;
    startTransition(async () => {
      const result: LookupResult = await lookupBarcodeAction(code);
      if (result.status === "found") {
        if (quickRef.current && !relayed && result.can.canWriteStock) setView({ name: "add", product: result.product, can: result.can, quick: true, expiryHint });
        else setView({ name: "menu", product: result.product, can: result.can, expiryHint });
      } else if (result.status === "missing") setView({ ...result, name: "create", expiryHint });
      else setView({ name: "error", message: result.message });
    });
  }, []);

  const openScanner = useCallback(
    (code?: string) => {
      if (code) return lookup(code);
      setFromRelay(false);
      setView({ name: "camera" });
      setOpen(true);
    },
    [lookup],
  );

  // USB barcode scanner on the PC (Honeywell 1250g in USB keyboard mode, or any keyboard-wedge
  // scanner): a burst of fast keystrokes, with or without Enter/Tab at the end, anywhere on the page.
  useEffect(() => {
    const detector = new WedgeDetector();
    let idleTimer = 0;
    let lastTarget: EventTarget | null = null;

    function accept(result: WedgeFeedResult, target: EventTarget | null) {
      if (result.kind !== "code") return false;
      removeTypedCode(target, result.typed);
      // A 2D USB scanner reading a DataMatrix types the GS1 string: keep the GTIN and its expiry.
      const gs1 = parseGs1(result.code);
      lookup(gs1?.gtin ?? result.code, gs1 ? { expiry: gs1.expiry } : undefined);
      return true;
    }

    function onKey(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || handlesScansItself(event.target)) return;
      window.clearTimeout(idleTimer);
      lastTarget = event.target;
      if (accept(detector.feed(event.key, event.timeStamp || performance.now()), event.target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (detector.pending) {
        idleTimer = window.setTimeout(() => accept(detector.flush(performance.now()), lastTarget), DEFAULT_WEDGE_OPTIONS.maxKeyGapMs + 20);
      }
    }
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [lookup]);

  // Codes scanned into SIRF on this PC, forwarded by the PC script (Configuración > Lector de la PC).
  useEffect(() => {
    let source: EventSource | null = null;
    function sync() {
      const enabled = localStorage.getItem(RELAY_LISTEN_KEY) === "1";
      if (enabled && !source) {
        source = new EventSource("/api/scan-relay/stream");
        source.onmessage = (event) => {
          try {
            const { code } = JSON.parse(event.data) as { code: string };
            const gs1 = parseGs1(code);
            lookup(gs1?.gtin ?? code, gs1 ? { expiry: gs1.expiry } : undefined, true);
          } catch {
            // ignore malformed messages
          }
        };
      } else if (!enabled && source) {
        source.close();
        source = null;
      }
    }
    sync();
    window.addEventListener(RELAY_LISTEN_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(RELAY_LISTEN_EVENT, sync);
      window.removeEventListener("storage", sync);
      source?.close();
    };
  }, [lookup]);

  // While the sheet is open the tab title carries a marker: the PC script waits for it to go away.
  useEffect(() => {
    if (!open) return;
    const strip = (title: string) => title.replace(`${RELAY_TITLE_MARKER} `, "");
    document.title = `${RELAY_TITLE_MARKER} ${strip(document.title)}`;
    return () => {
      document.title = strip(document.title);
    };
  }, [open]);

  return (
    <ScanContext.Provider value={{ openScanner }}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="top-auto bottom-0 max-h-[92dvh] translate-y-0 gap-0 overflow-y-auto rounded-t-2xl rounded-b-none p-0 sm:top-[50%] sm:bottom-auto sm:translate-y-[-50%] sm:rounded-2xl"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <ScanSheet view={view} setView={setView} lookup={lookup} close={() => setOpen(false)} quick={quick} setQuick={setQuick} autoClose={fromRelay} />
        </DialogContent>
      </Dialog>
    </ScanContext.Provider>
  );
}

function ScanSheet({
  view,
  setView,
  lookup,
  close,
  quick,
  setQuick,
  autoClose = false,
}: {
  view: View;
  setView: (view: View) => void;
  lookup: (code: string, hint?: ScanHint) => void;
  close: () => void;
  quick: boolean;
  setQuick: (value: boolean) => void;
  /** Close as soon as the scan is handled (scans relayed from the billing program). */
  autoClose?: boolean;
}) {
  const scanAgain = () => setView({ name: "camera" });

  if (view.name === "camera") {
    return (
      <Frame title="Escanear" subtitle={quick ? "Carga rápida: cada caja suma 1 con el último vencimiento" : "Apuntá al código de barras de la caja"}>
        <CameraScanner onDetected={lookup} />
        <ManualCode onSubmit={lookup} />
        <QuickToggle quick={quick} setQuick={setQuick} />
      </Frame>
    );
  }
  if (view.name === "loading") {
    return (
      <Frame title="Buscando…" subtitle={view.code}>
        <div className="grid h-40 place-items-center">
          <Loader2 className="text-muted-foreground size-6 animate-spin" />
        </div>
      </Frame>
    );
  }
  if (view.name === "error") {
    return (
      <Frame title="No se pudo leer" subtitle={view.message}>
        <Button onClick={scanAgain} className="w-full">Escanear de nuevo</Button>
      </Frame>
    );
  }
  if (view.name === "create") {
    return (
      <CreateProduct
        view={view}
        onCreated={(product) => setView({ name: "add", product, can: view.can, quick, expiryHint: view.expiryHint })}
        onCancel={scanAgain}
      />
    );
  }

  const { product, can, expiryHint } = view;
  const back = () => setView({ name: "menu", product, can, expiryHint });
  const done = (result: ActionResult) => {
    if (!result.ok) return toast.error(result.message);
    toast.success(`${result.message} · ${result.product.name}`);
    if (autoClose) return close();
    // Carga rápida: straight back to scanning the next box.
    if (view.name === "add" && view.quick) return setView({ name: "camera" });
    setView({ name: "menu", product: result.product, can, last: result.message });
  };

  if (view.name === "menu") {
    const actions = [
      { key: "sale", label: "Venta", icon: ShoppingCart, enabled: can.canWriteStock },
      { key: "check", label: "Fue chequeo", icon: Eye, enabled: true },
      { key: "add", label: "Sumar stock", icon: Plus, enabled: can.canWriteStock },
      { key: "remove", label: "Restar stock", icon: Minus, enabled: can.canWriteStock },
    ] as const;
    return (
      <Frame title={product.name} subtitle={product.detail ?? product.barcode ?? ""}>
        <ProductFacts product={product} />
        <div className="grid grid-cols-2 gap-2">
          {actions.map(({ key, label, icon: Icon, enabled }) => (
            <button
              key={key}
              type="button"
              disabled={!enabled}
              onClick={() => (key === "check" ? close() : setView({ name: key, product, can, expiryHint }))}
              className={cn(
                "flex h-20 flex-col items-center justify-center gap-1.5 rounded-xl border text-sm font-medium transition-colors disabled:opacity-40",
                key === "sale" ? "bg-primary text-primary-foreground border-primary hover:bg-primary/90" : "bg-card hover:bg-muted",
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={close}>Cerrar</Button>
          <Button variant="secondary" className="flex-1" onClick={scanAgain}>
            <ScanBarcode className="size-4" /> Escanear otro
          </Button>
        </div>
        <QuickToggle quick={quick} setQuick={setQuick} />
      </Frame>
    );
  }

  const kind = view.name;
  return (
    <QuantityForm kind={kind} product={product} quick={view.quick ?? false} expiryHint={expiryHint ?? null} onBack={view.quick ? scanAgain : back} onDone={done} />
  );
}

function QuickToggle({ quick, setQuick }: { quick: boolean; setQuick: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={quick}
      onClick={() => setQuick(!quick)}
      className={cn(
        "flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors",
        quick ? "border-primary bg-primary/5" : "hover:bg-muted",
      )}
    >
      <span className="flex items-center gap-2">
        <Zap className={cn("size-4", quick ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
        <span>
          <span className="font-medium">Carga rápida</span>
          <span className="text-muted-foreground block text-xs">Escaneás y va directo a sumar stock</span>
        </span>
      </span>
      <span className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors", quick ? "bg-primary" : "bg-muted-foreground/30")}>
        <span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", quick ? "left-[1.125rem]" : "left-0.5")} />
      </span>
    </button>
  );
}

function Frame({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="grid gap-4 p-5">
      <div className="pr-8">
        <DialogTitle className="text-base leading-snug font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-muted-foreground font-mono text-xs">{subtitle || " "}</DialogDescription>
      </div>
      {children}
    </div>
  );
}

function ProductFacts({ product }: { product: ScannedProduct }) {
  return (
    <dl className="grid grid-cols-2 divide-x rounded-xl border text-center">
      <Fact label="Stock" value={`${product.available}`} />
      <Fact label="Vence" value={product.nextExpiry ? formatDate(product.nextExpiry).slice(3) : "—"} />
    </dl>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-2 py-3">
      <dt className="text-muted-foreground font-mono text-[0.625rem] tracking-wider uppercase">{label}</dt>
      <dd className="mt-0.5 truncate text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function ManualCode({ onSubmit }: { onSubmit: (code: string) => void }) {
  const [code, setCode] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const clean = normalizeBarcode(code);
        if (clean) onSubmit(clean);
      }}
    >
      <input
        value={code}
        onChange={(event) => setCode(event.target.value)}
        inputMode="numeric"
        data-wedge="ignore"
        placeholder="O escribí el código"
        className="border-input bg-card focus-visible:ring-ring/40 h-10 min-w-0 flex-1 rounded-lg border px-3 text-sm outline-none focus-visible:ring-[3px]"
      />
      <Button type="submit" variant="outline" className="h-10">Buscar</Button>
    </form>
  );
}

function Stepper({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="icon" className="size-11" onClick={() => onChange(Math.max(1, value - 1))} aria-label="Menos">
        <Minus className="size-4" />
      </Button>
      <input
        type="number"
        min={1}
        value={value}
        onChange={(event) => onChange(Math.max(1, Number(event.target.value) || 1))}
        className="border-input h-11 w-full rounded-lg border text-center text-lg font-semibold tabular-nums outline-none"
        aria-label="Cantidad"
      />
      <Button type="button" variant="outline" size="icon" className="size-11" onClick={() => onChange(value + 1)} aria-label="Más">
        <Plus className="size-4" />
      </Button>
    </div>
  );
}

const LAST_EXPIRY_KEY = "scan:last-expiry";

function QuantityForm({
  kind,
  product,
  quick,
  expiryHint,
  onBack,
  onDone,
}: {
  kind: "add" | "remove" | "sale";
  product: ScannedProduct;
  quick: boolean;
  /** Expiry read from a DataMatrix: wins over the last one typed. */
  expiryHint: string | null;
  onBack: () => void;
  onDone: (result: ActionResult) => void;
}) {
  const [quantity, setQuantity] = useState(1);
  const [expiry, setExpiry] = useState("");
  const [pending, startTransition] = useTransition();
  const title = { add: "Sumar stock", remove: "Restar stock", sale: "Venta" }[kind];

  useEffect(() => {
    if (kind === "add") setExpiry(expiryHint ?? localStorage.getItem(LAST_EXPIRY_KEY) ?? "");
  }, [kind, expiryHint]);

  function submit(event: FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      if (kind === "add") {
        localStorage.setItem(LAST_EXPIRY_KEY, expiry);
        onDone(await addStockAction({ productId: product.id, quantity, expiry, lotNumber: "" }));
      } else {
        onDone(await removeStockAction({ productId: product.id, quantity, kind: kind === "sale" ? "SALE" : "REMOVE" }));
      }
    });
  }

  return (
    <Frame title={quick ? `${title} · carga rápida` : title} subtitle={product.name}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Cantidad">
          <Stepper value={quantity} onChange={setQuantity} />
        </Field>
        {kind === "add" && (
          <div className="grid gap-3">
            <Field label="Vencimiento">
              <input
                required
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                value={expiry}
                onChange={(event) => setExpiry(formatExpiryTyping(event.target.value))}
                placeholder="MM/AA"
                inputMode="numeric"
                className="border-input h-11 w-full rounded-lg border px-3 outline-none"
              />
            </Field>
          </div>
        )}
        {kind !== "add" && (
          <p className="text-muted-foreground text-sm">
            Disponible: <span className="text-foreground font-medium">{product.available}</span>
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onBack} className="h-11">
            <ArrowLeft className="size-4" />
          </Button>
          <Button type="submit" disabled={pending} className="h-11 flex-1">
            {pending && <Loader2 className="size-4 animate-spin" />} {quick ? "Confirmar y seguir" : "Confirmar"}
          </Button>
        </div>
      </form>
    </Frame>
  );
}

function CreateProduct({
  view,
  onCreated,
  onCancel,
}: {
  view: Extract<View, { name: "create" }>;
  onCreated: (product: ScannedProduct) => void;
  onCancel: () => void;
}) {
  const pick = (options: Option[], preferred: string) => options.find((option) => option.name === preferred)?.id ?? options[0]?.id ?? "";
  const catalog = view.catalog;
  const [name, setName] = useState(catalog?.name ?? "");
  const [categoryId, setCategoryId] = useState(pick(view.categories, "Medicamento"));
  const [unitId, setUnitId] = useState(pick(view.units, "Caja"));
  const [pending, startTransition] = useTransition();
  const [searching, setSearching] = useState(!catalog);

  // Not in the ANMAT catalog: look the barcode up in public databases and prefill the name.
  useEffect(() => {
    if (catalog) return;
    let active = true;
    suggestProductNameAction(view.barcode)
      .then((suggested) => {
        if (active && suggested) setName((current) => current || suggested);
      })
      .catch(() => {})
      .finally(() => active && setSearching(false));
    return () => {
      active = false;
    };
  }, [view.barcode, catalog]);

  if (!view.can.canEditProduct) {
    return (
      <Frame title="Producto no registrado" subtitle={view.barcode}>
        <p className="text-muted-foreground text-sm">Pedile a un administrador que lo cargue.</p>
        <Button onClick={onCancel}>Escanear otro</Button>
      </Frame>
    );
  }

  const select = "border-input bg-card h-11 w-full rounded-lg border px-3 outline-none";
  return (
    <Frame title="Producto nuevo" subtitle={view.barcode}>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const details = catalog
              ? {
                  activeIngredient: catalog.activeIngredient,
                  concentration: catalog.concentration,
                  pharmaceuticalForm: catalog.pharmaceuticalForm,
                  presentation: catalog.presentation,
                  laboratory: catalog.laboratory,
                }
              : undefined;
            const result = await quickCreateProductAction({ barcode: view.barcode, name, categoryId, unitId, details });
            if (!result.ok) return void toast.error(result.message);
            toast.success(result.message);
            onCreated(result.product);
          });
        }}
      >
        <Field label={searching ? "Nombre · buscando…" : "Nombre"}>
          <input required autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej: Ibuprofeno 400 mg x 20" className={select} />
        </Field>
        {catalog ? (
          <p className="bg-muted/60 rounded-lg px-3 py-2 text-xs leading-relaxed">
            <span className="text-foreground font-medium">Encontrado en ANMAT:</span> {catalog.activeIngredient} · {catalog.pharmaceuticalForm} ·{" "}
            {catalog.presentation} · {catalog.laboratory}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Categoría">
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className={select}>
              {view.categories.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </Field>
          <Field label="Unidad">
            <select value={unitId} onChange={(event) => setUnitId(event.target.value)} className={select}>
              {view.units.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onCancel} className="h-11">Cancelar</Button>
          <Button type="submit" disabled={pending} className="h-11 flex-1">Crear y sumar stock</Button>
        </div>
      </form>
    </Frame>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-muted-foreground font-mono text-[0.6875rem] tracking-wider uppercase">{label}</span>
      {children}
    </label>
  );
}

/** Round green button in the middle of the mobile bottom bar (MercadoPago-style). */
export function ScanFab() {
  const { openScanner } = useScanner();
  return (
    <button
      type="button"
      onClick={() => openScanner()}
      aria-label="Escanear código de barras"
      className="bg-primary text-primary-foreground ring-background -mt-7 grid size-16 place-items-center rounded-full shadow-lg ring-4 active:scale-95"
    >
      <ScanBarcode className="size-7" />
    </button>
  );
}

/** Desktop top-bar trigger. */
export function ScanButton() {
  const { openScanner } = useScanner();
  return (
    <Button onClick={() => openScanner()} className="hidden md:inline-flex">
      <ScanBarcode className="size-4" /> Escanear
    </Button>
  );
}
