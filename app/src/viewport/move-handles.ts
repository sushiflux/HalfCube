// The arrows and rings of the move command: where they are drawn, what the
// pointer hits, which motion a pointer position means. Pure functions and one small state machine (no three.js, no DOM), tested in Node.
//
// What is shown: three arrows with open heads along the world axes X (red), Y (green) and Z (blue) at one point, the pivot; at rest nothing else.
// Touching the pivot opens three rings, one per axis, in the colour of the axis they turn about. While an arrow is dragged, a ghost of the bodies'
// bounding box at the start and a dimension line under it are drawn (the host puts the value on the line). Everything of the handles has a constant
// size on the screen and a narrow rim in the colour of the view, so a red, green or blue line keeps apart from the body it lies over.
//
// What it is NOT: there is no flat frame around the box and no grips on the box; the handles are three arrows and
// three rings at one point in space. There is no snapping to a grid and no gesture: a drag is a mouse (or pen) drag.
//
// The view owns no values. The host hands in the data (setMoveHandles); a drag only reports the motion the pointer means (MoveHandleChange) and the host
// writes it into its dialog, which previews it and hands the data back. While a drag runs the handles already follow the pointer (they show what the drag
// computed); whatever the host passes in afterwards replaces it.
import { cameraBasis, isOrthographic, screenRay, worldPerPixelAt, worldToScreen, type CameraBasis, type Lens, type ViewState } from "./camera.ts";
import { axisDirections, type AxisIndex } from "./axis-style.ts";
import { axisParameterAtPointer } from "./extrude-handle.ts";
import { add, cross, dot, length, normalize, scale, sub, type Bounds, type Vec3 } from "./math.ts";
import { pointSegmentDistance2D } from "./picking.ts";

export type { AxisIndex };

/** What the host tells the view about the move: all in world mm. */
export interface MoveHandlesData {
  /** The pivot before the step: the centre of the bounding box of the chosen bodies at their start. */
  start: Vec3;
  /** The motion so far along the three world axes; the handles sit at `start + offset`. */
  offset: Vec3;
  /** The bounding box of the chosen bodies before the step (for the ghost and the dimension line); null: unknown, then neither is drawn. */
  bounds: Bounds | null;
  /** The bodies are also turned (not only moved): the ghost of the start shows with a zero offset too. */
  turned: boolean;
  /** The arrow whose dimension line is shown (the one dragged last); null: none. */
  dimension: AxisIndex | null;
  /** The handles came up with a click, maybe right under the pointer: the pivot opens the rings only after the pointer was beside it. */
  calm?: boolean;
  /** The bodies are only moved, never turned: no pivot and no rings, just the three arrows. */
  arrowsOnly?: boolean;
}

/** What the pointer is on: the pivot (it opens the rings), an arrow (moves along its axis) or a ring (turns about its axis). */
export type MoveHandlePart = { kind: "pivot" } | { kind: "arrow"; axis: AxisIndex } | { kind: "ring"; axis: AxisIndex };
/** The parts that can be dragged. */
export type MoveHandleGrip = Exclude<MoveHandlePart, { kind: "pivot" }>;

/** The motion a drag means, as total values (the host never has to add pieces up). */
export type MoveHandleChange =
  /** The pivot is `offset` away from the start (world mm); only the dragged axis differs from what the drag started with. */
  | { kind: "translate"; axis: AxisIndex; offset: Vec3 }
  /** The bodies turned by `angleDeg` about the axis through the pivot, since the drag started (right-handed: counter-clockwise looking down the axis). `anchor` is the point on the ring under the pointer, for the angle's label. */
  | { kind: "rotate"; axis: AxisIndex; angleDeg: number; anchor: Vec3 };

/** What the view reports to the host. `at` is where the pointer is, in window coordinates (clientX, clientY). */
export type MoveHandleEvent =
  | { phase: "hover"; part: MoveHandlePart | null; at: { x: number; y: number } }
  | { phase: "start"; part: MoveHandleGrip }
  | { phase: "move" | "end"; change: MoveHandleChange }
  /** Esc or the right button during a drag: the host resets the value to what it was at "start". */
  | { phase: "cancel" };

/** Sizes in CSS pixels; the handles have the same size on the screen at every zoom. */
export const MOVE_HANDLE_PX = {
  /** The arrow's shaft starts this far from the pivot (clear of its marker) and the tip is this far away. */
  armGap: 18,
  armLength: 100,
  headLength: 12,
  headHalfAngleDeg: 28,
  ringRadius: 72,
  pivotRadius: 5,
  pivotHoverRadius: 7,
  /** Pointer distances at which a part counts as under the pointer. */
  pivotHit: 12,
  armHit: 7,
  ringHit: 6,
  /** Line weights. */
  arrowWidth: 2.2,
  arrowHoverWidth: 3.6,
  ringWidth: 1.6,
  ringHoverWidth: 3,
  pivotWidth: 1.8,
  pivotHoverWidth: 2.4,
  sweepWidth: 3.6,
  dimWidth: 1.2,
  /** The narrow rim in the colour of the view on each side of an arrow or a ring. */
  rim: 1.5,
  dimHeadLength: 7,
  dimHeadHalf: 2.6,
} as const;

/** The ring is not read (and not dragged) when the view looks along its plane within this: the cosine of the angle between the line of sight and the axis. */
export const RING_MIN_INCIDENCE = 0.12;
/** The ring and the sweep arc are polylines of this many segments per full turn. */
const RING_SEGMENTS = 72;
const PIVOT_SEGMENTS = 16;
const AXES: readonly AxisIndex[] = [0, 1, 2];

const rad = (deg: number): number => (deg * Math.PI) / 180;
const wrapPi = (a: number): number => {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
};

export function moveHandlesValid(d: MoveHandlesData): boolean {
  const finite = (v: Vec3): boolean => v.every(Number.isFinite);
  return finite(d.start) && finite(d.offset) && (d.bounds === null || (finite(d.bounds.min) && finite(d.bounds.max)));
}

/** Where the handles sit now. */
export const handlePosition = (d: MoveHandlesData): Vec3 => add(d.start, d.offset);

// --- the frame ---------------------------------------------------------------------------------------------------------------

/** What every drawing and every hit test of one moment needs: the camera, where the pivot is, and how long a pixel is there. */
export interface HandleFrame {
  view: ViewState;
  lens: Lens;
  basis: CameraBasis;
  origin: Vec3;
  /** mm per CSS pixel at the pivot's depth. */
  wpp: number;
}

/** The frame, or null while the pivot is behind the camera. */
export function handleFrame(view: ViewState, lens: Lens, data: MoveHandlesData, basis: CameraBasis = cameraBasis(view)): HandleFrame | null {
  const origin = handlePosition(data);
  const depth = dot(sub(origin, basis.eye), basis.forward);
  if (depth <= 1e-9) return null;
  return { view, lens, basis, origin, wpp: worldPerPixelAt(view, lens, depth) };
}

/** The unit vector along the line of sight at a point: from the eye (perspective) or the viewing direction (orthographic). */
function sightAt(f: HandleFrame, p: Vec3): Vec3 {
  return isOrthographic(f.view) ? f.basis.forward : normalize(sub(p, f.basis.eye));
}

/** The two directions that span the plane of the ring about an axis, so that u x v is the axis: the angle counts counter-clockwise looking down the axis. */
export function ringBasis(axis: AxisIndex): readonly [Vec3, Vec3] {
  const u = axisDirections[(axis + 1) % 3]!;
  const v = axisDirections[(axis + 2) % 3]!;
  return [u, v];
}

// --- shapes ------------------------------------------------------------------------------------------------------------------

export interface ArrowShape {
  from: Vec3;
  tip: Vec3;
  /** The ends of the two arms of the open head. */
  armA: Vec3;
  armB: Vec3;
}

/** The arrow along a world axis: a shaft from the gap to the tip and an open head of two arms that lies in the plane facing the eye. */
export function arrowShape(f: HandleFrame, axis: AxisIndex, grow = 1): ArrowShape {
  const m = MOVE_HANDLE_PX;
  const d = axisDirections[axis]!;
  const from = add(f.origin, scale(d, m.armGap * f.wpp));
  const tip = add(f.origin, scale(d, m.armLength * f.wpp));
  const sight = sightAt(f, tip);
  const across = cross(d, sight);
  // An arrow that points at the eye has no sideways direction on the screen: its head is a dot then.
  const side = length(across) < 1e-6 ? ([0, 0, 0] as Vec3) : normalize(across);
  const back = m.headLength * grow * f.wpp;
  const half = rad(m.headHalfAngleDeg);
  const base = sub(tip, scale(d, back * Math.cos(half)));
  return { from, tip, armA: add(base, scale(side, back * Math.sin(half))), armB: sub(base, scale(side, back * Math.sin(half))) };
}

/** The ring about an axis through the pivot as a closed polyline of points (the first point is repeated at the end). */
export function ringPoints(f: HandleFrame, axis: AxisIndex, segments = RING_SEGMENTS, from = 0, sweep = 2 * Math.PI, radiusPx: number = MOVE_HANDLE_PX.ringRadius): Vec3[] {
  const [u, v] = ringBasis(axis);
  const r = radiusPx * f.wpp;
  const out: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = from + (sweep * i) / segments;
    out.push(add(f.origin, add(scale(u, r * Math.cos(a)), scale(v, r * Math.sin(a)))));
  }
  return out;
}

/** A point on the ring's plane circle at an angle, `scaleBy` times the ring's radius (for the label of an angle). */
export function ringPoint(f: HandleFrame, axis: AxisIndex, angle: number, scaleBy = 1): Vec3 {
  const [u, v] = ringBasis(axis);
  const r = MOVE_HANDLE_PX.ringRadius * f.wpp * scaleBy;
  return add(f.origin, add(scale(u, r * Math.cos(angle)), scale(v, r * Math.sin(angle))));
}

const segmentsOfPolyline = (points: readonly Vec3[]): number[] => {
  const out: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) out.push(...points[i]!, ...points[i + 1]!);
  return out;
};

/** The marker of the pivot: a small circle that faces the eye. */
export function pivotPoints(f: HandleFrame, hovered: boolean): Vec3[] {
  const r = (hovered ? MOVE_HANDLE_PX.pivotHoverRadius : MOVE_HANDLE_PX.pivotRadius) * f.wpp;
  const out: Vec3[] = [];
  for (let i = 0; i <= PIVOT_SEGMENTS; i++) {
    const a = (2 * Math.PI * i) / PIVOT_SEGMENTS;
    out.push(add(f.origin, add(scale(f.basis.right, r * Math.cos(a)), scale(f.basis.up, r * Math.sin(a)))));
  }
  return out;
}

// --- the ghost and the dimension line ---------------------------------------------------------------------------------------

/** The twelve edges of the bounding box as segments (x0 y0 z0 x1 y1 z1 each). */
export function boxEdges(b: Bounds): number[] {
  const [x0, y0, z0] = b.min;
  const [x1, y1, z1] = b.max;
  const c = (x: number, y: number, z: number): Vec3 => [x, y, z];
  const corners = [c(x0, y0, z0), c(x1, y0, z0), c(x1, y1, z0), c(x0, y1, z0), c(x0, y0, z1), c(x1, y0, z1), c(x1, y1, z1), c(x0, y1, z1)];
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  return pairs.flatMap(([a, b2]) => [...corners[a]!, ...corners[b2]!]);
}

export interface DimensionGeometry {
  /** The ends of the dimension line. */
  a: Vec3;
  b: Vec3;
  /** The two extension lines, from the bodies' edge to the ends of the dimension line. */
  extA: readonly [Vec3, Vec3];
  extB: readonly [Vec3, Vec3];
  /** The middle, where the value stands. */
  mid: Vec3;
  /** The signed length it measures (mm). */
  value: number;
}

/**
 * The dimension line of the arrow that was dragged, in model space (it does not depend on the camera, so the host can place the value field from it).
 * For X and Y it lies on the ground plane under the box (the bottom of the bounding box), in front of it (X) or at its right (Y); for Z it stands beside the
 * box's front right edge. It is set off from the box by a share of the box's size. Null without a dimension, without bounds or for a length of 0.
 */
export function dimensionGeometry(d: MoveHandlesData): DimensionGeometry | null {
  const axis = d.dimension;
  if (axis === null || d.bounds === null) return null;
  const value = d.offset[axis];
  if (!(Math.abs(value) > 1e-9)) return null;
  const { min, max } = d.bounds;
  const diag = length(sub(max, min));
  const g = Math.max(6, diag * 0.22);
  const c = d.start;
  let t0: Vec3;
  let off: Vec3;
  if (axis === 0) {
    t0 = [c[0], min[1], min[2]];
    off = [0, -g, 0];
  } else if (axis === 1) {
    t0 = [max[0], c[1], min[2]];
    off = [g, 0, 0];
  } else {
    t0 = [max[0], min[1], c[2]];
    off = [g, -g, 0];
  }
  const t1 = add(t0, scale(axisDirections[axis]!, value));
  const a = add(t0, off);
  const b = add(t1, off);
  return { a, b, extA: [t0, a], extB: [t1, b], mid: scale(add(a, b), 0.5), value };
}

/** The two arms of an arrowhead of the dimension line, tip at `tip`, pointing along `dir` (unit) in the plane facing the eye. Pixels become mm through `wpp`. */
function dimensionHead(f: HandleFrame, tip: Vec3, dir: Vec3): number[] {
  const m = MOVE_HANDLE_PX;
  const sight = sightAt(f, tip);
  const across = cross(dir, sight);
  if (length(across) < 1e-6) return [];
  const side = normalize(across);
  const base = sub(tip, scale(dir, m.dimHeadLength * f.wpp));
  const w = m.dimHeadHalf * f.wpp;
  return [...tip, ...add(base, scale(side, w)), ...tip, ...sub(base, scale(side, w))];
}

// --- the drawing ---------------------------------------------------------------------------------------------------------------

/** How the handles look right now: what is under the pointer or dragged, whether the rings are out, and the arc of a turn that is being dragged. */
export interface MoveHandleLook {
  hover: MoveHandlePart | null;
  drag: MoveHandleGrip | null;
  ringsOpen: boolean;
  /** The part of the ring a turn has swept since the drag started: from this angle (radians), by this angle. */
  sweep: { axis: AxisIndex; from: number; angle: number } | null;
}

export const QUIET_LOOK: MoveHandleLook = { hover: null, drag: null, ringsOpen: false, sweep: null };

/** Everything to draw as segments (x0 y0 z0 x1 y1 z1 each, world mm) and the line weight of each part. Empty arrays draw nothing. */
export interface MoveHandleDrawing {
  arrows: [number[], number[], number[]];
  arrowWidth: [number, number, number];
  rings: [number[], number[], number[]];
  ringWidth: [number, number, number];
  pivot: number[];
  pivotWidth: number;
  pivotHovered: boolean;
  /** The arc a turn has swept, drawn heavier over its ring. */
  sweep: number[];
  sweepAxis: AxisIndex | null;
  ghost: number[];
  dimension: number[];
}

const emptyDrawing = (): MoveHandleDrawing => ({
  arrows: [[], [], []],
  arrowWidth: [MOVE_HANDLE_PX.arrowWidth, MOVE_HANDLE_PX.arrowWidth, MOVE_HANDLE_PX.arrowWidth],
  rings: [[], [], []],
  ringWidth: [MOVE_HANDLE_PX.ringWidth, MOVE_HANDLE_PX.ringWidth, MOVE_HANDLE_PX.ringWidth],
  pivot: [],
  pivotWidth: MOVE_HANDLE_PX.pivotWidth,
  pivotHovered: false,
  sweep: [],
  sweepAxis: null,
  ghost: [],
  dimension: [],
});

const sameAxisPart = (part: MoveHandlePart | null, kind: "arrow" | "ring", axis: AxisIndex): boolean => part !== null && part.kind === kind && part.axis === axis;

/** The drawing for the camera, the data and the look; null while nothing can be drawn (the pivot is behind the camera, or the data is not valid). */
export function drawMoveHandles(view: ViewState, lens: Lens, data: MoveHandlesData, look: MoveHandleLook): MoveHandleDrawing | null {
  if (!moveHandlesValid(data)) return null;
  const f = handleFrame(view, lens, data);
  if (!f) return null;
  const m = MOVE_HANDLE_PX;
  const out = emptyDrawing();
  const dragging = look.drag !== null;
  for (const axis of AXES) {
    const lit = sameAxisPart(look.hover, "arrow", axis) || sameAxisPart(look.drag, "arrow", axis);
    const a = arrowShape(f, axis, lit ? 1.15 : 1);
    out.arrows[axis] = [...a.from, ...a.tip, ...a.tip, ...a.armA, ...a.tip, ...a.armB];
    out.arrowWidth[axis] = lit ? m.arrowHoverWidth : m.arrowWidth;
  }
  if (look.ringsOpen || look.drag?.kind === "ring") {
    for (const axis of AXES) {
      // While a ring is dragged only that ring stays: the others would only be in the way.
      if (look.drag?.kind === "ring" && look.drag.axis !== axis) continue;
      const lit = sameAxisPart(look.hover, "ring", axis) || sameAxisPart(look.drag, "ring", axis);
      out.rings[axis] = segmentsOfPolyline(ringPoints(f, axis));
      out.ringWidth[axis] = lit ? m.ringHoverWidth : m.ringWidth;
    }
  }
  out.pivotHovered = look.hover?.kind === "pivot" || look.ringsOpen;
  out.pivot = data.arrowsOnly ? [] : segmentsOfPolyline(pivotPoints(f, out.pivotHovered));
  out.pivotWidth = out.pivotHovered ? m.pivotHoverWidth : m.pivotWidth;
  if (look.sweep && Math.abs(look.sweep.angle) > 1e-6) {
    const steps = Math.max(2, Math.ceil((Math.abs(look.sweep.angle) / (2 * Math.PI)) * RING_SEGMENTS));
    out.sweep = segmentsOfPolyline(ringPoints(f, look.sweep.axis, steps, look.sweep.from, look.sweep.angle));
    out.sweepAxis = look.sweep.axis;
  }
  const moved = Math.hypot(...data.offset) > 1e-9 || data.turned || dragging;
  if (data.bounds && moved) out.ghost = boxEdges(data.bounds);
  const dim = dimensionGeometry(data);
  if (dim) {
    const dir = normalize(sub(dim.b, dim.a));
    out.dimension = [...dim.a, ...dim.b, ...dim.extA[0], ...dim.extA[1], ...dim.extB[0], ...dim.extB[1]];
    // The heads point outwards, onto the extension lines.
    if (length(sub(dim.b, dim.a)) > 2 * m.dimHeadLength * f.wpp) out.dimension.push(...dimensionHead(f, dim.a, scale(dir, -1)), ...dimensionHead(f, dim.b, dir));
  }
  return out;
}

// --- what the pointer is on ----------------------------------------------------------------------------------------------------

/**
 * The part under the pointer at (x, y) (CSS pixels in the view). The pivot's marker wins; of an arrow and a ring (the rings only when they are out) the
 * nearer to the pointer, the arrow when both are as near. While the rings are out, the pointer anywhere inside them still counts as on the pivot, so that
 * moving from the pivot to a ring does not close the rings on the way.
 */
export function hitMoveHandles(view: ViewState, lens: Lens, data: MoveHandlesData, ringsOpen: boolean, x: number, y: number): MoveHandlePart | null {
  if (!moveHandlesValid(data)) return null;
  const f = handleFrame(view, lens, data);
  if (!f) return null;
  const m = MOVE_HANDLE_PX;
  const centre = worldToScreen(view, lens, f.origin, f.basis);
  if (!centre) return null;
  const toCentre = Math.hypot(x - centre.x, y - centre.y);
  if (toCentre <= m.pivotHit && !data.arrowsOnly) return { kind: "pivot" };

  let arrow: { axis: AxisIndex; distance: number } | null = null;
  for (const axis of AXES) {
    const a = arrowShape(f, axis);
    const pts = [a.from, a.tip, a.armA, a.armB].map((p) => worldToScreen(view, lens, p, f.basis));
    const [from, tip, armA, armB] = pts;
    if (!from || !tip) continue;
    let best = pointSegmentDistance2D(x, y, from.x, from.y, tip.x, tip.y).distance;
    if (armA) best = Math.min(best, pointSegmentDistance2D(x, y, tip.x, tip.y, armA.x, armA.y).distance);
    if (armB) best = Math.min(best, pointSegmentDistance2D(x, y, tip.x, tip.y, armB.x, armB.y).distance);
    if (best <= m.armHit && (!arrow || best < arrow.distance)) arrow = { axis, distance: best };
  }

  let ring: { axis: AxisIndex; distance: number } | null = null;
  if (ringsOpen) {
    for (const axis of AXES) {
      const pts = ringPoints(f, axis).map((p) => worldToScreen(view, lens, p, f.basis));
      let best = Infinity;
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i], q = pts[i + 1];
        if (p && q) best = Math.min(best, pointSegmentDistance2D(x, y, p.x, p.y, q.x, q.y).distance);
      }
      if (best <= m.ringHit && (!ring || best < ring.distance)) ring = { axis, distance: best };
    }
  }

  // "As near" is within half a pixel: an arrow and a ring cross, and rounding must not decide which one is taken.
  if (arrow && (!ring || arrow.distance <= ring.distance + 0.5)) return { kind: "arrow", axis: arrow.axis };
  if (ring) return { kind: "ring", axis: ring.axis };
  if (ringsOpen && toCentre <= m.ringRadius + m.ringHit + 4) return { kind: "pivot" };
  return null;
}

/**
 * The angle (radians, counter-clockwise looking down the axis) at which the pointer stands on the plane of the ring about `axis` through `origin`, or null
 * when the view looks along that plane (the cosine of the angle between the line of sight and the axis is under RING_MIN_INCIDENCE): there is nothing
 * to read, and the ring has to be turned towards the eye first.
 */
export function ringAngleAtPointer(view: ViewState, lens: Lens, origin: Vec3, axis: AxisIndex, x: number, y: number, basis: CameraBasis = cameraBasis(view)): number | null {
  const ray = screenRay(view, lens, x, y, basis);
  const n = axisDirections[axis]!;
  const denominator = dot(ray.dir, n);
  if (Math.abs(denominator) < RING_MIN_INCIDENCE) return null;
  const t = dot(sub(origin, ray.origin), n) / denominator;
  if (!isOrthographic(view) && t <= 0) return null;
  const rel = sub(add(ray.origin, scale(ray.dir, t)), origin);
  const [u, v] = ringBasis(axis);
  return Math.atan2(dot(rel, v), dot(rel, u));
}

// --- the state machine ---------------------------------------------------------------------------------------------------------

/** The states of the handles: at rest, over an arrow, over the pivot (rings out), over a ring, dragging an arrow, dragging a ring. */
export type MoveHandleState = "rest" | "overArrow" | "overPivot" | "overRing" | "draggingArrow" | "draggingRing";

interface ActiveDrag {
  grip: MoveHandleGrip;
  /** The offset the drag started with, and where the pivot was then (the axis or the ring the pointer is read on stays there for the whole drag). */
  startOffset: Vec3;
  origin: Vec3;
  /** An arrow: the position on the axis at the press. A ring: the angle at the press. */
  grab: number;
  /** A ring: the angle turned so far, unwrapped (it may pass 180 degrees). */
  turned: number;
  /** The last change given out, for the end of the drag. */
  last: MoveHandleChange;
}

/**
 * Hover and drag of the handles. The view feeds it the pointer; it answers what the pointer is on and which motion a drag means, and holds the data
 * the host gave (changed by a drag at once, replaced by the host's next setData).
 */
export class MoveHandleSession {
  private current: MoveHandlesData | null = null;
  private part: MoveHandlePart | null = null;
  private drag: ActiveDrag | null = null;
  /** The pivot counts as touched only once the pointer was beside it (data.calm). */
  private fresh = false;

  get data(): MoveHandlesData | null {
    return this.current;
  }

  get dragging(): boolean {
    return this.drag !== null;
  }

  get hover(): MoveHandlePart | null {
    return this.part;
  }

  get state(): MoveHandleState {
    if (this.drag) return this.drag.grip.kind === "arrow" ? "draggingArrow" : "draggingRing";
    if (!this.part) return "rest";
    return this.part.kind === "arrow" ? "overArrow" : this.part.kind === "ring" ? "overRing" : "overPivot";
  }

  /** The rings are out while the pivot is touched, a ring is hovered, or a ring is dragged. */
  get ringsOpen(): boolean {
    return this.part?.kind === "pivot" || this.part?.kind === "ring" || this.drag?.grip.kind === "ring";
  }

  look(): MoveHandleLook {
    const drag = this.drag;
    const sweep = drag && drag.grip.kind === "ring" ? { axis: drag.grip.axis, from: drag.grab, angle: drag.turned } : null;
    return { hover: drag ? drag.grip : this.part, drag: drag ? drag.grip : null, ringsOpen: this.ringsOpen, sweep };
  }

  /** The host's data (null: nothing is shown). Invalid data counts as null. A drag that runs keeps running unless the handles are taken away. */
  setData(data: MoveHandlesData | null): void {
    const before = this.current;
    this.current = data && moveHandlesValid(data) ? data : null;
    if (this.current?.calm && !this.drag && (!before || before.start.some((v, i) => v !== this.current!.start[i]))) this.fresh = this.part?.kind !== "pivot";
    // Taken hold of but not moved yet: the host may begin a new motion here, so the drag counts from what it holds now.
    const d = this.drag;
    if (d?.last.kind === "translate" && before && this.current && d.last.offset === d.startOffset) {
      d.startOffset = this.current.offset;
      d.last = { ...d.last, offset: this.current.offset };
    }
    if (!this.current?.calm) this.fresh = false;
    if (!this.current) {
      this.drag = null;
      this.part = null;
    }
  }

  /** Moves the hover with the pointer (not during a drag). True when what is under it changed. */
  hoverAt(view: ViewState, lens: Lens, x: number, y: number): boolean {
    if (this.drag) return false;
    const next = this.current ? hitMoveHandles(view, lens, this.current, this.ringsOpen, x, y) : null;
    if (this.fresh && next?.kind === "pivot") return this.setHover(null);
    this.fresh = false;
    return this.setHover(next);
  }

  /** The pointer left the view. True when the hover changed. */
  leave(): boolean {
    return this.drag ? false : this.setHover(null);
  }

  private setHover(next: MoveHandlePart | null): boolean {
    const a = this.part, b = next;
    const same = a === b || (a !== null && b !== null && a.kind === b.kind && (a.kind === "pivot" || (b.kind !== "pivot" && a.axis === b.axis)));
    this.part = next;
    return !same;
  }

  /** A press at (x, y): starts a drag when it is on an arrow or on a ring that can be read, and returns what is dragged. */
  press(view: ViewState, lens: Lens, x: number, y: number): MoveHandleGrip | null {
    const data = this.current;
    if (!data || this.drag) return null;
    const part = hitMoveHandles(view, lens, data, this.ringsOpen, x, y);
    if (!part || part.kind === "pivot") return null;
    const origin = handlePosition(data);
    const basis = cameraBasis(view);
    let grab: number | null;
    if (part.kind === "arrow") grab = axisParameterAtPointer(view, lens, origin, axisDirections[part.axis]!, x, y, basis);
    else grab = ringAngleAtPointer(view, lens, origin, part.axis, x, y, basis);
    // Without a reading under the pointer (an arrow that points at the eye, a ring seen edge-on) there is nothing to drag by.
    if (grab === null) return null;
    const last: MoveHandleChange = part.kind === "arrow" ? { kind: "translate", axis: part.axis, offset: data.offset } : { kind: "rotate", axis: part.axis, angleDeg: 0, anchor: origin };
    this.drag = { grip: part, startOffset: data.offset, origin, grab, turned: 0, last };
    this.part = part;
    return part;
  }

  /** The motion for the pointer at (x, y), or null while it cannot be read or nothing changed. The handles follow it at once. */
  dragTo(view: ViewState, lens: Lens, x: number, y: number): MoveHandleChange | null {
    const d = this.drag;
    const data = this.current;
    if (!d || !data) return null;
    const basis = cameraBasis(view);
    let change: MoveHandleChange;
    if (d.grip.kind === "arrow") {
      const now = axisParameterAtPointer(view, lens, d.origin, axisDirections[d.grip.axis]!, x, y, basis);
      if (now === null) return null;
      const offset: [number, number, number] = [d.startOffset[0], d.startOffset[1], d.startOffset[2]];
      offset[d.grip.axis] = d.startOffset[d.grip.axis] + (now - d.grab);
      const before = d.last.kind === "translate" ? d.last.offset : d.startOffset;
      if (offset[0] === before[0] && offset[1] === before[1] && offset[2] === before[2]) return null;
      change = { kind: "translate", axis: d.grip.axis, offset };
      this.current = { ...data, offset };
    } else {
      const now = ringAngleAtPointer(view, lens, d.origin, d.grip.axis, x, y, basis);
      if (now === null) return null;
      // The angle since the press, carried on across the turn through 180 degrees.
      const turned = d.turned + wrapPi(now - d.grab - d.turned);
      if (turned === d.turned && d.last.kind === "rotate") return null;
      d.turned = turned;
      const f = handleFrame(view, lens, data, basis);
      const anchor = f ? ringPoint(f, d.grip.axis, now, 1.2) : d.origin;
      change = { kind: "rotate", axis: d.grip.axis, angleDeg: (turned * 180) / Math.PI, anchor };
    }
    d.last = change;
    return change;
  }

  /** The button went up: the drag ends with the last value. Null when no drag runs. */
  release(): MoveHandleChange | null {
    const d = this.drag;
    if (!d) return null;
    this.drag = null;
    return d.last;
  }

  /** Esc, the right button, or the host took the handles away: the drag ends and the data goes back to what the drag started with. True when a drag ran. */
  cancel(): boolean {
    const d = this.drag;
    if (!d) return false;
    this.drag = null;
    if (this.current && d.grip.kind === "arrow") this.current = { ...this.current, offset: d.startOffset };
    return true;
  }
}

/** The cursor for what is under the pointer. */
export function cursorOf(state: MoveHandleState): string {
  if (state === "draggingArrow" || state === "draggingRing") return "grabbing";
  if (state === "overArrow" || state === "overRing") return "grab";
  return "";
}
