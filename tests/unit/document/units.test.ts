// Document units: factors, parsing of unit suffixes, the document unit for bare numbers, display with decimals.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { formatQuantity, parseQuantity } from "../../../app/src/document/quantity.ts";
import { LENGTH_UNITS, lengthUnitOfSuffix, mmToUnit, unitToMm, angleDecimalsOf, lengthDecimalsOf, lengthUnitOf } from "../../../app/src/document/units.ts";
import type { DocumentSettings, LengthUnit } from "../../../app/src/document/types.ts";

const settings = (lengthUnit: LengthUnit, lengthDecimals = 3, angleDecimals = 3): DocumentSettings => ({ lengthUnit, lengthDecimals, angleDecimals });
const len = (s: string, unit?: LengthUnit) => parseQuantity(s, "length", unit ? { settings: settings(unit) } : {});

describe("length units", () => {
  it("has the exact factors to mm", () => {
    expect(Object.fromEntries(LENGTH_UNITS.map((u) => [u.id, u.mmPerUnit]))).toEqual({ mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 });
    expect(LENGTH_UNITS.map((u) => u.label)).toEqual(["mm", "cm", "m", "in", "ft"]);
  });

  it("converts both ways without floating-point noise", () => {
    expect(unitToMm(1.5, "in")).toBe(38.1);
    expect(unitToMm(2, "ft")).toBe(609.6);
    expect(unitToMm(4, "cm")).toBe(40);
    expect(unitToMm(0.5, "m")).toBe(500);
    expect(mmToUnit(38.1, "in")).toBe(1.5);
    expect(mmToUnit(609.6, "ft")).toBe(2);
    expect(mmToUnit(40, "cm")).toBe(4);
    expect(mmToUnit(500, "m")).toBe(0.5);
    for (const u of LENGTH_UNITS) expect(mmToUnit(unitToMm(7.25, u.id), u.id)).toBe(7.25);
  });

  it("finds a unit by every accepted suffix, ignoring case", () => {
    expect(["mm", "MM", "cm", "m", "M", "in", "IN", '"', "″", "ft", "FT", "'", "′"].map(lengthUnitOfSuffix)).toEqual([
      "mm", "mm", "cm", "m", "m", "in", "in", "in", "in", "ft", "ft", "ft", "ft",
    ]);
    expect(lengthUnitOfSuffix("yd")).toBeUndefined();
    expect(lengthUnitOfSuffix("constructor")).toBeUndefined();
    expect(lengthUnitOfSuffix("")).toBeUndefined();
  });

  it("falls back to mm and 3 decimals for absent settings", () => {
    expect(lengthUnitOf(undefined)).toBe("mm");
    expect(lengthDecimalsOf({})).toBe(3);
    expect(angleDecimalsOf(undefined)).toBe(3);
    expect(lengthDecimalsOf({ lengthDecimals: 99 })).toBe(6);
    expect(lengthDecimalsOf({ lengthDecimals: -1 })).toBe(0);
  });
});

describe("parseQuantity with units", () => {
  it("reads every unit suffix, typed with or without a space", () => {
    expect(len("40 mm")).toEqual({ ok: true, value: { value: 40, unit: "mm" } });
    expect(len("4 cm")).toEqual({ ok: true, value: { value: 40, unit: "mm" } });
    expect(len("0.5 m")).toEqual({ ok: true, value: { value: 500, unit: "mm" } });
    expect(len("1.5 in")).toEqual({ ok: true, value: { value: 38.1, unit: "mm" } });
    expect(len('1.5"')).toEqual({ ok: true, value: { value: 38.1, unit: "mm" } });
    expect(len("2 ft")).toEqual({ ok: true, value: { value: 609.6, unit: "mm" } });
    expect(len("2'")).toEqual({ ok: true, value: { value: 609.6, unit: "mm" } });
    expect(len("2FT")).toEqual({ ok: true, value: { value: 609.6, unit: "mm" } });
  });

  it("reads the German decimal comma with every unit", () => {
    expect(len("1,5 in")).toEqual({ ok: true, value: { value: 38.1, unit: "mm" } });
    expect(len("1,5\"")).toEqual({ ok: true, value: { value: 38.1, unit: "mm" } });
    expect(len("0,5 ft")).toEqual({ ok: true, value: { value: 152.4, unit: "mm" } });
    expect(len("12,5")).toEqual({ ok: true, value: { value: 12.5, unit: "mm" } });
    expect(len("1,2.3 in")).toMatchObject({ ok: false, error: "notANumber" });
  });

  it("takes a number without a unit in the document unit", () => {
    expect(len("10")).toEqual({ ok: true, value: { value: 10, unit: "mm" } });
    expect(len("10", "mm")).toEqual({ ok: true, value: { value: 10, unit: "mm" } });
    expect(len("10", "cm")).toEqual({ ok: true, value: { value: 100, unit: "mm" } });
    expect(len("1,5", "m")).toEqual({ ok: true, value: { value: 1500, unit: "mm" } });
    expect(len("1.5", "in")).toEqual({ ok: true, value: { value: 38.1, unit: "mm" } });
    expect(len("2", "ft")).toEqual({ ok: true, value: { value: 609.6, unit: "mm" } });
  });

  it("lets an explicit unit override the document unit", () => {
    expect(len("10 mm", "in")).toEqual({ ok: true, value: { value: 10, unit: "mm" } });
    expect(len("1 in", "ft")).toEqual({ ok: true, value: { value: 25.4, unit: "mm" } });
  });

  it("never changes angles with the document unit", () => {
    expect(parseQuantity("45", "angle", { settings: settings("in") })).toEqual({ ok: true, value: { value: 45, unit: "deg" } });
    expect(parseQuantity("45°", "angle", { settings: settings("ft") })).toEqual({ ok: true, value: { value: 45, unit: "deg" } });
  });

  it("names a unit of the other kind and an unknown one", () => {
    expect(parseQuantity("30 in", "angle")).toMatchObject({ ok: false, error: "wrongUnit", unit: "in" });
    expect(parseQuantity("30 ft", "angle")).toMatchObject({ ok: false, error: "wrongUnit", unit: "ft" });
    expect(len("30 deg")).toMatchObject({ ok: false, error: "wrongUnit", unit: "deg" });
    expect(len("30 rad")).toMatchObject({ ok: false, error: "wrongUnit", unit: "rad" });
    expect(len("3 yd")).toMatchObject({ ok: false, error: "unknownUnit", unit: "yd" });
    expect(len("3 constructor")).toMatchObject({ ok: false, error: "unknownUnit" });
    expect(parseQuantity("3 toString", "angle")).toMatchObject({ ok: false, error: "unknownUnit" });
  });

  it("applies the model limit (500 m) after conversion, in mm", () => {
    expect(len("500 m")).toMatchObject({ ok: true });
    expect(len("500.001 m")).toMatchObject({ ok: false, error: "tooLarge", limitUnit: "mm" });
    expect(len("1640.419 ft")).toMatchObject({ ok: true });
    expect(len("1640.42 ft")).toMatchObject({ ok: false, error: "tooLarge" });
    expect(len("5000", "m")).toMatchObject({ ok: false, error: "tooLarge", limitUnit: "m" });
    expect(len("1e308 ft")).toMatchObject({ ok: false, error: "tooLarge" });
  });

  it("checks the sign after conversion and keeps a negative zero out", () => {
    expect(parseQuantity("0 in", "length", { sign: "positive" })).toMatchObject({ ok: false, error: "notPositive" });
    expect(parseQuantity("-1 ft", "length", { sign: "positive" })).toMatchObject({ ok: false, error: "notPositive" });
    expect(parseQuantity("-0 in", "length", { sign: "nonZero" })).toMatchObject({ ok: false, error: "zero" });
    const zero = len("-0 ft");
    expect(zero.ok && Object.is(zero.value.value, 0)).toBe(true);
  });
});

describe("formatQuantity with the document settings", () => {
  it("keeps the old output without settings", () => {
    expect(formatQuantity({ value: 12.5, unit: "mm" })).toBe("12.5 mm");
    expect(formatQuantity({ value: 1 / 3, unit: "mm" })).toBe("0.333333 mm");
  });

  it("shows lengths in the document unit", () => {
    expect(formatQuantity({ value: 38.1, unit: "mm" }, false, settings("in"))).toBe("1.5 in");
    expect(formatQuantity({ value: 609.6, unit: "mm" }, false, settings("ft"))).toBe("2 ft");
    expect(formatQuantity({ value: 40, unit: "mm" }, false, settings("cm"))).toBe("4 cm");
    expect(formatQuantity({ value: 500, unit: "mm" }, false, settings("m"))).toBe("0.5 m");
    expect(formatQuantity({ value: 12.5, unit: "mm" }, false, settings("mm"))).toBe("12.5 mm");
    expect(formatQuantity({ value: 38.1, unit: "mm" }, true, settings("in"))).toBe("1,5 in");
  });

  it("rounds to the decimals of the setting and drops trailing zeros", () => {
    expect(formatQuantity({ value: 12.3456, unit: "mm" }, false, settings("mm", 2))).toBe("12.35 mm");
    expect(formatQuantity({ value: 12.3456, unit: "mm" }, false, settings("mm", 0))).toBe("12 mm");
    expect(formatQuantity({ value: 12.5, unit: "mm" }, false, settings("mm", 0))).toBe("13 mm");
    expect(formatQuantity({ value: 12, unit: "mm" }, false, settings("mm", 4))).toBe("12 mm");
    expect(formatQuantity({ value: 1 / 3, unit: "mm" }, false, settings("mm", 6))).toBe("0.333333 mm");
    expect(formatQuantity({ value: 10, unit: "mm" }, false, settings("in", 2))).toBe("0.39 in");
    expect(formatQuantity({ value: 10, unit: "mm" }, false, settings("in", 4))).toBe("0.3937 in");
  });

  it("uses the angle decimals for angles and shows no negative zero", () => {
    expect(formatQuantity({ value: 33.33333, unit: "deg" }, false, settings("in", 1, 2))).toBe("33.33°");
    expect(formatQuantity({ value: 33.33333, unit: "deg" }, false, settings("mm", 3, 0))).toBe("33°");
    expect(formatQuantity({ value: -0.0001, unit: "mm" }, false, settings("mm", 2))).toBe("0 mm");
    expect(formatQuantity({ value: -0.0001, unit: "deg" }, false, settings("mm", 3, 1))).toBe("0°");
  });

  it("round-trips a displayed value through the parser in every unit", () => {
    for (const u of LENGTH_UNITS) {
      const s = settings(u.id, 6);
      const text = formatQuantity({ value: 123.456, unit: "mm" }, false, s);
      const back = parseQuantity(text, "length", { settings: s });
      expect(back.ok && Math.abs(back.value.value - 123.456) < 1e-3).toBe(true);
    }
  });
});

describe("changeDocumentSettings", () => {
  const fresh = () => new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));

  it("changes unit and decimals as one undo step and leaves stored values alone", () => {
    const store = fresh();
    const result = changeDocumentSettings(store, { lengthUnit: "in", lengthDecimals: 2, angleDecimals: 1 });
    expect(result).toEqual({ ok: true, settings: { lengthUnit: "in", lengthDecimals: 2, angleDecimals: 1 } });
    expect(store.getSnapshot().settings).toEqual({ lengthUnit: "in", lengthDecimals: 2, angleDecimals: 1 });
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().settings).toEqual({ lengthUnit: "mm", lengthDecimals: 3, angleDecimals: 3 });
    expect(store.canUndo).toBe(false);
    expect(store.redo()).toBe(true);
    expect(store.getSnapshot().settings.lengthUnit).toBe("in");
  });

  it("changes only the given fields", () => {
    const store = fresh();
    changeDocumentSettings(store, { lengthUnit: "ft" });
    expect(store.getSnapshot().settings).toEqual({ lengthUnit: "ft", lengthDecimals: 3, angleDecimals: 3 });
  });

  it("makes no undo step when nothing changes", () => {
    const store = fresh();
    const before = store.getSnapshot();
    expect(changeDocumentSettings(store, {})).toMatchObject({ ok: true });
    expect(changeDocumentSettings(store, { lengthUnit: "mm", lengthDecimals: 3 })).toMatchObject({ ok: true });
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it("refuses invalid values without touching the document", () => {
    const store = fresh();
    const before = store.getSnapshot();
    expect(changeDocumentSettings(store, { lengthUnit: "yd" as LengthUnit })).toEqual({ ok: false, field: "lengthUnit", error: "invalid" });
    expect(changeDocumentSettings(store, { lengthDecimals: 7 })).toEqual({ ok: false, field: "lengthDecimals", error: "invalid" });
    expect(changeDocumentSettings(store, { lengthDecimals: -1 })).toEqual({ ok: false, field: "lengthDecimals", error: "invalid" });
    expect(changeDocumentSettings(store, { angleDecimals: 1.5 })).toEqual({ ok: false, field: "angleDecimals", error: "invalid" });
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it("is one step inside a group with other commits", () => {
    const store = fresh();
    store.group(() => {
      changeDocumentSettings(store, { lengthUnit: "cm" });
      changeDocumentSettings(store, { lengthDecimals: 1 });
    });
    store.undo();
    expect(store.getSnapshot().settings).toEqual({ lengthUnit: "mm", lengthDecimals: 3, angleDecimals: 3 });
    expect(store.canUndo).toBe(false);
  });
});
