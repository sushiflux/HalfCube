// Picking in the sketch: what is under a pixel, in the order points, dimensions (number and dimension line), curves, extension lines, regions and axes.
// The origin wins over a dimension and over a region, so it can be clicked whatever is measured from it or drawn around it. All tests
// run on the screen with pixel tolerances (never on a grid; nothing here snaps to anything). Pure functions on the sketch
// scene and a projector, tested in Node.
import type { SketchView } from "../../model/editors.ts";
import { arcLevelFor, arcScaleOfLevel } from "../geometry.ts";
import { pointSegmentDistance2D } from "../picking.ts";
import { insideLoops, loopArea } from "./band.ts";
import type { DimensionGraphic } from "./dimensions.ts";
import type { SketchProjector } from "./frame.ts";
import { arcSweep, curvePolylines, type SketchScene, type SceneCurve, type UV } from "./scene.ts";
import type { SketchHit } from "./types.ts";

export const DEFAULT_TOLERANCE_PX = 6;
/** Points are drawn 9 px across; a click a little beside them still takes them. */
export const POINT_EXTRA_PX = 3;
/** The text box of a dimension (half width and half height), CSS pixels. */
export const LABEL_HALF_WIDTH_PX = 30;
export const LABEL_HALF_HEIGHT_PX = 12;
export const ORIGIN_PX = 8;
const CIRCLE_STEPS = 64;

export interface PickContext {
  scene: SketchScene;
  dimensions: readonly DimensionGraphic[];
  profiles: SketchView["profiles"];
  projector: SketchProjector;
}

export interface Nearest {
  distance: number;
  u: number;
  v: number;
}

/** The nearest point of a straight line to a pixel (screen distance, sketch coordinates of the point). */
export function nearestOnLine(c: Extract<SceneCurve, { type: "line" }>, proj: SketchProjector, x: number, y: number): Nearest | null {
  const a = proj.toScreen(c.a[0], c.a[1]), b = proj.toScreen(c.b[0], c.b[1]);
  if (!a || !b) return null;
  const { distance, s } = pointSegmentDistance2D(x, y, a.x, a.y, b.x, b.y);
  return { distance, u: c.a[0] + (c.b[0] - c.a[0]) * s, v: c.a[1] + (c.b[1] - c.a[1]) * s };
}

/** The nearest point of a circle or arc to a pixel; `tolerance` only serves the cheap rejection of curves far away. */
export function nearestOnCircle(c: Extract<SceneCurve, { type: "circle" | "arc" }>, proj: SketchProjector, x: number, y: number, tolerance: number): Nearest | null {
  // The pointer in sketch coordinates gives a cheap rejection: a point further than the tolerance from the circle in the
  // plane (measured with the largest scale) cannot be within it on the screen.
  const at = proj.toSketch(x, y);
  if (at) {
    const gapMm = Math.abs(Math.hypot(at.u - c.c[0], at.v - c.c[1]) - c.r);
    if (gapMm * proj.pxPerMm > tolerance * 8 + 50) return null;
  }
  // A circle is walked once round, an arc from its start through its sweep (with as many steps as its share of the circle).
  const start = c.type === "arc" ? c.start : 0;
  const sweep = c.type === "arc" ? arcSweep(c.start, c.end) : Math.PI * 2;
  const steps = Math.max(2, Math.ceil((CIRCLE_STEPS * sweep) / (Math.PI * 2)));
  let best: Nearest | null = null;
  let prev = proj.toScreen(c.c[0] + c.r * Math.cos(start), c.c[1] + c.r * Math.sin(start));
  for (let i = 1; i <= steps; i++) {
    const a = start + (i / steps) * sweep;
    const cu = c.c[0] + c.r * Math.cos(a), cv = c.c[1] + c.r * Math.sin(a);
    const cur = proj.toScreen(cu, cv);
    if (prev && cur) {
      const { distance, s } = pointSegmentDistance2D(x, y, prev.x, prev.y, cur.x, cur.y);
      if (!best || distance < best.distance) {
        const a0 = start + ((i - 1) / steps) * sweep;
        const am = a0 + (a - a0) * s;
        best = { distance, u: c.c[0] + c.r * Math.cos(am), v: c.c[1] + c.r * Math.sin(am) };
      }
    }
    prev = cur;
  }
  return best;
}

/** How far a tessellation made for picking may be off the true curve, CSS pixels (the pointer tolerance is several times this). */
export const PICK_TESSELLATION_PX = 0.5;

interface PickLine {
  points: readonly UV[];
  /** minU, minV, maxU, maxV */
  box: readonly [number, number, number, number];
}
interface PickLines {
  level: number;
  lines: PickLine[];
}

/** The tessellations curves are picked on, kept per curve of a scene (a new scene brings new curves) and per zoom level. */
const pickCache = new WeakMap<SceneCurve, PickLines>();

function pickLinesOf(c: SceneCurve, pxPerMm: number): PickLines {
  const level = arcLevelFor(pxPerMm);
  const cached = pickCache.get(c);
  if (cached && cached.level === level) return cached;
  const lines: PickLine[] = curvePolylines(c, arcScaleOfLevel(level), PICK_TESSELLATION_PX).map((points) => {
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const p of points) {
      minU = Math.min(minU, p[0]); maxU = Math.max(maxU, p[0]);
      minV = Math.min(minV, p[1]); maxV = Math.max(maxV, p[1]);
    }
    return { points, box: [minU, minV, maxU, maxV] as const };
  });
  const made = { level, lines };
  pickCache.set(c, made);
  return made;
}

/**
 * The nearest point of a curve that is a polyline (ellipse, spline, conic, the outlines of a text) to a pixel. The polyline is made once
 * per zoom level; the box of each part rejects it cheaply when the pointer is far from it (as for circles, with the largest scale and room
 * for perspective, so only parts that cannot be within `tolerance` are skipped).
 */
export function nearestOnPolylines(c: SceneCurve, proj: SketchProjector, x: number, y: number, tolerance: number): Nearest | null {
  const at = proj.toSketch(x, y);
  let best: Nearest | null = null;
  for (const line of pickLinesOf(c, proj.pxPerMm).lines) {
    if (at) {
      const [minU, minV, maxU, maxV] = line.box;
      const gapMm = Math.hypot(Math.max(minU - at.u, 0, at.u - maxU), Math.max(minV - at.v, 0, at.v - maxV));
      if (gapMm * proj.pxPerMm > tolerance * 8 + 50) continue;
    }
    const pts = line.points;
    let prev = pts[0] ? proj.toScreen(pts[0][0], pts[0][1]) : null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      const cur = proj.toScreen(b[0], b[1]);
      if (prev && cur) {
        const { distance, s } = pointSegmentDistance2D(x, y, prev.x, prev.y, cur.x, cur.y);
        if (!best || distance < best.distance) best = { distance, u: a[0] + (b[0] - a[0]) * s, v: a[1] + (b[1] - a[1]) * s };
      }
      prev = cur;
    }
  }
  return best;
}

/** The nearest point of a curve of the scene to a pixel; `tolerance` only serves the cheap rejection of curves far away. */
export function nearestOnCurve(c: SceneCurve, proj: SketchProjector, x: number, y: number, tolerance: number): Nearest | null {
  if (c.type === "line") return nearestOnLine(c, proj, x, y);
  if (c.type === "circle" || c.type === "arc") return nearestOnCircle(c, proj, x, y, tolerance);
  return nearestOnPolylines(c, proj, x, y, tolerance);
}

/** Distance in pixels from a pixel to the infinite line through two sketch points, or null when they cannot be projected. */
function distanceToAxis(proj: SketchProjector, x: number, y: number, axis: "u" | "v"): number | null {
  const reach = 200 / proj.pxPerMm;
  const a = proj.toScreen(0, 0), b = proj.toScreen(axis === "u" ? reach : 0, axis === "v" ? reach : 0);
  if (!a || !b) return null;
  const dx = b.x - a.x, dy = b.y - a.y;
  const l = Math.hypot(dx, dy);
  if (l < 1e-6) return null;
  return Math.abs((x - a.x) * dy - (y - a.y) * dx) / l;
}

/** Which part of a dimension is under the pixel: its number, dimension line, arc or leader ("line"), or only one of its extension lines. */
function hitDimension(d: DimensionGraphic, proj: SketchProjector, x: number, y: number, tolerance: number): "line" | "extension" | null {
  const label = proj.toScreen(d.label[0], d.label[1]);
  if (label && Math.abs(x - label.x) <= LABEL_HALF_WIDTH_PX && Math.abs(y - label.y) <= LABEL_HALF_HEIGHT_PX) return "line";
  let extension = false;
  for (const segment of d.segments) {
    const helper = d.extensions?.includes(segment) === true;
    if (helper && extension) continue;
    const [p, q] = segment;
    const a = proj.toScreen(p[0], p[1]), b = proj.toScreen(q[0], q[1]);
    if (!a || !b) continue;
    if (pointSegmentDistance2D(x, y, a.x, a.y, b.x, b.y).distance > tolerance) continue;
    if (!helper) return "line";
    extension = true;
  }
  return extension ? "extension" : null;
}

/** What is under the pixel (x, y), CSS pixels inside the view. Priority: point, dimension, line or circle, extension line, region, axis; the origin before a dimension and a region. */
export function pickSketch(ctx: PickContext, x: number, y: number, tolerance = DEFAULT_TOLERANCE_PX): SketchHit | null {
  const { scene, projector: proj } = ctx;

  let bestPoint: { id: string; distance: number } | null = null;
  for (const p of scene.points) {
    const s = proj.toScreen(p.u, p.v);
    if (!s) continue;
    const distance = Math.hypot(s.x - x, s.y - y);
    if (distance <= tolerance + POINT_EXTRA_PX && (!bestPoint || distance < bestPoint.distance)) bestPoint = { id: p.id, distance };
  }
  if (bestPoint) return { kind: "point", id: bestPoint.id };

  const o = proj.toScreen(0, 0);
  const onOrigin = o !== null && Math.hypot(o.x - x, o.y - y) <= ORIGIN_PX;

  // An extension line runs on from the geometry it measures, so it often lies exactly on other lines: it is taken only where no geometry is.
  let extension: string | null = null;
  for (const d of ctx.dimensions) {
    const part = hitDimension(d, proj, x, y, tolerance);
    if (part === "line") return onOrigin ? { kind: "origin" } : { kind: "dimension", id: d.id };
    if (part === "extension") extension ??= d.id;
  }

  let bestCurve: { curve: SceneCurve; near: Nearest } | null = null;
  for (const c of scene.curves) {
    const near = nearestOnCurve(c, proj, x, y, tolerance);
    if (near && near.distance <= tolerance && (!bestCurve || near.distance < bestCurve.near.distance)) bestCurve = { curve: c, near };
  }
  if (bestCurve) return { kind: bestCurve.curve.type, id: bestCurve.curve.id, u: bestCurve.near.u, v: bestCurve.near.v };
  if (onOrigin) return { kind: "origin" };
  if (extension !== null) return { kind: "dimension", id: extension };

  const at = proj.toSketch(x, y);
  if (at) {
    // The smallest region that contains the point (a region inside a hole of another one wins over it).
    let best: { key: string; area: number } | null = null;
    for (const p of ctx.profiles) {
      if (!insideLoops(p.loops, at.u, at.v)) continue;
      const area = Math.abs(p.loops[0] ? loopArea(p.loops[0]) : p.area);
      if (!best || area < best.area) best = { key: p.key, area };
    }
    if (best) return { kind: "region", key: best.key };
  }

  const du = distanceToAxis(proj, x, y, "u"), dv = distanceToAxis(proj, x, y, "v");
  if (du !== null && du <= tolerance && (dv === null || du <= dv)) return { kind: "axis", axis: "u" };
  if (dv !== null && dv <= tolerance) return { kind: "axis", axis: "v" };
  return null;
}
