import { describe, expect, it } from "vitest";
import { hasValidCheckDigit, normalizeBarcode } from "./barcode";

describe("normalizeBarcode", () => {
  it("strips whitespace and control characters added by scanners", () => {
    expect(normalizeBarcode("7790001234567\r\n")).toBe("7790001234567");
    expect(normalizeBarcode("  7790 0012\t34567 ")).toBe("7790001234567");
  });

  it("keeps printable characters of alphanumeric symbologies", () => {
    expect(normalizeBarcode("AB-12.34/x")).toBe("AB-12.34/x");
  });

  it("returns an empty string for blank input", () => {
    expect(normalizeBarcode(" \r\n")).toBe("");
  });
});

describe("hasValidCheckDigit", () => {
  it("accepts valid EAN-13, EAN-8 and UPC-A codes", () => {
    expect(hasValidCheckDigit("4006381333931")).toBe(true);
    expect(hasValidCheckDigit("96385074")).toBe(true);
    expect(hasValidCheckDigit("036000291452")).toBe(true);
  });

  it("rejects a GTIN with a wrong check digit", () => {
    expect(hasValidCheckDigit("4006381333932")).toBe(false);
  });

  it("lets non-GTIN codes through", () => {
    expect(hasValidCheckDigit("ABC-123")).toBe(true);
    expect(hasValidCheckDigit("12345")).toBe(true);
  });
});
