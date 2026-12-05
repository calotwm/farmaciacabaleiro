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
