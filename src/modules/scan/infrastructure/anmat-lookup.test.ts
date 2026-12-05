import { describe, expect, it } from "vitest";
import { parseResultLabels, splitGeneric } from "./anmat-lookup";

describe("splitGeneric", () => {
  it("splits ingredient and strength", () => {
    expect(splitGeneric("IBUPROFENO 400 MG ")).toEqual({ ingredient: "Ibuprofeno", strength: "400 mg" });
    expect(splitGeneric("AMOXICILINA")).toEqual({ ingredient: "Amoxicilina", strength: "" });
  });
});

describe("parseResultLabels", () => {
  const row = ["46594", "MICROSULES ARGENTINA S A", "SINDOL 400 VL", "CAPSULA BLANDA", "BLISTER por 10 UNIDADES", "07793569000552", "IBUPROFENO 400 MG"];

  it("maps the result row of the vademecum", () => {
    expect(parseResultLabels(["Nombre Genérico:", ...row], "07793569000552")).toEqual({
      name: "SINDOL 400 VL 400 mg",
      activeIngredient: "Ibuprofeno",
      concentration: "400 mg",
      pharmaceuticalForm: "Capsula blanda",
      presentation: "Blister por 10 unidades",
      laboratory: "MICROSULES ARGENTINA S A",
    });
  });

  it("returns null without a result row", () => {
    expect(parseResultLabels(["La búsqueda no ha devuelto resultados"], "07790440542910")).toBeNull();
  });
});
