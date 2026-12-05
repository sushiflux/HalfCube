// The fields of the extrude dialog beyond the distance: their texts, which of them an extent has, and how they become the values of
// the step. The rules are the engine's: a taper is between -90 and 90 degrees (both excluded), the second side a length above 0.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { emptyExtras, extraKeysOf, extrasOfParams, putExtra, readExtras, startDistance2 } from "../../../app/src/steps/extrude/extrude-extras.ts";
import { formFromParams, hasDirection, signedDistance } from "../../../app/src/steps/extrude/extrude-form.ts";

const settings = createEmptyDocument({ rootName: "Teil" }).settings;
const ctx = { decimalComma: false, settings };
const mm = (value: number) => ({ value, unit: "mm" as const });
const deg = (value: number) => ({ value, unit: "deg" as const });

describe("which fields an extent has", () => {
  it("gives a sketch input the taper and the offset, and two sides also the second side's length and taper", () => {
    expect(extraKeysOf("oneSide", false)).toEqual(["taper", "startOffset"]);
    expect(extraKeysOf("symmetric", false)).toEqual(["taper", "startOffset"]);
    expect(extraKeysOf("toObject", false)).toEqual(["taper", "startOffset"]);
    expect(extraKeysOf("twoSides", false)).toEqual(["taper", "distance2", "taper2", "startOffset"]);
  });

  it("gives a face input none of them", () => {
    expect(extraKeysOf("oneSide", true)).toEqual([]);
    expect(extraKeysOf("symmetric", true)).toEqual([]);
  });

  it("has a direction for one side and up to an object, none for symmetric and two sides", () => {
    expect([hasDirection("oneSide"), hasDirection("toObject"), hasDirection("symmetric"), hasDirection("twoSides")]).toEqual([true, true, false, false]);
    expect(signedDistance({ extent: "toObject", reversed: true }, mm(4))).toEqual(mm(-4));
    expect(signedDistance({ extent: "twoSides", reversed: true }, mm(4))).toEqual(mm(4));
  });
});

describe("the texts of the fields", () => {
  it("shows the values of a step as numbers and keeps a formula as it was typed; empty values leave the field empty", () => {
    const form = extrasOfParams({ taper: deg(5), distance2: mm(12.5), taper2: null, startOffset: { value: 4, unit: "mm", expression: "d1 / 2" } }, { ...ctx, decimalComma: true });
    expect(form.texts).toEqual({ taper: "5", distance2: "12,5", startOffset: "d1 / 2" });
    expect(extrasOfParams({}, ctx).texts).toEqual({});
  });

  it("starts the second side at 10 mm", () => {
    expect(putExtra(emptyExtras(), "distance2", startDistance2(), ctx).texts.distance2).toBe("10");
  });

  it("puts a form in the one of formFromParams only when a field has a value (the form of a plain extrusion stays as it was)", () => {
    expect(formFromParams({ extent: "oneSide", distance: mm(5) }, false, settings)).toEqual({ text: "5", reversed: false, extent: "oneSide" });
    const form = formFromParams({ extent: "oneSide", distance: mm(5), taper: deg(3) }, false, settings);
    expect(form.extras?.texts).toEqual({ taper: "3" });
  });
});

describe("reading the fields", () => {
  const read = (texts: Record<string, string>, extent: Parameters<typeof readExtras>[1] = "oneSide", face = false) =>
    readExtras({ texts, written: {} }, extent, face, ctx);

  it("takes an empty taper and offset as nothing", () => {
    expect(read({})).toEqual({ ok: true, values: { taper: null, distance2: null, taper2: null, startOffset: null } });
    expect(read({ taper: "  " })).toMatchObject({ ok: true });
  });

  it("reads a signed taper and offset", () => {
    expect(read({ taper: "-5.5", startOffset: "2" })).toEqual({ ok: true, values: { taper: deg(-5.5), distance2: null, taper2: null, startOffset: mm(2) } });
  });

  it("refuses a taper of 90 degrees or more, either sign, with the range flag", () => {
    for (const text of ["90", "-90", "120"]) expect(read({ taper: text })).toMatchObject({ ok: false, errors: [{ key: "taper", range: true }] });
    expect(read({ taper: "89.9" })).toMatchObject({ ok: true });
  });

  it("refuses text that is no number, with the parse that says why", () => {
    const r = read({ taper: "abc" });
    expect(r).toMatchObject({ ok: false, errors: [{ key: "taper" }] });
    expect(r.ok ? null : r.errors[0]!.parse).not.toBeNull();
  });

  it("needs the second side's length for two sides, above 0, and ignores the second side's fields for the other extents", () => {
    expect(read({}, "twoSides")).toMatchObject({ ok: false, errors: [{ key: "distance2" }] });
    expect(read({ distance2: "0" }, "twoSides")).toMatchObject({ ok: false, errors: [{ key: "distance2" }] });
    expect(read({ distance2: "-2" }, "twoSides")).toMatchObject({ ok: false });
    expect(read({ distance2: "3", taper2: "4" }, "twoSides")).toEqual({ ok: true, values: { taper: null, distance2: mm(3), taper2: deg(4), startOffset: null } });
    // The text stays in the form for when the extent comes back, but it reads as nothing now (and a bad text there is no error).
    expect(read({ distance2: "oops", taper2: "200" }, "oneSide")).toEqual({ ok: true, values: { taper: null, distance2: null, taper2: null, startOffset: null } });
  });

  it("reads nothing for a face input", () => {
    expect(read({ taper: "oops" }, "oneSide", true)).toEqual({ ok: true, values: { taper: null, distance2: null, taper2: null, startOffset: null } });
  });

  it("keeps the exact value of a text the program wrote, while the field holds it", () => {
    const written = { taper: { text: "5", value: 5.0000001 } };
    expect(readExtras({ texts: { taper: "5" }, written }, "oneSide", false, ctx)).toMatchObject({ ok: true, values: { taper: deg(5.0000001) } });
    expect(readExtras({ texts: { taper: "6" }, written }, "oneSide", false, ctx)).toMatchObject({ ok: true, values: { taper: deg(6) } });
  });
});
