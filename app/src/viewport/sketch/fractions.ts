// Automatic snap points on sketch curves: 25, 50 and 75 % of the length of a straight line, of an arc and of an elliptical arc, the four quarter points of
// a circle (0, 90, 180 and 270 degrees in the sketch frame: +u, +v, -u, -v), the four ends of the axes of an ellipse. Splines, conics
// and texts have none. The drawing tools snap onto them. Like every pick in the
// sketch the distances are fixed numbers of screen pixels (never worked out from the zoom or the camera distance, and there is no snapping
// to a grid): a mark is taken when the pointer is within the same tolerance as an existing point. Existing points and the origin win:
// near one of them nothing is offered, and a mark that lies that close to one is not shown (it could never be taken). Pure functions.
import type { SketchProjector } from "./frame.ts";
import { DEFAULT_TOLERANCE_PX, nearestOnCurve, ORIGIN_PX, POINT_EXTRA_PX, type Nearest } from "./pick.ts";
import { ellipseArcAtFractions } from "./curves.ts";
import { arcSweep, type SceneCurve, type SketchScene } from "./scene.ts";
import type { FractionMark, FractionSnap } from "./types.ts";

/** The fractions of the length of a line or arc that carry a snap point. */
export const SNAP_FRACTIONS: readonly number[] = [0.25, 0.5, 0.75];
/** A mark is taken within this many pixels: the tolerance of existing points. */
export const FRACTION_SNAP_PX = DEFAULT_TOLERANCE_PX + POINT_EXTRA_PX;
/** The marks of a curve appear once the pointer is this many pixels from it (so they are there before the pointer is on the curve). */
export const FRACTION_REVEAL_PX = 24;

export interface FractionContext {
  scene: SketchScene;
  projector: SketchProjector;
}

/** The marks of an elliptical arc, worked out once per curve of a scene (the pointer asks for them on every move; they never depend on the zoom). */
const ellipseArcMarks = new WeakMap<SceneCurve, FractionMark[]>();

/** The snap points of one curve in sketch coordinates. */
export function fractionMarks(c: SceneCurve): FractionMark[] {
  if (c.type === "line") return SNAP_FRACTIONS.map((t) => ({ u: c.a[0] + (c.b[0] - c.a[0]) * t, v: c.a[1] + (c.b[1] - c.a[1]) * t }));
  if (c.type === "circle") {
    return [
      { u: c.c[0] + c.r, v: c.c[1] },
      { u: c.c[0], v: c.c[1] + c.r },
      { u: c.c[0] - c.r, v: c.c[1] },
      { u: c.c[0], v: c.c[1] - c.r },
    ];
  }
  if (c.type === "ellipse") {
    // The ends of the two axes, counter-clockwise from the major end (two of them are the points the ellipse is made of).
    const cos = Math.cos(c.angle), sin = Math.sin(c.angle);
    return ([[c.a, 0], [0, c.b], [-c.a, 0], [0, -c.b]] as const).map(([x, y]) => ({ u: c.c[0] + x * cos - y * sin, v: c.c[1] + x * sin + y * cos }));
  }
  if (c.type === "ellipseArc") {
    // 25, 50 and 75 % of the arc length (measured on the ellipse, not on the parameter, so the marks are evenly spaced along the arc).
    let marks = ellipseArcMarks.get(c);
    if (!marks) {
      marks = ellipseArcAtFractions(c.c, c.a, c.b, c.angle, c.start, c.end, SNAP_FRACTIONS).map(([u, v]) => ({ u, v }));
      ellipseArcMarks.set(c, marks);
    }
    return marks;
  }
  // Splines, conics and texts have no snap points (a fit point of a spline is a point of the sketch already).
  if (c.type !== "arc") return [];
  const sweep = arcSweep(c.start, c.end);
  return SNAP_FRACTIONS.map((t) => ({ u: c.c[0] + c.r * Math.cos(c.start + sweep * t), v: c.c[1] + c.r * Math.sin(c.start + sweep * t) }));
}

/**
 * The test "an existing point or the origin is within the snap tolerance of this pixel". Those win over every automatic snap point (the marks of
 * a curve and the imagined corners of rounded corners alike). A point the display leaves out is not in the scene, so it never wins.
 */
export function pointTakenTest(ctx: FractionContext): (px: number, py: number) => boolean {
  const { scene, projector: proj } = ctx;
  const pointsOnScreen: { x: number; y: number }[] = [];
  for (const p of scene.points) {
    const s = proj.toScreen(p.u, p.v);
    if (s) pointsOnScreen.push(s);
  }
  const origin = proj.toScreen(0, 0);
  return (px, py) =>
    pointsOnScreen.some((q) => Math.hypot(q.x - px, q.y - py) <= FRACTION_SNAP_PX) || (origin !== null && Math.hypot(origin.x - px, origin.y - py) <= ORIGIN_PX);
}

/**
 * The curve whose snap points the pointer at the pixel (x, y) is near, with its marks and the mark that would be taken (the one nearest
 * to the pointer within `FRACTION_SNAP_PX`, on any curve). Null when an existing point or the origin is under the pointer, or when no
 * curve is within `FRACTION_REVEAL_PX`.
 */
export function snapFractions(ctx: FractionContext, x: number, y: number): FractionSnap | null {
  const { scene, projector: proj } = ctx;
  const takenByPoint = pointTakenTest(ctx);
  // The pointer is on an existing point or the origin: that point is the target and no mark is offered.
  if (takenByPoint(x, y)) return null;

  let best: { curve: SceneCurve; marks: FractionMark[]; active: FractionMark | null; activeDistance: number; near: number } | null = null;
  for (const curve of scene.curves) {
    // The marks first: a curve without any (spline, conic, text) is not measured at all.
    const all = fractionMarks(curve);
    if (all.length === 0) continue;
    const near: Nearest | null = nearestOnCurve(curve, proj, x, y, FRACTION_REVEAL_PX);
    if (!near || near.distance > FRACTION_REVEAL_PX) continue;
    const marks: FractionMark[] = [];
    let active: FractionMark | null = null;
    let activeDistance = Infinity;
    for (const m of all) {
      const s = proj.toScreen(m.u, m.v);
      if (!s || takenByPoint(s.x, s.y)) continue;
      marks.push(m);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= FRACTION_SNAP_PX && d < activeDistance) {
        active = m;
        activeDistance = d;
      }
    }
    if (marks.length === 0) continue;
    // A curve with a mark under the pointer beats one that is only near; among equals the nearer mark, then the nearer curve.
    const better = !best
      || (active !== null && (best.active === null || activeDistance < best.activeDistance))
      || (active === null && best.active === null && near.distance < best.near);
    if (better) best = { curve, marks, active, activeDistance, near: near.distance };
  }
  // A text has no marks, so it is never the best; the check only tells the compiler.
  if (!best || best.curve.type === "text") return null;
  return { curve: best.curve.id, kind: best.curve.type, marks: best.marks, active: best.active };
}
