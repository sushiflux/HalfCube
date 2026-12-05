// The elliptical arc in the sketch layer and the places around it that show or select curves: the polyline (ends on
// the ellipse, direction start to end, within the pixel tolerance), the scene, the box, picking, the snap points (25, 50, 75 % of the arc
// length), the places of constraint glyphs, the graphic of the offset dimension with its symbol anchor, the rubber band of copies, the
// selection and drag of the tools, the finished sketch in 3D and the curvature comb. Every number is checked against an independent formula.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SketchFeature } from "../../../app/src/document/types.ts";
import type { SketchView } from "../../../app/src/model/editors.ts";
import { curveOfSketch, sampleSketchComb } from "../../../app/src/model/curvature-comb.ts";
import { refOfHit, refOfId } from "../../../app/src/screens/sketch/constraint-tool.ts";
import { previewCopies } from "../../../app/src/screens/sketch/relation-tool.ts";
import { dragTargets, selectableId } from "../../../app/src/screens/sketch/select-tool.ts";
import { anchorOf } from "../../../app/src/screens/sketch/snap.ts";
import { featureSketchData } from "../../../app/src/screens/main/view-bridge.ts";
import { DEFAULT_FOV_Y, type Lens } from "../../../app/src/viewport/camera.ts";
import { arcSteps } from "../../../app/src/viewport/geometry.ts";
import {
  CURVE_TOLERANCE_PX, arcPasses, arcSweep, ellipseArcAtFractions, ellipseParameter, ellipsePoint, tessellateEllipse, tessellateEllipseArc,
} from "../../../app/src/viewport/sketch/curves.ts";
import { OFFSET_GLYPH_DX_PX, OFFSET_GLYPH_SUFFIX, constraintAnchors, dimensionAnchors, GLYPH_SIZE_PX } from "../../../app/src/viewport/sketch/anchors.ts";
import { dimensionGraphic, dimensionGraphics } from "../../../app/src/viewport/sketch/dimensions.ts";
import { frameOfView, makeProjector, viewLookingOnto } from "../../../app/src/viewport/sketch/frame.ts";
import { fractionMarks, snapFractions } from "../../../app/src/viewport/sketch/fractions.ts";
import { nearestOnCurve, pickSketch, type PickContext } from "../../../app/src/viewport/sketch/pick.ts";
import { previewPolylines } from "../../../app/src/viewport/sketch/preview.ts";
import { buildScene, curveBox, curvePolylines, isClosedCurve, lineKindOf, sketchExtent, type UV } from "../../../app/src/viewport/sketch/scene.ts";
import type { FractionSnap, SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };
const TWO_PI = Math.PI * 2;

// --- helpers (independent of the code under test) --------------------------------------------------------------------------------

/** The point of the ellipse (centre c, semi-axes a and b, major axis at `angle`) at the parameter t, written out. */
function truePoint(c: UV, a: number, b: number, angle: number, t: number): UV {
  return [c[0] + a * Math.cos(t) * Math.cos(angle) - b * Math.sin(t) * Math.sin(angle), c[1] + a * Math.cos(t) * Math.sin(angle) + b * Math.sin(t) * Math.cos(angle)];
}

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

/** The length of the ellipse arc from t0 to t1 by fine Simpson integration of the speed. */
function trueLength(a: number, b: number, t0: number, t1: number, n = 20000): number {
  const speed = (t: number) => Math.hypot(a * Math.sin(t), b * Math.cos(t));
  const h = (t1 - t0) / n;
  let sum = speed(t0) + speed(t1);
  for (let i = 1; i < n; i++) sum += speed(t0 + i * h) * (i % 2 === 0 ? 2 : 4);
  return (sum * h) / 3;
}

/** The parameter on [t0, t1] at which the arc length from t0 is `s`, by bisection on trueLength. */
function parameterAtLength(a: number, b: number, t0: number, t1: number, s: number): number {
  let lo = t0, hi = t1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (trueLength(a, b, t0, mid, 4000) < s) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// --- the fixture --------------------------------------------------------------------------------------------------------------

const C: UV = [100, 50];
const A = 30, B = 15;
const T0 = 0.5, T1 = 2.5;

const pt = (id: string, p: UV) => ({ id, x: p[0], y: p[1], state: "under" as const });

/** One elliptical arc u1: centre p1, major end p2, minor end p3, start p4 and end p5 (the ellipse axes along u and v). */
function arcView(over: Partial<{ start: number; end: number; angle: number; construction: boolean; state: "under" | "full" | "over" }> = {}): SketchView {
  const { start = T0, end = T1, angle = 0, construction = false, state = "under" } = over;
  const base = rectangleView({ withDimensions: false });
  const at = (t: number) => truePoint(C, A, B, angle, t);
  const major = truePoint(C, A, B, angle, 0), minor = truePoint(C, A, B, angle, Math.PI / 2);
  return {
    ...base,
    points: [pt("p1", C), pt("p2", major), pt("p3", minor), pt("p4", at(start)), pt("p5", at(end))],
    lines: [],
    circles: [],
    arcs: [],
    ellipses: [],
    ellipseArcs: [{ id: "u1", center: "p1", majorEnd: "p2", minorEnd: "p3", start: "p4", end: "p5", construction, state }],
    splines: [],
    conics: [],
    texts: [],
    constraints: [],
    dimensions: [],
    profiles: [],
  };
}

function contextOf(view: SketchView, target: [number, number, number] = [C[0], C[1], 0], distance = 160) {
  const frame = frameOfView(view);
  const looking = viewLookingOnto(frame, { target, azimuth: 0, elevation: 0, distance }, target);
  const projector = makeProjector(looking, lens, frame);
  const scene = buildScene(view);
  const ctx: PickContext = { scene, dimensions: dimensionGraphics(view.dimensions, scene, projector.mmPerPx), profiles: view.profiles, projector };
  return { ctx, scene, projector, screen: (u: number, v: number) => projector.toScreen(u, v)! };
}

// --- the polyline --------------------------------------------------------------------------------------------------------------

describe("the polyline of an elliptical arc", () => {
  it("starts and ends exactly on the ends, runs counter-clockwise from start to end and stays on the ellipse", () => {
    for (const angle of [0, 0.6, Math.PI / 2, -2]) {
      const line = tessellateEllipseArc(C, A, B, angle, T0, T1, 6);
      const first = truePoint(C, A, B, angle, T0), last = truePoint(C, A, B, angle, T1);
      expect(line[0]![0]).toBeCloseTo(first[0], 9);
      expect(line[0]![1]).toBeCloseTo(first[1], 9);
      expect(line[line.length - 1]![0]).toBeCloseTo(last[0], 9);
      expect(line[line.length - 1]![1]).toBeCloseTo(last[1], 9);
      // Every point satisfies the equation of the ellipse in its own frame, and the parameter only grows (counter-clockwise).
      let previous = T0 - 1e-9;
      for (const p of line) {
        const dx = p[0] - C[0], dy = p[1] - C[1];
        const x = dx * Math.cos(angle) + dy * Math.sin(angle), y = -dx * Math.sin(angle) + dy * Math.cos(angle);
        expect((x / A) ** 2 + (y / B) ** 2).toBeCloseTo(1, 9);
        const t = Math.atan2(y / B, x / A);
        const unwrapped = t + TWO_PI * Math.round((previous - t) / TWO_PI);
        expect(unwrapped).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = unwrapped;
      }
      expect(previous).toBeCloseTo(T1, 9);
    }
  });

  it("goes the long way round when the end parameter is below the start (counter-clockwise through the major end)", () => {
    const start = 5.5, end = 0.7;
    const line = tessellateEllipseArc(C, A, B, 0, start, end, 6);
    expect(arcSweep(start, end)).toBeCloseTo(TWO_PI - 5.5 + 0.7, 12);
    // It passes the major end (t = 0) and never the minor end on the other side (t = pi).
    expect(line.some((p) => Math.abs(p[1] - C[1]) < 0.6 && p[0] > C[0] + A - 0.1)).toBe(true);
    expect(line.every((p) => p[0] > C[0] - 1)).toBe(true);
    expect(line[0]![0]).toBeCloseTo(truePoint(C, A, B, 0, 5.5)[0], 9);
  });

  it("is within the pixel tolerance of the true arc at several scales, and uses the segments of the whole ellipse in proportion", () => {
    for (const pxPerMm of [0.5, 2, 6, 25]) {
      const line = tessellateEllipseArc(C, A, B, 0.3, T0, T1, pxPerMm);
      let worst = 0;
      for (let i = 0; i <= 3000; i++) worst = Math.max(worst, distanceToPolyline(truePoint(C, A, B, 0.3, T0 + ((T1 - T0) * i) / 3000), line));
      expect(worst * pxPerMm, `${pxPerMm} px/mm`).toBeLessThanOrEqual(CURVE_TOLERANCE_PX + 1e-9);
      // The same density per turn as the whole ellipse: the segment count is the arc's share of the ellipse's, to within the rounding.
      const whole = tessellateEllipse(C, A, B, 0.3, pxPerMm).length - 1;
      const share = (whole * (T1 - T0)) / TWO_PI;
      expect(line.length - 1).toBeLessThanOrEqual(Math.ceil(share) + 4);
      expect(line.length - 1).toBeGreaterThanOrEqual(Math.floor(share) - 4);
      expect(line.length - 1).toBe(arcSteps(A * pxPerMm, T1 - T0));
    }
  });

  it("is drawn for a size of about 800 px without a scale, and follows the scene's polyline of the curve", () => {
    const withoutScale = tessellateEllipseArc(C, A, B, 0, T0, T1);
    expect(withoutScale.length).toBeGreaterThan(8);
    const scene = buildScene(arcView());
    const curve = scene.curveById.get("u1")!;
    expect(curvePolylines(curve, 6)).toEqual([tessellateEllipseArc(C, A, B, 0, curve.type === "ellipseArc" ? curve.start : 0, curve.type === "ellipseArc" ? curve.end : 0, 6)]);
  });
});

describe("the parameter of a point of the ellipse", () => {
  it("is the inverse of the point at the parameter, whatever the turn of the ellipse", () => {
    for (const angle of [0, 1.1, -2.4, Math.PI]) {
      for (const t of [-3, -1.2, 0, 0.5, 2.5, 3.1]) {
        const p = ellipsePoint(C, A, B, angle, t);
        const back = ellipseParameter(C, A, B, angle, p);
        expect(Math.cos(back)).toBeCloseTo(Math.cos(t), 9);
        expect(Math.sin(back)).toBeCloseTo(Math.sin(t), 9);
        const w = truePoint(C, A, B, angle, t);
        expect(p[0]).toBeCloseTo(w[0], 9);
        expect(p[1]).toBeCloseTo(w[1], 9);
      }
    }
  });

  it("passes an angle when the counter-clockwise arc covers it, ends included", () => {
    expect(arcPasses(0.5, 2.5, 1)).toBe(true);
    expect(arcPasses(0.5, 2.5, 0.5)).toBe(true);
    expect(arcPasses(0.5, 2.5, 2.5)).toBe(true);
    expect(arcPasses(0.5, 2.5, 3)).toBe(false);
    expect(arcPasses(5.5, 0.7, 0)).toBe(true);
    expect(arcPasses(5.5, 0.7, 3)).toBe(false);
  });
});

// --- the scene -----------------------------------------------------------------------------------------------------------------

describe("the scene of a sketch with an elliptical arc", () => {
  it("has the arc as a curve of its own kind with the data of its ellipse and the parameters of its ends", () => {
    const scene = buildScene(arcView({ angle: 0.6, state: "full" }));
    const curve = scene.curveById.get("u1");
    expect(curve).toMatchObject({ type: "ellipseArc", c: [100, 50], state: "full", construction: false });
    if (curve?.type !== "ellipseArc") throw new Error("not an elliptical arc");
    expect(curve.a).toBeCloseTo(A, 9);
    expect(curve.b).toBeCloseTo(B, 9);
    expect(curve.angle).toBeCloseTo(0.6, 9);
    expect(curve.start).toBeCloseTo(T0, 9);
    expect(curve.end).toBeCloseTo(T1, 9);
    expect(scene.points.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(isClosedCurve(curve)).toBe(false);
  });

  it("leaves the arc out when one of its five points is missing", () => {
    const view = arcView();
    const scene = buildScene({ ...view, points: view.points.filter((p) => p.id !== "p5") });
    expect(scene.curves).toEqual([]);
  });

  it("has the line kind of every state: the solver state, construction and projected rules like any other curve", () => {
    const kind = (o: Parameters<typeof arcView>[0]) => lineKindOf(buildScene(arcView(o)).curveById.get("u1")!);
    expect(kind({ state: "under" })).toBe("sketchUnder");
    expect(kind({ state: "full" })).toBe("sketchFull");
    expect(kind({ state: "over" })).toBe("sketchOver");
    expect(kind({ construction: true, state: "full" })).toBe("construction");
  });
});

describe("the box of an elliptical arc", () => {
  it("is the exact box of the arc: the ends plus the extreme points of the ellipse that the arc passes", () => {
    for (const [angle, start, end] of [[0, T0, T1], [0.6, 5.5, 0.7], [1.2, -1, 4], [-0.4, 2, 2.4]] as const) {
      const curve = buildScene(arcView({ angle, start, end })).curveById.get("u1")!;
      const box = curveBox(curve)!;
      let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
      const sweep = arcSweep(start, end);
      for (let i = 0; i <= 20000; i++) {
        const p = truePoint(C, A, B, angle, start + (sweep * i) / 20000);
        minU = Math.min(minU, p[0]); maxU = Math.max(maxU, p[0]);
        minV = Math.min(minV, p[1]); maxV = Math.max(maxV, p[1]);
      }
      expect(box.min[0]).toBeCloseTo(minU, 3);
      expect(box.min[1]).toBeCloseTo(minV, 3);
      expect(box.max[0]).toBeCloseTo(maxU, 3);
      expect(box.max[1]).toBeCloseTo(maxV, 3);
    }
  });

  it("is smaller than the box of the whole ellipse for a short arc and counts in the extent of the sketch", () => {
    const scene = buildScene(arcView({ start: 0.3, end: 0.9 }));
    const box = curveBox(scene.curveById.get("u1")!)!;
    expect(box.max[0] - box.min[0]).toBeLessThan(2 * A);
    const extent = sketchExtent(scene)!;
    expect(extent.min[0]).toBeLessThanOrEqual(box.min[0]);
    expect(extent.max[0]).toBeGreaterThanOrEqual(box.max[0]);
  });
});

// --- picking ------------------------------------------------------------------------------------------------------------------

describe("picking an elliptical arc", () => {
  const view = arcView();
  const { ctx, screen, projector } = contextOf(view);

  it("picks the arc on its curve, as its own hit kind, with the point on the arc", () => {
    for (const t of [0.9, 1.5, 2.1]) {
      const p = truePoint(C, A, B, 0, t);
      const s = screen(p[0], p[1]);
      const hit = pickSketch(ctx, s.x + 2, s.y - 2);
      expect(hit, `t=${t}`).toMatchObject({ kind: "ellipseArc", id: "u1" });
      if (hit?.kind !== "ellipseArc") return;
      expect(((hit.u - C[0]) / A) ** 2 + ((hit.v - C[1]) / B) ** 2).toBeCloseTo(1, 2);
    }
  });

  it("does not pick the rest of the ellipse, nor the inside", () => {
    // t = 4 (the far side) is not part of the arc from 0.5 to 2.5.
    for (const t of [3.4, 4, 5]) {
      const p = truePoint(C, A, B, 0, t);
      const s = screen(p[0], p[1]);
      expect(pickSketch(ctx, s.x, s.y), `t=${t}`).toBeNull();
    }
    const inside = screen(C[0] + 5, C[1] + 3);
    expect(pickSketch(ctx, inside.x, inside.y)).toBeNull();
  });

  it("takes the points of the arc first: start, end, centre and the two axis ends", () => {
    const ids: [string, UV][] = [["p4", truePoint(C, A, B, 0, T0)], ["p5", truePoint(C, A, B, 0, T1)], ["p1", C], ["p2", truePoint(C, A, B, 0, 0)], ["p3", truePoint(C, A, B, 0, Math.PI / 2)]];
    for (const [id, p] of ids) {
      const s = screen(p[0], p[1]);
      expect(pickSketch(ctx, s.x + 1, s.y), `${id}`).toEqual({ kind: "point", id });
    }
  });

  it("measures the nearest point on the arc only, in pixels", () => {
    const curve = ctx.scene.curveById.get("u1")!;
    const on = truePoint(C, A, B, 0, 1.4);
    const s = screen(on[0], on[1]);
    const near = nearestOnCurve(curve, projector, s.x, s.y + 5, 10)!;
    expect(near.distance).toBeLessThan(5.5);
    expect(near.distance).toBeGreaterThan(4);
    const far = truePoint(C, A, B, 0, 4.4);
    const f = screen(far[0], far[1]);
    // The nearest point of the arc to a point on the opposite part of the ellipse is an end of the arc, far away.
    const away = nearestOnCurve(curve, projector, f.x, f.y, 10);
    expect(away === null || away.distance > 30).toBe(true);
  });
});

// --- the snap points -----------------------------------------------------------------------------------------------------------

describe("the snap points of an elliptical arc", () => {
  const view = arcView({ angle: 0.4 });
  const curve = buildScene(view).curveById.get("u1")!;

  it("are at 25, 50 and 75 % of the length of the arc, on the ellipse", () => {
    const marks = fractionMarks(curve);
    expect(marks).toHaveLength(3);
    const total = trueLength(A, B, T0, T1);
    [0.25, 0.5, 0.75].forEach((f, i) => {
      const t = parameterAtLength(A, B, T0, T1, total * f);
      const want = truePoint(C, A, B, 0.4, t);
      expect(marks[i]!.u).toBeCloseTo(want[0], 3);
      expect(marks[i]!.v).toBeCloseTo(want[1], 3);
    });
  });

  it("differ from the marks of equal parameter steps (the length, not the parameter, is divided)", () => {
    const marks = fractionMarks(curve);
    const byParameter = truePoint(C, A, B, 0.4, T0 + (T1 - T0) / 2);
    expect(Math.hypot(marks[1]!.u - byParameter[0], marks[1]!.v - byParameter[1])).toBeGreaterThan(0.2);
  });

  it("do not move with the zoom or the pointer: the same marks every time, made once per curve", () => {
    expect(fractionMarks(curve)).toEqual(fractionMarks(curve));
    const direct = ellipseArcAtFractions(C, A, B, 0.4, T0, T1, [0.25, 0.5, 0.75]);
    fractionMarks(curve).forEach((m, i) => { expect(m.u).toBeCloseTo(direct[i]![0], 9); expect(m.v).toBeCloseTo(direct[i]![1], 9); });
  });

  it("are offered near the arc, the one within the pixel tolerance of the pointer is taken, and none from the rest of the ellipse", () => {
    // An arc from 0.2 to 2.2: its marks lie at the parameters 0.84, 1.31 and 1.74, clear of the five points of the arc (the minor end is at 1.57).
    const c = contextOf(arcView({ start: 0.2, end: 2.2 }));
    const mark = fractionMarks(c.scene.curveById.get("u1")!)[1]!;
    const s = c.screen(mark.u, mark.v);
    const snap = snapFractions({ scene: c.scene, projector: c.projector }, s.x + 3, s.y + 2);
    expect(snap).toMatchObject({ curve: "u1", kind: "ellipseArc" });
    expect(snap!.marks).toHaveLength(3);
    expect(snap!.active!.u).toBeCloseTo(mark.u, 6);
    // Away from every mark but near the curve: marks shown, none active.
    const quiet = c.screen(...truePoint(C, A, B, 0, 1.07));
    const q = snapFractions({ scene: c.scene, projector: c.projector }, quiet.x + 1, quiet.y - 1);
    expect(q?.marks).toHaveLength(3);
    expect(q?.active).toBeNull();
    // On the far side of the ellipse (not part of the arc) nothing is offered.
    const far = c.screen(...truePoint(C, A, B, 0, 4.4));
    expect(snapFractions({ scene: c.scene, projector: c.projector }, far.x, far.y)).toBeNull();
  });

  it("are not offered where an existing point is under the pointer (the point wins)", () => {
    const c = contextOf(arcView());
    const start = c.screen(...truePoint(C, A, B, 0, T0));
    expect(snapFractions({ scene: c.scene, projector: c.projector }, start.x, start.y)).toBeNull();
  });

  it("make a point on the arc when taken (as a point on a curve), like a mark of an ellipse", () => {
    const pointer = (hit: SketchHit | null, fraction: FractionSnap | null = null) => ({ x: 0, y: 0, at: [1, 2] as [number, number], shift: false, hit, fraction });
    expect(anchorOf(pointer({ kind: "ellipseArc", id: "u1", u: 7, v: 9 }), view)).toEqual({ kind: "curve", input: { x: 7, y: 9, onCurve: "u1" }, at: [7, 9], curve: "u1" });
    const mark = { curve: "u1", kind: "ellipseArc" as const, marks: [{ u: 3, v: 4 }], active: { u: 3, v: 4 } };
    expect(anchorOf(pointer(null, mark), view)).toEqual({ kind: "curve", input: { x: 3, y: 4, onCurve: "u1" }, at: [3, 4], curve: "u1" });
  });
});

// --- the glyphs of constraints ----------------------------------------------------------------------------------------------------

describe("the places of the glyphs at an elliptical arc", () => {
  const view = arcView();
  const { scene, projector } = contextOf(view, [C[0], C[1], 0], 220);
  const bounds = { width: lens.width, height: lens.height };
  const constraint = (id: string, kind: string, refs: string[]) => ({ id, kind, refs, state: "ok" as const });

  it("puts the glyph of a curve constraint on the middle of the arc, pushed away from the centre of the ellipse", () => {
    const out = constraintAnchors([constraint("k1", "equal", ["u1", "u1"])] as never, scene, [], projector, bounds);
    expect(out.length).toBeGreaterThan(0);
    const mid = truePoint(C, A, B, 0, (T0 + T1) / 2);
    const middle = projector.toScreen(mid[0], mid[1])!, centre = projector.toScreen(C[0], C[1])!;
    const first = out[0]!;
    // Further from the centre than the middle of the arc, in about the same direction.
    expect(Math.hypot(first.x - centre.x, first.y - centre.y)).toBeGreaterThan(Math.hypot(middle.x - centre.x, middle.y - centre.y));
    expect(Math.hypot(first.x - middle.x, first.y - middle.y)).toBeLessThan(45);
  });

  it("puts a tangent glyph where the arc and a line share an end", () => {
    const end = truePoint(C, A, B, 0, T1);
    const withLine = buildScene({
      ...view,
      points: [...view.points, pt("p6", [end[0] - 40, end[1] - 10])],
      lines: [{ id: "l9", p1: "p5", p2: "p6", construction: false, state: "under" }],
    } as unknown as SketchView);
    const out = constraintAnchors([constraint("k1", "tangent", ["u1", "l9"])] as never, withLine, [], projector, bounds);
    expect(out).toHaveLength(1);
    const touch = projector.toScreen(end[0], end[1])!;
    expect(Math.hypot(out[0]!.x - touch.x, out[0]!.y - touch.y)).toBeLessThan(40);
  });

  it("puts the concentric glyph outside the larger curve when one is an elliptical arc", () => {
    const withCircle = buildScene({ ...view, circles: [{ id: "c1", center: "p1", radius: 5, construction: false, state: "under" }] } as unknown as SketchView);
    const out = constraintAnchors([constraint("k1", "concentric", ["u1", "c1"])] as never, withCircle, [], projector, bounds);
    expect(out).toHaveLength(1);
    const centre = projector.toScreen(C[0], C[1])!;
    const rim = projector.toScreen(C[0] + B, C[1])!;
    expect(Math.hypot(out[0]!.x - centre.x, out[0]!.y - centre.y)).toBeGreaterThan(Math.hypot(rim.x - centre.x, rim.y - centre.y));
  });
});

// --- the dimension of an elliptical arc -----------------------------------------------------------------------------------------------

describe("a radius dimension at an elliptical arc", () => {
  const scene = buildScene(arcView());
  const dim = (kind: string, refs: string[], label: { x: number; y: number }) => ({ id: "d1", kind, refs, value: { value: 1, unit: "mm" }, driving: true, label, state: "ok" }) as never;

  it("measures the semi-axes of the ellipse the arc is cut from", () => {
    const major = dimensionGraphic(dim("majorRadius", ["u1"], { x: C[0] + 15, y: C[1] }), scene, 0.25)!;
    expect(major.arrows[0]!.tip[0]).toBeCloseTo(C[0] + A, 9);
    const minor = dimensionGraphic(dim("minorRadius", ["u1"], { x: C[0], y: C[1] + 7 }), scene, 0.25)!;
    expect(minor.arrows[0]!.tip[1]).toBeCloseTo(C[1] + B, 9);
  });
});

// --- the offset dimension --------------------------------------------------------------------------------------------------------------

/** Two parallel lines (l1 from (0,0) to (60,0), l2 from (0,10) to (60,10)), a circle and an arc round one centre. */
function offsetView(): SketchView {
  const base = rectangleView({ withDimensions: false });
  return {
    ...base,
    points: [pt("p1", [0, 0]), pt("p2", [60, 0]), pt("p3", [0, 10]), pt("p4", [60, 10]), pt("p5", [200, 0]), pt("p6", [220, 0]), pt("p7", [200, 30]), pt("p8", [200, 0])],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false, state: "full" },
      { id: "l2", p1: "p3", p2: "p4", construction: false, state: "full" },
    ],
    circles: [{ id: "c1", center: "p5", radius: 30, construction: false, state: "full" }],
    // Arc r1 around p5 with radius 20, from 0 to 90 degrees.
    arcs: [{ id: "r1", center: "p5", start: "p6", end: "p7", construction: false, state: "full" }],
    constraints: [],
    dimensions: [],
    profiles: [],
  } as unknown as SketchView;
}

describe("the graphic of the offset dimension", () => {
  const scene = buildScene(offsetView());
  const mm = 0.25;
  const offset = (refs: string[], label: { x: number; y: number }, extra: object = {}) => ({ id: "d1", kind: "offset", refs, value: { value: 10, unit: "mm" }, driving: true, label, state: "ok", ...extra }) as never;

  it("measures two lines across: from the first line's middle to its foot on the second, arrowheads on both", () => {
    const g = dimensionGraphic(offset(["l1", "l2"], { x: 30, y: 5 }), scene, mm)!;
    expect(g.offset).toBe(true);
    expect(g.driving).toBe(true);
    expect(g.arrows).toHaveLength(2);
    const [a, b] = [g.arrows[0]!.tip, g.arrows[1]!.tip];
    expect(a[0]).toBeCloseTo(30, 9);
    expect(a[1]).toBeCloseTo(0, 9);
    expect(b[0]).toBeCloseTo(30, 9);
    expect(b[1]).toBeCloseTo(10, 9);
    expect(g.label).toEqual([30, 5]);
  });

  it("is the same whichever pairs follow the first: the number sits at the first pair", () => {
    const first = dimensionGraphic(offset(["l1", "l2"], { x: 30, y: 5 }), scene, mm)!;
    const chain = dimensionGraphic(offset(["l1", "l2", "r1", "c1"], { x: 30, y: 5 }), scene, mm)!;
    expect(chain.arrows.map((a) => a.tip)).toEqual(first.arrows.map((a) => a.tip));
    expect(chain.segments).toEqual(first.segments);
  });

  it("measures the difference of the radii of two concentric curves along the ray through the label", () => {
    // The arc (radius 20) and the circle (radius 30) round (200, 0); the label lies at 60 degrees from the centre, between the rims.
    const dir: UV = [Math.cos(1.0), Math.sin(1.0)];
    for (const refs of [["r1", "c1"], ["c1", "r1"]]) {
      const g = dimensionGraphic(offset(refs, { x: 200 + dir[0] * 25, y: dir[1] * 25 }), scene, mm)!;
      expect(g.offset, `${refs[0]} ${refs[1]}`).toBe(true);
      const radii = g.arrows.map((a) => Math.hypot(a.tip[0] - 200, a.tip[1]));
      expect(radii.slice().sort((x, y) => x - y)[0]).toBeCloseTo(20, 9);
      expect(radii.slice().sort((x, y) => x - y)[1]).toBeCloseTo(30, 9);
      for (const a of g.arrows) {
        // On the ray from the centre through the label.
        const angle = Math.atan2(a.tip[1], a.tip[0] - 200);
        expect(angle).toBeCloseTo(1.0, 9);
      }
    }
  });

  it("turns with the label like the number of a radius", () => {
    const at = (angle: number) => dimensionGraphic(offset(["r1", "c1"], { x: 200 + 40 * Math.cos(angle), y: 40 * Math.sin(angle) }), scene, mm)!;
    for (const angle of [0.3, 1.2, -0.7, 3]) {
      const g = at(angle);
      for (const a of g.arrows) expect(Math.atan2(a.tip[1], a.tip[0] - 200)).toBeCloseTo(angle, 9);
    }
  });

  it("reaches the dimension line out to a label beyond the outer rim", () => {
    const g = dimensionGraphic(offset(["r1", "c1"], { x: 200 + 45, y: 0 }), scene, mm)!;
    expect(Math.max(...g.segments.flatMap((s) => [s[0][0], s[1][0]]))).toBeGreaterThanOrEqual(245 - 1e-9);
  });

  it("is left out when a reference does not resolve or the pair has no distance yet", () => {
    expect(dimensionGraphic(offset(["l1", "l99"], { x: 1, y: 1 }), scene, mm)).toBeNull();
    expect(dimensionGraphic(offset(["p1", "c1"], { x: 1, y: 1 }), scene, mm)).not.toBeUndefined();
    // Two circles of the same radius round one centre have no radial difference.
    const same = buildScene({ ...offsetView(), circles: [{ id: "c1", center: "p5", radius: 20, construction: false, state: "full" }] } as unknown as SketchView);
    expect(dimensionGraphic(offset(["r1", "c1"], { x: 225, y: 0 }), same, mm)).toBeNull();
  });

  it("does not change the graphic of a distance dimension between the same two lines", () => {
    const distance = dimensionGraphic({ id: "d2", kind: "distance", refs: ["l1", "l2"], value: { value: 10, unit: "mm" }, driving: true, label: { x: 30, y: 5 }, state: "ok" } as never, scene, mm)!;
    const same = dimensionGraphic(offset(["l1", "l2"], { x: 30, y: 5 }), scene, mm)!;
    expect(distance.offset).toBeUndefined();
    expect(distance.arrows.map((a) => a.tip)).toEqual(same.arrows.map((a) => a.tip));
    expect(distance.segments).toEqual(same.segments);
  });

  it("marks a conflicting offset dimension as a problem", () => {
    const g = dimensionGraphic(offset(["l1", "l2"], { x: 30, y: 5 }, { state: "conflict" }), scene, mm)!;
    expect(g.problem).toBe(true);
  });
});

describe("the symbol anchor of the offset dimension", () => {
  const view = offsetView();
  const scene = buildScene(view);
  const { projector } = contextOf(view, [30, 5, 0], 120);
  const bounds = { width: lens.width, height: lens.height };
  const offset = { id: "d1", kind: "offset", refs: ["l1", "l2"], value: { value: 10, unit: "mm" }, driving: true, label: { x: 30, y: 5 }, state: "ok" };
  const distance = { id: "d2", kind: "distance", refs: ["l1"], value: { value: 60, unit: "mm" }, driving: true, label: { x: 30, y: -8 }, state: "ok" };
  const graphics = dimensionGraphics([offset, distance] as never, scene, projector.mmPerPx);

  it("is one anchor beside the number of each offset dimension, after the anchors of all numbers, and none for other dimensions", () => {
    const anchors = dimensionAnchors(graphics, projector);
    expect(anchors.map((a) => a.id)).toEqual(["d1", "d2", `d1${OFFSET_GLYPH_SUFFIX}`]);
    const label = projector.toScreen(30, 5)!;
    const glyph = anchors[2]!;
    expect(glyph.x).toBeCloseTo(label.x + OFFSET_GLYPH_DX_PX, 6);
    expect(glyph.y).toBeCloseTo(label.y, 6);
    expect(glyph.angle).toBeUndefined();
  });

  it("is not made for the live dimensions (they are not offset dimensions)", () => {
    const live = dimensionGraphics([distance] as never, scene, projector.mmPerPx);
    expect(dimensionAnchors(live, projector).map((a) => a.id)).toEqual(["d2"]);
  });

  it("keeps the glyphs of constraints clear of it", () => {
    // A horizontal constraint on l1 would put its glyph above the middle of l1: right where the symbol of the dimension stands.
    const constraint = { id: "k1", kind: "horizontal", refs: ["l1"], state: "ok" as const };
    const without = constraintAnchors([constraint] as never, scene, [], projector, bounds)[0]!;
    const withOffset = constraintAnchors([constraint] as never, scene, graphics, projector, bounds)[0]!;
    const symbol = dimensionAnchors(graphics, projector).find((a) => a.id.endsWith(OFFSET_GLYPH_SUFFIX))!;
    const overlaps = (p: { x: number; y: number }) => Math.abs(p.x - symbol.x) < GLYPH_SIZE_PX && Math.abs(p.y - symbol.y) < GLYPH_SIZE_PX;
    expect(overlaps(withOffset)).toBe(false);
    // The test only means something if the glyph would have been in the way.
    expect(overlaps(without) || Math.abs(without.x - symbol.x) < 3 * GLYPH_SIZE_PX).toBe(true);
  });
});

// --- the rubber band of copies, the tools and the finished sketch ---------------------------------------------------------------------------

describe("the rubber band of copies with an elliptical arc", () => {
  const view = arcView();
  const sources = ["u1"];

  it("draws a translated copy as the same arc, moved", () => {
    const out = previewCopies(view, sources, [{ kind: "translate", dx: 40, dy: -25 }], false);
    expect(out.ellipseArcs).toHaveLength(1);
    const e = out.ellipseArcs![0]!;
    expect(e.c).toEqual([140, 25]);
    expect(e.a).toBeCloseTo(A, 9);
    expect(e.b).toBeCloseTo(B, 9);
    expect(e.angle).toBeCloseTo(0, 9);
    expect(arcSweep(e.start, e.end)).toBeCloseTo(T1 - T0, 9);
    const line = previewPolylines({ ellipseArcs: [e] }).solid[0]!;
    const first = truePoint([140, 25], A, B, 0, T0);
    expect(line[0]![0]).toBeCloseTo(first[0], 9);
    expect(line[0]![1]).toBeCloseTo(first[1], 9);
  });

  it("draws a turned copy on the turned ellipse, from the image of the start to the image of the end", () => {
    const angle = 0.9;
    const out = previewCopies(view, sources, [{ kind: "rotate", center: [0, 0], angle }], false);
    const e = out.ellipseArcs![0]!;
    expect(e.angle).toBeCloseTo(angle, 9);
    const line = previewPolylines({ ellipseArcs: [e] }).solid[0]!;
    const turn = (p: UV): UV => [Math.cos(angle) * p[0] - Math.sin(angle) * p[1], Math.sin(angle) * p[0] + Math.cos(angle) * p[1]];
    const start = turn(truePoint(C, A, B, 0, T0)), end = turn(truePoint(C, A, B, 0, T1));
    expect(line[0]![0]).toBeCloseTo(start[0], 6);
    expect(line[0]![1]).toBeCloseTo(start[1], 6);
    expect(line[line.length - 1]![0]).toBeCloseTo(end[0], 6);
    expect(line[line.length - 1]![1]).toBeCloseTo(end[1], 6);
  });

  it("draws a mirror image running the other way round: it starts at the image of the end and covers the mirrored part", () => {
    // Mirror about the horizontal line through the centre: the arc from t = 0.5 to 2.5 (upper half) becomes the lower half, from -2.5 to -0.5.
    const out = previewCopies(view, sources, [{ kind: "mirror", a: [0, 50], b: [10, 50] }], true);
    const e = out.ellipseArcs![0]!;
    const line = previewPolylines({ ellipseArcs: [e] }).solid[0]!;
    const imageOf = (p: UV): UV => [p[0], 100 - p[1]];
    const wantStart = imageOf(truePoint(C, A, B, 0, T1)), wantEnd = imageOf(truePoint(C, A, B, 0, T0));
    expect(line[0]![0]).toBeCloseTo(wantStart[0], 6);
    expect(line[0]![1]).toBeCloseTo(wantStart[1], 6);
    expect(line[line.length - 1]![0]).toBeCloseTo(wantEnd[0], 6);
    expect(line[line.length - 1]![1]).toBeCloseTo(wantEnd[1], 6);
    // Every point of the image lies below the mirror line (the arc was above it) and the sweep is the same.
    expect(line.every((p) => p[1] <= 50 + 1e-6)).toBe(true);
    expect(arcSweep(e.start, e.end)).toBeCloseTo(T1 - T0, 9);
  });

  it("keeps the construction flag and draws a construction copy dashed (its own list)", () => {
    const out = previewCopies(arcView({ construction: true }), sources, [{ kind: "translate", dx: 1, dy: 1 }], false);
    expect(out.ellipseArcs![0]!.construction).toBe(true);
    const lines = previewPolylines({ ellipseArcs: out.ellipseArcs! });
    expect(lines.solid).toHaveLength(0);
    expect(lines.construction).toHaveLength(1);
  });
});

describe("the selection tools and an elliptical arc", () => {
  const view = arcView();

  it("selects the arc by its id and drags it by all five points it is made of", () => {
    const hit = { kind: "ellipseArc", id: "u1", u: 0, v: 0 } as const;
    expect(selectableId(hit)).toBe("u1");
    expect(dragTargets(hit, view)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  });

  it("is a reference of constraints, by its hit and by its id", () => {
    expect(refOfHit({ kind: "ellipseArc", id: "u1", u: 0, v: 0 })).toEqual({ id: "u1", kind: "ellipseArc" });
    expect(refOfId("u1")).toEqual({ id: "u1", kind: "ellipseArc" });
  });
});

describe("the finished sketch in the 3D view", () => {
  function feature(construction: boolean): SketchFeature {
    const view = arcView({ construction, angle: 0.5 });
    return {
      id: "s1", type: "sketch", name: "Sketch 1", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" },
      sketch: { points: view.points.map((p) => ({ id: p.id, x: p.x, y: p.y })), lines: [], circles: [], ellipseArcs: view.ellipseArcs.map((e) => ({ id: e.id, center: e.center, majorEnd: e.majorEnd, minorEnd: e.minorEnd, start: e.start, end: e.end, construction: e.construction })), constraints: [] },
    } as unknown as SketchFeature;
  }

  it("draws the arc as one polyline from the start to the end on the ellipse, with the body edge look", () => {
    const data = featureSketchData(feature(false));
    expect(data.entities).toHaveLength(1);
    const e = data.entities[0]!;
    expect(e.kind).toBe("bodyEdge");
    expect(e.id).toBe(1);
    if (e.geometry.type !== "polyline") throw new Error("not a polyline");
    const pts = e.geometry.points;
    const first = truePoint(C, A, B, 0.5, T0), last = truePoint(C, A, B, 0.5, T1);
    expect(pts[0]![0]).toBeCloseTo(first[0], 6);
    expect(pts[0]![1]).toBeCloseTo(first[1], 6);
    expect(pts[pts.length - 1]![0]).toBeCloseTo(last[0], 6);
    expect(pts[pts.length - 1]![1]).toBeCloseTo(last[1], 6);
    // Not the whole ellipse: the far side is missing.
    const far = truePoint(C, A, B, 0.5, 4.4);
    expect(Math.min(...pts.map((p) => Math.hypot(p[0] - far[0], p[1] - far[1])))).toBeGreaterThan(5);
  });

  it("draws a construction arc as construction", () => {
    expect(featureSketchData(feature(true)).entities[0]!.kind).toBe("construction");
  });
});

// --- the curvature comb -----------------------------------------------------------------------------------------------------------

describe("the curvature comb on an elliptical arc", () => {
  /** The sketch data of one arc around the major end of the ellipse (t from -0.4 to 0.4), centre (0, 0), a = 30, b = 15. */
  const sketch = {
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 30, y: 0 }, { id: "p3", x: 0, y: 15 }, { id: "p4", x: 30 * Math.cos(-0.4), y: 15 * Math.sin(-0.4) }, { id: "p5", x: 30 * Math.cos(0.4), y: 15 * Math.sin(0.4) }],
    lines: [], circles: [],
    ellipseArcs: [{ id: "u1", center: "p1", majorEnd: "p2", minorEnd: "p3", start: "p4", end: "p5", construction: false }],
    constraints: [],
  } as never;

  it("has the length of the arc and is open", () => {
    const curve = curveOfSketch(sketch, { id: "u1", type: "ellipseArc" })!;
    expect(curve.closed).toBe(false);
    expect(curve.length).toBeCloseTo(trueLength(30, 15, -0.4, 0.4), 6);
  });

  it("bends like the ellipse: the curvature at the major end is a / b squared, with the centre of curvature on the inside", () => {
    const curve = curveOfSketch(sketch, { id: "u1", type: "ellipseArc" })!;
    const middle = curve.sampleAt(curve.length / 2);
    expect(middle.point.x).toBeCloseTo(30, 6);
    expect(middle.point.y).toBeCloseTo(0, 6);
    expect(middle.curvature).toBeCloseTo(30 / 225, 6);
    expect(middle.toCentre.x).toBeCloseTo(-1, 6);
    expect(middle.toCentre.y).toBeCloseTo(0, 6);
    // The ends are the ends of the arc, start first.
    const start = curve.sampleAt(0), end = curve.sampleAt(curve.length);
    expect(start.point.y).toBeLessThan(0);
    expect(end.point.y).toBeGreaterThan(0);
  });

  it("is sampled evenly by length with the others, and a missing point leaves it out", () => {
    const result = sampleSketchComb(sketch, [{ id: "u1", type: "ellipseArc" }], 10);
    expect(result.missing).toEqual([]);
    expect(result.curves[0]!.samples).toHaveLength(11);
    expect(result.curves[0]!.closed).toBe(false);
    const broken = { ...(sketch as object), points: (sketch as { points: { id: string }[] }).points.filter((p) => p.id !== "p5") } as never;
    expect(sampleSketchComb(broken, [{ id: "u1", type: "ellipseArc" }], 10).missing).toEqual(["u1"]);
  });
});

// --- the symbol of the offset dimension in the overlay -----------------------------------------------------------------------------

describe("the overlay and the symbol of the offset dimension", () => {
  const source = readFileSync(new URL("../../../app/src/screens/sketch/SketchOverlay.tsx", import.meta.url), "utf8");

  it("draws conOffset inside the button of the number, right of its end at a fixed gap, absolute (nothing moves when it appears)", () => {
    expect(source).toContain(`<Glyph name="conOffset" size={18} />`);
    expect(source).toContain("OFFSET_GLYPH_SUFFIX");
    const symbol = source.slice(source.indexOf("dim-symbol-"), source.indexOf(`<Glyph name="conOffset"`));
    expect(symbol).toContain("absolute");
    expect(symbol).toContain("left-full");
    expect(symbol).toContain("ml-1");
    // Inside the button of the number: the symbol comes before the closing tag of that button, so hover and clicks are the number's.
    const from = source.indexOf(`<Glyph name="conOffset"`);
    expect(source.indexOf("</button>", from)).toBeGreaterThan(from);
    expect(source.slice(source.lastIndexOf("<button", from), from)).toContain("onDoubleClick");
  });
});
