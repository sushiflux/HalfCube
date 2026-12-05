import { describe, expect, it } from "vitest";
import { checkDistance, distanceText, formFromHandle, formFromParams, signedDistance, type ExtrudeForm } from "../../../app/src/steps/extrude/extrude-form.ts";
import type { NameScope } from "../../../app/src/document/expression-input.ts";
import { mayTakeKeyboard } from "../../../app/src/ui/feature-dialog/keys.ts";

const form = (patch: Partial<ExtrudeForm> = {}): ExtrudeForm => ({ text: "10", reversed: false, extent: "oneSide", ...patch });

describe("distanceText", () => {
  it("writes the number without the unit, up to 6 decimals, with the decimal comma in German", () => {
    expect(distanceText(12.5, false)).toBe("12.5");
    expect(distanceText(12.5, true)).toBe("12,5");
    expect(distanceText(10, true)).toBe("10");
    expect(distanceText(0.1 + 0.2, false)).toBe("0.3");
    expect(distanceText(1 / 3, false)).toBe("0.333333");
  });
  it("shows the magnitude: the direction is the switch's business", () => {
    expect(distanceText(-6, false)).toBe("6");
  });
});

describe("formFromParams", () => {
  it("reads a negative one-side distance as the opposite direction", () => {
    expect(formFromParams({ extent: "oneSide", distance: { value: -6.5, unit: "mm" } }, true)).toEqual({ text: "6,5", reversed: true, extent: "oneSide" });
  });
  it("symmetric has no direction, whatever the sign was", () => {
    expect(formFromParams({ extent: "symmetric", distance: { value: -6, unit: "mm" } }, false).reversed).toBe(false);
  });
});

describe("checkDistance (live validation of the field)", () => {
  it("accepts a number with an optional length unit and the decimal comma", () => {
    expect(checkDistance("12,5")).toEqual({ ok: true, value: { value: 12.5, unit: "mm" } });
    expect(checkDistance("4 cm")).toEqual({ ok: true, value: { value: 40, unit: "mm" } });
  });
  it("names what is wrong: nothing typed, not a number, a unit of the wrong kind, zero or negative, too large", () => {
    expect(checkDistance("")).toMatchObject({ ok: false, error: "empty" });
    expect(checkDistance("abc")).toMatchObject({ ok: false, error: "notANumber" });
    expect(checkDistance("30°")).toMatchObject({ ok: false, error: "wrongUnit" });
    expect(checkDistance("0")).toMatchObject({ ok: false, error: "zero" });
    expect(checkDistance("0,0 mm")).toMatchObject({ ok: false, error: "zero" });
    expect(checkDistance("-5")).toMatchObject({ ok: false, error: "notPositive" });
    expect(checkDistance("1000000")).toMatchObject({ ok: false, error: "tooLarge" });
  });
  it("accepts up to the model limit of 500 m and refuses beyond it", () => {
    expect(checkDistance("500000")).toEqual({ ok: true, value: { value: 500000, unit: "mm" } });
    expect(checkDistance("500 m")).toEqual({ ok: true, value: { value: 500000, unit: "mm" } });
    expect(checkDistance("500000.001")).toMatchObject({ ok: false, error: "tooLarge" });
    expect(checkDistance("1e170")).toMatchObject({ ok: false, error: "tooLarge" });
  });
});

describe("signedDistance", () => {
  const mm = { value: 8, unit: "mm" as const };
  it("one side: positive along the sketch normal, negative against it", () => {
    expect(signedDistance(form(), mm).value).toBe(8);
    expect(signedDistance(form({ reversed: true }), mm).value).toBe(-8);
  });
  it("symmetric is the total thickness, always positive", () => {
    expect(signedDistance(form({ extent: "symmetric", reversed: true }), mm).value).toBe(8);
  });
});

describe("formFromHandle", () => {
  it("one side: the arrow's sign is the direction, its length the distance", () => {
    expect(formFromHandle(form(), -12.25, false)).toMatchObject({ text: "12.25", reversed: true });
    expect(formFromHandle(form({ reversed: true }), 3, true)).toMatchObject({ text: "3", reversed: false });
  });
  it("symmetric: only the thickness changes", () => {
    expect(formFromHandle(form({ extent: "symmetric", reversed: true }), -4, false)).toMatchObject({ text: "4", reversed: true, extent: "symmetric" });
  });
});

describe("mayTakeKeyboard", () => {
  it("the distance field takes the keyboard (and selects its 10) unless a text field outside the dialog has it", () => {
    expect(mayTakeKeyboard({ inTextField: false, insideDialog: false })).toBe(true); // the 3D view, a button, nothing
    expect(mayTakeKeyboard({ inTextField: true, insideDialog: true })).toBe(true); // the dialog's own field
    expect(mayTakeKeyboard({ inTextField: true, insideDialog: false })).toBe(false); // a rename in the tree, a settings field
  });
});

describe("a formula in the distance field", () => {
  // The document has a length d0 of 40 mm and a plain number "n" of 3.
  const scope: NameScope = {
    resolve: (key) => (key === "d0" ? { value: 40, kind: "length" } : key === "n" ? { value: 3, kind: "scalar" } : undefined),
  };
  const names = { scope, decimalComma: false };

  it("is read with the names of the document and keeps the formula as the expression of the length", () => {
    const r = checkDistance("d0 / 2", undefined, undefined, names);
    expect(r).toEqual({ ok: true, value: { value: 20, unit: "mm", expression: "d0 / 2" } });
  });

  it("a plain number stays a plain number, without an expression", () => {
    expect(checkDistance("12,5", undefined, undefined, names)).toEqual({ ok: true, value: { value: 12.5, unit: "mm" } });
  });

  it("keeps the rules of the field: zero and a negative result are refused with their own errors", () => {
    expect(checkDistance("d0 - 40", undefined, undefined, names)).toMatchObject({ ok: false, error: "zero" });
    expect(checkDistance("10 - d0", undefined, undefined, names)).toMatchObject({ ok: false, error: "notPositive" });
  });

  it("names a wrong formula, and an unknown name, in the parse error", () => {
    expect(checkDistance("d0 +", undefined, undefined, names)).toMatchObject({ ok: false, error: "expression" });
    expect(checkDistance("breite * 2", undefined, undefined, names)).toMatchObject({ ok: false, error: "expression" });
  });

  it("without the names a formula is no distance, as before", () => {
    expect(checkDistance("d0 / 2")).toMatchObject({ ok: false });
  });

  it("a formula the program wrote is read again, not taken for a number (the baseline holds only numbers)", () => {
    const written = checkDistance("d0 / 2", undefined, { text: "10", mm: 10 }, names);
    expect(written).toMatchObject({ ok: true, value: { value: 20, expression: "d0 / 2" } });
  });

  it("is stored with its direction: one side against the sketch normal turns the formula, symmetric never does", () => {
    const length = { value: 20, unit: "mm" as const, expression: "d0 / 2" };
    expect(signedDistance(form(), length)).toEqual({ value: 20, unit: "mm", expression: "d0 / 2" });
    expect(signedDistance(form({ reversed: true }), length)).toEqual({ value: -20, unit: "mm", expression: "-(d0 / 2)" });
    expect(signedDistance(form({ reversed: true, extent: "symmetric" }), length)).toEqual({ value: 20, unit: "mm", expression: "d0 / 2" });
    expect(signedDistance(form({ reversed: true }), { value: 5, unit: "mm" })).toEqual({ value: -5, unit: "mm" });
  });

  it("an existing step opens with the formula it was typed as, also when its direction was turned", () => {
    expect(formFromParams({ extent: "oneSide", distance: { value: 20, unit: "mm", expression: "d0 / 2" } }, false)).toEqual({ text: "d0 / 2", reversed: false, extent: "oneSide" });
    expect(formFromParams({ extent: "oneSide", distance: { value: -20, unit: "mm", expression: "-(d0 / 2)" } }, false)).toEqual({ text: "d0 / 2", reversed: true, extent: "oneSide" });
    // A formula that gives a negative value by itself keeps its sign inside the text.
    expect(formFromParams({ extent: "oneSide", distance: { value: -20, unit: "mm", expression: "d0 / -2" } }, false)).toEqual({ text: "-(d0 / -2)", reversed: true, extent: "oneSide" });
    // "-(a) + (b)" is a formula of its own, not a turned one.
    expect(formFromParams({ extent: "oneSide", distance: { value: -20, unit: "mm", expression: "-(d0) + (d0 / 2)" } }, false).text).toBe("-(-(d0) + (d0 / 2))");
    const back = checkDistance("-(d0 / -2)", undefined, undefined, names);
    expect(back).toMatchObject({ ok: true, value: { value: 20 } });
  });
});
