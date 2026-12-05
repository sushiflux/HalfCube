// The curves adds to the sketch layer: ellipse, B-spline, conic, text outlines and the arc of the sketch itself. Tessellation
// within the pixel tolerance of the true curve (checked against independent formulas), the scene they build, picking, the snap points
// (the axis ends of an ellipse, 25/50/75 % of an arc, none on splines and conics), the anchors of the new constraints and the graphics of
// the new dimensions.
import { describe, expect, it } from "vitest";
import type { SketchView } from "../../../app/src/model/editors.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { dragTargets, selectableId } from "../../../app/src/screens/sketch/select-tool.ts";
import { anchorOf } from "../../../app/src/screens/sketch/snap.ts";
import { hoverHit } from "../../../app/src/screens/sketch/tools.ts";
import { modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { DEFAULT_FOV_Y, type Lens } from "../../../app/src/viewport/camera.ts";
import { dashPasses, styleFromTheme } from "../../../app/src/viewport/style.ts";
import { constraintAnchors, dimensionAnchors } from "../../../app/src/viewport/sketch/anchors.ts";
import { CURVE_TOLERANCE_PX, MAX_SPAN_STEPS, polylineMiddle, spanSecondDerivativeBound, splineSpans, tessellateConic, textControlBox, tessellateEllipse, tessellateSpline, tessellateText, type SplineSpec } from "../../../app/src/viewport/sketch/curves.ts";
import { dimensionGraphic, dimensionGraphics } from "../../../app/src/viewport/sketch/dimensions.ts";
import { frameOfView, makeProjector, viewLookingOnto } from "../../../app/src/viewport/sketch/frame.ts";
import { fractionMarks, snapFractions } from "../../../app/src/viewport/sketch/fractions.ts";
import { nearestOnCurve, pickSketch, type PickContext } from "../../../app/src/viewport/sketch/pick.ts";
import { previewPolylines } from "../../../app/src/viewport/sketch/preview.ts";
import { buildScene, curveBox, curveLineKind, curvePolylines, curveSegments, isClosedCurve, lineKindOf, sketchExtent, type UV } from "../../../app/src/viewport/sketch/scene.ts";
import type { FractionSnap, SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };
const TWO_PI = Math.PI * 2;

// --- helpers ------------------------------------------------------------------------------------------------------------------

/** The distance from a point to the nearest segment of a polyline. */
function distanceToPolyline(p: UV, line: readonly UV[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!;
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const s = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    best = Math.min(best, Math.hypot(p[0] - (a[0] + dx * s), p[1] - (a[1] + dy * s)));
  }
  return best;
}

/** The largest distance of the true curve (sampled finely over t in [t0, t1]) from the polyline, mm. */
function maxDeviation(line: readonly UV[], curve: (t: number) => UV, t0: number, t1: number, samples = 4000): number {
  let worst = 0;
  for (let i = 0; i <= samples; i++) worst = Math.max(worst, distanceToPolyline(curve(t0 + ((t1 - t0) * i) / samples), line));
  return worst;
}

/** B-spline basis by the Cox-de Boor recursion on the flat knot vector: an implementation independent of the one under test. */
function basis(i: number, p: number, u: number, flat: readonly number[]): number {
  if (p === 0) return flat[i]! <= u && u < flat[i + 1]! ? 1 : 0;
  const d1 = flat[i + p]! - flat[i]!, d2 = flat[i + p + 1]! - flat[i + 1]!;
  return (d1 > 0 ? ((u - flat[i]!) / d1) * basis(i, p - 1, u, flat) : 0) + (d2 > 0 ? ((flat[i + p + 1]! - u) / d2) * basis(i + 1, p - 1, u, flat) : 0);
}

/** The point of a clamped spline at u by the textbook formula (the last parameter is taken just below the end). */
function clampedPoint(spec: SplineSpec, u: number): UV {
  const flat: number[] = [];
  spec.knots.forEach((k, i) => { for (let m = 0; m < spec.mults[i]!; m++) flat.push(k); });
  const end = spec.knots[spec.knots.length - 1]!;
  const uu = u >= end ? end - 1e-12 : u;
  let x = 0, y = 0;
  spec.poles.forEach((q, i) => {
    const b = basis(i, spec.degree, uu, flat);
    x += b * q[0]; y += b * q[1];
  });
  return [x, y];
}

const px = (tolMm: number, scale: number): number => tolMm * scale;

// --- tessellation: ellipse --------------------------------------------------------------------------------------------------

describe("the tessellation of an ellipse", () => {
  const ellipse = (c: UV, a: number, b: number, angle: number) => (t: number): UV => [
    c[0] + a * Math.cos(t) * Math.cos(angle) - b * Math.sin(t) * Math.sin(angle),
    c[1] + a * Math.cos(t) * Math.sin(angle) + b * Math.sin(t) * Math.cos(angle),
  ];

  it("stays within the tolerance of the true ellipse at every scale", () => {
    for (const [a, b, angle] of [[30, 15, 0.3], [60, 10, 0], [25, 24, 1.2]] as const) {
      for (const scale of [0.5, 2, 4, 16, 64]) {
        const line = tessellateEllipse([5, -3], a, b, angle, scale);
        const dev = maxDeviation(line, ellipse([5, -3], a, b, angle), 0, TWO_PI);
        expect(px(dev, scale), `a=${a} b=${b} at ${scale} px/mm`).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
      }
    }
  });

  it("is closed, starts at the end of the major axis and has the four axis ends as vertices", () => {
    const line = tessellateEllipse([10, 20], 30, 12, Math.PI / 6, 4);
    expect(line[0]).toEqual(line[line.length - 1]);
    const near = (p: UV, q: UV) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9;
    const cos = Math.cos(Math.PI / 6), sin = Math.sin(Math.PI / 6);
    expect(near(line[0]!, [10 + 30 * cos, 20 + 30 * sin])).toBe(true);
    for (const end of [[10 - 30 * cos, 20 - 30 * sin], [10 - 12 * sin, 20 + 12 * cos], [10 + 12 * sin, 20 - 12 * cos]] as UV[]) {
      expect(line.some((p) => near(p, end))).toBe(true);
    }
    // Counter-clockwise: the second vertex is on the minor-axis side of the first.
    const second = line[1]!;
    expect((second[0] - 10) * -sin + (second[1] - 20) * cos).toBeGreaterThan(0);
  });

  it("needs a number of segments that grows with the scale, and a multiple of four", () => {
    const counts = [2, 8, 32].map((scale) => tessellateEllipse([0, 0], 30, 15, 0, scale).length - 1);
    expect(counts[0]).toBeLessThan(counts[1]!);
    expect(counts[1]).toBeLessThan(counts[2]!);
    for (const n of counts) expect(n % 4).toBe(0);
  });

  it("draws a typical ellipse (60 x 30 mm at 4 px/mm) with about fifty segments", () => {
    expect(tessellateEllipse([0, 0], 30, 15, 0.3, 4).length - 1).toBeLessThanOrEqual(60);
  });
});

// --- tessellation: spline ---------------------------------------------------------------------------------------------------

describe("the tessellation of a B-spline", () => {
  /** Six poles, cubic, three spans: knots 0 1 2 3, multiplicities 4 1 1 4 (sum 10 = 6 + 3 + 1). */
  const open: SplineSpec = { degree: 3, poles: [[0, 0], [10, 30], [30, -10], [55, 25], [80, 5], [100, 40]], knots: [0, 1, 2, 3], mults: [4, 1, 1, 4], periodic: false };

  it("follows the textbook curve within the tolerance (independent Cox-de Boor evaluation)", () => {
    for (const scale of [1, 4, 16, 64]) {
      const line = tessellateSpline(open, scale);
      const dev = maxDeviation(line, (t) => clampedPoint(open, t), 0, 3, 1500);
      expect(px(dev, scale), `at ${scale} px/mm`).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
    }
  });

  it("starts at the first pole and ends at the last (a clamped spline)", () => {
    const line = tessellateSpline(open, 4);
    expect(line[0]).toEqual([0, 0]);
    expect(line[line.length - 1]![0]).toBeCloseTo(100, 9);
    expect(line[line.length - 1]![1]).toBeCloseTo(40, 9);
  });

  it("handles a single Bezier span, a quadratic one and a spline of degree five", () => {
    const bezier: SplineSpec = { degree: 3, poles: [[0, 0], [0, 40], [60, 40], [60, 0]], knots: [0, 1], mults: [4, 4], periodic: false };
    const line = tessellateSpline(bezier, 8);
    const at = (t: number): UV => {
      const u = 1 - t;
      return [3 * u * t * t * 60 + t * t * t * 60, 3 * u * u * t * 40 + 3 * u * t * t * 40];
    };
    expect(px(maxDeviation(line, at, 0, 1), 8)).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
    const quad: SplineSpec = { degree: 2, poles: [[0, 0], [20, 40], [40, 0]], knots: [0, 1], mults: [3, 3], periodic: false };
    const q = tessellateSpline(quad, 8);
    expect(px(maxDeviation(q, (t) => [40 * t, 80 * t * (1 - t)], 0, 1), 8)).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
    const five: SplineSpec = { degree: 5, poles: [[0, 0], [10, 20], [20, -10], [30, 25], [40, -5], [50, 15]], knots: [0, 1], mults: [6, 6], periodic: false };
    const f = tessellateSpline(five, 8);
    expect(f[0]).toEqual([0, 0]);
    expect(f[f.length - 1]![0]).toBeCloseTo(50, 9);
  });

  it("draws a straight spline (poles on a line) with one segment per span", () => {
    const straight: SplineSpec = { degree: 3, poles: [[0, 0], [10, 10], [20, 20], [30, 30]], knots: [0, 1], mults: [4, 4], periodic: false };
    expect(tessellateSpline(straight, 16)).toHaveLength(2);
  });

  it("runs a closed spline through its period: uniform cubic on a hexagon matches the textbook formula and closes", () => {
    const hex: UV[] = [0, 1, 2, 3, 4, 5].map((i) => [50 * Math.cos((i * TWO_PI) / 6), 50 * Math.sin((i * TWO_PI) / 6)]);
    const closed: SplineSpec = { degree: 3, poles: hex, knots: [0, 1, 2, 3, 4, 5, 6], mults: [1, 1, 1, 1, 1, 1, 1], periodic: true };
    const line = tessellateSpline(closed, 4);
    expect(Math.hypot(line[0]![0] - line[line.length - 1]![0], line[0]![1] - line[line.length - 1]![1])).toBeLessThan(1e-9);
    // The first span (u in [0, 1]) is shaped by the poles 0 to 3 (OCCT: first pole = flat knot index + 1 - multiplicity of the first knot).
    const uniform = (a: number, t: number): UV => {
      const w = [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
      let x = 0, y = 0;
      w.forEach((wt, k) => { const q = hex[(a + k) % 6]!; x += wt * q[0]; y += wt * q[1]; });
      return [x, y];
    };
    const spans = splineSpans(closed)!;
    expect(spans).toHaveLength(6);
    // Mid-span of every span lies on the textbook curve.
    for (let a = 0; a < 6; a++) {
      const want = uniform(a, 0.5);
      expect(distanceToPolyline(want, line)).toBeLessThan(CURVE_TOLERANCE_PX / 4 + 1e-9);
    }
    // Six-fold symmetry: the spans all start at the same distance from the centre.
    const radii = [0, 1, 2, 3, 4, 5].map((a) => Math.hypot(...uniform(a, 0)));
    for (const r of radii) expect(r).toBeCloseTo(radii[0]!, 9);
  });

  it("uses the multiplicity of the first knot of a closed spline for the poles of the first span", () => {
    // Quadratic closed spline with a doubled first knot: sum without the last = poles (5), first = last.
    const closed: SplineSpec = { degree: 2, poles: [[0, 0], [40, 0], [50, 30], [20, 50], [-10, 30]], knots: [0, 1, 2, 3, 4], mults: [2, 1, 1, 1, 2], periodic: true };
    const spans = splineSpans(closed)!;
    // Span of the knot 0: flat index of the last copy is 1, so the first pole is 1 + 1 - 2 = 0.
    expect(spans[0]!.poles[0]).toEqual([0, 0]);
    // Span of the knot 1 (flat index 2): the first pole is 2 + 1 - 2 = 1.
    expect(spans[1]!.poles[0]).toEqual([40, 0]);
    const line = tessellateSpline(closed, 4);
    expect(Math.hypot(line[0]![0] - line[line.length - 1]![0], line[0]![1] - line[line.length - 1]![1])).toBeLessThan(1e-9);
  });

  it("bounds the second derivative of every span (finite differences stay below the bound)", () => {
    const spans = splineSpans(open)!;
    spans.forEach((span, i) => {
      const bound = spanSecondDerivativeBound(span, 3);
      const h = 1e-3;
      for (let k = 1; k < 20; k++) {
        const u = i + k / 20;
        const a = clampedPoint(open, u - h), b = clampedPoint(open, u), c = clampedPoint(open, u + h);
        const second = Math.hypot((a[0] - 2 * b[0] + c[0]) / (h * h), (a[1] - 2 * b[1] + c[1]) / (h * h));
        expect(second).toBeLessThanOrEqual(bound * (1 + 1e-4) + 1e-6);
      }
    });
  });

  it("refuses data that is no spline: counts that do not add up, knots that do not increase, an open spline that is not clamped", () => {
    expect(tessellateSpline({ ...open, mults: [4, 1, 1, 3] })).toEqual([]);
    expect(tessellateSpline({ ...open, knots: [0, 1, 1, 3] })).toEqual([]);
    expect(tessellateSpline({ ...open, mults: [3, 1, 1, 5] })).toEqual([]);
    expect(tessellateSpline({ ...open, poles: [[0, 0]] })).toEqual([]);
    expect(tessellateSpline({ ...open, degree: 0 })).toEqual([]);
  });

  it("caps the segments of a span however far it is zoomed in", () => {
    const line = tessellateSpline(open, 1e9);
    expect(line.length - 1).toBeLessThanOrEqual(3 * MAX_SPAN_STEPS);
  });

  it("draws a typical fit spline (five points over 80 mm at 4 px/mm) with about fifty segments", () => {
    const fit: SplineSpec = { degree: 3, poles: [[0, 0], [6.6667, 8.5714], [20, 25.7143], [40, -12.8571], [60, 25.7143], [73.3333, 8.5714], [80, 0]], knots: [0, 25, 50, 75, 100], mults: [4, 1, 1, 1, 4], periodic: false };
    expect(tessellateSpline(fit, 4).length - 1).toBeLessThanOrEqual(60);
  });
});

// --- tessellation: conic ----------------------------------------------------------------------------------------------------

describe("the tessellation of a conic", () => {
  it("makes a circular quarter arc out of rho = w / (1 + w) with w = sqrt(2) / 2: every vertex on the circle, the chords within the tolerance", () => {
    const w = Math.SQRT1_2, rho = w / (1 + w);
    for (const scale of [1, 4, 16, 64]) {
      const line = tessellateConic([20, 0], [20, 20], [0, 20], rho, scale);
      for (const p of line) expect(Math.hypot(p[0], p[1])).toBeCloseTo(20, 9);
      expect(line[0]).toEqual([20, 0]);
      expect(line[line.length - 1]![0]).toBeCloseTo(0, 9);
      // The curve is the circle: its largest distance from the polyline is the sagitta of the segments.
      const dev = maxDeviation(line, (t) => [20 * Math.cos(t), 20 * Math.sin(t)], 0, Math.PI / 2);
      expect(px(dev, scale), `at ${scale} px/mm`).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
    }
  });

  it("makes a parabola of rho = 0.5: every vertex on it, the chords within the tolerance", () => {
    for (const scale of [1, 4, 16]) {
      const line = tessellateConic([0, 0], [20, 40], [40, 0], 0.5, scale);
      for (const p of line) expect(p[1]).toBeCloseTo((p[0] * (40 - p[0])) / 20, 9);
      const dev = maxDeviation(line, (t) => [40 * t, 80 * t * (1 - t)], 0, 1);
      expect(px(dev, scale), `at ${scale} px/mm`).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
    }
  });

  it("keeps a sharp hyperbola (rho near 1) within the tolerance as well", () => {
    const rho = 0.97, w = rho / (1 - rho);
    const at = (t: number): UV => {
      const b0 = (1 - t) ** 2, b1 = 2 * t * (1 - t) * w, b2 = t * t, sum = b0 + b1 + b2;
      return [(b1 * 20 + b2 * 40) / sum, (b1 * 40) / sum];
    };
    const line = tessellateConic([0, 0], [20, 40], [40, 0], rho, 8);
    expect(px(maxDeviation(line, at, 0, 1, 6000), 8)).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-6);
  });

  it("splits a conic at least once (a single chord through the middle would hide a curve)", () => {
    expect(tessellateConic([0, 0], [20, 40], [40, 0], 0.5, 0.01).length).toBeGreaterThanOrEqual(3);
  });
});

// --- tessellation: text -----------------------------------------------------------------------------------------------------

describe("the tessellation of text outlines", () => {
  /** A box with a rounded top: line, line, quadratic, line (closes back to the start). */
  const outline = [0, 0, 0, 1, 10, 0, 1, 10, 6, 2, 10, 12, 5, 12, 1, 0, 6];

  it("places an outline at the anchor along the baseline and across it (towards the left)", () => {
    const lines = tessellateText([5, 5], [0, 1], [[0, 0, 0, 1, 10, 0, 1, 10, 4, 1, 0, 4]], 4);
    // Text frame (x, y) -> sketch (5 - y, 5 + x) for a baseline pointing up.
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual([[5, 5], [5, 15], [1, 15], [1, 5], [5, 5]]);
  });

  it("flattens a quadratic Bezier within the tolerance and ends every outline on its start", () => {
    for (const scale of [1, 4, 16]) {
      const [line] = tessellateText([0, 0], [1, 0], [outline], scale);
      expect(line![0]).toEqual(line![line!.length - 1]);
      const curve = (t: number): UV => [(1 - t) ** 2 * 10 + 2 * (1 - t) * t * 10 + t * t * 5, (1 - t) ** 2 * 6 + 2 * (1 - t) * t * 12 + t * t * 12];
      // The curved piece: every point of it lies within the tolerance of the polyline.
      expect(px(maxDeviation(line!, curve, 0, 1, 600), scale)).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
    }
  });

  it("flattens a cubic Bezier within the tolerance", () => {
    const path = [0, 0, 0, 3, 20, 0, 40, 30, 60, 30, 3, 20, 40, 40, 10, 0, 0, 1, 0, 0];
    for (const scale of [1, 4, 16]) {
      const [line] = tessellateText([0, 0], [1, 0], [path], scale);
      // The first Bezier runs from (0, 0) via (20, 0) and (40, 30) to (60, 30): checked as its own piece, then the second.
      const first = (t: number): UV => {
        const u = 1 - t;
        const b = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
        return [b[1]! * 20 + b[2]! * 40 + b[3]! * 60, b[2]! * 30 + b[3]! * 30];
      };
      expect(px(maxDeviation(line!, first, 0, 1, 600), scale)).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
    }
  });

  it("stops an outline at a malformed segment instead of drawing nonsense, and drops an outline of one point", () => {
    const lines = tessellateText([0, 0], [1, 0], [[0, 0, 0, 1, 10, 0, 1, 10], [0, 1, 1], [0, 0, 0, 1, 5, 0, 1, 5, 5, 1, Number.NaN, 5, 1, 0, 5]], 4);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual([[0, 0], [10, 0], [0, 0]]);
    // The outline that breaks at the number that is not finite keeps what came before it, closed.
    expect(lines[1]).toEqual([[0, 0], [5, 0], [5, 5], [0, 0]]);
  });

  it("makes a few dozen segments for a letter and keeps every outline of a text as its own polyline", () => {
    const ring = (r: number): number[] => {
      const p: number[] = [0, r, 0];
      for (let i = 1; i <= 8; i++) {
        const a0 = ((i - 1) / 8) * TWO_PI, a1 = (i / 8) * TWO_PI, am = (a0 + a1) / 2;
        const k = r / Math.cos((a1 - a0) / 2);
        p.push(2, k * Math.cos(am), k * Math.sin(am), r * Math.cos(a1), r * Math.sin(a1));
      }
      return p;
    };
    const lines = tessellateText([0, 0], [1, 0], [ring(4), ring(2.5)], 4);
    expect(lines).toHaveLength(2);
    expect(lines.reduce((n, l) => n + l.length - 1, 0)).toBeLessThanOrEqual(60);
  });
});

describe("the box of the control points of a text", () => {
  it("lies around the outlines in sketch coordinates, without tessellating them", () => {
    const box = textControlBox([10, 20], [0, 1], [[0, 0, 0, 1, 8, 0, 2, 4, 14, 8, 10]]);
    // Text frame (x, y) -> sketch (10 - y, 20 + x): the points (0,0), (8,0), control (4,14), (8,10).
    expect(box).toEqual({ min: [-4, 20], max: [10, 28] });
    expect(textControlBox([0, 0], [1, 0], [])).toBeNull();
  });
});

describe("the middle of a polyline", () => {
  it("is halfway along it by length, with the direction there", () => {
    const m = polylineMiddle([[0, 0], [10, 0], [10, 30]])!;
    expect(m.at).toEqual([10, 10]);
    expect(m.tangent).toEqual([0, 1]);
    expect(polylineMiddle([[1, 1], [1, 1]])).toBeNull();
  });
});

// --- the scene --------------------------------------------------------------------------------------------------------------

/** A sketch with one of everything: an arc, an ellipse, a spline, a conic, a text and a centre line. */
function curvesView(): SketchView {
  const base = rectangleView({ withDimensions: false });
  const pt = (id: string, x: number, y: number) => ({ id, x, y, state: "under" as const });
  return {
    ...base,
    points: [
      pt("p1", 0, 0), pt("p2", 20, 0), pt("p3", 0, 20),                                           // arc r1: centre, start, end
      pt("p4", 100, 50), pt("p5", 130, 50), pt("p6", 100, 65),                                    // ellipse e1: centre, major end, minor end
      pt("p7", 0, 60), pt("p8", 10, 90), pt("p9", 30, 50), pt("p10", 50, 85), pt("p11", 70, 60),  // spline n1: five poles
      pt("p12", 150, 0), pt("p13", 170, 40), pt("p14", 190, 0),                                   // conic o1: start, apex, end
      pt("p15", 0, -40), pt("p16", 40, -40),                                                      // text t1: anchor, direction
      pt("p17", -30, 0), pt("p18", -30, 40),                                                      // centre line
    ],
    lines: [{ id: "l1", p1: "p17", p2: "p18", construction: true, role: "centerline", state: "under" }],
    circles: [],
    arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false, state: "under" }],
    ellipses: [{ id: "e1", center: "p4", majorEnd: "p5", minorEnd: "p6", construction: false, state: "full" }],
    splines: [{ id: "n1", degree: 3, poles: ["p7", "p8", "p9", "p10", "p11"], knots: [0, 1, 2], mults: [4, 1, 4], construction: false, state: "over" }],
    conics: [{ id: "o1", start: "p12", apex: "p13", end: "p14", rho: { value: 0.5 }, construction: true, state: "under" }],
    texts: [{
      id: "t1", text: "H", font: "Geist", weight: 400, height: { value: 10, unit: "mm" }, anchor: "p15", direction: "p16", advance: 40, construction: false, state: "under",
      contours: [{ path: [0, 0, 0, 1, 8, 0, 1, 8, 10, 1, 0, 10] }, { path: [0, 12, 0, 1, 20, 0, 1, 20, 10, 1, 12, 10] }],
    }],
    constraints: [],
    dimensions: [],
    profiles: [],
  } as unknown as SketchView;
}

function contextOf(view: SketchView, target: [number, number, number] = [60, 20, 0], distance = 320) {
  const frame = frameOfView(view);
  const looking = viewLookingOnto(frame, { target, azimuth: 0, elevation: 0, distance }, target);
  const projector = makeProjector(looking, lens, frame);
  const scene = buildScene(view);
  const ctx: PickContext = { scene, dimensions: dimensionGraphics(view.dimensions, scene, projector.mmPerPx), profiles: view.profiles, projector };
  return { ctx, scene, projector, screen: (u: number, v: number) => projector.toScreen(u, v)! };
}

describe("the scene of a sketch with the new curves", () => {
  const view = curvesView();
  const scene = buildScene(view);

  it("has every curve once, in drawing order, with the data of its curve", () => {
    expect(scene.curves.map((c) => `${c.type}:${c.id}`)).toEqual(["line:l1", "arc:r1", "ellipse:e1", "spline:n1", "conic:o1", "text:t1"]);
    const arc = scene.curveById.get("r1")!;
    if (arc.type !== "arc") throw new Error("not an arc");
    expect(arc).toMatchObject({ c: [0, 0], r: 20 });
    expect(arc.projected).toBeUndefined();
    expect(arc.start).toBeCloseTo(0, 12);
    expect(arc.end).toBeCloseTo(Math.PI / 2, 12);
    expect(scene.curveById.get("e1")).toMatchObject({ type: "ellipse", c: [100, 50], a: 30, b: 15, angle: 0, state: "full" });
    expect(scene.curveById.get("n1")).toMatchObject({ type: "spline", degree: 3, periodic: false, state: "over" });
    expect(scene.curveById.get("o1")).toMatchObject({ type: "conic", start: [150, 0], apex: [170, 40], end: [190, 0], rho: 0.5, construction: true });
    expect(scene.curveById.get("t1")).toMatchObject({ type: "text", anchor: [0, -40], along: [1, 0] });
  });

  it("does not show, pick or snap to the inner poles of a fit point spline, but keeps them for the curve", () => {
    const fitView = { ...view, splines: [{ ...view.splines[0]!, fit: [{ point: "p7", knot: 0 }, { point: "p9", knot: 1 }, { point: "p11", knot: 2 }] }] } as SketchView;
    const fitScene = buildScene(fitView);
    expect(fitScene.points.map((q) => q.id)).not.toContain("p8");
    expect(fitScene.points.map((q) => q.id)).not.toContain("p10");
    expect(fitScene.points.map((q) => q.id)).toEqual(expect.arrayContaining(["p7", "p9", "p11"]));
    expect(fitScene.pointById.has("p8")).toBe(true);
    expect(fitScene.curveById.get("n1")).toMatchObject({ type: "spline" });
    // A control point spline shows all its poles.
    expect(scene.points.map((q) => q.id)).toEqual(expect.arrayContaining(["p8", "p10"]));
    const c = contextOf(fitView);
    const at = c.screen(10, 90);
    expect(pickSketch(c.ctx, at.x, at.y)).not.toMatchObject({ kind: "point" });
  });

  it("leaves a curve out whose points are missing instead of throwing", () => {
    const broken = { ...view, ellipses: [{ id: "e9", center: "p4", majorEnd: "nope", minorEnd: "p6", construction: false, state: "under" }] } as unknown as SketchView;
    expect(buildScene(broken).curveById.has("e9")).toBe(false);
  });

  it("draws a centre line in its own line kind, dash-dot, and every other kind as before", () => {
    expect(lineKindOf(scene.curveById.get("l1")!)).toBe("centre");
    expect(curveLineKind(true, "under", false, true)).toBe("centre");
    expect(curveLineKind(true, "under", true, true)).toBe("projected");
    expect(lineKindOf(scene.curveById.get("o1")!)).toBe("construction");
    expect(lineKindOf(scene.curveById.get("e1")!)).toBe("sketchFull");
    expect(lineKindOf(scene.curveById.get("n1")!)).toBe("sketchOver");
    const kinds = curveSegments(frameOfView(view), scene).map((s) => s.kind);
    expect(kinds).toEqual(["construction", "centre", "sketchUnder", "sketchFull", "sketchOver"]);
  });

  it("gives every curve segments owned by its index, a text one polyline per outline", () => {
    const groups = curveSegments(frameOfView(view), scene, 4);
    const owners = new Set(groups.flatMap((g) => [...g.buffers.owners]));
    expect([...owners].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    const text = scene.curves.findIndex((c) => c.type === "text");
    const under = groups.find((g) => g.kind === "sketchUnder")!;
    // Two outlines of 4 segments each (closed boxes of four points) and no segment that joins them.
    const ownSegments = [...under.buffers.owners].filter((o) => o === text).length;
    expect(ownSegments).toBe(8);
    expect(curvePolylines(scene.curveById.get("t1")!, 4)).toHaveLength(2);
  });

  it("knows which curves are closed", () => {
    expect(["e1", "t1"].every((id) => isClosedCurve(scene.curveById.get(id)!))).toBe(true);
    expect(["l1", "r1", "n1", "o1"].some((id) => isClosedCurve(scene.curveById.get(id)!))).toBe(false);
    expect(isClosedCurve({ ...(scene.curveById.get("n1") as object), periodic: true } as never)).toBe(true);
  });

  it("frames the new curves: the exact box of a rotated ellipse, the outlines of a text", () => {
    const rotated = { id: "e", type: "ellipse", construction: false, state: "under", c: [0, 0], a: 30, b: 10, angle: Math.PI / 2 } as const;
    const box = curveBox(rotated)!;
    expect(box.min[0]).toBeCloseTo(-10, 9);
    expect(box.max[1]).toBeCloseTo(30, 9);
    const extent = sketchExtent(scene)!;
    // The text reaches 10 mm above its baseline at y = -40 and 20 mm along it.
    expect(extent.min[1]).toBeLessThanOrEqual(-40);
    expect(extent.max[0]).toBeGreaterThanOrEqual(130);
  });
});

describe("the preview of the new curves", () => {
  it("makes polylines of arcs, ellipses and sampled polylines, closed where they are", () => {
    const { solid, construction } = previewPolylines({
      arcs: [{ c: [0, 0], r: 10, start: 0, end: Math.PI / 2 }],
      ellipses: [{ c: [0, 0], a: 20, b: 10, angle: 0, construction: true }],
      polylines: [{ points: [[0, 0], [10, 0], [10, 10]], closed: true }, { points: [[0, 0]] }],
    }, 4);
    expect(solid).toHaveLength(2);
    expect(solid[0]![0]![0]).toBeCloseTo(10, 9);
    expect(solid[1]).toEqual([[0, 0], [10, 0], [10, 10], [0, 0]]);
    expect(construction).toHaveLength(1);
    expect(construction[0]![0]).toEqual(construction[0]![construction[0]!.length - 1]);
  });

  it("keeps the rubber band of a centre line apart, to be drawn dash-dot", () => {
    const { solid, construction, centre } = previewPolylines({ lines: [{ a: [0, 0], b: [1, 0] }, { a: [0, 1], b: [1, 1], construction: true }, { a: [0, 2], b: [1, 2], construction: true, centerline: true }] });
    expect([solid.length, construction.length, centre.length]).toEqual([1, 1, 1]);
    expect(centre[0]).toEqual([[0, 2], [1, 2]]);
  });
});

// --- picking ----------------------------------------------------------------------------------------------------------------

describe("picking the new curves", () => {
  const view = curvesView();
  const { ctx, screen, projector } = contextOf(view);

  it("picks an arc of the sketch itself, as its own hit kind with its id and the point on the arc", () => {
    const on = screen(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    const hit = pickSketch(ctx, on.x + 1, on.y + 1);
    expect(hit).toMatchObject({ kind: "arc", id: "r1" });
    if (hit?.kind !== "arc") return;
    expect(Math.hypot(hit.u, hit.v)).toBeCloseTo(20, 1);
    // The rest of the circle is not the arc.
    const off = screen(-20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    expect(pickSketch(ctx, off.x, off.y)).toBeNull();
  });

  it("picks an ellipse on its outline at the major and minor ends and between", () => {
    for (const [u, v] of [[100 + 30 * Math.cos(0.7), 50 + 15 * Math.sin(0.7)], [100 + 30 * Math.cos(2.2), 50 + 15 * Math.sin(2.2)], [100 + 30 * Math.cos(4.4), 50 + 15 * Math.sin(4.4)]] as const) {
      const s = screen(u, v);
      expect(pickSketch(ctx, s.x + 2, s.y - 2), `${u},${v}`).toMatchObject({ kind: "ellipse", id: "e1" });
    }
    // Inside the ellipse (away from its centre point) there is nothing to pick.
    const inside = screen(112, 56);
    expect(pickSketch(ctx, inside.x, inside.y)).toBeNull();
  });

  it("picks a spline, a conic and a text outline", () => {
    // The spline at its middle parameter (poles 0..4, cubic, two spans): the point of the curve at u = 1.
    const spline = tessellateSpline({ degree: 3, poles: [[0, 60], [10, 90], [30, 50], [50, 85], [70, 60]], knots: [0, 1, 2], mults: [4, 1, 4], periodic: false }, 4);
    const onSpline = spline[Math.floor(spline.length / 2)]!;
    const s1 = screen(onSpline[0], onSpline[1]);
    expect(pickSketch(ctx, s1.x, s1.y + 1)).toMatchObject({ kind: "spline", id: "n1" });
    const conicPoint = tessellateConic([150, 0], [170, 40], [190, 0], 0.5, 4)[4]!;
    const s2 = screen(conicPoint[0], conicPoint[1]);
    expect(pickSketch(ctx, s2.x + 1, s2.y)).toMatchObject({ kind: "conic", id: "o1" });
    // The outline of the first letter bar: its left edge at x = 0 of the text frame (anchor (0, -40)), halfway up.
    const s3 = screen(0, -40 + 5);
    const hit = pickSketch(ctx, s3.x + 1, s3.y);
    expect(hit).toMatchObject({ kind: "text", id: "t1" });
    // Not inside the letter, not beside it.
    const inside = screen(4, -35);
    expect(pickSketch(ctx, inside.x, inside.y)).toBeNull();
  });

  it("answers the nearest point of the curve for a pointer next to it, and nothing for a pointer far away", () => {
    const scene = ctx.scene;
    const e = scene.curveById.get("e1")!;
    const s = screen(130, 50);
    const near = nearestOnCurve(e, projector, s.x + 3, s.y, 6)!;
    expect(near.distance).toBeCloseTo(3, 0);
    expect(near.u).toBeCloseTo(130, 0);
    const far = screen(100, 50);
    expect(nearestOnCurve(e, projector, far.x, far.y + 400, 6)).toBeNull();
  });

  it("keeps a projected arc out of the picks of arcs of the sketch (its id)", () => {
    const v: SketchView = {
      ...curvesView(),
      projected: { points: [{ id: "@center:f:r", x: 0, y: 0 }, { id: "@vertex:f:a", x: 30, y: 0 }, { id: "@vertex:f:b", x: 0, y: 30 }], lines: [], circles: [], arcs: [{ id: "@edge:f:r", center: "@center:f:r", start: "@vertex:f:a", end: "@vertex:f:b", radius: 30 }] },
    };
    const c = contextOf(v);
    const s = c.screen(30 * Math.SQRT1_2, 30 * Math.SQRT1_2);
    expect(pickSketch(c.ctx, s.x, s.y)).toMatchObject({ kind: "arc", id: "@edge:f:r" });
  });
});

// --- snap points ------------------------------------------------------------------------------------------------------------

describe("the snap points of the new curves", () => {
  const view = curvesView();
  const scene = buildScene(view);

  it("an ellipse has the four ends of its axes, counter-clockwise from the major end", () => {
    const marks = fractionMarks(scene.curveById.get("e1")!);
    expect(marks).toHaveLength(4);
    const want = [[130, 50], [100, 65], [70, 50], [100, 35]];
    marks.forEach((m, i) => { expect(m.u).toBeCloseTo(want[i]![0]!, 9); expect(m.v).toBeCloseTo(want[i]![1]!, 9); });
    const rotated = fractionMarks({ id: "x", type: "ellipse", construction: false, state: "under", c: [0, 0], a: 20, b: 10, angle: Math.PI / 2 });
    expect(rotated[0]!.u).toBeCloseTo(0, 9);
    expect(rotated[0]!.v).toBeCloseTo(20, 9);
    expect(rotated[1]!.u).toBeCloseTo(-10, 9);
  });

  it("an arc of the sketch itself has 25, 50 and 75 % of its length", () => {
    const marks = fractionMarks(scene.curveById.get("r1")!);
    expect(marks).toHaveLength(3);
    const quarter = Math.PI / 2;
    marks.forEach((m, i) => {
      const a = quarter * [0.25, 0.5, 0.75][i]!;
      expect(m.u).toBeCloseTo(20 * Math.cos(a), 9);
      expect(m.v).toBeCloseTo(20 * Math.sin(a), 9);
    });
  });

  it("a spline, a conic and a text have none (no snap points on them)", () => {
    for (const id of ["n1", "o1", "t1"]) expect(fractionMarks(scene.curveById.get(id)!), `${id}`).toEqual([]);
  });

  it("offers the marks of an ellipse near it and takes the one within the pixel tolerance of the pointer", () => {
    // An ellipse alone, so its axis end under the pointer is not an existing point.
    const alone: SketchView = { ...curvesView(), points: [{ id: "p4", x: 100, y: 50, state: "under" }, { id: "p5", x: 130, y: 50, state: "under" }, { id: "p6", x: 100, y: 65, state: "under" }], lines: [], arcs: [], splines: [], conics: [], texts: [] };
    const c = contextOf(alone, [100, 50, 0], 160);
    // The minor end and major end are points, so only the two on the far side are marks; the pointer by the left end takes it.
    const left = c.screen(70, 50);
    const snap = snapFractions({ scene: c.scene, projector: c.projector }, left.x + 3, left.y + 2);
    expect(snap).toMatchObject({ curve: "e1", kind: "ellipse" });
    expect(snap!.marks).toHaveLength(2);
    expect(snap!.active).not.toBeNull();
    expect(snap!.active!.u).toBeCloseTo(70, 6);
    // The pointer near the curve but away from the marks: marks shown, none active.
    const away = c.screen(100 + 30 * Math.cos(1.2), 50 + 15 * Math.sin(1.2));
    const quiet = snapFractions({ scene: c.scene, projector: c.projector }, away.x + 2, away.y - 1);
    expect(quiet?.marks).toHaveLength(2);
    expect(quiet?.active).toBeNull();
  });

  it("offers nothing near a spline or a conic", () => {
    const c = contextOf(view, [60, 60, 0], 200);
    const spline = tessellateSpline({ degree: 3, poles: [[0, 60], [10, 90], [30, 50], [50, 85], [70, 60]], knots: [0, 1, 2], mults: [4, 1, 4], periodic: false }, 4);
    const at = spline[Math.floor(spline.length / 3)]!;
    const s = c.screen(at[0], at[1]);
    expect(snapFractions({ scene: c.scene, projector: c.projector }, s.x, s.y + 2)).toBeNull();
  });
});

// --- the anchors of the new constraints -------------------------------------------------------------------------------------

describe("the places of the glyphs of the new constraints", () => {
  const view = curvesView();
  const { scene, projector } = contextOf(view, [60, 20, 0], 360);
  const bounds = { width: lens.width, height: lens.height };
  const constraint = (id: string, kind: string, refs: string[]) => ({ id, kind, refs, state: "ok" as const });
  const placed = (list: ReturnType<typeof constraint>[]) => constraintAnchors(list as never, scene, [], projector, bounds);

  it("puts a tangent glyph where the curves touch (they share an end), near that point", () => {
    // The arc ends at (0, 20); a line from there is tangent to it.
    const lineScene = buildScene({ ...view, points: [...view.points, { id: "p20", x: 0, y: 20, state: "under" }, { id: "p21", x: -30, y: 20, state: "under" }], lines: [...view.lines, { id: "l2", p1: "p20", p2: "p21", construction: false, state: "under" }] } as unknown as SketchView);
    const out = constraintAnchors([constraint("k1", "tangent", ["r1", "l2"])] as never, lineScene, [], projector, bounds);
    expect(out).toHaveLength(1);
    const touch = projector.toScreen(0, 20)!;
    expect(Math.hypot(out[0]!.x - touch.x, out[0]!.y - touch.y)).toBeLessThan(40);
  });

  it("puts a tangent glyph of a line and a circle at the foot of the centre on the line when they share no end", () => {
    const sc = buildScene({ ...view, points: [...view.points, { id: "p20", x: -100, y: 30, state: "under" }, { id: "p21", x: 100, y: 30, state: "under" }, { id: "p22", x: 0, y: 0, state: "under" }], lines: [{ id: "l2", p1: "p20", p2: "p21", construction: false, state: "under" }], circles: [{ id: "c1", center: "p22", radius: 30, construction: false, state: "under" }] } as unknown as SketchView);
    const out = constraintAnchors([constraint("k1", "tangent", ["c1", "l2"])] as never, sc, [], projector, bounds);
    const foot = projector.toScreen(0, 30)!;
    expect(Math.hypot(out[0]!.x - foot.x, out[0]!.y - foot.y)).toBeLessThan(40);
  });

  it("keeps the tangent glyph of a line and a circle out of the circle: pushed away from its centre, across the line", () => {
    const sc = buildScene({ ...view, points: [...view.points, { id: "p20", x: -100, y: 30, state: "under" }, { id: "p21", x: 100, y: 30, state: "under" }, { id: "p22", x: 0, y: 0, state: "under" }], lines: [{ id: "l2", p1: "p20", p2: "p21", construction: false, state: "under" }], circles: [{ id: "c1", center: "p22", radius: 30, construction: false, state: "under" }] } as unknown as SketchView);
    const out = constraintAnchors([constraint("k1", "tangent", ["c1", "l2"])] as never, sc, [], projector, bounds);
    const centre = projector.toScreen(0, 0)!, foot = projector.toScreen(0, 30)!;
    const away = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);
    expect(away(out[0]!)).toBeGreaterThan(away(foot) + 10);
  });

  it("puts the concentric glyph outside the larger of the two curves, not into the rings", () => {
    const sc = buildScene({ ...view, points: [...view.points, { id: "p22", x: 0, y: 0, state: "under" }], circles: [{ id: "c1", center: "p22", radius: 10, construction: false, state: "under" }, { id: "c2", center: "p22", radius: 30, construction: false, state: "under" }] } as unknown as SketchView);
    const out = constraintAnchors([constraint("k1", "concentric", ["c1", "c2"])] as never, sc, [], projector, bounds);
    expect(out).toHaveLength(1);
    const centre = projector.toScreen(0, 0)!, rim = projector.toScreen(30, 0)!;
    const radiusPx = Math.hypot(rim.x - centre.x, rim.y - centre.y);
    expect(Math.hypot(out[0]!.x - centre.x, out[0]!.y - centre.y)).toBeGreaterThan(radiusPx);
  });

  it("gives midpoint, concentric, collinear and symmetric glyphs places, collinear two like parallel", () => {
    const out = placed([
      constraint("k1", "midpoint", ["p1", "r1"]),
      constraint("k2", "concentric", ["r1", "e1"]),
      constraint("k3", "symmetric", ["p2", "p3", "l1"]),
    ]);
    // Symmetry has one glyph on each of the two mirrored elements.
    expect(out.map((a) => a.id)).toEqual(["k1", "k2", "k3", "k3#2"]);
    const sc = buildScene({ ...view, points: [...view.points, { id: "p20", x: 0, y: 100, state: "under" }, { id: "p21", x: 40, y: 100, state: "under" }, { id: "p22", x: 0, y: 120, state: "under" }, { id: "p23", x: 40, y: 120, state: "under" }], lines: [{ id: "l2", p1: "p20", p2: "p21", construction: false, state: "under" }, { id: "l3", p1: "p22", p2: "p23", construction: false, state: "under" }] } as unknown as SketchView);
    const col = constraintAnchors([constraint("k4", "collinear", ["l2", "l3"])] as never, sc, [], projector, bounds);
    expect(col.map((a) => a.id)).toEqual(["k4", "k4#2"]);
  });

  it("puts a symmetric glyph beside each of the two symmetric points (the second one is named k#2)", () => {
    const out = placed([constraint("k3", "symmetric", ["p2", "p3", "l1"])]);
    expect(out.map((a) => a.id)).toEqual(["k3", "k3#2"]);
    for (const [glyph, point] of [[out[0]!, [20, 0]], [out[1]!, [0, 20]]] as const) {
      const at = projector.toScreen(point[0], point[1])!;
      expect(Math.hypot(glyph.x - at.x, glyph.y - at.y)).toBeLessThan(40);
    }
  });

  it("gives every curve kind a place for a glyph (equal, parallel on arcs, ellipses, splines and conics) and none for a text", () => {
    const out = placed([
      constraint("k1", "equal", ["r1", "e1"]),
      constraint("k2", "equal", ["n1", "o1"]),
      constraint("k3", "fix", ["t1"]),
    ]);
    expect(out.map((a) => a.id)).toEqual(["k1", "k1#2", "k2", "k2#2"]);
    for (const a of out) expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
  });

  it("is deterministic: the same sketch and camera give the same places", () => {
    const list = [constraint("k1", "midpoint", ["p1", "r1"]), constraint("k2", "concentric", ["r1", "e1"])];
    expect(placed(list)).toEqual(placed(list));
  });
});

// --- the new dimensions -----------------------------------------------------------------------------------------------------

describe("the graphics of the new dimensions", () => {
  const view = curvesView();
  const scene = buildScene(view);
  const mm = 0.25;
  const dim = (kind: string, refs: string[], label: { x: number; y: number }, extra: object = {}) => ({ id: "d1", kind, refs, value: { value: 1, unit: "mm" }, driving: true, label, state: "ok", ...extra }) as never;

  it("draws the length of an arc as an arc through the label with an arrowhead at each end and two extension lines", () => {
    // Arc r1: centre (0, 0), radius 20, from 0 to 90 degrees; the label 12 mm outside the arc at 45 degrees.
    const R = 32;
    const g = dimensionGraphic(dim("arcLength", ["r1"], { x: R * Math.SQRT1_2, y: R * Math.SQRT1_2 }), scene, mm)!;
    expect(g.arrows).toHaveLength(2);
    for (const a of g.arrows) expect(Math.hypot(a.tip[0], a.tip[1])).toBeCloseTo(R, 9);
    expect(g.arrows[0]!.tip[0]).toBeCloseTo(R, 9);
    expect(g.arrows[1]!.tip[1]).toBeCloseTo(R, 9);
    // Two extension lines (along the ends, from the arc outwards) and the dimension arc (concentric, on radius R).
    const radial = g.segments.filter((s) => Math.abs(Math.hypot(s[0][0], s[0][1]) - R) > 1e-6);
    expect(radial).toHaveLength(2);
    for (const s of radial) expect(Math.hypot(s[0][0], s[0][1])).toBeGreaterThan(20);
    const arcPart = g.segments.filter((s) => Math.abs(Math.hypot(s[0][0], s[0][1]) - R) <= 1e-6);
    expect(arcPart.length).toBeGreaterThan(8);
    expect(g.label).toEqual([R * Math.SQRT1_2, R * Math.SQRT1_2]);
    // The arrowheads point inwards along the dimension arc.
    expect(g.arrows[0]!.back[1]).toBeGreaterThan(0);
    expect(g.arrows[1]!.back[0]).toBeGreaterThan(0);
  });

  it("reaches the dimension arc out to a label beyond an end of the arc", () => {
    const g = dimensionGraphic(dim("arcLength", ["r1"], { x: 32 * Math.cos(-0.5), y: 32 * Math.sin(-0.5) }), scene, mm)!;
    const angles = g.segments.filter((s) => Math.abs(Math.hypot(s[0][0], s[0][1]) - 32) < 1e-6).flatMap((s) => [Math.atan2(s[0][1], s[0][0]), Math.atan2(s[1][1], s[1][0])]);
    expect(Math.min(...angles)).toBeLessThanOrEqual(-0.5 + 1e-6);
  });

  it("puts the arrowheads of a short arc outside", () => {
    const tiny = buildScene({ ...view, points: view.points.map((p) => (p.id === "p3" ? { ...p, x: 20 * Math.cos(0.02), y: 20 * Math.sin(0.02) } : p)) });
    const g = dimensionGraphic(dim("arcLength", ["r1"], { x: 26, y: 0 }), tiny, 0.5)!;
    // Outside: the arrowheads' bodies run away from each other along the dimension arc (the first one back along negative angles).
    expect(g.arrows[0]!.back[1]).toBeLessThan(0);
    expect(g.arrows[1]!.back[1]).toBeGreaterThan(0);
  });

  it("draws the radius and the diameter of an arc as those of the circle it lies on, but not of a projected arc", () => {
    const radius = dimensionGraphic(dim("radius", ["r1"], { x: 0.7 * 20, y: 0.7 * 20 }), scene, mm);
    expect(radius?.arrows).toHaveLength(1);
    expect(Math.hypot(radius!.arrows[0]!.tip[0], radius!.arrows[0]!.tip[1])).toBeCloseTo(20, 9);
    const diameter = dimensionGraphic(dim("diameter", ["r1"], { x: 0.7, y: 0.7 }), scene, mm);
    expect(diameter?.arrows).toHaveLength(2);
    const faced = buildScene({ ...view, projected: { points: [{ id: "@c", x: 0, y: 0 }, { id: "@s", x: 10, y: 0 }, { id: "@e", x: 0, y: 10 }], lines: [], circles: [], arcs: [{ id: "@edge:f:r", center: "@c", start: "@s", end: "@e", radius: 10 }] } });
    expect(dimensionGraphic(dim("radius", ["@edge:f:r"], { x: 5, y: 5 }), faced, mm)).toBeNull();
    expect(dimensionGraphic(dim("arcLength", ["@edge:f:r"], { x: 5, y: 5 }), faced, mm)).toBeNull();
  });

  it("draws the major radius along the major axis to its end and the minor radius along the minor axis", () => {
    // Ellipse e1: centre (100, 50), a = 30 along u, b = 15 along v.
    const major = dimensionGraphic(dim("majorRadius", ["e1"], { x: 115, y: 50 }), scene, mm)!;
    expect(major.arrows).toHaveLength(1);
    expect(major.arrows[0]!.tip[0]).toBeCloseTo(130, 9);
    expect(major.arrows[0]!.tip[1]).toBeCloseTo(50, 9);
    const minor = dimensionGraphic(dim("minorRadius", ["e1"], { x: 100, y: 57 }), scene, mm)!;
    expect(minor.arrows[0]!.tip[0]).toBeCloseTo(100, 9);
    expect(minor.arrows[0]!.tip[1]).toBeCloseTo(65, 9);
    // A label on the other side of the centre dimensions the semi-axis on that side.
    const left = dimensionGraphic(dim("majorRadius", ["e1"], { x: 76, y: 50 }), scene, mm)!;
    expect(left.arrows[0]!.tip[0]).toBeCloseTo(70, 9);
  });

  it("joins a label that is beside the axis to it by a leader and reaches the line out to a label beyond the end", () => {
    const beside = dimensionGraphic(dim("majorRadius", ["e1"], { x: 115, y: 59 }), scene, mm)!;
    expect(beside.segments.length).toBe(2);
    const beyond = dimensionGraphic(dim("majorRadius", ["e1"], { x: 145, y: 50 }), scene, mm)!;
    expect(Math.max(...beyond.segments.flatMap((s) => [s[0][0], s[1][0]]))).toBeGreaterThanOrEqual(145 - 1e-9);
  });

  it("places the value of each beside the right label point (the anchors the overlay uses)", () => {
    const list = dimensionGraphics([
      dim("arcLength", ["r1"], { x: 32 * Math.SQRT1_2, y: 32 * Math.SQRT1_2 }, { id: "da" }),
      dim("majorRadius", ["e1"], { x: 115, y: 50 }, { id: "db" }),
    ], scene, mm);
    expect(list.map((g) => g.id)).toEqual(["da", "db"]);
    const proj = contextOf(view).projector;
    const anchors = dimensionAnchors(list, proj);
    expect(anchors.map((a) => a.id)).toEqual(["da", "db"]);
    for (const a of anchors) expect(Math.abs(a.angle ?? 0)).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
  });

  it("leaves a dimension of a curve that is gone out, as for any reference that does not resolve", () => {
    expect(dimensionGraphic(dim("arcLength", ["r99"], { x: 1, y: 1 }), scene, mm)).toBeNull();
    expect(dimensionGraphic(dim("majorRadius", ["e99"], { x: 1, y: 1 }), scene, mm)).toBeNull();
    expect(dimensionGraphic(dim("minorRadius", ["l1"], { x: 1, y: 1 }), scene, mm)).toBeNull();
  });
});

// --- what the tools make of them ----------------------------------------------------------------------------------------------

describe("the tools and the new curves", () => {
  const view = curvesView();
  const pointer = (hit: SketchHit | null, fraction: FractionSnap | null = null) => ({ x: 0, y: 0, at: [1, 2] as [number, number], shift: false, hit, fraction });

  it("binds a new point to the curve it is put on: an arc of the sketch, an ellipse, a spline, a conic", () => {
    for (const kind of ["arc", "ellipse", "spline", "conic"] as const) {
      const id = { arc: "r1", ellipse: "e1", spline: "n1", conic: "o1" }[kind];
      expect(anchorOf(pointer({ kind, id, u: 7, v: 9 }), view), `${kind}`).toEqual({ kind: "curve", input: { x: 7, y: 9, onCurve: id }, at: [7, 9], curve: id });
    }
  });

  it("puts a point on a projected arc or on a text where the pointer is, free (neither is a reference)", () => {
    expect(anchorOf(pointer({ kind: "arc", id: "@edge:f2:end:r", u: 7, v: 9 }), view)).toEqual({ kind: "free", input: { x: 7, y: 9 }, at: [7, 9] });
    expect(anchorOf(pointer({ kind: "text", id: "t1", u: 7, v: 9 }), view)).toEqual({ kind: "free", input: { x: 7, y: 9 }, at: [7, 9] });
  });

  it("takes a snap point of an arc of the sketch as a point on it, and one of a projected arc as a position only", () => {
    const own = anchorOf(pointer(null, { curve: "r1", kind: "arc", marks: [{ u: 3, v: 4 }], active: { u: 3, v: 4 } }), view);
    expect(own).toEqual({ kind: "curve", input: { x: 3, y: 4, onCurve: "r1" }, at: [3, 4], curve: "r1" });
    const projected = anchorOf(pointer(null, { curve: "@edge:f2:end:r", kind: "arc", marks: [{ u: 3, v: 4 }], active: { u: 3, v: 4 } }), view);
    expect(projected).toEqual({ kind: "mark", input: { x: 3, y: 4 }, at: [3, 4] });
    const axis = anchorOf(pointer(null, { curve: "e1", kind: "ellipse", marks: [{ u: 70, v: 50 }], active: { u: 70, v: 50 } }), view);
    expect(axis).toEqual({ kind: "curve", input: { x: 70, y: 50, onCurve: "e1" }, at: [70, 50], curve: "e1" });
  });

  it("selects every curve of the sketch, but not a projected arc", () => {
    for (const [kind, id] of [["arc", "r1"], ["ellipse", "e1"], ["spline", "n1"], ["conic", "o1"], ["text", "t1"]] as const) {
      expect(selectableId({ kind, id, u: 0, v: 0 }), `${kind}`).toBe(id);
    }
    expect(selectableId({ kind: "arc", id: "@edge:f2:end:r", u: 0, v: 0 })).toBeNull();
  });

  it("drags a curve by all the points it is made of, a fit point spline by its fit points, projected geometry by none", () => {
    const hit = (kind: "arc" | "ellipse" | "spline" | "conic" | "text", id: string) => ({ kind, id, u: 0, v: 0 }) as SketchHit;
    expect(dragTargets(hit("arc", "r1"), view)).toEqual(["p1", "p2", "p3"]);
    expect(dragTargets(hit("ellipse", "e1"), view)).toEqual(["p4", "p5", "p6"]);
    expect(dragTargets(hit("spline", "n1"), view)).toEqual(["p7", "p8", "p9", "p10", "p11"]);
    expect(dragTargets(hit("conic", "o1"), view)).toEqual(["p12", "p13", "p14"]);
    expect(dragTargets(hit("text", "t1"), view)).toEqual(["p15", "p16"]);
    const fitView = { ...view, splines: [{ ...view.splines[0]!, fit: [{ point: "p7", knot: 0 }, { point: "p9", knot: 1 }, { point: "p11", knot: 2 }] }] } as SketchView;
    expect(dragTargets(hit("spline", "n1"), fitView)).toEqual(["p7", "p9", "p11"]);
    expect(dragTargets(hit("arc", "@edge:f2:end:r"), view)).toEqual([]);
  });

  it("highlights an arc of the sketch under the pointer for every tool, a projected arc only for the drawing tools of the registry", () => {
    const own = { kind: "arc", id: "r1", u: 1, v: 0 } as const;
    const projected = { kind: "arc", id: "@edge:f2:end:r", u: 1, v: 0 } as const;
    const drawing = drawTools.filter((m) => m.draws).map((m) => m.id);
    expect(drawing.length).toBeGreaterThanOrEqual(3);
    for (const tool of drawing) {
      expect(hoverHit(own, tool), `${tool}`).toBe(own);
      expect(hoverHit(projected, tool), `${tool}`).toBe(projected);
    }
    for (const tool of ["select", "dimension", "coincident", "parallel", "fix"] as const) {
      expect(hoverHit(own, tool), `${tool}`).toBe(own);
      expect(hoverHit(projected, tool), `${tool}`).toBeNull();
    }
    // Every other new kind is highlighted whatever the tool.
    for (const kind of ["ellipse", "spline", "conic", "text"] as const) {
      const hit = { kind, id: "x1", u: 0, v: 0 } as const;
      expect(hoverHit(hit, "select")).toBe(hit);
    }
  });
});

// --- the line kind of a centre line -------------------------------------------------------------------------------------------

describe("the line kind of a centre line", () => {
  it("has its own colour and weight in every theme and mode, a dash-dot pattern of fixed pixel lengths, apart from the construction dashes", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const centre = styleFromTheme(key, mode).lines.centre;
        const construction = styleFromTheme(key, mode).lines.construction;
        // Long dash, gap, short dash, gap: no texture, the lengths are numbers of pixels.
        expect(centre.dash, `${key} ${mode}`).toEqual([14, 4, 3, 4]);
        expect(centre.color, `${key} ${mode}`).toMatch(/^#[0-9a-f]{6}$/);
        expect(centre.width).toBeGreaterThan(0);
        expect(centre.dash).not.toEqual(construction.dash);
        // The solid sketch kinds stay solid.
        for (const kind of ["sketchUnder", "sketchFull", "sketchOver"] as const) expect(styleFromTheme(key, mode).lines[kind].dash).toEqual([]);
      }
    }
  });

  it("is drawn as two passes of the same segments (one per dash), never from a texture", () => {
    const passes = dashPasses(styleFromTheme("praezision", "light").lines.centre.dash);
    expect(passes).toEqual([{ dash: 14, gap: 11, offset: 0 }, { dash: 3, gap: 22, offset: 7 }]);
  });
});
