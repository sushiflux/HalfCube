// The document unit in the interface: the numbers of labels and fields, the typed lengths, the extrude field, the dimension
// texts, the tree rows and the select list's keys. Stored lengths stay mm; a field that is not changed never changes a value.
import { describe, expect, it } from "vitest";
import { angleNumberText, lengthNumberText, liveLengthText, unitLabelOf } from "../../../app/src/document/display.ts";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import { dimensionLabel, dimensionText, dimensionValueText } from "../../../app/src/screens/sketch/describe.ts";
import { TypedFields } from "../../../app/src/screens/sketch/typed-fields.ts";
import { checkDistance, distanceText, formFromHandle, formFromParams } from "../../../app/src/steps/extrude/extrude-form.ts";
import { ExtrudeCommand } from "../../../app/src/steps/extrude/extrude-command.ts";
import { moveIndex, typeAhead } from "../../../app/src/screens/main/select-model.ts";
import { MASS_UNITS_ROW_ID, PROJECTION_ROW_ID, settingsRows, SETTINGS_ROW_ID, UNITS_ROW_ID } from "../../../app/src/screens/main/tree-model.ts";
import { unitName, unitShort, unitSymbol } from "../../../app/src/screens/main/unit-labels.ts";
import { makeState } from "../../../app/src/i18n/core.ts";

const settings = (lengthUnit: DocumentSettings["lengthUnit"], lengthDecimals = 3, angleDecimals = 3): DocumentSettings => ({ lengthUnit, lengthDecimals, angleDecimals });
const mm = settings("mm");
const inch = settings("in");

describe("numbers of lengths and angles", () => {
  it("a length in mm is shown as the number of the document unit with the document's decimals", () => {
    expect(lengthNumberText(40, mm, false)).toBe("40");
    expect(lengthNumberText(40, inch, false)).toBe("1.575");
    expect(lengthNumberText(40, inch, true)).toBe("1,575");
    expect(lengthNumberText(40, settings("in", 1), false)).toBe("1.6");
    expect(lengthNumberText(2500, settings("m"), false)).toBe("2.5");
    expect(lengthNumberText(304.8, settings("ft"), false)).toBe("1");
    expect(lengthNumberText(-12.5, settings("cm"), false)).toBe("-1.25");
  });

  it("an angle keeps its own decimals; the unit symbol is data", () => {
    expect(angleNumberText(30.12345, settings("mm", 3, 1), false)).toBe("30.1");
    expect(angleNumberText(90, mm, true)).toBe("90");
    expect(unitLabelOf(settings("in"))).toBe("in");
    expect(unitLabelOf(undefined)).toBe("mm");
  });

  it("a value that follows the pointer has the decimals of its unit, never more than the document, never fewer than two", () => {
    expect(liveLengthText(26.8234, mm, false)).toBe("26.82");
    expect(liveLengthText(40, inch, false)).toBe("1.575");
    expect(liveLengthText(26.8234, settings("mm", 0), true)).toBe("26,82");
    expect(liveLengthText(-0.0001, mm, false)).toBe("0");
  });
});

describe("texts of dimensions", () => {
  const dim = { kind: "diameter" as const, value: { value: 40, unit: "mm" as const }, driving: true };

  it("without settings they read as before: mm, three decimals", () => {
    expect(dimensionValueText(dim, false)).toBe("Ø40 mm");
    expect(dimensionValueText({ ...dim, kind: "angle", value: { value: 30, unit: "deg" } }, true)).toBe("30°");
  });

  it("with settings the length is in the document unit, a reference dimension in brackets, the angle unchanged", () => {
    expect(dimensionValueText(dim, false, inch)).toBe("Ø1.575 in");
    expect(dimensionValueText({ ...dim, driving: false, measured: 25.4 }, true, inch)).toBe("(Ø1 in)");
    expect(dimensionValueText({ kind: "angle", value: { value: 30, unit: "deg" }, driving: true }, false, inch)).toBe("30°");
    const t = makeState("de").t;
    expect(dimensionLabel(t, { id: "d3", number: 3, refs: [], ...dim, kind: "distance" }, true, settings("cm"))).toBe("d3 · 4 cm");
  });

  it("the short label on the sketch has no unit symbol", () => {
    expect(dimensionText("distance", 40, false, false)).toBe("40");
    expect(dimensionText("distance", 40, false, false, inch)).toBe("1.575");
    expect(dimensionText("radius", 25.4, true, true, inch)).toBe("(R1)");
    expect(dimensionText("angle", 30, false, false, inch)).toBe("30°");
  });
});

describe("typed lengths", () => {
  const defs = [{ id: "length", kind: "length" as const, sign: "positive" as const }, { id: "angle", kind: "angle" as const, sign: "any" as const }];

  it("a length typed without a unit means the document unit, a typed unit wins, an angle is untouched", () => {
    const typed = new TypedFields(defs, () => inch);
    typed.open("2");
    expect(typed.value("length")).toEqual({ value: 50.8, unit: "mm" });
    typed.setText("length", "2 cm");
    expect(typed.value("length")).toEqual({ value: 20, unit: "mm" });
    typed.setText("angle", "45");
    expect(typed.value("angle")).toEqual({ value: 45, unit: "deg" });
  });

  it("the unit is read at every parse, so a changed unit applies at once; without settings it is mm", () => {
    let current: DocumentSettings = mm;
    const typed = new TypedFields(defs, () => current);
    typed.open("2");
    expect(typed.value("length")?.value).toBe(2);
    current = settings("ft");
    expect(typed.value("length")?.value).toBe(609.6);
    expect(new TypedFields(defs).parse("length")).toBeNull();
  });
});

describe("the extrude field", () => {
  it("shows the number of the document unit and fills the field from a value, without the unit symbol", () => {
    expect(distanceText(40, false, inch)).toBe("1.575");
    expect(distanceText(-40, true, inch)).toBe("1,575");
    expect(distanceText(12.3456789, false)).toBe("12.345679"); // without settings: as before
    expect(formFromParams({ extent: "oneSide", distance: { value: -25.4, unit: "mm" } }, false, inch)).toMatchObject({ text: "1", reversed: true });
    expect(formFromHandle({ text: "", reversed: false, extent: "oneSide" }, -50.8, false, inch)).toMatchObject({ text: "2", reversed: true });
  });

  it("a number without a unit is the document unit; the text the program wrote itself keeps the exact value", () => {
    expect(checkDistance("2", inch)).toEqual({ ok: true, value: { value: 50.8, unit: "mm" } });
    expect(checkDistance("1.575", inch)).toEqual({ ok: true, value: { value: 40.005, unit: "mm" } });
    expect(checkDistance("1.575", inch, { text: "1.575", mm: 40 })).toEqual({ ok: true, value: { value: 40, unit: "mm" } });
    expect(checkDistance("1.576", inch, { text: "1.575", mm: 40 })).toMatchObject({ ok: true, value: { value: 40.0304 } });
    expect(checkDistance("-1", inch)).toMatchObject({ ok: false });
  });

  it("the command fills the dialog in the document unit and an unchanged value is not rounded", () => {
    const editor = {
      getView: () => ({ featureId: "f1", name: "Extrusion1", bodyId: "b1", sketch: "s1", params: { extent: "oneSide" as const, distance: { value: 40, unit: "mm" as const }, region: "r1" }, profiles: null, pending: false, error: null, step: null }),
      set: () => undefined,
      subscribe: () => () => undefined,
      cancel: () => undefined,
    };
    const command = new ExtrudeCommand({ startExtrude: () => editor as never, startFaceExtrude: () => editor as never, editExtrude: () => editor as never }, { decimalComma: false, settings: () => inch });
    expect(command.getState().form.text).toBe("0.394"); // a new extrusion starts at 10 mm, shown in the document unit
    command.edit("f1");
    expect(command.getState().form.text).toBe("1.575");
    expect(command.getState().distance).toEqual({ ok: true, value: { value: 40, unit: "mm" } });
    command.setText("2");
    expect(command.getState().distance).toEqual({ ok: true, value: { value: 50.8, unit: "mm" } });
    command.setText("1.575");
    expect(command.getState().distance).toMatchObject({ ok: true, value: { value: 40 } }); // back to the program's own text: the exact value again
  });
});

describe("the rows of the tree and the select list", () => {
  it("the node is first; open it has the rows Einheiten and Masseneinheit under it", () => {
    const text = { documentSettings: "Dokumenteinstellungen", units: "Einheiten", massUnit: "Masseneinheit", projection: "Projektion" };
    expect(settingsRows(true, text)).toEqual([
      { id: SETTINGS_ROW_ID, kind: "settings", label: "Dokumenteinstellungen", depth: 0, hasChildren: true, expanded: true },
      { id: UNITS_ROW_ID, kind: "units", label: "Einheiten", depth: 1, hasChildren: false, expanded: false },
      { id: MASS_UNITS_ROW_ID, kind: "massUnits", label: "Masseneinheit", depth: 1, hasChildren: false, expanded: false },
      { id: PROJECTION_ROW_ID, kind: "projection", label: "Projektion", depth: 1, hasChildren: false, expanded: false },
    ]);
    expect(settingsRows(false, text).map((r) => r.id)).toEqual([SETTINGS_ROW_ID]);
  });

  it("the words: short form, name and symbol of each unit, in both languages", () => {
    const de = makeState("de").t;
    const en = makeState("en").t;
    expect(["mm", "cm", "m", "in", "ft"].map((u) => unitShort(de, u as "mm"))).toEqual(["mm", "cm", "m", "Zoll", "Fuß"]);
    expect(["in", "ft"].map((u) => unitShort(en, u as "in"))).toEqual(["in", "ft"]);
    expect(unitName(de, "in")).toBe("Zoll");
    expect(unitName(en, "ft")).toBe("Foot");
    expect(unitSymbol("in")).toBe("in");
  });

  it("the arrow keys stop at the ends; Home and End; the first letter finds an entry and cycles", () => {
    expect(moveIndex(0, "ArrowUp", 5)).toBe(0);
    expect(moveIndex(4, "ArrowDown", 5)).toBe(4);
    expect(moveIndex(1, "ArrowDown", 5)).toBe(2);
    expect(moveIndex(-1, "ArrowUp", 5)).toBe(4);
    expect(moveIndex(3, "Home", 5)).toBe(0);
    expect(moveIndex(1, "End", 5)).toBe(4);
    const names = ["Millimeter", "Zentimeter", "Meter", "Zoll", "Fuß"];
    expect(typeAhead(names, 0, "z")).toBe(1);
    expect(typeAhead(names, 1, "z")).toBe(3);
    expect(typeAhead(names, 3, "z")).toBe(1);
    expect(typeAhead(names, 0, "x")).toBe(-1);
  });
});
