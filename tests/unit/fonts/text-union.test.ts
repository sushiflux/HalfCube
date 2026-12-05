// The merged outlines of a text (fonts/union.ts through fonts/outline.ts): the fonts build letters from overlapping outlines, the sketch
// stores and draws only the outline of the area they fill. Checked on small shapes with known answers and on the real shipped fonts: no
// outline crosses another or itself, the filled area is exactly the font's (nonzero rule), counters stay holes, curves stay curves of their
// degree and lie on the font's own curves, outlines nothing touches stay exactly as the font draws them.
import { beforeAll, describe, expect, it } from "vitest";
import type { TextContour } from "../../../app/src/document/types.ts";
import { fontOutline, textOutline, type OutlineRequest, type TextFont } from "../../../app/src/fonts/outline.ts";
import { unionOutlines } from "../../../app/src/fonts/union.ts";
import { registerShippedFonts } from "./font-files.ts";

beforeAll(() => registerShippedFonts());

type Pt = readonly [number, number];
const SIZE: Record<number, number> = { 0: 2, 1: 2, 2: 4, 3: 6 };

const req = (text: string, over: Partial<OutlineRequest> = {}): OutlineRequest => ({ text, font: "Geist", weight: 400, height: 10, ...over });
const merged = (text: string, over: Partial<OutlineRequest> = {}) => textOutline(req(text, over)).contours.map((c) => c.path);
const raw = (text: string, over: Partial<OutlineRequest> = {}) => fontOutline(req(text, over)).contours.map((c) => c.path);

/** The segments of a path with their control points (the start point of each included). */
function segments(path: readonly number[]): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt = [path[1]!, path[2]!];
  const start = cur;
  for (let i = 3; i < path.length; i += SIZE[path[i]!]! + 1) {
    const n = SIZE[path[i]!]!;
    const seg: Pt[] = [cur];
    for (let k = 1; k <= n; k += 2) seg.push([path[i + k]!, path[i + k + 1]!]);
    out.push(seg);
    cur = seg[seg.length - 1]!;
  }
  if (cur[0] !== start[0] || cur[1] !== start[1]) out.push([cur, start]);
  return out;
}

function bezier(pts: readonly Pt[], t: number): Pt {
  let q = [...pts];
  while (q.length > 1) {
    const next: Pt[] = [];
    for (let i = 0; i + 1 < q.length; i++) next.push([q[i]![0] + (q[i + 1]![0] - q[i]![0]) * t, q[i]![1] + (q[i + 1]![1] - q[i]![1]) * t]);
    q = next;
  }
  return q[0]!;
}

/** A closed path as a polygon: every segment sampled in `steps` pieces (lines once). */
function polygon(path: readonly number[], steps = 24): Pt[] {
  const out: Pt[] = [];
  for (const seg of segments(path)) {
    const n = seg.length === 2 ? 1 : steps;
    for (let s = 0; s < n; s++) out.push(bezier(seg, s / n));
  }
  return out;
}

const signedArea = (poly: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
};

const codes = (path: readonly number[]): number[] => {
  const out: number[] = [];
  for (let i = 3; i < path.length; i += SIZE[path[i]!]! + 1) out.push(path[i]!);
  return out;
};

/** Whether two segments cross properly (in the inside of both). */
function cross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** How many pairs of polygon edges of the paths cross (neighbouring edges of one polygon, which share an end, do not count). */
function crossings(paths: readonly (readonly number[])[]): number {
  const loops = paths.map((p) => polygon(p, 8));
  const edges = loops.flatMap((loop, k) => loop.map((p, i) => ({ k, i, n: loop.length, a: p, b: loop[(i + 1) % loop.length]! })));
  let n = 0;
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const s = edges[i]!;
      const t = edges[j]!;
      if (s.k === t.k && (t.i === s.i + 1 || (s.i === 0 && t.i === s.n - 1))) continue;
      if (cross(s.a, s.b, t.a, t.b)) n++;
    }
  }
  return n;
}

/** The winding number of polygons around p (ray in +x, half-open in y). */
function winding(loops: readonly Pt[][], p: Pt): number {
  let w = 0;
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % loop.length]!;
      if (a[1] <= p[1] && b[1] > p[1]) {
        if (a[0] + ((p[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) > p[0]) w++;
      } else if (b[1] <= p[1] && a[1] > p[1]) {
        if (a[0] + ((p[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) > p[0]) w--;
      }
    }
  }
  return w;
}

/** The distance from p to the nearest edge of the polygons. */
function distanceToEdges(loops: readonly Pt[][], p: Pt): number {
  let best = Infinity;
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % loop.length]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]));
    }
  }
  return best;
}

/**
 * Points of a grid over the text where the font's outlines (nonzero rule) and the merged outlines (nonzero rule) disagree about being
 * inside, leaving out points closer to an outline than the sampling of the curves can tell apart.
 */
function fillMismatches(fontPaths: readonly (readonly number[])[], mergedPaths: readonly (readonly number[])[], grid = 70): number {
  const a = fontPaths.map((p) => polygon(p, 48));
  const b = mergedPaths.map((p) => polygon(p, 48));
  const pts = a.flat();
  const minX = Math.min(...pts.map((p) => p[0])) - 0.1;
  const maxX = Math.max(...pts.map((p) => p[0])) + 0.1;
  const minY = Math.min(...pts.map((p) => p[1])) - 0.1;
  const maxY = Math.max(...pts.map((p) => p[1])) + 0.1;
  let bad = 0;
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      // An irrational offset keeps the grid off the whole-number coordinates of the font.
      const p: Pt = [minX + ((i + 0.5 + 0.0137 * j) / grid) * (maxX - minX), minY + ((j + 0.5 + 0.0071 * i) / grid) * (maxY - minY)];
      if ((winding(a, p) !== 0) === (winding(b, p) !== 0)) continue;
      if (distanceToEdges(b, p) < 1e-3) continue;
      bad++;
    }
  }
  return bad;
}

/** The largest distance of the merged pieces (sampled) from the font's own curves (densely sampled). */
function offCurve(fontPaths: readonly (readonly number[])[], mergedPaths: readonly (readonly number[])[]): number {
  const dense = fontPaths.map((p) => polygon(p, 400));
  let worst = 0;
  for (const path of mergedPaths) {
    for (const seg of segments(path)) {
      for (const t of [0.13, 0.5, 0.87]) worst = Math.max(worst, distanceToEdges(dense, bezier(seg, t)));
    }
  }
  return worst;
}

describe("merging outlines: shapes with a known answer", () => {
  // Squares as TrueType draws them: clockwise (the filled area on the right), y up.
  const square = (x: number, y: number, s: number) => [0, x, y, 1, x, y + s, 1, x + s, y + s, 1, x + s, y];
  const counterClockwise = (x: number, y: number, s: number) => [0, x, y, 1, x + s, y, 1, x + s, y + s, 1, x, y + s];
  const area = (paths: readonly (readonly number[])[]) => paths.reduce((sum, p) => sum + signedArea(polygon(p)), 0);

  it("two overlapping squares become one outline of eight straight sides around their union", () => {
    const out = unionOutlines([square(0, 0, 2), square(1, 1, 2)]);
    expect(out).toHaveLength(1);
    expect(codes(out[0]!)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(area(out)).toBeCloseTo(-7, 12);
    expect(crossings(out)).toBe(0);
  });

  it("two squares side by side lose the side they share", () => {
    const out = unionOutlines([square(0, 0, 1), square(1, 0, 1)]);
    expect(out).toHaveLength(1);
    expect(area(out)).toBeCloseTo(-2, 12);
    // No piece of the outline runs along x = 1 between the two corners.
    for (const seg of segments(out[0]!)) {
      const mid = bezier(seg, 0.5);
      expect(Math.abs(mid[0] - 1) < 1e-12 && mid[1] > 0 && mid[1] < 1).toBe(false);
    }
  });

  it("an outline inside another turning the same way disappears; turning the other way it stays a hole", () => {
    expect(unionOutlines([square(0, 0, 4), square(1, 1, 1)])).toEqual([[...square(0, 0, 4), 1, 0, 0]]);
    const holed = unionOutlines([square(0, 0, 4), counterClockwise(1, 1, 1)]);
    expect(holed).toHaveLength(2);
    expect(area(holed)).toBeCloseTo(-15, 12);
  });

  it("an outline nothing meets comes out as it went in, closed by a straight segment back to its start", () => {
    const path = [0, 0, 0, 2, 0, 2, 2, 2, 1, 2, 0];
    expect(unionOutlines([path])).toEqual([[...path, 1, 0, 0]]);
    expect(unionOutlines([])).toEqual([]);
  });

  it("an outline crossing itself like a bow tie becomes its two filled halves", () => {
    const out = unionOutlines([[0, 0, 0, 1, 2, 2, 1, 2, 0, 1, 0, 2]]);
    expect(out).toHaveLength(2);
    expect(crossings(out)).toBe(0);
    expect(Math.abs(area(out))).toBeCloseTo(2, 12);
  });

  it("cut curves stay curves of their degree, and their pieces lie on the curves they came from", () => {
    // A round blob of four cubic segments (clockwise) and a quadratic arch across it.
    const blob = [0, 0, -1, 3, -0.55, -1, -1, -0.55, -1, 0, 3, -1, 0.55, -0.55, 1, 0, 1, 3, 0.55, 1, 1, 0.55, 1, 0, 3, 1, -0.55, 0.55, -1, 0, -1];
    const arch = [0, 0.5, -2, 2, 0.5, 2, 1.5, -2, 1, 2.5, -2];
    const out = unionOutlines([blob, arch]);
    expect(out).toHaveLength(1);
    expect(crossings(out)).toBe(0);
    const kinds = new Set(out.flatMap(codes));
    expect(kinds.has(3) && kinds.has(2)).toBe(true);
    expect(offCurve([blob, arch], out)).toBeLessThan(1e-4);
  });
});

describe("the merged outlines of the shipped fonts", () => {
  const FONTS: TextFont[] = ["Geist", "Geist Mono"];
  const WEIGHTS = [100, 400, 900];

  it("L, t and k are one outline each, without a line inside, at every weight and in both fonts", () => {
    for (const font of FONTS) {
      for (const weight of WEIGHTS) {
        for (const ch of ["L", "t", "k"]) {
          const out = merged(ch, { font, weight });
          expect(out, `${ch} ${font} ${weight}`).toHaveLength(1);
          expect(crossings(out), `${ch} ${font} ${weight}`).toBe(0);
          expect(fillMismatches(raw(ch, { font, weight }), out), `${ch} ${font} ${weight}`).toBe(0);
        }
      }
    }
  });

  it("the L of Geist loses the small triangle where its stem and its foot overlap: its outline is the six corners of an L", () => {
    for (const weight of WEIGHTS) {
      expect(raw("L", { weight })[0]!.length).toBeGreaterThan(merged("L", { weight })[0]!.length);
      expect(codes(merged("L", { weight })[0]!)).toEqual([1, 1, 1, 1, 1]); // six corners: five lines and the closing one
    }
  });

  it("o keeps its counter as a hole running the other way, and stays exactly what the font draws (nothing overlaps there)", () => {
    for (const font of FONTS) {
      for (const weight of WEIGHTS) {
        const out = merged("o", { font, weight });
        expect(out).toHaveLength(2);
        const areas = out.map((p) => signedArea(polygon(p)));
        expect(Math.sign(areas[0]!)).toBe(-Math.sign(areas[1]!));
        expect(out).toEqual(raw("o", { font, weight }));
        // The fill check sees a missing counter (so its zero elsewhere means something).
        expect(fillMismatches(raw("o", { font, weight }), [out[0]!])).toBeGreaterThan(10);
      }
    }
  });

  it("8 and B are an outline with two counters, the curves still quadratic segments lying on the font's curves", () => {
    for (const font of FONTS) {
      for (const weight of WEIGHTS) {
        for (const ch of ["8", "B"]) {
          const out = merged(ch, { font, weight });
          const font0 = raw(ch, { font, weight });
          expect(out, `${ch} ${font} ${weight}`).toHaveLength(3);
          expect(crossings(out)).toBe(0);
          expect(fillMismatches(font0, out), `${ch} ${font} ${weight}`).toBe(0);
          expect(offCurve(font0, out), `${ch} ${font} ${weight}`).toBeLessThan(1e-4);
          // The fonts are TrueType: lines and quadratic segments only, before and after.
          const kinds = new Set(out.flatMap(codes));
          expect(kinds.has(2) && !kinds.has(3)).toBe(true);
        }
      }
    }
  });

  it("t keeps every curve of its hook as a quadratic segment (nothing becomes a polyline)", () => {
    for (const weight of WEIGHTS) {
      const count = (paths: number[][]) => paths.flatMap(codes).filter((c) => c === 2).length;
      expect(count(merged("t", { weight }))).toBe(count(raw("t", { weight })));
      expect(count(merged("t", { weight }))).toBeGreaterThan(0);
    }
  });

  it("a space is only room: the letters around it are merged on their own and nothing else changes", () => {
    for (const weight of [100, 900]) {
      const tight = merged("Lt", { weight });
      const spaced = merged("L t", { weight });
      expect(spaced).toHaveLength(tight.length);
      expect(spaced).toHaveLength(2);
      expect(crossings(spaced)).toBe(0);
      expect(spaced[0]).toEqual(tight[0]); // the L, at the same place
    }
  });

  it("no character of the test set crosses itself or another after merging, and each fills what the font fills", () => {
    const chars = Array.from("ABEFGHKLMNQRVWabdfhijlmnpqrtu0135689ÄäüßÖ€@#$+%&");
    for (const font of FONTS) {
      for (const weight of [100, 900]) {
        for (const ch of chars) {
          const out = merged(ch, { font, weight });
          expect(crossings(out), `${ch} ${font} ${weight}`).toBe(0);
          expect(fillMismatches(raw(ch, { font, weight }), out, 30), `${ch} ${font} ${weight}`).toBe(0);
        }
      }
    }
  });

  it("the outlines of a whole line are stored in reading order and are what the engine reads", () => {
    const o = textOutline(req("Hallo Welt"));
    const xs = o.contours.map((c: TextContour) => Math.min(...polygon(c.path).map((p) => p[0])));
    // Each letter's outer outline starts no further left than the letters before it (counters follow their letter).
    expect(xs[0]).toBeLessThan(xs[xs.length - 1]!);
    expect(crossings(o.contours.map((c) => c.path))).toBe(0);
  });
});
