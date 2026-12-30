// The cosmetic thread in the 3D view (drawing standard): what is drawn of a thread that only exists as a record, in fine lines.
// Pure functions (no three.js, no DOM), tested in Node; three-thread.ts puts the result on the screen.
//
//   inner thread (the wall of a hole)  a thin three-quarter circle at the major diameter, in the plane where the thread starts
//   outer thread (a bolt)              two fine lines at the core (minor) diameter along the thread length, as the outline of the core is seen, drawn on
//                                      the surface of the bolt in front of that outline (CorePlace),
//                                      and a thin ring at the end of the thread (the half of it that faces the camera, at the major diameter);
//                                      seen head-on the thread root instead: a three-quarter circle at the core (minor) diameter (ISO 6410-1)
//
// Where each thread lies comes from the engine (StepStatus.threads and threadsNow, ThreadGeometry); the host hands it over as CosmeticThread items. The circle
// is open at a fixed place (not of the camera), so it does not creep while the camera moves: in the upper right of the view along the axis, whichever
// way the axis points (see gapDirection); the lines of a bolt follow the camera, because they are its outline.
import { cameraBasis, isOrthographic, type CameraBasis, type ViewState } from "./camera.ts";
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from "./math.ts";
import { directionIn, directionOut, pointIn, pointOut, type At } from "./placed-frame.ts";

/** One cosmetic thread: ThreadGeometry (mm, model coordinates) with the id of the step that made it. */
export interface CosmeticThread<Id = string> {
  /** The id of the timeline step the thread belongs to (a thread step, a hole, or a step that copied one). */
  stepId: Id;
  /** The body whose face has the thread: a section cuts the thread with it. */
  bodyId?: Id;
  /** The point on the axis of the face where the thread starts. */
  origin: Vec3;
  /** Unit vector along the axis from `origin` into the thread. */
  direction: Vec3;
  /** How far the thread runs from `origin` along `direction`. */
  length: number;
  /** The nominal (major) diameter; the core (minor) diameter. */
  majorDiameter: number;
  minorDiameter: number;
  /** The face is the wall of a hole. */
  internal: boolean;
}

/**
 * Where the two core lines of an outer thread lie in depth. The core is inside the bolt, so lines at its outline ("axis": in the plane through the axis
 * across the line of sight) are behind the bolt's own surface. "surface" lifts them straight towards the camera onto the surface (the major diameter),
 * at the same distance from the axis on the screen: there they are lines like any other, seen on the bolt and hidden by whatever stands in front of it.
 * "both" is for a bolt that a section cuts: where its front is cut away, the lines in the cut are seen.
 */
export type CorePlace = "axis" | "surface" | "both";

/** The segments (x0 y0 z0 x1 y1 z1 each) of one thread. */
export interface ThreadBuffers {
  lines: number[];
}

/** What the view knows of a body with threads: where it belongs, where it is at the moment, and how much of it is seen (0: gone). */
export interface ThreadedBody {
  rest: At;
  at: At;
  fade: number;
}

/**
 * The threads where their bodies are at the moment: a thread goes with a body that is dragged, driven by a joint, taken apart or animated, and is gone
 * with one that is faded out. `bodies`: those that are not simply where they belong; a thread of any other body stays as it is.
 */
export function threadsOnBodies<Id>(items: readonly CosmeticThread<Id>[], bodies: ReadonlyMap<Id, ThreadedBody>): readonly CosmeticThread<Id>[] {
  if (bodies.size === 0) return items;
  return items.flatMap((t) => {
    const b = t.bodyId === undefined ? undefined : bodies.get(t.bodyId);
    if (!b) return [t];
    return b.fade === 0 ? [] : [{ ...t, origin: pointOut(b.at, pointIn(b.rest, t.origin)), direction: directionOut(b.at, directionIn(b.rest, t.direction)) }];
  });
}

/** Segments per full circle: enough for a smooth ring at any size a thread has on the screen. */
export const THREAD_CIRCLE_SEGMENTS = 48;

/** A thread is drawn only when it has a length and diameters (a corrupt answer draws nothing, never NaN). */
export function isDrawable(t: CosmeticThread): boolean {
  const finite = (v: Vec3): boolean => v.every((n) => Number.isFinite(n));
  return finite(t.origin) && finite(t.direction) && length(t.direction) > 0 && t.length > 0 && t.majorDiameter > 0 && t.minorDiameter > 0 && Number.isFinite(t.length + t.majorDiameter + t.minorDiameter);
}

/** Two unit vectors across the axis: `u` is stable (the world Z axis projected, or the X axis for a vertical axis), `v` completes the frame. */
export function frameAround(direction: Vec3): { u: Vec3; v: Vec3 } {
  const d = normalize(direction);
  const reference: Vec3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = normalize(sub(reference, scale(d, dot(reference, d))));
  return { u, v: cross(d, u) };
}

/**
 * The direction across the axis in which the gap of an open three-quarter circle points: the upper right of the views that look along the axis.
 * For an axis along Z that is the top view (right = +X, up = +Y, so the gap points to +X +Y), along Y the front view (+X +Z), along X the right
 * view (+Y +Z); it is the corner direction (1, 1, 1) taken across the axis, so it is the same whichever way the axis points (a hole's axis runs
 * into the body, a bolt's out of it) and for a slanted axis it changes smoothly. An axis along the body diagonal has none: any direction will do.
 */
export function gapDirection(direction: Vec3): Vec3 {
  const d = normalize(direction);
  const corner: Vec3 = [1, 1, 1];
  const across = sub(corner, scale(d, dot(corner, d)));
  return length(across) < 1e-6 ? frameAround(d).u : normalize(across);
}

/** The point at angle `a` (radians, from `u` towards `v`) on the circle of radius `r` around `centre`. */
const onCircle = (centre: Vec3, u: Vec3, v: Vec3, r: number, a: number): Vec3 => add(centre, add(scale(u, r * Math.cos(a)), scale(v, r * Math.sin(a))));

/** Pushes the segments of an arc from angle `from` to `to` (radians, `to` > `from`); the number of segments follows the arc's share of the circle. */
function pushArc(out: number[], centre: Vec3, u: Vec3, v: Vec3, r: number, from: number, to: number): void {
  const n = Math.max(2, Math.ceil(((to - from) / (2 * Math.PI)) * THREAD_CIRCLE_SEGMENTS));
  let previous = onCircle(centre, u, v, r, from);
  for (let i = 1; i <= n; i++) {
    const next = onCircle(centre, u, v, r, from + ((to - from) * i) / n);
    out.push(previous[0], previous[1], previous[2], next[0], next[1], next[2]);
    previous = next;
  }
}

const pushSegment = (out: number[], a: Vec3, b: Vec3): void => {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
};

/** The direction in which the view looks at `p`: parallel in the orthographic projection, from the eye in the perspective one. */
function viewDirectionAt(view: ViewState, basis: CameraBasis, p: Vec3): Vec3 {
  return isOrthographic(view) ? basis.forward : normalize(sub(p, basis.eye));
}

/**
 * The lines of one thread for the camera `view`. `gapDegrees` is the gap of the open circle (the standard's three quarters: 90), centred on gapDirection.
 * An inner thread does not depend on the camera; an outer one does (its outline lines and the front half of its end ring).
 */
export function threadLines(thread: CosmeticThread, view: ViewState, gapDegrees: number, core: CorePlace = "axis"): number[] {
  const out: number[] = [];
  if (!isDrawable(thread)) return out;
  const d = normalize(thread.direction);
  const { u, v } = frameAround(d);
  const gap = (Math.min(Math.max(gapDegrees, 0), 180) * Math.PI) / 180;
  // The angle (from u towards v) of the middle of the gap; the arc runs from the gap's far edge once around to its near edge.
  const g = gapDirection(d);
  const gapMid = Math.atan2(dot(g, v), dot(g, u));
  const openCircle = (centre: Vec3, r: number): void => pushArc(out, centre, u, v, r, gapMid + gap / 2, gapMid + 2 * Math.PI - gap / 2);
  if (thread.internal) {
    openCircle(thread.origin, thread.majorDiameter / 2);
    return out;
  }
  const end = add(thread.origin, scale(d, thread.length));
  const basis = cameraBasis(view);
  const middle = add(thread.origin, scale(d, thread.length / 2));
  const seen = viewDirectionAt(view, basis, middle);
  // The side of the core the camera sees as its outline: across the axis and across the line of sight.
  const side = cross(d, seen);
  const sideLength = length(side);
  if (sideLength < 0.05) {
    // Seen along the axis the outline is a point. The end view shows the thread root as a thin open three-quarter circle (ISO 6410-1): for an outer
    // thread the root is the core, so the circle has the minor diameter (an inner thread's root is the major diameter, drawn above).
    openCircle(end, thread.minorDiameter / 2);
    return out;
  }
  const s = scale(side, 1 / sideLength);
  const r = thread.minorDiameter / 2;
  // The direction across the axis that points back at the camera: the core lines on the surface are lifted along it, and it is the middle of the ring.
  const towardsCamera = scale(seen, -1);
  const across = normalize(sub(towardsCamera, scale(d, dot(towardsCamera, d))));
  const onSurface = Math.sqrt(Math.max(0, (thread.majorDiameter / 2) ** 2 - r * r));
  for (const lift of core === "both" ? [0, onSurface] : [core === "surface" ? onSurface : 0]) {
    for (const sign of [-1, 1]) {
      const offset = add(scale(s, sign * r), scale(across, lift));
      pushSegment(out, add(thread.origin, offset), add(end, offset));
    }
  }
  // The half of the ring that faces the camera.
  const mid = Math.atan2(dot(across, v), dot(across, u));
  pushArc(out, end, u, v, thread.majorDiameter / 2, mid - Math.PI / 2, mid + Math.PI / 2);
  return out;
}

/** True when the thread's lines depend on the camera (an outer thread): then they are built again when the camera moves. */
export const dependsOnCamera = (items: readonly CosmeticThread[]): boolean => items.some((t) => !t.internal);

/** The lines of every thread of `items` in one buffer. */
export function threadDrawing(items: readonly CosmeticThread[], view: ViewState, gapDegrees: number, core: CorePlace = "axis"): ThreadBuffers {
  const lines: number[] = [];
  for (const t of items) lines.push(...threadLines(t, view, gapDegrees, core));
  return { lines };
}
