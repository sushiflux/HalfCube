// The outlines of a line of text (fonts/outline.ts): text, font and weight become closed curves in the text frame, in mm. Checked on the real
// shipped fonts (the same files the program loads): the letters "H" and "t", the codes and numbers the engine reads, the frame, the weight
// axis, the font's own layout (kerning, monospace) and every refusal. The overlap of the font's own outlines is measured here too (it is
// why textOutline merges them, fonts/union.ts; the merged outlines themselves are checked in text-union.test.ts).
import { beforeAll, describe, expect, it } from "vitest";
import type { TextContour } from "../../../app/src/document/types.ts";
import { MAX_MODEL_EXTENT_MM } from "../../../app/src/engine/generated/protocol.ts";
import {
  contourProblem,
  fontOutline,
  forgetFonts,
  isFontLoaded,
  OutlineError,
  registerFont,
  segmentCount,
  textOutline,
  WEIGHT_MAX,
  WEIGHT_MIN,
  type OutlineProblem,
  type OutlineRequest,
  type TextFont,
} from "../../../app/src/fonts/outline.ts";
import { registerShippedFonts } from "./font-files.ts";

beforeAll(() => registerShippedFonts());

const req = (text: string, over: Partial<OutlineRequest> = {}): OutlineRequest => ({ text, font: "Geist", weight: 400, height: 10, ...over });
const outline = (text: string, over: Partial<OutlineRequest> = {}) => textOutline(req(text, over));

/** The problem an outline request fails with. */
function problemOf(request: OutlineRequest): OutlineProblem {
  try {
    textOutline(request);
  } catch (e) {
    if (e instanceof OutlineError) return e.problem;
    throw e;
  }
  throw new Error("The request did not fail.");
}

type Pt = readonly [number, number];

const SIZE: Record<number, number> = { 0: 2, 1: 2, 2: 4, 3: 6 };

function segmentCodes(c: TextContour): number[] {
  const out: number[] = [];
  for (let i = 0; i < c.path.length; i += SIZE[c.path[i]!]! + 1) out.push(c.path[i]!);
  return out;
}

/** An outline as a polygon: lines as they are, curves sampled (`steps` pieces each). */
function polygon(contour: TextContour, steps = 24): Pt[] {
  const p = contour.path;
  const out: Pt[] = [[p[1]!, p[2]!]];
  let last: Pt = out[0]!;
  for (let i = 3; i < p.length; ) {
    const code = p[i]!;
    if (code === 1) {
      last = [p[i + 1]!, p[i + 2]!];
      out.push(last);
      i += 3;
    } else if (code === 2) {
      const [cx, cy, x, y] = [p[i + 1]!, p[i + 2]!, p[i + 3]!, p[i + 4]!];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        out.push([u * u * last[0] + 2 * u * t * cx + t * t * x, u * u * last[1] + 2 * u * t * cy + t * t * y]);
      }
      last = [x, y];
      i += 5;
    } else {
      const [ax, ay, bx, by, x, y] = [p[i + 1]!, p[i + 2]!, p[i + 3]!, p[i + 4]!, p[i + 5]!, p[i + 6]!];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const u = 1 - t;
        out.push([
          u * u * u * last[0] + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x,
          u * u * u * last[1] + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y,
        ]);
      }
      last = [x, y];
      i += 7;
    }
  }
  return out;
}

/** The signed area of a polygon (positive: counter-clockwise). */
const signedArea = (poly: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
};

const bounds = (contours: readonly TextContour[]) => {
  const pts = contours.flatMap((c) => polygon(c));
  return { minX: Math.min(...pts.map((p) => p[0])), maxX: Math.max(...pts.map((p) => p[0])), minY: Math.min(...pts.map((p) => p[1])), maxY: Math.max(...pts.map((p) => p[1])) };
};

/** Whether two segments cross properly (in the inside of both). */
function cross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** How many pairs of segments of the outlines cross (the neighbouring segments of one outline, which meet at a shared end, do not). */
function crossings(contours: readonly TextContour[]): number {
  const loops = contours.map((c) => polygon(c, 6));
  const segs = loops.flatMap((loop, k) => loop.map((p, i) => ({ k, i, n: loop.length, a: p, b: loop[(i + 1) % loop.length]! })));
  let n = 0;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i]!;
      const t = segs[j]!;
      if (s.k === t.k && (t.i === s.i + 1 || (s.i === 0 && t.i === s.n - 1))) continue;
      if (cross(s.a, s.b, t.a, t.b)) n++;
    }
  }
  return n;
}

describe("the outline of a letter", () => {
  it("H is one closed outline in the text frame: mm, x along the baseline, y up, the capital letter as high as the height asked for", () => {
    const o = outline("H");
    expect(o.contours).toHaveLength(1);
    const b = bounds(o.contours);
    // The height of the capital letters is the scale: the top of the H is 10 mm, its foot on the baseline.
    expect(b.maxY).toBeCloseTo(10, 4);
    expect(b.minY).toBeCloseTo(0, 4);
    // The stems keep the side bearings: the letter starts right of the anchor and ends before the advance.
    expect(b.minX).toBeGreaterThan(0);
    expect(b.maxX).toBeLessThan(o.advance);
    expect(o.advance).toBeLessThan(15);
  });

  it("t is one outline (the font draws the stem with its hook and the crossbar apart), shorter than a capital, with curves", () => {
    expect(fontOutline(req("t")).contours).toHaveLength(2);
    const o = outline("t");
    expect(o.contours).toHaveLength(1);
    const b = bounds(o.contours);
    expect(b.minY).toBeGreaterThanOrEqual(-0.0001);
    expect(b.maxY).toBeGreaterThan(8);
    expect(b.maxY).toBeLessThan(10);
    const codes = new Set(o.contours.flatMap((c) => segmentCodes(c)));
    expect(codes.has(2) || codes.has(3)).toBe(true);
    expect(codes.has(1)).toBe(true);
  });

  it("every outline starts with code 0, uses only codes 0 to 3 with their count of numbers, and holds finite numbers: what the engine reads", () => {
    for (const text of ["H", "t", "g", "ß", "€", "8", "Hallo Welt", "Äöü@#%&"]) {
      const o = outline(text);
      expect(contourProblem(o.contours)).toBeNull();
      for (const c of o.contours) {
        expect(c.path[0]).toBe(0);
        expect(segmentCodes(c).slice(1).every((code) => code >= 1 && code <= 3)).toBe(true);
        expect(c.path.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it("closes an outline by itself: the last segment does not run back to the start as a straight line", () => {
    for (const text of ["H", "t", "E", "L", "Hallo"]) {
      for (const c of outline(text).contours) {
        const p = c.path;
        let last = -1;
        for (let i = 0; i < p.length; i += SIZE[p[i]!]! + 1) last = i;
        const closingLine = p[last] === 1 && p[last + 1] === p[1] && p[last + 2] === p[2];
        expect(closingLine).toBe(false);
      }
    }
  });

  it("keeps five decimals at most and never writes -0", () => {
    for (const text of ["H", "t", "Hallo Welt", "gjpqy"]) {
      for (const c of outline(text, { height: 7.123456 }).contours) {
        for (const v of c.path) {
          expect(Object.is(v, -0)).toBe(false);
        }
        // The numbers after a code (the codes themselves are whole numbers).
        for (let i = 0; i < c.path.length; i += SIZE[c.path[i]!]! + 1) {
          for (let k = 1; k <= SIZE[c.path[i]!]!; k++) expect(Math.abs(Math.round(c.path[i + k]! * 1e5) - c.path[i + k]! * 1e5)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it("has the counters of letters as outlines of their own: o and 8 have a hole, the hole runs the other way round", () => {
    for (const text of ["o", "8"]) {
      const o = outline(text);
      expect(o.contours.length).toBeGreaterThanOrEqual(2);
      const areas = o.contours.map((c) => signedArea(polygon(c)));
      // The outer outline and the counters wind in opposite directions (the nonzero rule needs that to leave a hole).
      expect(Math.max(...areas) > 0 && Math.min(...areas) < 0).toBe(true);
    }
  });
});

describe("the height, the weight and the layout", () => {
  it("scales with the height: twice the height is twice every coordinate and twice the advance", () => {
    const a = outline("Hallo", { height: 5 });
    const b = outline("Hallo", { height: 10 });
    expect(b.advance).toBeCloseTo(2 * a.advance, 3);
    expect(b.contours).toHaveLength(a.contours.length);
    a.contours.forEach((c, k) => {
      expect(segmentCodes(b.contours[k]!)).toEqual(segmentCodes(c));
      for (let i = 0; i < c.path.length; i += SIZE[c.path[i]!]! + 1) {
        for (let n = 1; n <= SIZE[c.path[i]!]!; n++) expect(b.contours[k]!.path[i + n]!).toBeCloseTo(2 * c.path[i + n]!, 3);
      }
    });
  });

  it("the weight changes the letters: heavier is wider and carries more ink, between the two ends of the axis", () => {
    const light = outline("H", { weight: WEIGHT_MIN });
    const regular = outline("H", { weight: 400 });
    const heavy = outline("H", { weight: WEIGHT_MAX });
    expect(light.advance).toBeLessThan(regular.advance);
    expect(regular.advance).toBeLessThan(heavy.advance);
    // The ink: the area the outline encloses (one outline, no counter).
    const ink = (o: { contours: TextContour[] }) => Math.abs(o.contours.reduce((s, c) => s + signedArea(polygon(c)), 0));
    expect(ink(light)).toBeLessThan(ink(regular));
    expect(ink(regular)).toBeLessThan(ink(heavy));
    expect(ink(heavy)).toBeGreaterThan(1.5 * ink(light));
    // The height of the capitals does not change with the weight.
    for (const o of [light, regular, heavy]) expect(bounds(o.contours).maxY).toBeCloseTo(10, 4);
  });

  it("different weights give different numbers, the same weight the same numbers", () => {
    expect(outline("Hallo", { weight: 300 })).not.toEqual(outline("Hallo", { weight: 700 }));
    expect(outline("Hallo", { weight: 300 })).toEqual(outline("Hallo", { weight: 300 }));
  });

  it("Geist Mono sets every character as wide as every other; Geist does not", () => {
    const mono = (t: string) => outline(t, { font: "Geist Mono" }).advance;
    expect(mono("iiii")).toBeCloseTo(mono("WWWW"), 5);
    // 600 of 1000 font units per character, the capital height 710 units is 10 mm.
    expect(mono("iiii")).toBeCloseTo((4 * 600 * 10) / 710, 3);
    expect(outline("iiii").advance).toBeLessThan(outline("WWWW").advance);
  });

  it("the font's own layout is used: the pair AV is kerned closer than the two letters alone", () => {
    expect(outline("AV").advance).toBeLessThan(outline("A").advance + outline("V").advance - 0.5);
  });

  it("a space is only room: it moves the next letter and has no outline of its own", () => {
    const tight = outline("HH");
    const spaced = outline("H H");
    expect(spaced.contours).toHaveLength(tight.contours.length);
    expect(spaced.advance).toBeGreaterThan(tight.advance + 1);
    // A trailing space is part of the line's length.
    expect(outline("H ").advance).toBeGreaterThan(outline("H").advance);
    expect(outline("H ").contours).toHaveLength(1);
  });

  it("the second letter starts where the first one ends: the advance of the two minus the advance of the second (kerning included)", () => {
    const one = outline("H");
    const two = outline("HH");
    expect(two.contours).toHaveLength(2);
    const x0 = bounds([two.contours[0]!]).minX;
    const x1 = bounds([two.contours[1]!]).minX;
    expect(x0).toBeCloseTo(bounds(one.contours).minX, 4);
    expect(x1 - x0).toBeCloseTo(two.advance - one.advance, 3);
  });
});

describe("the overlap of the outlines (why textOutline merges them)", () => {
  it("the font's own letters t and H cross themselves; the outlines textOutline makes of them do not", () => {
    expect(crossings(fontOutline(req("t")).contours)).toBeGreaterThan(0);
    expect(crossings(fontOutline(req("H")).contours)).toBeGreaterThan(0);
    expect(crossings(outline("t").contours)).toBe(0);
    expect(crossings(outline("H").contours)).toBe(0);
  });

  it("28 to 29 of 88 characters of Geist and 44 of Geist Mono overlap in the font at every weight, none after merging (A-Z, a-z, 0-9, ÄÖÜäöüß€&@#%$?!+-*/=()[]{})", () => {
    const chars = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789ÄÖÜäöüß€&@#%$?!+-*/=()[]{}");
    expect(chars).toHaveLength(88);
    const share = (font: TextFont, weight: number, merged: boolean) =>
      chars.filter((ch) => crossings((merged ? outline : (t: string, o: Partial<OutlineRequest>) => fontOutline(req(t, o)))(ch, { font, weight }).contours) > 0).length;
    for (const weight of [100, 400, 700, 900]) {
      expect(share("Geist", weight, false)).toBeGreaterThanOrEqual(28);
      expect(share("Geist", weight, false)).toBeLessThanOrEqual(29);
      expect(share("Geist Mono", weight, false)).toBe(44);
      expect(share("Geist", weight, true)).toBe(0);
      expect(share("Geist Mono", weight, true)).toBe(0);
    }
  });
});

describe("what is refused, in the words of the problem", () => {
  it("nothing to write: an empty text, a line break, only spaces", () => {
    expect(problemOf(req(""))).toEqual({ code: "emptyText" });
    expect(problemOf(req("ab\ncd"))).toEqual({ code: "lineBreak" });
    expect(problemOf(req("a\r"))).toEqual({ code: "lineBreak" });
    expect(problemOf(req("   "))).toEqual({ code: "noOutline" });
  });

  it("a weight outside 100 to 900, or not a whole number", () => {
    for (const weight of [99, 901, 0, -400, 400.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(problemOf(req("A", { weight }))).toMatchObject({ code: "weight" });
    expect(outline("A", { weight: 100 }).contours.length).toBeGreaterThan(0);
    expect(outline("A", { weight: 900 }).contours.length).toBeGreaterThan(0);
  });

  it("a height that is not greater than 0", () => {
    for (const height of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(problemOf(req("A", { height }))).toMatchObject({ code: "height" });
  });

  it("characters the font has no glyph for, each named once, in the order they stand", () => {
    expect(problemOf(req("Ab漢字漢", { font: "Geist" }))).toEqual({ code: "missingGlyphs", font: "Geist", chars: ["漢", "字"] });
    expect(problemOf(req("a😀", { font: "Geist Mono" }))).toMatchObject({ code: "missingGlyphs", font: "Geist Mono", chars: ["😀"] });
  });

  it("a text wider than the model", () => {
    expect(problemOf(req("A".repeat(400), { height: 1e6 }))).toMatchObject({ code: "tooWide" });
  });

  it("a font that is not loaded", () => {
    forgetFonts();
    try {
      expect(isFontLoaded("Geist")).toBe(false);
      expect(problemOf(req("A"))).toEqual({ code: "fontNotLoaded", font: "Geist" });
      expect(() => textOutline(req("A"))).toThrow("The font Geist is not loaded yet.");
    } finally {
      registerShippedFonts();
    }
    expect(isFontLoaded("Geist") && isFontLoaded("Geist Mono")).toBe(true);
  });

  it("refuses bytes that are no font", () => {
    expect(() => registerFont("Geist", new Uint8Array([1, 2, 3, 4]))).toThrow("Unknown font format");
    // The font registered before stays usable.
    expect(isFontLoaded("Geist")).toBe(true);
  });
});

describe("the rules for outlines", () => {
  const c = (...path: number[]): TextContour => ({ path });
  const good = c(0, 0, 0, 1, 4, 0, 1, 4, 3, 2, 2, 5, 0, 3, 3, 3, 1, 0, 3, 1, 0);

  it("accepts a path of the four codes", () => {
    expect(contourProblem([good])).toBeNull();
    expect(contourProblem([good, c(0, 1, 1, 1, 2, 2)])).toBeNull();
  });

  it("wants at least one outline, each starting with the start code", () => {
    expect(contourProblem([])).toBe("A text needs at least one outline.");
    expect(contourProblem([c()])).toContain("must start with code 0");
    expect(contourProblem([c(1, 0, 0, 1, 1, 1)])).toContain("must start with code 0");
    expect(contourProblem([good, c(1, 2, 3)])).toContain("contours[1].path must start with code 0");
  });

  it("refuses a second start, an unknown code and a segment with too few numbers", () => {
    expect(contourProblem([c(0, 0, 0, 0, 1, 1)])).toContain("code 0 (start) may only stand at the beginning");
    expect(contourProblem([c(0, 0, 0, 4, 1, 1)])).toContain("not a segment code");
    expect(contourProblem([c(0, 0, 0, 1, 1)])).toContain("fewer than 2 numbers");
    expect(contourProblem([c(0, 0, 0, 2, 1, 1, 2)])).toContain("fewer than 4 numbers");
    expect(contourProblem([c(0, 0, 0, 3, 1, 1, 2, 2, 3)])).toContain("fewer than 6 numbers");
  });

  it("refuses numbers that are not finite or beyond the model extent", () => {
    expect(contourProblem([c(0, 0, 0, 1, Number.NaN, 1)])).toContain("not a finite number");
    expect(contourProblem([c(0, 0, 0, 1, Number.POSITIVE_INFINITY, 1)])).toContain("not a finite number");
    expect(contourProblem([c(0, 0, 0, 1, MAX_MODEL_EXTENT_MM + 1, 1)])).toContain("at most");
    expect(contourProblem([c(0, 0, 0, 1, MAX_MODEL_EXTENT_MM, -MAX_MODEL_EXTENT_MM)])).toBeNull();
  });

  it("counts the segments of a text, the start points not (what the geometry limit of the sketch counts)", () => {
    expect(segmentCount([good])).toBe(4);
    expect(segmentCount([good, c(0, 1, 1, 1, 2, 2)])).toBe(5);
    expect(segmentCount([])).toBe(0);
    const o = outline("Hallo Welt");
    expect(segmentCount(o.contours)).toBe(o.contours.reduce((n, k) => n + segmentCodes(k).length - 1, 0));
  });
});
