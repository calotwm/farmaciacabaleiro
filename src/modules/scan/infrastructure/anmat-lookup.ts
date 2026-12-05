import type { CatalogMedicine } from "./medicine-catalog";

/**
 * Live lookup in ANMAT's Vademécum Nacional de Medicamentos (public page hosted by PAMI) by GTIN.
 * There is no official API: this replays what the page itself does (a ZK web app): open the page,
 * then send "type the GTIN + click Buscar" as one ZK AU request, and read the result row.
 * Two requests per unknown barcode. Never throws: returns null on any problem or no result.
 */
const BASE = "https://servicios.pami.org.ar/vademecum";
const PAGE = `${BASE}/views/consultaPublica/listado.zul`;
const TIMEOUT_MS = 5000;
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; FarmaciaStock/1.0)" };

interface Widget {
  type: string;
  uuid: string;
  props: string;
}

/** ZK writes JS string literals; decode the escapes it uses (\', \", \uXXXX, \\). */
function decodeJs(text: string): string {
  try {
    return JSON.parse(`"${text.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`) as string;
  } catch {
    return text;
  }
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function sentence(text: string): string {
  const lower = clean(text).toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** "IBUPROFENO 400 MG" -> ingredient "Ibuprofeno", strength "400 mg". */
export function splitGeneric(generic: string): { ingredient: string; strength: string } {
  const text = clean(generic);
  const match = /^(.*?)\s+(\d[\d.,]*\s*\S.*)$/.exec(text);
  if (!match) return { ingredient: sentence(text), strength: "" };
  return { ingredient: sentence(match[1]!), strength: clean(match[2]!).toLowerCase() };
}

/**
 * Turns the labels of a result row into a medicine. Row order on the page:
 * certificate, laboratory, commercial name, form, presentation, GTIN, generic.
 */
export function parseResultLabels(labels: string[], gtin14: string): CatalogMedicine | null {
  const at = labels.indexOf(gtin14);
  if (at < 5) return null;
  const [laboratory, name, form, presentation] = labels.slice(at - 4, at);
  const generic = labels[at + 1] ?? "";
  if (!name) return null;
  const { ingredient, strength } = splitGeneric(generic);
  return {
    name: clean(`${clean(name)} ${strength}`).slice(0, 200),
    activeIngredient: ingredient.slice(0, 200),
    concentration: strength.slice(0, 120),
    pharmaceuticalForm: sentence(form ?? "").slice(0, 120),
    presentation: sentence(presentation ?? "").slice(0, 120),
    laboratory: clean(laboratory ?? "").slice(0, 120),
  };
}

export async function lookupAnmatByBarcode(barcode: string): Promise<CatalogMedicine | null> {
  const digits = barcode.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 14) return null;
  const gtin14 = digits.padStart(14, "0");
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const page = await fetch(PAGE, { headers: HEADERS, signal, cache: "no-store" });
    if (!page.ok) return null;
    const html = await page.text();
    const cookie = (page.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const dtid = /dt:'([a-z0-9_]+)'/.exec(html)?.[1];
    const widgets: Widget[] = [...html.matchAll(/\['(zul\.[\w.]+)','([\w-]+)',\{([^}]*)\}/g)].map((m) => ({
      type: m[1]!,
      uuid: m[2]!,
      props: m[3]!,
    }));
    const labelAt = widgets.findIndex((w) => w.type === "zul.wgt.Label" && w.props.includes("GTIN:"));
    const textbox = labelAt >= 0 ? widgets.slice(labelAt).find((w) => w.type === "zul.inp.Textbox") : undefined;
    const button = widgets.find((w) => w.type === "zul.wgt.Button" && w.props.includes("Buscar"));
    if (!dtid || !textbox || !button) return null;

    const body = new URLSearchParams({
      dtid,
      cmd_0: "onChange",
      uuid_0: textbox.uuid,
      data_0: JSON.stringify({ value: gtin14, start: gtin14.length }),
      cmd_1: "onClick",
      uuid_1: button.uuid,
      data_1: JSON.stringify({ pageX: 100, pageY: 300, which: 1, x: 10, y: 10 }),
    });
    const response = await fetch(`${BASE}/zkau`, {
      method: "POST",
      headers: { ...HEADERS, "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "ZK-SID": "1", Cookie: cookie },
      body,
      signal,
      cache: "no-store",
    });
    if (!response.ok) return null;
    const labels = [...(await response.text()).matchAll(/value:'((?:[^'\\]|\\.)*)'/g)].map((m) => clean(decodeJs(m[1]!))).filter(Boolean);
    return parseResultLabels(labels, gtin14);
  } catch {
    return null;
  }
}
