import { describe, expect, it } from "vitest";
import { hasValidCheckDigit, normalizeBarcode, parseGs1 } from "./barcode";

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

describe("parseGs1", () => {
  it("reads GTIN, expiry and lot from a raw DataMatrix with FNC1 separators", () => {
    expect(parseGs1("]d201077904405429102112345ABC\u001d17261231\u001d10L0042")).toEqual({ gtin: "7790440542910", expiry: "12/26", lot: "L0042" });
  });

  it("reads fixed-length fields without separators", () => {
    expect(parseGs1("010779044054291017270600")).toEqual({ gtin: "7790440542910", expiry: "06/27", lot: null });
  });

  it("reads the human-readable form", () => {
    expect(parseGs1("(01)07790440542910(17)261130(10)A12")).toEqual({ gtin: "7790440542910", expiry: "11/26", lot: "A12" });
  });

  it("returns null for plain EAN-13 or text", () => {
    expect(parseGs1("7790440542910")).toBeNull();
    expect(parseGs1("hola")).toBeNull();
  });
});
