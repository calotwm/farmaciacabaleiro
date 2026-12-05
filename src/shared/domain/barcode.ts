/**
 * Keyboard-wedge scanners type the code as fast keystrokes and may add control
 * characters or whitespace around it. Keep only the printable, non-space part.
 */
export function normalizeBarcode(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f\s]+/g, "");
}

/**
 * True when `code` is not a numeric GTIN (EAN-8, UPC-A, EAN-13, GTIN-14) or is one with a valid
 * check digit. Used to drop camera misreads of the barcodes printed on medicine boxes.
 */
export function hasValidCheckDigit(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return true;
  const digits = code.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((acc, digit, index) => acc + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** What a GS1 DataMatrix on a medicine box carries (Argentine traceability labels). */
export interface Gs1Data {
  /** The EAN-13 of the product (GTIN-14 without its leading 0), same as the linear barcode. */
  gtin: string;
  /** Expiry as MM/AA when the code has AI (17). */
  expiry: string | null;
  lot: string | null;
}

const GS = "\u001d";
const FIXED: Record<string, number> = { "01": 14, "11": 6, "13": 6, "15": 6, "17": 6 };
const VARIABLE = new Set(["10", "21", "240", "91", "92"]);

/**
 * Parses a GS1 element string: raw DataMatrix content ("01077904405429102112345<GS>17251231 10L1"),
 * with an optional symbology prefix ("]d2"), or the human-readable form "(01)…(17)…(10)…".
 * Returns null when the text is not a GS1 code with a GTIN.
 */
export function parseGs1(raw: string): Gs1Data | null {
  let text = raw.replace(/^\][A-Za-z]\d/, "");
  const fields = new Map<string, string>();
  if (text.startsWith("(")) {
    for (const match of text.matchAll(/\((\d{2,4})\)([^(]*)/g)) fields.set(match[1]!, match[2]!.trim());
  } else {
    text = text.replace(/^\u001d/, "");
    let i = 0;
    while (i < text.length) {
      const ai2 = text.slice(i, i + 2);
      const ai3 = text.slice(i, i + 3);
      if (FIXED[ai2]) {
        fields.set(ai2, text.slice(i + 2, i + 2 + FIXED[ai2]));
        i += 2 + FIXED[ai2];
        if (text[i] === GS) i += 1;
      } else if (VARIABLE.has(ai2) || VARIABLE.has(ai3)) {
        const ai = VARIABLE.has(ai3) ? ai3 : ai2;
        const end = text.indexOf(GS, i + ai.length);
        fields.set(ai, text.slice(i + ai.length, end === -1 ? undefined : end));
        i = end === -1 ? text.length : end + 1;
      } else break;
    }
  }
  const gtin14 = fields.get("01");
  if (!gtin14 || !/^\d{14}$/.test(gtin14)) return null;
  const expiryRaw = fields.get("17");
  const expiry = expiryRaw && /^\d{6}$/.test(expiryRaw) ? `${expiryRaw.slice(2, 4)}/${expiryRaw.slice(0, 2)}` : null;
  return { gtin: gtin14.startsWith("0") ? gtin14.slice(1) : gtin14, expiry, lot: fields.get("10")?.trim() || null };
}
