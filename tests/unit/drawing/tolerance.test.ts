// Tolerances on a dimension: what stands on the sheet, which deviations hold, when rounding the printed number misleads, and how two lines and a frame are laid out.
import { describe, expect, it } from "vitest";
import { drawAngle, drawLeader, drawLinear, dimensionLabel, paperView, STACK_GAP, type DimensionBlock, type DrawnDimension } from "../../../app/src/drawing/dimension.ts";
import { DESCENT, TEXT_HEIGHT } from "../../../app/src/drawing/paper.ts";
import { dimensionText, sheetNumber } from "../../../app/src/drawing/text.ts";
import { dimensionWords, printedNominal, toleranceHint, toleranceOf, type DimensionFormat, type TolerancedDimension } from "../../../app/src/drawing/tolerance.ts";
import type { DrawingTolerance } from "../../../app/src/document/types.ts";
import { FONTS, measure } from "./sheet-helpers.ts";
import { sheetFont } from "../../../app/src/drawing/pdf/font.ts";

const mm: DimensionFormat = { settings: { lengthUnit: "mm" }, decimalComma: true };
const inch: DimensionFormat = { settings: { lengthUnit: "in", lengthDecimals: 3 }, decimalComma: false };
const dim = (extra: Partial<TolerancedDimension> = {}): TolerancedDimension => ({ kind: "distance", ...extra });
const diameter = (tolerance?: DrawingTolerance, extra: Partial<TolerancedDimension> = {}): TolerancedDimension => dim({ kind: "diameter", ...(tolerance ? { tolerance } : {}), ...extra });
const fit = (code: string, show: "code" | "deviations" | "both" = "both"): DrawingTolerance => ({ kind: "fit", code, show });
const words = (d: TolerancedDimension, value: number, suffix?: string) => dimensionWords(d, value, mm, suffix);

describe("words without a tolerance", () => {
  it("are those of before", () => {
    const cases: [TolerancedDimension, number][] = [
      [dim(), 25.004],
      [dim({ kind: "diameter", more: [{}, {}] as never, before: "M", after: "tief" }), 8],
      [dim({ kind: "radius", bracket: true }), 10],
      [dim({ kind: "thickness" }), 19],
      [dim({ kind: "angle", after: "± 1" }), 22.456],
      [dim({ before: "ca." }), -0.0000001],
    ];
    for (const format of [mm, inch]) {
      const number = (v: number) => sheetNumber(v, format.settings, format.decimalComma);
      for (const [d, value] of cases) {
        expect(dimensionWords(d, value, format)).toEqual({ text: dimensionText(d, value, number) });
        expect(dimensionWords(d, value, format, " 5 tief")).toEqual({ text: `${dimensionText(d, value, number)} 5 tief` });
      }
    }
  });

  it("round to the decimals the dimension asks for", () => {
    expect(words(dim({ decimals: 0 }), 24.996).text).toBe("25");
    expect(words(dim({ decimals: 3 }), 24.996).text).toBe("24,996");
    expect(words(dim({ kind: "angle", decimals: 0 }), 22.456).text).toBe("22°");
    expect(words(dim({ kind: "angle", decimals: 3 }), 22.4564).text).toBe("22,456°");
  });
});

describe("words with a tolerance", () => {
  it("write ± once", () => {
    expect(words(dim({ tolerance: { kind: "even", value: 0.1 } }), 50)).toEqual({ text: "50 ±0,1" });
    expect(words(dim({ tolerance: { kind: "deviations", upper: 0.2, lower: -0.2 } }), 50)).toEqual({ text: "50 ±0,2" });
    expect(words(dim({ kind: "angle", tolerance: { kind: "even", value: 0.5 } }), 90)).toEqual({ text: "90° ±0,5°" });
  });

  it("put the upper deviation over the lower one, with as many decimals, 0 without a sign", () => {
    expect(words(dim({ tolerance: { kind: "deviations", upper: 0.2, lower: 0 } }), 30)).toEqual({ text: "30", stack: { upper: "+0,2", lower: "0" } });
    expect(words(dim({ tolerance: { kind: "deviations", upper: 0.1, lower: -0.25 } }), 30).stack).toEqual({ upper: "+0,10", lower: "−0,25" });
    expect(words(dim({ tolerance: { kind: "deviations", upper: -0.1, lower: -0.3 } }), 30).stack).toEqual({ upper: "−0,1", lower: "−0,3" });
    expect(words(dim({ tolerance: { kind: "deviations", upper: 1, lower: -2 } }), 30).stack).toEqual({ upper: "+1", lower: "−2" });
    expect(words(dim({ tolerance: { kind: "deviations", upper: 0, lower: 0 } }), 30).stack).toEqual({ upper: "0", lower: "0" });
  });

  it("write up to 6 decimals and never make a deviation 0", () => {
    expect(words(dim({ tolerance: { kind: "even", value: 0.000001 } }), 50).text).toBe("50 ±0,000001");
    expect(words(dim({ tolerance: { kind: "even", value: 0.0000004 } }), 50).text).toBe("50 ±0,0000004");
  });

  it("write limit sizes, the larger on top, with the sign on both", () => {
    expect(words(diameter({ kind: "limits", upper: 0.021, lower: 0 }), 25)).toEqual({ text: "", stack: { upper: "⌀25,021", lower: "⌀25,000" } });
    expect(words(diameter({ kind: "limits", upper: 0.1, lower: -0.1 }, { more: [{}] as never }), 8).text).toBe("2× ");
    expect(words(dim({ kind: "thickness", tolerance: { kind: "limits", upper: 0.5, lower: -0.5 } }), 19)).toEqual({ text: "t = ", stack: { upper: "19,5", lower: "18,5" } });
  });

  it("keep the own texts and what follows behind the two lines", () => {
    expect(words(diameter({ kind: "deviations", upper: 0.1, lower: 0 }, { after: "tief" }), 8, " 5")).toEqual({ text: "⌀8", stack: { upper: "+0,1", lower: "0" }, tail: " tief 5" });
    expect(words(diameter({ kind: "even", value: 0.1 }), 8, " 5 tief").text).toBe("⌀8 ±0,1 5 tief");
  });

  it("frame an exact size, without what stands behind it", () => {
    expect(words(dim({ exact: true }), 40)).toEqual({ text: "40", framed: true });
    expect(words(diameter(undefined, { exact: true }), 8, " durch")).toEqual({ text: "⌀8", framed: true, tail: " durch" });
  });

  it("show a fit as its class, its deviations, or both", () => {
    expect(words(diameter(fit("H7", "code")), 8)).toEqual({ text: "⌀8 H7" });
    expect(words(diameter(fit("H7", "deviations")), 8)).toEqual({ text: "⌀8", stack: { upper: "+0,015", lower: "0" } });
    expect(words(diameter(fit("g6")), 25)).toEqual({ text: "⌀25 g6 (", stack: { upper: "−0,007", lower: "−0,020" }, tail: ")" });
    expect(words(diameter(fit("JS7")), 25).text).toBe("⌀25 JS7 (±0,0105)");
    expect(words(diameter(fit("JS7", "deviations")), 25).text).toBe("⌀25 ±0,0105");
  });

  it("keep the class on the sheet when there are no values", () => {
    for (const show of ["code", "deviations", "both"] as const) {
      expect(words(diameter(fit("H7", show)), 600)).toEqual({ text: "⌀600 H7" });
      expect(words(diameter(fit("QQ99", show)), 8)).toEqual({ text: "⌀8 QQ99" });
    }
    expect(toleranceOf(diameter(fit("H7")), 600, mm)).toEqual({ state: "tooLarge", show: "fit", code: "H7" });
    expect(toleranceOf(diameter(fit("t6")), 20, mm)).toEqual({ state: "notForSize", show: "fit", code: "t6" });
  });

  it("take the fit at the printed size, not at the measured one", () => {
    // The document shows up to three decimals.
    expect(printedNominal(diameter(), 30.004, mm)).toBe(30.004);
    expect(printedNominal(diameter(undefined, { decimals: 2 }), 30.004, mm)).toBe(30);
    expect(toleranceOf(diameter(fit("H7"), { decimals: 2 }), 30.004, mm)).toEqual({ state: "ok", upper: 0.021, lower: 0, show: "fit" });
    expect(toleranceOf(diameter(fit("H7"), { decimals: 3 }), 30.004, mm)).toEqual({ state: "ok", upper: 0.025, lower: 0, show: "fit" });
  });

  it("gives the deviations as numbers, none without a tolerance", () => {
    expect(toleranceOf(dim(), 5, mm)).toBeUndefined();
    expect(toleranceOf(dim({ tolerance: { kind: "even", value: 0.1 } }), 5, mm)).toEqual({ state: "ok", upper: 0.1, lower: -0.1, show: "even" });
    expect(toleranceOf(dim({ tolerance: { kind: "limits", upper: 0.3, lower: 0.1 } }), 5, mm)).toEqual({ state: "ok", upper: 0.3, lower: 0.1, show: "limits" });
  });

  it("are in the unit of the document", () => {
    expect(dimensionWords(dim({ tolerance: { kind: "even", value: 0.127 } }), 25.4, inch).text).toBe("1 ±0.005");
    expect(dimensionWords(diameter(fit("H7", "deviations")), 25.4, inch).stack).toEqual({ upper: "+0.0008268", lower: "0" });
  });

  it("has every sign in the font", () => {
    const font = sheetFont(FONTS.regular, false);
    expect(["±", "−", "+", "°", "×", "(", ")"].filter((sign) => font.item(sign.codePointAt(0)!).kind !== "glyph")).toEqual([]);
  });
});

describe("the hint that rounding misleads", () => {
  const even = (value: number, decimals?: number) => diameter({ kind: "even", value }, decimals === undefined ? {} : { decimals });

  it("appears when the printed number puts the part outside, and names the decimals that help", () => {
    expect(toleranceHint(even(0.002, 0), 24.996, mm)).toEqual({ nominal: 25, value: 24.996, decimals: 3 });
    expect(toleranceHint(even(0.002, 3), 24.996, mm)).toBeUndefined();
  });

  it("stays away up to the limit and comes just past it, on both sides", () => {
    for (const side of [1, -1]) {
      expect(toleranceHint(even(0.004, 0), 25 + side * 0.004, mm)).toBeUndefined();
      expect(toleranceHint(even(0.004, 0), 25 + side * 0.0041, mm)).toBeDefined();
    }
  });

  it("does not take a part drawn at its printed size for one outside", () => {
    const below = diameter({ kind: "deviations", upper: -0.1, lower: -0.3 }, { decimals: 0 });
    expect(toleranceHint(below, 25, mm)).toBeUndefined();
    expect(toleranceHint(below, 25.001, mm)).toBeUndefined();
    expect(toleranceHint(below, 25.002, mm)).toBeDefined();
    // Drawn inside what is allowed.
    expect(toleranceHint(below, 24.8, mm)).toBeUndefined();
    expect(toleranceHint(diameter({ kind: "limits", upper: 0.02, lower: 0 }, { decimals: 0 }), 24.99, mm)).toBeDefined();
  });

  it("appears for a fit when the model is more than 0,001 mm off the printed size", () => {
    expect(toleranceHint(diameter(fit("H7"), { decimals: 0 }), 25.001, mm)).toBeUndefined();
    expect(toleranceHint(diameter(fit("H7"), { decimals: 0 }), 25.0011, mm)).toMatchObject({ nominal: 25, value: 25.0011 });
    expect(toleranceHint(diameter(fit("H7"), { decimals: 0 }), 24.996, mm)).toEqual({ nominal: 25, value: 24.996, decimals: 3 });
  });

  it("is silent without a tolerance, for an exact size and for a class without values", () => {
    expect(toleranceHint(dim({ decimals: 0 }), 24.6, mm)).toBeUndefined();
    expect(toleranceHint(dim({ decimals: 0, exact: true }), 24.6, mm)).toBeUndefined();
    expect(toleranceHint(diameter(fit("H99"), { decimals: 0 }), 24.6, mm)).toBeUndefined();
  });

  it("works for an angle", () => {
    expect(toleranceHint(dim({ kind: "angle", tolerance: { kind: "even", value: 0.1 } }), 45.004, mm)).toBeUndefined();
    expect(toleranceHint(dim({ kind: "angle", decimals: 0, tolerance: { kind: "even", value: 0.1 } }), 45.4, mm)).toMatchObject({ nominal: 45, decimals: 1 });
  });
});

describe("two lines and a frame on paper", () => {
  const width = (text: string) => measure(text, TEXT_HEIGHT, false);
  const label = (d: TolerancedDimension, value: number) => dimensionLabel(words(d, value), width);
  const block = (d: TolerancedDimension, value: number) => label(d, value) as DimensionBlock;
  const view = paperView({ minU: 0, maxU: 100, minV: 0, maxV: 40 }, 100, 100, 1);
  const across = { kind: "linear", direction: { u: 1, v: 0 }, a: { u: 0, v: 0 }, b: { u: 100, v: 0 } } as const;
  const up = { kind: "linear", direction: { u: 0, v: 1 }, a: { u: 0, v: 0 }, b: { u: 0, v: 40 } } as const;
  const deviations = dim({ tolerance: { kind: "deviations", upper: 0.21, lower: 0 } });

  it("leaves a line of words a string", () => {
    expect(label(dim(), 100)).toBe("100");
    expect(label(dim({ tolerance: { kind: "even", value: 0.1 } }), 100)).toBe("100 ±0,1");
  });

  it("puts the number on the line of the lower deviation and the marks under each other", () => {
    const b = block(dim({ tolerance: { kind: "deviations", upper: 12.5, lower: -0.25 } }), 30);
    const [number, upper, lower] = b.texts;
    expect([number!.text, upper!.text, lower!.text]).toEqual(["30", "+12,50", "−0,25"]);
    expect([number!.at.y, upper!.at.y, lower!.at.y]).toEqual([0, -(TEXT_HEIGHT + STACK_GAP), 0]);
    expect(upper!.at.x + width("+12")).toBeCloseTo(lower!.at.x + width("−0"), 9);
    expect(b.rise).toBeCloseTo(2 * TEXT_HEIGHT + STACK_GAP, 9);
    expect(b.width).toBeGreaterThanOrEqual(upper!.at.x + width("+12,50"));
  });

  it("puts 0 under the units of the other line", () => {
    const [, upper, lower] = block(deviations, 30).texts;
    expect(lower!.text).toBe("0");
    expect(lower!.at.x + width("0")).toBeCloseTo(upper!.at.x + width("+0"), 9);
  });

  it("draws the brackets of a fit as tall arcs and keeps them inside the block", () => {
    const b = block(diameter(fit("g6")), 25);
    expect(b.texts.map((t) => t.text)).toEqual(["⌀25 g6", "−0,007", "−0,020"]);
    expect(b.curves).toHaveLength(2);
    for (const c of b.curves) {
      if (c.kind !== "arc") throw new Error(c.kind);
      for (const p of [c.start, c.end]) {
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThanOrEqual(b.width + 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(-b.rise - 1e-9);
        expect(p.y).toBeLessThanOrEqual(b.fall);
      }
    }
  });

  it("frames an exact size and leaves what follows outside", () => {
    const b = dimensionLabel({ text: "40", framed: true, tail: " durch" }, width) as DimensionBlock;
    expect(b.lines).toHaveLength(4);
    const right = Math.max(...b.lines.flat().map((p) => p.x));
    expect(b.texts[1]!.text).toBe("durch");
    expect(b.texts[1]!.at.x).toBeGreaterThan(right);
    expect(Math.min(...b.lines.flat().map((p) => p.y))).toBe(-b.rise);
    expect(Math.max(...b.lines.flat().map((p) => p.y))).toBe(b.fall);
  });

  const inside = (d: DrawnDimension, at: { x: number; y: number }) =>
    at.x >= d.textBox.x - 1e-6 && at.x <= d.textBox.x + d.textBox.width + 1e-6 && at.y >= d.textBox.y - 1e-6 && at.y <= d.textBox.y + d.textBox.height + 1e-6;

  it("stands clear above its line, level and upright, and on a shelf and an arc", () => {
    const b = block(deviations, 100), framed = block(dim({ exact: true }), 100);
    for (const l of [b, framed]) {
      const level = drawLinear(view, across, { kind: "row", side: "below", row: 0 }, undefined, l, l.width);
      const line = level.lines[0]![0].y;
      expect(level.textBox.y + level.textBox.height).toBeLessThanOrEqual(line);
      expect(level.textBox.height).toBeCloseTo(l.rise + l.fall, 9);
      const upright = drawLinear(view, up, { kind: "row", side: "left", row: 0 }, undefined, l, l.width);
      expect(upright.textBox.x + upright.textBox.width).toBeLessThanOrEqual(upright.lines[0]![0].x);
      expect(upright.textBox.width).toBeCloseTo(l.rise + l.fall, 9);
      expect(upright.block!.texts.every((t) => t.upright)).toBe(true);
      const shelf = drawLeader({ x: 50, y: 50 }, { x: -10, y: -10 }, l, l.width);
      const angle = drawAngle(view, { kind: "angle", u: 0, v: 0, du: 0, dv: 0, sector: 0, legs: [{ du: 1, dv: 0 }, { du: 0, dv: 1 }] } as never, 20, l, l.width, []);
      for (const d of [level, upright, shelf, angle]) {
        for (const t of d.block!.texts) expect(inside(d, t.at)).toBe(true);
        for (const p of d.block!.lines.flat()) expect(inside(d, p)).toBe(true);
        expect(d.text.text).toBe(l.words.text);
      }
    }
  });

  it("changes nothing of a dimension of one line", () => {
    const d = drawLinear(view, across, { kind: "row", side: "below", row: 0 }, undefined, "100", width("100"));
    const line = d.lines[0]![0].y;
    expect(d.block).toBeUndefined();
    expect(d.text).toEqual({ text: "100", at: { x: 150, y: line - 1 }, anchor: "middle" });
    expect(d.textBox).toEqual({ x: 150 - width("100") / 2, y: line - 1 - TEXT_HEIGHT, width: width("100"), height: TEXT_HEIGHT * (1 + DESCENT) });
  });
});
