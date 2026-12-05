import { readFile } from "node:fs/promises";
import path from "node:path";

/** A medicine as listed in ANMAT's Vademécum, keyed by the EAN-13 printed on the box. */
export interface CatalogMedicine {
  name: string;
  activeIngredient: string;
  concentration: string;
  pharmaceuticalForm: string;
  presentation: string;
  laboratory: string;
}

type Row = [string, string, string, string, string, string];

let cache: Promise<Map<string, Row>> | null = null;

/** Loads data/vnm-gtin.json once per process (built by scripts/build-vnm-catalog.py). */
function load(): Promise<Map<string, Row>> {
  cache ??= readFile(path.join(process.cwd(), "data", "vnm-gtin.json"), "utf8")
    .then((text) => new Map(Object.entries((JSON.parse(text) as { items: Record<string, Row> }).items)))
    .catch((error) => {
      console.error("Medicine catalog unavailable", error);
      cache = null;
      return new Map<string, Row>();
    });
  return cache;
}

/** Same product, different spellings of its GTIN: EAN-13, GTIN-14 with a leading 0, UPC-A. */
function candidates(barcode: string): string[] {
  const digits = barcode.replace(/\D/g, "");
  if (!digits) return [];
  const out = new Set([digits, digits.replace(/^0+/, "")]);
  if (digits.length < 13) out.add(digits.padStart(13, "0"));
  return [...out];
}

export async function findMedicineByBarcode(barcode: string): Promise<CatalogMedicine | null> {
  const items = await load();
  for (const code of candidates(barcode)) {
    const row = items.get(code);
    if (row) {
      const [name, activeIngredient, concentration, pharmaceuticalForm, presentation, laboratory] = row;
      return { name, activeIngredient, concentration, pharmaceuticalForm, presentation, laboratory };
    }
  }
  return null;
}
