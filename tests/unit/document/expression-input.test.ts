// What a value field makes of typed text: plain numbers stay plain (no stored formula), formulas keep their text with the document
// unit written in, the errors are the old ones where the old texts say it, names and loops come from the scope.
import { describe, expect, it } from "vitest";
import { isPlainValueText, parseScalarInput, parseValueInput, type NameScope } from "../../../app/src/document/expression-input.ts";
import { nameKey, pinBareLengths } from "../../../app/src/document/expressions.ts";
import { evaluateExpression } from "../../../app/src/document/expressions.ts";
import { parseQuantity } from "../../../app/src/document/quantity.ts";
import { readFieldText } from "../../../app/src/ui/value-field-model.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { quantityErrorText } from "../../../app/src/model/texts.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

const scope = (values: Record<string, { value: number; kind: "length" | "angle" | "scalar" }>, loops: string[] = []): NameScope => {
  const map = new Map(Object.entries(values).map(([k, v]) => [nameKey(k), v] as const));
  return { resolve: (key) => map.get(key), closesLoop: (key) => loops.map(nameKey).includes(key), editedLabel: "d9" };
};
const len = (value: number) => ({ value, kind: "length" as const });
const names = scope({ d0: len(40), d1: len(10), Breite: len(100), n: { value: 3, kind: "scalar" } });
const t = (language: "de" | "en") => (key: string, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key as MessageKey), params);

describe("a plain number stays plain", () => {
  it("is read exactly as quantity.ts reads it and carries no expression", () => {
    for (const text of ["10", "10 mm", "1,5 cm", "  12.5  ", "5\"", "2 ft", "-3", "1e2 mm", ".5", "40mm"]) {
      const r = parseValueInput(text, { kind: "length", scope: names });
      expect(r).toEqual(parseQuantity(text, "length"));
      expect(r.ok && "expression" in r.value).toBe(false);
    }
    for (const text of ["30", "30°", "30 deg", "0,5 rad", "-45"]) {
      const r = parseValueInput(text, { kind: "angle", scope: names });
      expect(r).toEqual(parseQuantity(text, "angle"));
      expect(r.ok && "expression" in r.value).toBe(false);
    }
  });
  it("keeps the old errors of plain numbers", () => {
    const code = (text: string, kind: "length" | "angle" = "length", sign: "positive" | "nonZero" | "any" = "any") => {
      const r = parseValueInput(text, { kind, sign, scope: names });
      return r.ok ? "ok" : r.error;
    };
    expect(code("")).toBe("empty");
    expect(code("3 yd")).toBe("unknownUnit");
    expect(code("30 mm", "angle")).toBe("wrongUnit");
    expect(code("1.2.3")).toBe("notANumber");
    expect(code("0", "length", "positive")).toBe("notPositive");
    expect(code("0", "length", "nonZero")).toBe("zero");
    expect(code("600 m")).toBe("tooLarge");
  });
  it("reads a lone word that is no name as a number that cannot be read, like before", () => {
    expect(parseValueInput("abc", { kind: "length", scope: names })).toMatchObject({ ok: false, error: "notANumber" });
    expect(parseValueInput("ten", { kind: "length" })).toMatchObject({ ok: false, error: "notANumber" });
    // A name the document has is a formula.
    expect(parseValueInput("Breite", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { value: 100, expression: "Breite" } });
  });
  it("knows what has the shape of a plain value", () => {
    for (const text of ["10", "10 mm", "1,5 cm", "30°", " 5\" ", "1e3", "abc 1".slice(4)]) expect(isPlainValueText(text)).toBe(true);
    for (const text of ["10 mm + 2", "2*d1", "d0", "(5)", "5 mm 5", "sin(30)", ""]) expect(isPlainValueText(text)).toBe(false);
  });
});

describe("a formula", () => {
  it("is stored with its text and the value it gives", () => {
    expect(parseValueInput("10 mm + 2 * d1", { kind: "length", scope: names })).toEqual({ ok: true, value: { value: 30, unit: "mm", expression: "10 mm + 2 * d1" } });
    expect(parseValueInput("Breite / 2", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { value: 50, unit: "mm", expression: "Breite / 2" } });
    expect(parseValueInput("  d0 * 2  ", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { value: 80, expression: "d0 * 2" } });
    expect(parseValueInput("sin(30°) * 5 mm", { kind: "length" })).toMatchObject({ ok: true, value: { value: 2.5, unit: "mm", expression: "sin(30°) * 5 mm" } });
    expect(parseValueInput("2 * 30° + 5", { kind: "angle" })).toMatchObject({ ok: true, value: { value: 65, unit: "deg" } });
    expect(parseValueInput("n * 10 mm", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { value: 30 } });
  });
  it("needs the names of the scope", () => {
    expect(parseValueInput("d0 + 1 mm", { kind: "length" })).toMatchObject({ ok: false, error: "expression", expression: { code: "unknownName" } });
    expect(parseValueInput("d7 + 1 mm", { kind: "length", scope: names })).toMatchObject({ ok: false, error: "expression", expression: { code: "unknownName", position: 0, length: 2 } });
  });
  it("is checked for the kind and the sign of the field", () => {
    expect(parseValueInput("d0 + 30°", { kind: "length", scope: names })).toMatchObject({ ok: false, error: "expression", expression: { code: "dimensionMismatch" } });
    expect(parseValueInput("30° * 2", { kind: "length", scope: names })).toMatchObject({ ok: false, error: "expression", expression: { code: "resultKind" } });
    expect(parseValueInput("d1 - d1", { kind: "length", scope: names, sign: "positive" })).toMatchObject({ ok: false, error: "notPositive" });
    expect(parseValueInput("d1 - d1", { kind: "length", scope: names, sign: "nonZero" })).toMatchObject({ ok: false, error: "zero" });
    expect(parseValueInput("d1 * 1e9", { kind: "length", scope: names })).toMatchObject({ ok: false, error: "tooLarge", limitUnit: "mm" });
  });
  it("refuses a name that would close a loop, naming the value being edited", () => {
    const loop = scope({ d0: len(40), d1: len(10) }, ["d1"]);
    expect(parseValueInput("d1 * 2", { kind: "length", scope: loop })).toMatchObject({
      ok: false,
      error: "expression",
      expression: { code: "cycle", position: 0, length: 2, args: { cycle: "d9 → d1 → d9" } },
    });
    expect(parseValueInput("d0 * 2", { kind: "length", scope: loop })).toMatchObject({ ok: true });
  });
  it("gives the message of the error in both languages", () => {
    const bad = parseValueInput("d7 + 1 mm", { kind: "length", scope: names });
    if (bad.ok) throw new Error("should fail");
    expect(quantityErrorText(t("de"), bad, "length")).toBe("„d7“ ist weder ein Parameter noch ein Maß.");
    expect(quantityErrorText(t("en"), bad, "length")).toBe("“d7” is neither a parameter nor a dimension.");
  });
});

describe("the document unit is written into a stored formula", () => {
  it("pins every number that met a length, so the formula keeps its meaning when the unit changes", () => {
    const mm = parseValueInput("d0 + 5", { kind: "length", scope: names, settings: { lengthUnit: "mm" } });
    expect(mm).toMatchObject({ ok: true, value: { value: 45, expression: "d0 + 5 mm" } });
    const inch = parseValueInput("d0 + 5", { kind: "length", scope: names, settings: { lengthUnit: "in" } });
    expect(inch).toMatchObject({ ok: true, value: { value: 40 + 127, expression: "d0 + 5 in" } });
    // The pinned text means the same in any document unit.
    for (const unit of ["mm", "cm", "in"] as const) {
      expect(evaluateExpression("d0 + 5 in", { expected: "length", settings: { lengthUnit: unit }, resolve: (key) => names.resolve(key) })).toMatchObject({ ok: true, value: 167 });
    }
  });
  it("wraps what is not a plain number, and a whole bare result", () => {
    expect(parseValueInput("d0 + (1 + 2)", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { value: 43, expression: "d0 + ((1 + 2) * 1 mm)" } });
    expect(parseValueInput("2 * 3", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { value: 6, expression: "(2 * 3) * 1 mm" } });
    expect(parseValueInput("max(d1; 5)", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { value: 10, expression: "max(d1; 5 mm)" } });
  });
  it("leaves a formula that depends on no unit as it was typed", () => {
    expect(parseValueInput("d0 * 2 + 3 mm", { kind: "length", scope: names })).toMatchObject({ ok: true, value: { expression: "d0 * 2 + 3 mm" } });
    expect(parseValueInput("2 * 30° + 5", { kind: "angle" })).toMatchObject({ ok: true, value: { expression: "2 * 30° + 5" } });
    expect(pinBareLengths("d0 + 5 mm", [], "mm")).toBe("d0 + 5 mm");
  });
});

describe("a number without a unit (scalar)", () => {
  it("is a fixed value, a formula keeps its text", () => {
    expect(parseScalarInput("3", { scope: names })).toEqual({ ok: true, value: { value: 3 } });
    expect(parseScalarInput("1,5", {})).toEqual({ ok: true, value: { value: 1.5 } });
    expect(parseScalarInput("n * 2", { scope: names })).toEqual({ ok: true, value: { value: 6, expression: "n * 2" } });
    expect(parseScalarInput("d0 / d1", { scope: names })).toEqual({ ok: true, value: { value: 4, expression: "d0 / d1" } });
    expect(parseScalarInput("d0", { scope: names })).toMatchObject({ ok: false, error: "expression", expression: { code: "resultKind" } });
    expect(parseScalarInput("", {})).toMatchObject({ ok: false, error: "empty" });
  });
});

describe("what a field reads from its text", () => {
  const opts = { kind: "length" as const, scope: names, settings: { lengthUnit: "mm" as const, lengthDecimals: 3, angleDecimals: 3 } };
  it("is calm for nothing, quiet for a number, and gives the value of a formula", () => {
    expect(readFieldText("", opts)).toEqual({ state: "empty" });
    expect(readFieldText("10 mm", opts)).toEqual({ state: "ok", formula: false, result: "" });
    expect(readFieldText("d0 / 3", opts)).toEqual({ state: "ok", formula: true, result: "13.333 mm" });
    expect(readFieldText("d0 / 3", { ...opts, decimalComma: true })).toEqual({ state: "ok", formula: true, result: "13,333 mm" });
    expect(readFieldText("Breite / 2", { ...opts, settings: { lengthUnit: "in", lengthDecimals: 2, angleDecimals: 3 } })).toEqual({ state: "ok", formula: true, result: "1.97 in" });
    expect(readFieldText("90° / 4", { kind: "angle" })).toEqual({ state: "ok", formula: true, result: "22.5°" });
  });
  it("says what is wrong, on every keystroke", () => {
    expect(readFieldText("d0 +", opts)).toMatchObject({ state: "error", error: { error: "expression", expression: { code: "unexpectedEnd" } } });
    expect(readFieldText("d0 + 1", { ...opts, scope: undefined })).toMatchObject({ state: "error", error: { expression: { code: "unknownName" } } });
    expect(readFieldText("x1", { ...opts, scope: undefined })).toMatchObject({ state: "error", error: { error: "notANumber" } });
  });
});
