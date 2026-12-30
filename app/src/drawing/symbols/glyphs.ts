// The signs of geometrical tolerances, datums and surfaces as our own lines, so that they look the same on the screen and in every file and need no font. Places in mm
// of paper, y down. All signs follow the one height of the letters on the sheet.
import type { DrawingFrameSymbol, DrawingSurfaceSymbol } from "../../engine/generated/protocol.ts";
import type { FlatCurve, FlatPoint } from "../curves.ts";
import { lineCurve } from "../marks.ts";
import { TEXT_HEIGHT } from "../paper.ts";

export type ToleranceSign = DrawingFrameSymbol["sign"];

/** The signs a frame can carry, in the order they are offered: shape, profile, orientation, place, run-out. */
export const TOLERANCE_SIGNS = [
  "straightness",
  "flatness",
  "roundness",
  "cylindricity",
  "lineProfile",
  "surfaceProfile",
  "parallelism",
  "perpendicularity",
  "angularity",
  "position",
  "concentricity",
  "symmetry",
  "runout",
  "totalRunout",
] as const satisfies readonly ToleranceSign[];

export interface Glyph {
  readonly curves: readonly FlatCurve[];
  /** Filled shapes with straight sides. */
  readonly fills: readonly (readonly FlatPoint[])[];
}

const H = TEXT_HEIGHT;
/** The signs are drawn as wide as the strokes of the letters beside them, a tenth of their height; frames and leaders are thin lines. */
export const SIGN_WIDTH = TEXT_HEIGHT / 10;
/** The head of the arrow in a run-out sign: shorter and broader than that of a dimension, so that it is seen at this size. */
const HEAD = { length: 1.7, half: 0.5 };

const circle = (x: number, y: number, radius: number): FlatCurve => ({ kind: "circle", center: { x, y }, radius });
/** The upper half of a circle; an arc runs counter-clockwise for the eye, from its right end over the top to its left end. */
const upperHalf = (x: number, y: number, r: number): FlatCurve => ({ kind: "arc", center: { x, y }, radius: r, start: { x: x + r, y }, end: { x: x - r, y } });
const chain = (points: readonly (readonly [number, number])[], closed = false): FlatCurve[] => {
  const all = closed ? [...points, points[0]!] : points;
  return all.slice(1).map((p, i) => lineCurve(all[i]![0], all[i]![1], p[0], p[1]));
};

/** An arrow from `from` to `tip` with a filled head, as the signs for run-out have it. */
function arrow(from: FlatPoint, tip: FlatPoint): Glyph {
  const length = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const d = { x: (tip.x - from.x) / length, y: (tip.y - from.y) / length };
  const base = { x: tip.x - d.x * HEAD.length, y: tip.y - d.y * HEAD.length };
  const side = (k: number): FlatPoint => ({ x: base.x - d.y * k, y: base.y + d.x * k });
  return { curves: [lineCurve(from.x, from.y, base.x, base.y)], fills: [[tip, side(HEAD.half), side(-HEAD.half)]] };
}

/** The sign of a geometrical tolerance around the middle of its compartment. */
export function toleranceSign(sign: ToleranceSign, x: number, y: number): Glyph {
  const half = H / 2;
  const lines = (curves: readonly FlatCurve[]): Glyph => ({ curves, fills: [] });
  switch (sign) {
    case "straightness":
      return lines([lineCurve(x - 2.3, y, x + 2.3, y)]);
    case "flatness":
      return lines(chain([[x - 2.6, y + 1.3], [x - 1.1, y - 1.3], [x + 2.6, y - 1.3], [x + 1.1, y + 1.3]], true));
    case "roundness":
      return lines([circle(x, y, 1.6)]);
    case "cylindricity": {
      // Two lines that touch the circle from both sides, leaning 60 degrees.
      const r = 1.15, d = { x: 0.5, y: -Math.sqrt(3) / 2 }, n = { x: -d.y, y: d.x }, long = half / -d.y;
      const touching = [1, -1].map((side) => {
        const at = { x: x + side * r * n.x, y: y + side * r * n.y };
        return lineCurve(at.x - d.x * long, at.y - d.y * long, at.x + d.x * long, at.y + d.y * long);
      });
      return lines([circle(x, y, r), ...touching]);
    }
    case "lineProfile":
      return lines([upperHalf(x, y + 0.9, 1.9)]);
    case "surfaceProfile":
      return lines([upperHalf(x, y + 0.9, 1.9), lineCurve(x - 1.9, y + 0.9, x + 1.9, y + 0.9)]);
    case "parallelism": {
      const run = H / Math.sqrt(3);
      return lines([-1.75, -0.25].map((from) => lineCurve(x + from, y + half, x + from + run, y - half)));
    }
    case "perpendicularity":
      return lines([lineCurve(x - half, y + half, x + half, y + half), lineCurve(x, y + half, x, y - half)]);
    case "angularity": {
      const long = 4.2;
      return lines([lineCurve(x - 2.1, y + 1.2, x + 2.1, y + 1.2), lineCurve(x - 2.1, y + 1.2, x - 2.1 + long * (Math.sqrt(3) / 2), y + 1.2 - long / 2)]);
    }
    case "position":
      return lines([circle(x, y, 1.2), lineCurve(x - 2.1, y, x + 2.1, y), lineCurve(x, y - 2.1, x, y + 2.1)]);
    case "concentricity":
      return lines([circle(x, y, 1.75), circle(x, y, 0.85)]);
    case "symmetry":
      return lines([lineCurve(x - 1.5, y - 1.2, x + 1.5, y - 1.2), lineCurve(x - 2.4, y, x + 2.4, y), lineCurve(x - 1.5, y + 1.2, x + 1.5, y + 1.2)]);
    case "runout":
      return arrow({ x: x - half, y: y + half }, { x: x + half, y: y - half });
    case "totalRunout": {
      const feet = [x - 2.5, x - 0.1];
      const two = feet.map((from) => arrow({ x: from, y: y + half }, { x: from + 2.6, y: y - half }));
      return { curves: [...two.flatMap((g) => g.curves), lineCurve(feet[0]!, y + half, feet[1]!, y + half)], fills: two.flatMap((g) => g.fills) };
    }
  }
}

/** The signs that say how a feature lies to another one; they need a datum. */
export const NEEDS_DATUM: readonly ToleranceSign[] = ["parallelism", "perpendicularity", "angularity", "concentricity", "symmetry", "runout", "totalRunout"];
/** The signs that are about the shape of one feature alone. */
export const NO_DATUM: readonly ToleranceSign[] = ["straightness", "flatness", "roundness", "cylindricity"];

/** The triangle of a datum: its base on the line of the part, its tip `height` away along `out` (of length 1). */
export const DATUM_SIDE = H;
export const DATUM_HEIGHT = (H * Math.sqrt(3)) / 2;

export function datumTriangle(base: FlatPoint, out: FlatPoint): { readonly points: readonly FlatPoint[]; readonly apex: FlatPoint } {
  const half = DATUM_SIDE / 2, along = { x: -out.y, y: out.x };
  const apex = { x: base.x + out.x * DATUM_HEIGHT, y: base.y + out.y * DATUM_HEIGHT };
  return { points: [{ x: base.x + along.x * half, y: base.y + along.y * half }, { x: base.x - along.x * half, y: base.y - along.y * half }, apex], apex };
}

// The heights of the surface sign for this height of letters: the short leg to 1.4 letters, the long one to 3, both at 60 degrees to the surface.
export const SURFACE_LOW = 1.4 * H;
export const SURFACE_HIGH = 3 * H;
const TAN = Math.sqrt(3);
/** How far the sign reaches left of its tip, and where its text begins right of it. */
export const SURFACE_LEFT = SURFACE_LOW / TAN;
export const SURFACE_TEXT_AT = SURFACE_HIGH / TAN + 0.5;
/** The base line of the text below the top of the long leg. */
export const SURFACE_TEXT_DOWN = H + 1;

/** The tick with its tip at (x, y). `textWidth`: how wide the text is, for the bar above it. */
export function surfaceSign(x: number, y: number, symbol: Pick<DrawingSurfaceSymbol, "process" | "older">, textWidth: number): readonly FlatCurve[] {
  const short = { x: x - SURFACE_LEFT, y: y - SURFACE_LOW }, long = { x: x + SURFACE_HIGH / TAN, y: y - SURFACE_HIGH };
  const curves: FlatCurve[] = [lineCurve(short.x, short.y, x, y), lineCurve(x, y, long.x, long.y)];
  // Material has to come off: the triangle is closed. None may come off: a circle lies in it.
  if (symbol.process === "removed") curves.push(lineCurve(short.x, short.y, x + SURFACE_LEFT, short.y));
  if (symbol.process === "kept") {
    const side = 2 * SURFACE_LEFT, inner = side / (2 * TAN);
    curves.push(circle(x, y - SURFACE_LOW + inner, inner));
  }
  if (!symbol.older) curves.push(lineCurve(long.x, long.y, x + SURFACE_TEXT_AT + textWidth + 0.8, long.y));
  return curves;
}
