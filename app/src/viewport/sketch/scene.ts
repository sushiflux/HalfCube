// The sketch as plain 2D data for drawing and picking: points, curves with their solver state, and the line kind each is
// drawn with. Pure functions on the model's SketchView (no three.js, no DOM).
import type { EntityState, SketchView } from "../../model/editors.ts";
import { tessellateArc, buildSegments, type Polyline, type SegmentBuffers } from "../geometry.ts";
import type { LineKind } from "../style.ts";
import { arcPasses, arcSweep, ellipseParameter, ellipsePoint, tessellateConic, tessellateEllipse, tessellateEllipseArc, tessellateSpline, tessellateText, textControlBox } from "./curves.ts";
import { sketchToWorld, type Frame3 } from "./frame.ts";
import type { SketchFullColour } from "./types.ts";

export type UV = readonly [number, number];

// The counter-clockwise sweep and the passing test of an arc live with the other curve mathematics; the scene keeps exporting them.
export { arcPasses, arcSweep };

export interface ScenePoint {
  id: string;
  u: number;
  v: number;
  state: EntityState;
  /** A projected point of a sketch on a body face (fixed: always "full", never dragged or deleted). */
  projected?: boolean;
}

/**
 * A curve of the sketch. Projected curves (the edges of the face a sketch lies on) carry `projected` and are drawn in the line
 * kind "projected"; an arc comes from a projected edge or is an arc of the sketch itself. An arc runs counter-clockwise from angle
 * `start` to angle `end` (radians, around c). A line with `centerline` is a centre line, drawn dash-dot in the line kind "centre".
 *
 * The ellipse, elliptical arc, spline, conic and text variants carry the data of their curve; viewport/sketch/curves.ts tessellates them.
 */
export type SceneCurve =
  | { id: string; type: "line"; construction: boolean; state: EntityState; a: UV; b: UV; projected?: boolean; centerline?: boolean }
  | { id: string; type: "circle"; construction: boolean; state: EntityState; c: UV; r: number; projected?: boolean }
  | { id: string; type: "arc"; construction: boolean; state: EntityState; c: UV; r: number; start: number; end: number; projected?: boolean }
  /** a: major radius along the direction `angle` (radians), b: minor radius across it. */
  | { id: string; type: "ellipse"; construction: boolean; state: EntityState; c: UV; a: number; b: number; angle: number; projected?: boolean }
  /**
   * An elliptical arc: the ellipse as above, counter-clockwise from the ellipse parameter `start` to `end` (radians, the document's
   * parameter: point = c + a cos t u + b sin t v with u along `angle`, v a quarter turn counter-clockwise).
   */
  | { id: string; type: "ellipseArc"; construction: boolean; state: EntityState; c: UV; a: number; b: number; angle: number; start: number; end: number; projected?: boolean }
  /** A non-rational B-spline: poles in curve order, knots and multiplicities as the document stores them. */
  | { id: string; type: "spline"; construction: boolean; state: EntityState; degree: number; poles: UV[]; knots: number[]; mults: number[]; periodic: boolean; projected?: boolean }
  /** A conic from start to end with the apex between and the fullness rho (0 to 1, as the document stores it). */
  | { id: string; type: "conic"; construction: boolean; state: EntityState; start: UV; apex: UV; end: UV; rho: number; projected?: boolean }
  /**
   * A text: its closed outlines (the path codes of TextContour: 0 start, 1 line, 2 quadratic, 3 cubic Bezier; mm in the text frame) at
   * `anchor`, the baseline running along the unit vector `along`, y across it towards the left.
   */
  | { id: string; type: "text"; construction: boolean; state: EntityState; anchor: UV; along: UV; contours: readonly (readonly number[])[]; projected?: boolean };

export interface SketchScene {
  /** The points that are drawn, picked and snapped to. The inner poles of a fit point spline are not among them (see pointById). */
  points: ScenePoint[];
  /** Every point by id, the hidden inner poles of fit point splines included (curves and constraints may refer to them). */
  pointById: Map<string, ScenePoint>;
  curves: SceneCurve[];
  curveById: Map<string, SceneCurve>;
  /**
   * Splines whose poles are all fixed (an approximated offset of an ellipse): spline id to its pole ids. Such poles are in `points`, but
   * the view draws, picks and snaps them only while the spline is hovered or selected (see `pointsToShow`).
   */
  quiet: Map<string, readonly string[]>;
  /** The reverse of `quiet`: pole id to the id of its spline. */
  quietOwner: Map<string, string>;
}

export function emptyScene(): SketchScene {
  return { points: [], pointById: new Map(), curves: [], curveById: new Map(), quiet: new Map(), quietOwner: new Map() };
}

export function buildScene(view: SketchView): SketchScene {
  const projected = view.projected;
  // Projected geometry first: own geometry drawn later lies on top of it where both meet.
  const points: ScenePoint[] = [
    ...(projected?.points ?? []).map((p): ScenePoint => ({ id: p.id, u: p.x, v: p.y, state: "full", projected: true })),
    ...view.points.map((p): ScenePoint => ({ id: p.id, u: p.x, v: p.y, state: p.state })),
  ];
  const pointById = new Map(points.map((p) => [p.id, p]));
  // A fit point spline is shaped by its fit points; its other poles are inner points of the curve that the application neither shows nor
  // picks (the document says so): they stay in pointById for the curve, but are no points of the scene.
  const hidden = new Set<string>();
  for (const sp of view.splines ?? []) {
    if (!sp.fit) continue;
    const fitted = new Set(sp.fit.map((f) => f.point));
    for (const id of sp.poles) if (!fitted.has(id)) hidden.add(id);
  }
  const shown = hidden.size === 0 ? points : points.filter((q) => !hidden.has(q.id));
  const curves: SceneCurve[] = [];
  if (projected) {
    for (const l of projected.lines) {
      const a = pointById.get(l.p1), b = pointById.get(l.p2);
      if (a && b) curves.push({ id: l.id, type: "line", construction: false, state: "full", a: [a.u, a.v], b: [b.u, b.v], projected: true });
    }
    for (const c of projected.circles) {
      const m = pointById.get(c.center);
      if (m) curves.push({ id: c.id, type: "circle", construction: false, state: "full", c: [m.u, m.v], r: c.radius, projected: true });
    }
    for (const arc of projected.arcs) {
      const m = pointById.get(arc.center), s = pointById.get(arc.start), e = pointById.get(arc.end);
      if (!m || !s || !e) continue;
      const start = Math.atan2(s.v - m.v, s.u - m.u), end = Math.atan2(e.v - m.v, e.u - m.u);
      curves.push({ id: arc.id, type: "arc", construction: false, state: "full", c: [m.u, m.v], r: arc.radius, start, end, projected: true });
    }
    // The ellipses, elliptical arcs and splines of a sketch's projections: drawn and snapped to like the projected arcs.
    for (const el of projected.ellipses ?? []) {
      const m = pointById.get(el.center);
      if (m) curves.push({ id: el.id, type: "ellipse", construction: false, state: "full", c: [m.u, m.v], a: el.majorRadius, b: el.minorRadius, angle: Math.atan2(el.majorAxis.y, el.majorAxis.x), projected: true });
    }
    for (const el of projected.ellipseArcs ?? []) {
      const m = pointById.get(el.center), s = pointById.get(el.start), e = pointById.get(el.end);
      if (!m || !s || !e) continue;
      const c: UV = [m.u, m.v];
      const angle = Math.atan2(el.majorAxis.y, el.majorAxis.x);
      const start = ellipseParameter(c, el.majorRadius, el.minorRadius, angle, [s.u, s.v]), end = ellipseParameter(c, el.majorRadius, el.minorRadius, angle, [e.u, e.v]);
      curves.push({ id: el.id, type: "ellipseArc", construction: false, state: "full", c, a: el.majorRadius, b: el.minorRadius, angle, start, end, projected: true });
    }
    // A rational spline (weights other than 1) is not drawn: the scene's splines are non-rational, and the engine replaces rational ones by
    // non-rational ones wherever the kernel can.
    for (const sp of projected.splines ?? []) {
      if (sp.weights?.some((w) => w !== 1)) continue;
      curves.push({ id: sp.id, type: "spline", construction: false, state: "full", degree: sp.degree, poles: sp.poles.map((p): UV => [p.x, p.y]), knots: sp.knots, mults: sp.mults, periodic: sp.periodic === true, projected: true });
    }
  }
  for (const l of view.lines) {
    const a = pointById.get(l.p1), b = pointById.get(l.p2);
    if (a && b) curves.push({ id: l.id, type: "line", construction: l.construction, state: l.state, a: [a.u, a.v], b: [b.u, b.v], ...(l.role === "centerline" ? { centerline: true } : {}) });
  }
  for (const c of view.circles) {
    const m = pointById.get(c.center);
    if (m) curves.push({ id: c.id, type: "circle", construction: c.construction, state: c.state, c: [m.u, m.v], r: c.radius });
  }
  // The curves of the sketch besides lines and circles. A sketch that does not have the lists (an older view) simply has none.
  for (const arc of view.arcs ?? []) {
    const m = pointById.get(arc.center), s = pointById.get(arc.start), e = pointById.get(arc.end);
    if (!m || !s || !e) continue;
    curves.push({ id: arc.id, type: "arc", construction: arc.construction, state: arc.state, c: [m.u, m.v], r: Math.hypot(s.u - m.u, s.v - m.v), start: Math.atan2(s.v - m.v, s.u - m.u), end: Math.atan2(e.v - m.v, e.u - m.u) });
  }
  for (const el of view.ellipses ?? []) {
    const m = pointById.get(el.center), major = pointById.get(el.majorEnd), minor = pointById.get(el.minorEnd);
    if (!m || !major || !minor) continue;
    curves.push({ id: el.id, type: "ellipse", construction: el.construction, state: el.state, c: [m.u, m.v], a: Math.hypot(major.u - m.u, major.v - m.v), b: Math.hypot(minor.u - m.u, minor.v - m.v), angle: Math.atan2(major.v - m.v, major.u - m.u) });
  }
  for (const el of view.ellipseArcs) {
    const m = pointById.get(el.center), major = pointById.get(el.majorEnd), minor = pointById.get(el.minorEnd), s = pointById.get(el.start), e = pointById.get(el.end);
    if (!m || !major || !minor || !s || !e) continue;
    const c: UV = [m.u, m.v];
    const a = Math.hypot(major.u - m.u, major.v - m.v), b = Math.hypot(minor.u - m.u, minor.v - m.v), angle = Math.atan2(major.v - m.v, major.u - m.u);
    curves.push({ id: el.id, type: "ellipseArc", construction: el.construction, state: el.state, c, a, b, angle, start: ellipseParameter(c, a, b, angle, [s.u, s.v]), end: ellipseParameter(c, a, b, angle, [e.u, e.v]) });
  }
  for (const sp of view.splines ?? []) {
    const poles: UV[] = [];
    for (const id of sp.poles) {
      const q = pointById.get(id);
      if (q) poles.push([q.u, q.v]);
    }
    if (poles.length !== sp.poles.length) continue;
    curves.push({ id: sp.id, type: "spline", construction: sp.construction, state: sp.state, degree: sp.degree, poles, knots: sp.knots, mults: sp.mults, periodic: sp.periodic === true });
  }
  for (const co of view.conics ?? []) {
    const s = pointById.get(co.start), a = pointById.get(co.apex), e = pointById.get(co.end);
    if (!s || !a || !e) continue;
    curves.push({ id: co.id, type: "conic", construction: co.construction, state: co.state, start: [s.u, s.v], apex: [a.u, a.v], end: [e.u, e.v], rho: co.rho.value });
  }
  for (const tx of view.texts ?? []) {
    const a = pointById.get(tx.anchor), d = pointById.get(tx.direction);
    if (!a || !d) continue;
    const length = Math.hypot(d.u - a.u, d.v - a.v);
    curves.push({ id: tx.id, type: "text", construction: tx.construction, state: tx.state, anchor: [a.u, a.v], along: length < 1e-12 ? [1, 0] : [(d.u - a.u) / length, (d.v - a.v) / length], contours: tx.contours.map((c) => c.path) });
  }
  // A spline whose poles are all fixed has nothing to move: its poles stay quiet at rest (a ring of fixed points would bury the curve).
  const fixed = new Set<string>();
  for (const c of view.constraints) if (c.kind === "fix" && c.refs[0] !== undefined) fixed.add(c.refs[0]);
  const quiet = new Map<string, readonly string[]>();
  const quietOwner = new Map<string, string>();
  for (const sp of view.splines ?? []) {
    // The offset tool fixes the spline itself (that fixes its poles); a fix on every pole says the same.
    if (sp.poles.length === 0 || !(fixed.has(sp.id) || sp.poles.every((id) => fixed.has(id)))) continue;
    quiet.set(sp.id, sp.poles);
    for (const id of sp.poles) quietOwner.set(id, sp.id);
  }
  return { points: shown, pointById, curves, curveById: new Map(curves.map((c) => [c.id, c])), quiet, quietOwner };
}

/**
 * The points of the scene that are drawn, picked and snapped to now: all of them, except the poles of a spline whose poles are all fixed
 * unless that spline or one of its poles is in `active` (the ids under the pointer or selected). Returns `scene.points` itself when
 * nothing is quiet.
 */
export function pointsToShow(scene: SketchScene, active: ReadonlySet<string>): ScenePoint[] {
  if (scene.quietOwner.size === 0) return scene.points;
  const awake = new Set<string>();
  for (const id of active) {
    if (scene.quiet.has(id)) awake.add(id);
    const owner = scene.quietOwner.get(id);
    if (owner !== undefined) awake.add(owner);
  }
  return scene.points.filter((p) => {
    const owner = scene.quietOwner.get(p.id);
    return owner === undefined || awake.has(owner);
  });
}

/**
 * The line kind a curve is drawn with: projected geometry, construction geometry and centre lines have their own kinds, everything else
 * follows the solver state. A centre line is drawn as such even though it is always a construction line.
 */
export function curveLineKind(construction: boolean, state: EntityState, projected = false, centerline = false): LineKind {
  if (projected) return "projected";
  if (centerline) return "centre";
  if (construction) return "construction";
  return state === "full" ? "sketchFull" : state === "over" ? "sketchOver" : "sketchUnder";
}

/** The curve kinds that get a layer of their own, in drawing order. */
export const curveKinds: readonly LineKind[] = ["projected", "construction", "centre", "sketchUnder", "sketchFull", "sketchOver"];

/** True for curves drawn round (circles and arcs): their tessellation follows the scale. */
export const isRound = (c: SceneCurve): c is Extract<SceneCurve, { type: "circle" | "arc" }> => c.type === "circle" || c.type === "arc";

/** True for every curve that is not a straight line: the curves whose tessellation follows the scale. */
export const isCurved = (c: SceneCurve): boolean => c.type !== "line";

/** The line kind of a curve of the scene. */
export const lineKindOf = (c: SceneCurve): LineKind => curveLineKind(c.construction, c.state, c.projected === true, c.type === "line" && c.centerline === true);

/**
 * The polylines of a curve in the sketch, in sketch coordinates: one for every curve but a text (one per outline). Closed ones (circle,
 * ellipse, closed spline, text outlines) end at their first point. Curves follow `pxPerMm` (the scale they are drawn at; the number of
 * segments keeps them within CURVE_TOLERANCE_PX of the true curve, `tolerancePx` overrides that); without it they are drawn for a size of
 * about 800 px.
 */
export function curvePolylines(c: SceneCurve, pxPerMm?: number, tolerancePx?: number): UV[][] {
  switch (c.type) {
    case "line": return [[c.a, c.b]];
    case "circle": return [tessellateArc(c.c, c.r, 0, Math.PI * 2, pxPerMm)];
    case "arc": return [tessellateArc(c.c, c.r, c.start, c.end, pxPerMm)];
    case "ellipse": return [tessellateEllipse(c.c, c.a, c.b, c.angle, pxPerMm, tolerancePx)];
    case "ellipseArc": return [tessellateEllipseArc(c.c, c.a, c.b, c.angle, c.start, c.end, pxPerMm, tolerancePx)];
    case "spline": return [tessellateSpline(c, pxPerMm, tolerancePx)];
    case "conic": return [tessellateConic(c.start, c.apex, c.end, c.rho, pxPerMm, tolerancePx)];
    case "text": return tessellateText(c.anchor, c.along, c.contours, pxPerMm, tolerancePx);
  }
}

/** Whether the polylines of a curve are closed loops (they end where they start). */
export const isClosedCurve = (c: SceneCurve): boolean => c.type === "circle" || c.type === "ellipse" || c.type === "text" || (c.type === "spline" && c.periodic);

/**
 * Points of a curve as one polyline in the sketch (a circle repeats its first point); circles and arcs follow `pxPerMm` (see tessellateArc).
 * A text has several outlines: this answers the first one, use curvePolylines for all of them.
 */
export function curvePolyline(c: SceneCurve, pxPerMm?: number): UV[] {
  return curvePolylines(c, pxPerMm)[0] ?? [];
}

/** The world polylines of a curve, all owned by `owner` (a text has one per outline). */
export function curveWorldPolylines(frame: Frame3, c: SceneCurve, owner: number, pxPerMm?: number): Polyline[] {
  return curvePolylines(c, pxPerMm).map((line) => ({ owner, points: line.map((p) => sketchToWorld(frame, p[0], p[1])) }));
}

/** The world polyline of a curve, owned by `owner` (the first outline of a text, see curvePolyline). */
export function curveWorldPolyline(frame: Frame3, c: SceneCurve, owner: number, pxPerMm?: number): Polyline {
  return curveWorldPolylines(frame, c, owner, pxPerMm)[0] ?? { owner, points: [] };
}

export interface CurveSegments {
  kind: LineKind;
  buffers: SegmentBuffers;
  /** Index into SketchScene.curves of the owner of each segment (buffers.owners). */
  curveIndexes: number[];
}

/** The segments of all curves, one buffer per line kind. The owner of a segment is the curve's index in scene.curves. Curves follow `pxPerMm`. */
export function curveSegments(frame: Frame3, scene: SketchScene, pxPerMm?: number): CurveSegments[] {
  const byKind = new Map<LineKind, { polylines: Polyline[]; indexes: number[] }>();
  scene.curves.forEach((c, i) => {
    const kind = lineKindOf(c);
    const entry = byKind.get(kind) ?? { polylines: [], indexes: [] };
    entry.polylines.push(...curveWorldPolylines(frame, c, i, pxPerMm));
    entry.indexes.push(i);
    byKind.set(kind, entry);
  });
  const out: CurveSegments[] = [];
  for (const kind of curveKinds) {
    const entry = byKind.get(kind);
    if (entry) out.push({ kind, buffers: buildSegments(entry.polylines), curveIndexes: entry.indexes });
  }
  return out;
}

/** Positions of the segments of one curve in a buffer (for its highlight). */
export function segmentsOfCurve(buffers: SegmentBuffers, curveIndex: number): Float32Array {
  const picked: number[] = [];
  for (let s = 0; s < buffers.segmentCount; s++) {
    if (buffers.owners[s] !== curveIndex) continue;
    for (let k = 0; k < 6; k++) picked.push(buffers.positions[s * 6 + k]!);
  }
  return Float32Array.from(picked);
}

const textBoxes = new WeakMap<SceneCurve, { min: UV; max: UV } | null>();

/**
 * The box around a curve in sketch coordinates: the whole circle for a circle or an arc, the exact box of an ellipse or an elliptical arc, the box of the
 * poles of a spline (the curve lies inside their hull), of the three points of a conic, of the control points of the outlines of a text.
 */
export function curveBox(c: SceneCurve): { min: UV; max: UV } | null {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  const take = (u: number, v: number): void => {
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  };
  switch (c.type) {
    case "line": take(c.a[0], c.a[1]); take(c.b[0], c.b[1]); break;
    case "circle": case "arc": take(c.c[0] - c.r, c.c[1] - c.r); take(c.c[0] + c.r, c.c[1] + c.r); break;
    case "ellipse": {
      const cos = Math.cos(c.angle), sin = Math.sin(c.angle);
      const hu = Math.hypot(c.a * cos, c.b * sin), hv = Math.hypot(c.a * sin, c.b * cos);
      take(c.c[0] - hu, c.c[1] - hv); take(c.c[0] + hu, c.c[1] + hv);
      break;
    }
    case "ellipseArc": {
      // The exact box: the two ends and the extreme points of the whole ellipse that the arc passes (where x' or y' of the ellipse is 0).
      const ends = [c.start, c.end, ...[Math.atan2(-c.b * Math.sin(c.angle), c.a * Math.cos(c.angle)), Math.atan2(c.b * Math.cos(c.angle), c.a * Math.sin(c.angle))].flatMap((t) => [t, t + Math.PI]).filter((t) => arcPasses(c.start, c.end, t))];
      for (const t of ends) {
        const p = ellipsePoint(c.c, c.a, c.b, c.angle, t);
        take(p[0], p[1]);
      }
      break;
    }
    case "spline": for (const q of c.poles) take(q[0], q[1]); break;
    case "conic": for (const q of [c.start, c.apex, c.end]) take(q[0], q[1]); break;
    case "text": {
      // The box of the control points of the outlines, made once per text of a scene (it is asked for on every pointer move).
      let box = textBoxes.get(c);
      if (box === undefined) { box = textControlBox(c.anchor, c.along, c.contours); textBoxes.set(c, box); }
      if (box) { take(box.min[0], box.min[1]); take(box.max[0], box.max[1]); }
      break;
    }
  }
  return minU > maxU ? null : { min: [minU, minV], max: [maxU, maxV] };
}

/**
 * Bounds of the sketch's content (points, curves, projected geometry included: an empty sketch on a body face is framed
 * on the face) in sketch coordinates; null for an empty sketch.
 */
export function sketchExtent(scene: SketchScene): { min: UV; max: UV } | null {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  const take = (u: number, v: number): void => {
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  };
  for (const p of scene.points) take(p.u, p.v);
  for (const c of scene.curves) {
    if (c.type === "line") continue; // covered by its points
    if (isRound(c)) {
      // An arc: its end points are points of the scene; only the extreme points of the circle it passes add to them.
      const extremes: UV[] = c.type === "circle"
        ? [[c.c[0] - c.r, c.c[1]], [c.c[0] + c.r, c.c[1]], [c.c[0], c.c[1] - c.r], [c.c[0], c.c[1] + c.r]]
        : ([0, 0.5, 1, 1.5] as const).filter((k) => arcPasses(c.start, c.end, k * Math.PI)).map((k): UV => [c.c[0] + c.r * Math.cos(k * Math.PI), c.c[1] + c.r * Math.sin(k * Math.PI)]);
      for (const [u, v] of extremes) take(u, v);
      continue;
    }
    const box = curveBox(c);
    if (box) { take(box.min[0], box.min[1]); take(box.max[0], box.max[1]); }
  }
  return minU > maxU ? null : { min: [minU, minV], max: [maxU, maxV] };
}

// --- colours -----------------------------------------------------------------------------------------------------------

/** The colour of a fully constrained line, band or fill: the token sketchFull (green) or its blue alternative. */
export function fullColour(lineColour: string, blue: string, choice: SketchFullColour): string {
  return choice === "blue" ? blue : lineColour;
}
