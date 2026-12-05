"use client";

import { ArrowLeft, Loader2, Minus, Plus, ScanBarcode, ShoppingCart, Tag } from "lucide-react";
import { type FormEvent, type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatDate } from "@/shared/domain/dates";
import { formatMoney } from "@/shared/domain/money";
import { normalizeBarcode } from "@/shared/domain/barcode";
import { cn } from "@/shared/lib/utils";
import { CameraScanner } from "./camera-scanner";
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
  updatePriceAction,
} from "./scan-actions";

type View =
  | { name: "camera" }
  | { name: "loading"; code: string }
  | { name: "menu"; product: ScannedProduct; can: ScanPermissions; last?: string }
  | { name: "add" | "remove" | "sale" | "price"; product: ScannedProduct; can: ScanPermissions }
  | { name: "create"; barcode: string; can: ScanPermissions; categories: Option[]; units: Option[] }
  | { name: "error"; message: string };

interface ScanContextValue {
  /** Opens the camera, or jumps straight to a code (USB scanner / typed). */
  openScanner: (code?: string) => void;
}

const ScanContext = createContext<ScanContextValue>({ openScanner: () => {} });
export const useScanner = () => useContext(ScanContext);

/** Keyboard-wedge scanners type a whole code in well under this per key, then press Enter. */
const WEDGE_MAX_KEY_GAP_MS = 45;
const WEDGE_MIN_LENGTH = 6;

function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function ScanProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ name: "camera" });
  const [, startTransition] = useTransition();

  const lookup = useCallback((code: string) => {
    setOpen(true);
    setView({ name: "loading", code });
    startTransition(async () => {
      const result: LookupResult = await lookupBarcodeAction(code);
      if (result.status === "found") setView({ name: "menu", product: result.product, can: result.can });
      else if (result.status === "missing") setView({ name: "create", ...result });
      else setView({ name: "error", message: result.message });
    });
  }, []);

  const openScanner = useCallback(
    (code?: string) => {
      if (code) return lookup(code);
      setView({ name: "camera" });
      setOpen(true);
    },
    [lookup],
  );

  // USB barcode scanner on the PC: catches fast keystrokes ending in Enter anywhere outside a text field.
  const buffer = useRef({ text: "", last: 0 });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      const now = performance.now();
      const state = buffer.current;
      if (now - state.last > WEDGE_MAX_KEY_GAP_MS * 3) state.text = "";
      state.last = now;
      if (event.key === "Enter") {
        const code = normalizeBarcode(state.text);
        state.text = "";
        if (code.length >= WEDGE_MIN_LENGTH) {
          event.preventDefault();
          lookup(code);
        }
        return;
      }
      if (event.key.length === 1) state.text += event.key;
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lookup]);

  return (
    <ScanContext.Provider value={{ openScanner }}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="top-auto bottom-0 max-h-[92dvh] translate-y-0 gap-0 overflow-y-auto rounded-t-2xl rounded-b-none p-0 sm:top-[50%] sm:bottom-auto sm:translate-y-[-50%] sm:rounded-2xl"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <ScanSheet view={view} setView={setView} lookup={lookup} close={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </ScanContext.Provider>
  );
}

function ScanSheet({ view, setView, lookup, close }: { view: View; setView: (view: View) => void; lookup: (code: string) => void; close: () => void }) {
  const scanAgain = () => setView({ name: "camera" });

  if (view.name === "camera") {
    return (
      <Frame title="Escanear" subtitle="Apuntá al código de barras de la caja">
        <CameraScanner onDetected={lookup} />
        <ManualCode onSubmit={lookup} />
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
    return <CreateProduct view={view} onCreated={(product) => setView({ name: "add", product, can: view.can })} onCancel={scanAgain} />;
  }

  const { product, can } = view;
  const back = () => setView({ name: "menu", product, can });
  const done = (result: ActionResult) => {
    if (!result.ok) return toast.error(result.message);
    toast.success(result.message);
    setView({ name: "menu", product: result.product, can, last: result.message });
  };

  if (view.name === "menu") {
    const actions = [
      { key: "add", label: "Sumar stock", icon: Plus, enabled: can.canWriteStock },
      { key: "price", label: "Precio", icon: Tag, enabled: true },
      { key: "remove", label: "Restar stock", icon: Minus, enabled: can.canWriteStock },
      { key: "sale", label: "Venta", icon: ShoppingCart, enabled: can.canWriteStock },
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
              onClick={() => setView({ name: key, product, can })}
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
      </Frame>
    );
  }

  if (view.name === "price") {
    return <PriceForm product={product} canEdit={can.canEditProduct} onBack={back} onDone={done} />;
  }

  const kind = view.name;
  return <QuantityForm kind={kind} product={product} onBack={back} onDone={done} />;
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
    <dl className="grid grid-cols-3 divide-x rounded-xl border text-center">
      <Fact label="Precio" value={product.salePrice ? formatMoney(product.salePrice) : "—"} />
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
  onBack,
  onDone,
}: {
  kind: "add" | "remove" | "sale";
  product: ScannedProduct;
  onBack: () => void;
  onDone: (result: ActionResult) => void;
}) {
  const [quantity, setQuantity] = useState(1);
  const [expiry, setExpiry] = useState("");
  const [lot, setLot] = useState("");
  const [pending, startTransition] = useTransition();
  const title = { add: "Sumar stock", remove: "Restar stock", sale: "Venta" }[kind];
  const total = kind === "sale" && product.salePrice ? Number(product.salePrice) * quantity : null;

  useEffect(() => {
    if (kind === "add") setExpiry(localStorage.getItem(LAST_EXPIRY_KEY) ?? "");
  }, [kind]);

  function submit(event: FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      if (kind === "add") {
        localStorage.setItem(LAST_EXPIRY_KEY, expiry);
        onDone(await addStockAction({ productId: product.id, quantity, expiry, lotNumber: lot }));
      } else {
        onDone(await removeStockAction({ productId: product.id, quantity, kind: kind === "sale" ? "SALE" : "REMOVE" }));
      }
    });
  }

  return (
    <Frame title={title} subtitle={product.name}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Cantidad">
          <Stepper value={quantity} onChange={setQuantity} />
        </Field>
        {kind === "add" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vencimiento">
              <input
                required
                value={expiry}
                onChange={(event) => setExpiry(event.target.value)}
                placeholder="MM/AAAA"
                inputMode="numeric"
                className="border-input h-11 w-full rounded-lg border px-3 outline-none"
              />
            </Field>
            <Field label="Lote (opcional)">
              <input value={lot} onChange={(event) => setLot(event.target.value)} placeholder="S/L" className="border-input h-11 w-full rounded-lg border px-3 outline-none" />
            </Field>
          </div>
        )}
        {kind !== "add" && (
          <p className="text-muted-foreground text-sm">
            Disponible: <span className="text-foreground font-medium">{product.available}</span>
            {total !== null && (
              <>
                {" · "}Total: <span className="text-foreground font-semibold">{formatMoney(total.toFixed(2))}</span>
              </>
            )}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onBack} className="h-11">
            <ArrowLeft className="size-4" />
          </Button>
          <Button type="submit" disabled={pending} className="h-11 flex-1">
            {pending && <Loader2 className="size-4 animate-spin" />} Confirmar
          </Button>
        </div>
      </form>
    </Frame>
  );
}

function PriceForm({ product, canEdit, onBack, onDone }: { product: ScannedProduct; canEdit: boolean; onBack: () => void; onDone: (result: ActionResult) => void }) {
  const [price, setPrice] = useState(product.salePrice?.replace(".", ",") ?? "");
  const [pending, startTransition] = useTransition();
  return (
    <Frame title="Precio" subtitle={product.name}>
      <p className="text-center text-4xl font-semibold tracking-tight tabular-nums">{product.salePrice ? formatMoney(product.salePrice) : "Sin precio"}</p>
      {canEdit && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => onDone(await updatePriceAction({ productId: product.id, salePrice: price })));
          }}
        >
          <Field label="Nuevo precio">
            <input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" className="border-input h-11 w-full rounded-lg border px-3 outline-none" />
          </Field>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onBack} className="h-11">
              <ArrowLeft className="size-4" />
            </Button>
            <Button type="submit" disabled={pending} className="h-11 flex-1">Guardar precio</Button>
          </div>
        </form>
      )}
      {!canEdit && <Button variant="outline" onClick={onBack}>Volver</Button>}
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
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [categoryId, setCategoryId] = useState(pick(view.categories, "Medicamento"));
  const [unitId, setUnitId] = useState(pick(view.units, "Caja"));
  const [pending, startTransition] = useTransition();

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
            const result = await quickCreateProductAction({ barcode: view.barcode, name, salePrice: price, categoryId, unitId });
            if (!result.ok) return void toast.error(result.message);
            toast.success(result.message);
            onCreated(result.product);
          });
        }}
      >
        <Field label="Nombre">
          <input required autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej: Ibuprofeno 400 mg x 20" className={select} />
        </Field>
        <Field label="Precio de venta">
          <input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" placeholder="0,00" className={select} />
        </Field>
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
