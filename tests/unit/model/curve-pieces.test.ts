// Exact pieces of every curve kind (model/curve-pieces.ts): a piece lies on the original (to 1e-12 mm), has the structure the plan promises
// (a fit point spline's piece again has poles = knots + 2 with simple inner knots, a closed spline's piece is open and clamped, a conic's piece
// is a conic in standard form with the new rho), and the parameters are those of the protocol (CurveCut.t). The numbers of the spline and conic
// cases are reference values computed with OCCT's Geom2d_BSplineCurve::Segment.
import { describe, expect, it } from "vitest";
import {
  curveGeometry,
  curvePiece,
  derivativesAt,
  nearestParameter,
  parameterRange,
  pointAt,
  type ConicGeom,
  type CurveGeom,
  type Pt,
  type SplineGeom,
} from "../../../app/src/model/curve-pieces.ts";
import { chordKnots, evaluateSpline, fitMults, interpolateNatural } from "../../../app/src/model/spline-math.ts";
import { splineSpans } from "../../../app/src/viewport/sketch/curves.ts";

const TOL = 1e-12;
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The largest distance between the piece and the original over the piece, sampled at the same parameters (the parameter stays). */
function deviationSameParameter(original: CurveGeom, piece: CurveGeom, t0: number, t1: number, at: (t: number) => number = (t) => t): number {
  let worst = 0;
  for (let i = 0; i <= 200; i += 1) {
    const t = t0 + ((t1 - t0) * i) / 200;
    worst = Math.max(worst, dist(pointAt(piece, at(t)), pointAt(original, t)));
  }
  return worst;
}

/** The largest distance of the piece's samples from the original curve (by projection; for a reparametrised piece). */
function deviationByProjection(original: CurveGeom, piece: CurveGeom): number {
  const r = parameterRange(piece);
  let worst = 0;
  for (let i = 0; i <= 200; i += 1) worst = Math.max(worst, nearestParameter(original, pointAt(piece, r.lo + ((r.hi - r.lo) * i) / 200)).distance);
  return worst;
}

describe("lines, circles, arcs, ellipses and ellipse arcs", () => {
  const line: CurveGeom = { kind: "line", p1: [0, 0], p2: [10, 5] };
  const circle: CurveGeom = { kind: "circle", center: [3, 4], radius: 5 };
  const arc: CurveGeom = { kind: "arc", center: [0, 0], radius: 10, startAngle: 0.3, sweep: 2 };
  const ellipse: CurveGeom = { kind: "ellipse", center: [1, 2], major: [8, 6], minor: [-3, 4] };

  it("a line piece runs between the points at its parameters, also beyond the ends (extension)", () => {
    const piece = curvePiece(line, 0.25, 0.75);
    expect(piece).toEqual({ kind: "line", p1: [2.5, 1.25], p2: [7.5, 3.75] });
    expect(curvePiece(line, 0, 1.5)).toEqual({ kind: "line", p1: [0, 0], p2: [15, 7.5] });
  });

  it("a circle piece is an arc from t0 counter-clockwise to t1, across the seam too", () => {
    const piece = curvePiece(circle, 5, 1);
    expect(piece.kind).toBe("arc");
    if (piece.kind !== "arc") return;
    expect(piece.startAngle).toBeCloseTo(5, 14);
    expect(piece.sweep).toBeCloseTo(1 + 2 * Math.PI - 5, 14);
    expect(deviationSameParameter(circle, piece, 5, 5 + piece.sweep, (t) => t - 5)).toBeLessThanOrEqual(TOL);
  });

  it("an arc piece keeps the arc's circle; its parameter counts from the piece's start", () => {
    const piece = curvePiece(arc, 0.5, 1.5);
    expect(piece).toMatchObject({ kind: "arc", center: [0, 0], radius: 10 });
    expect(deviationSameParameter(arc, piece, 0.5, 1.5, (t) => t - 0.5)).toBeLessThanOrEqual(TOL);
    // An extension beyond the end and before the start.
    expect(curvePiece(arc, -0.5, 3)).toMatchObject({ startAngle: -0.2, sweep: 3.5 });
  });

  it("an ellipse piece is an ellipse arc with the parameter of the whole ellipse; an ellipse arc's piece too", () => {
    const piece = curvePiece(ellipse, 5.5, 0.5);
    expect(piece.kind).toBe("ellipseArc");
    if (piece.kind !== "ellipseArc") return;
    expect(piece.t0).toBeCloseTo(5.5, 14);
    expect(piece.t1).toBeCloseTo(0.5 + 2 * Math.PI, 14);
    expect(deviationSameParameter(ellipse, piece, 5.5, piece.t1)).toBeLessThanOrEqual(TOL);
    const inner = curvePiece(piece, 6, 6.5);
    expect(inner).toMatchObject({ kind: "ellipseArc", t0: 6, t1: 6.5 });
  });

  it("reads the curves of a sketch with the protocol's parameters (arc from its start, ellipse arc from majorEnd)", () => {
    const s = {
      points: [
        { id: "c", x: 0, y: 0 },
        { id: "a", x: 0, y: 10 },
        { id: "b", x: -10, y: 0 },
        { id: "m", x: 20, y: 0 },
        { id: "n", x: 0, y: 10 },
        { id: "s", x: 0, y: -10 },
        { id: "e", x: 20, y: 0 },
      ],
      arcs: [{ id: "r1", center: "c", start: "a", end: "b" }],
      ellipseArcs: [{ id: "u1", center: "c", majorEnd: "m", minorEnd: "n", start: "s", end: "e" }],
    };
    const r = curveGeometry(s, "r1");
    expect(r).toMatchObject({ kind: "arc", radius: 10 });
    expect(parameterRange(r!)).toMatchObject({ lo: 0, closed: false });
    expect(parameterRange(r!).hi).toBeCloseTo(Math.PI / 2, 14);
    const u = curveGeometry(s, "u1")!;
    expect(parameterRange(u).lo).toBeCloseTo((3 * Math.PI) / 2, 14);
    expect(parameterRange(u).hi).toBeCloseTo(2 * Math.PI, 14);
    expect(curveGeometry(s, "nothing")).toBeNull();
  });
});

describe("nearestParameter finds the parameter of a point on the curve", () => {
  const cases: [string, CurveGeom, number][] = [
    ["line", { kind: "line", p1: [0, 0], p2: [10, 5] }, 0.3],
    ["circle", { kind: "circle", center: [3, 4], radius: 5 }, 4],
    ["arc", { kind: "arc", center: [0, 0], radius: 10, startAngle: 0.3, sweep: 2 }, 1.2],
    ["ellipse", { kind: "ellipse", center: [1, 2], major: [8, 6], minor: [-3, 4] }, 2.5],
    ["ellipse arc", { kind: "ellipseArc", center: [1, 2], major: [8, 6], minor: [-3, 4], t0: 5, t1: 7 }, 6.6],
    ["conic", { kind: "conic", start: [0, 0], apex: [10, 12], end: [25, 0], rho: 0.4 }, 0.37],
  ];
  it.each(cases)("%s", (_name, g, t) => {
    const n = nearestParameter(g, pointAt(g, t));
    expect(n.distance).toBeLessThanOrEqual(1e-9);
    expect(n.t).toBeCloseTo(t, 9);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Splines 

/** The fit point spline of a reference case: cubic through six points at chord-length knots, natural ends, every fit point a knot. */
function fitLike(): { g: SplineGeom; knots: number[] } {
  const fit = [
    { x: 0, y: 0 },
    { x: 10, y: 6 },
    { x: 20, y: 0 },
    { x: 30, y: 6 },
    { x: 40, y: 0 },
    { x: 50, y: 6 },
  ];
  const knots = chordKnots(fit);
  const poles = interpolateNatural(fit, knots).map((p) => [p.x, p.y] as const);
  return { g: { kind: "spline", degree: 3, poles, knots, mults: fitMults(6), periodic: false }, knots };
}

/** The original spline evaluated by spline-math (independent of curve-pieces' own open form). */
const evalOpen = (g: SplineGeom, u: number): Pt => {
  const v = evaluateSpline({ degree: g.degree, poles: g.poles.map((p) => ({ x: p[0], y: p[1] })), knots: g.knots, mults: g.mults }, u, 0)[0]!;
  return [v.x, v.y];
};

describe("spline pieces", () => {
  it("a fit point spline cut inside span 2 to its end: 5 knots, 7 poles = knots + 2, simple inner knots, first knot 17.493", () => {
    const { g, knots } = fitLike();
    expect(g.poles.length).toBe(g.knots.length + 2);
    const a = (knots[1]! + knots[2]!) / 2;
    const piece = curvePiece(g, a, knots[5]!) as SplineGeom;
    expect(piece.knots.length).toBe(5);
    expect(piece.poles.length).toBe(7);
    expect(piece.mults).toEqual([4, 1, 1, 1, 4]);
    expect(piece.knots[0]).toBeCloseTo(17.493, 3);
    expect(piece.knots[4]).toBeCloseTo(58.31, 2);
    let worst = 0;
    for (let i = 0; i <= 200; i += 1) {
      const u = a + ((knots[5]! - a) * i) / 200;
      worst = Math.max(worst, dist(evalOpen(piece, u), evalOpen(g, u)));
    }
    expect(worst).toBeLessThanOrEqual(TOL);
  });

  it("cut inside span 2 and span 4: 4 knots, 6 poles", () => {
    const { g, knots } = fitLike();
    const a = (knots[1]! + knots[2]!) / 2;
    const b = (knots[3]! + knots[4]!) / 2;
    const piece = curvePiece(g, a, b) as SplineGeom;
    expect([piece.knots.length, piece.poles.length]).toEqual([4, 6]);
    expect(piece.knots[3]).toBeCloseTo(40.817, 3);
    expect(deviationSameParameter(g, piece, a, b)).toBeLessThanOrEqual(TOL);
  });

  it("cut exactly at knot 3 to the end: 4 knots, 6 poles (no piece of zero length at the knot)", () => {
    const { g, knots } = fitLike();
    const piece = curvePiece(g, knots[2]!, knots[5]!) as SplineGeom;
    expect([piece.knots.length, piece.poles.length]).toEqual([4, 6]);
    expect(piece.knots[0]).toBeCloseTo(23.324, 3);
    expect(deviationSameParameter(g, piece, knots[2]!, knots[5]!)).toBeLessThanOrEqual(TOL);
    // A parameter a hair off the knot is taken as the knot.
    const near = curvePiece(g, knots[2]! + 1e-14, knots[5]!) as SplineGeom;
    expect(near.knots.length).toBe(4);
  });

  // The closed spline of a reference case: six poles on an ellipse, knots 0 to 60 in steps of 10, all simple, degree 3.
  const periodic: SplineGeom = {
    kind: "spline",
    degree: 3,
    poles: Array.from({ length: 6 }, (_, i) => [10 * Math.cos((i * Math.PI) / 3), 6 * Math.sin((i * Math.PI) / 3)] as const),
    knots: [0, 10, 20, 30, 40, 50, 60],
    mults: [1, 1, 1, 1, 1, 1, 1],
    periodic: true,
  };

  /** The closed spline evaluated with OCCT's index rules as the viewport reads the document (splineSpans), by de Boor in the span. */
  const evalPeriodic = (u: number): Pt => {
    const spans = splineSpans({ ...periodic, poles: periodic.poles.map((p) => [p[0], p[1]] as [number, number]) })!;
    const w = ((u % 60) + 60) % 60;
    const span = spans.find((s) => w >= s.u0 && w <= s.u1)!;
    const p = 3;
    const dx = span.poles.map((q) => q[0]);
    const dy = span.poles.map((q) => q[1]);
    for (let k = 1; k <= p; k += 1) {
      for (let r = p; r >= k; r -= 1) {
        const den = span.T[r + p + 1 - k]! - span.T[r]!;
        const alpha = den === 0 ? 0 : (w - span.T[r]!) / den;
        dx[r] = (1 - alpha) * dx[r - 1]! + alpha * dx[r]!;
        dy[r] = (1 - alpha) * dy[r - 1]! + alpha * dy[r]!;
      }
    }
    return [dx[p]!, dy[p]!];
  };

  it("evaluates a closed spline like OCCT (the order of its poles and the wrap of its knots)", () => {
    for (const u of [0, 7, 15, 33.3, 59.9]) expect(dist(pointAt(periodic, u), evalPeriodic(u))).toBeLessThanOrEqual(TOL);
  });

  it("a piece 15..45 of a closed spline is open: 5 knots, 7 poles, end multiplicities 4/4", () => {
    const piece = curvePiece(periodic, 15, 45) as SplineGeom;
    expect(piece.periodic).toBe(false);
    expect([piece.knots.length, piece.poles.length]).toEqual([5, 7]);
    expect([piece.mults[0], piece.mults[piece.mults.length - 1]]).toEqual([4, 4]);
    let worst = 0;
    for (let i = 0; i <= 200; i += 1) {
      const u = 15 + (30 * i) / 200;
      worst = Math.max(worst, dist(evalOpen(piece, u), evalPeriodic(u)));
    }
    expect(worst).toBeLessThanOrEqual(TOL);
  });

  it("a piece across the seam 50..70 (10 after the seam): 3 knots, 5 poles", () => {
    const piece = curvePiece(periodic, 50, 10) as SplineGeom;
    expect([piece.knots.length, piece.poles.length]).toEqual([3, 5]);
    expect(piece.knots).toEqual([50, 60, 70]);
    let worst = 0;
    for (let i = 0; i <= 200; i += 1) {
      const u = 50 + (20 * i) / 200;
      worst = Math.max(worst, dist(evalOpen(piece, u), evalPeriodic(u)));
    }
    expect(worst).toBeLessThanOrEqual(TOL);
  });

  it("finds the parameter of a point on a spline, a closed one too", () => {
    const { g } = fitLike();
    expect(nearestParameter(g, pointAt(g, 31.4)).t).toBeCloseTo(31.4, 9);
    expect(nearestParameter(periodic, pointAt(periodic, 57)).t).toBeCloseTo(57, 9);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Conics 

describe("conic pieces (new rho = w' / (1 + w'))", () => {
  const conic = (rho: number): ConicGeom => ({ kind: "conic", start: [0, 0], apex: [10, 12], end: [25, 0], rho });
  const cases: [number, number, number, number, Pt][] = [
    [0.4, 0.2, 0.7, 0.4751, [9.622, 6.252]],
    [0.5, 0, 0.5, 0.5, [5, 6]],
    [0.8, 0.3, 1, 0.6734, [11.452, 10.839]],
  ];
  it.each(cases)("rho %d, piece %d..%d: new rho %d, apex %j, on the original to 1e-12 mm", (rho, a, b, rhoNew, apex) => {
    const original = conic(rho);
    const piece = curvePiece(original, a, b) as ConicGeom;
    expect(piece.kind).toBe("conic");
    expect(piece.rho).toBeCloseTo(rhoNew, 4);
    expect(piece.apex[0]).toBeCloseTo(apex[0], 3);
    expect(piece.apex[1]).toBeCloseTo(apex[1], 3);
    expect(dist(piece.start, pointAt(original, a))).toBeLessThanOrEqual(TOL);
    expect(dist(piece.end, pointAt(original, b))).toBeLessThanOrEqual(TOL);
    expect(deviationByProjection(original, piece)).toBeLessThanOrEqual(TOL);
    // The tangents at the ends point at the apex, as for every conic.
    const [, d0] = derivativesAt(piece, 0);
    const cross = d0[0] * (piece.apex[1] - piece.start[1]) - d0[1] * (piece.apex[0] - piece.start[0]);
    expect(Math.abs(cross) / Math.hypot(...d0)).toBeLessThanOrEqual(1e-9);
  });
});
