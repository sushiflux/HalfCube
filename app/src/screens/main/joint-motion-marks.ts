// Where the limits of a chosen connection are drawn in the view: an arc around the axis for a value that turns, a rail along the axis for a value that slides,
// each with the stretch the value may take, the point it stands at and a grip at each end. In the coordinates of the document, at the place the view works in.
// Pure, tested in Node.
import { jointSpecOf } from "../../assembly/apply-joints.ts";
import type { JointFrames } from "../../assembly/joint-frames.ts";
import { jointOriginOnA, motionPlacement } from "../../assembly/joint-motion.ts";
import { rangeOf, shownRange, valueKindsOf, type ValueRange } from "../../assembly/joint-drive.ts";
import { partBox } from "../../assembly/part-box.ts";
import { applyDirection, applyPlacement, composePlacements, type Placement } from "../../assembly/placement.ts";
import { activePlaceOf } from "../../document/active-place.ts";
import { jointsOf, spaceLookup } from "../../document/joints.ts";
import { expandPlaces, occurrencesOf } from "../../document/occurrences.ts";
import type { HalfCubeDocument, Joint } from "../../document/types.ts";
import type { BoundingBox } from "../../engine/generated/protocol.ts";
import type { Vec3 } from "../../viewport/math.ts";

const RAD = Math.PI / 180;

/** One value of a connection as the view draws it. */
export interface MotionMark {
  /** Which value of the connection. */
  readonly index: number;
  /** "turn": an arc in the plane across `axis`; "slide": a rail along `axis`. */
  readonly shape: "turn" | "slide";
  /** The centre of the arc, or the point of the rail where the value is 0. */
  readonly origin: Vec3;
  /** The axis of the turn, or the direction of the rail. */
  readonly axis: Vec3;
  /** Turn: the direction from the centre at value 0 (across the axis), and the one a quarter turn on; the arc runs in that plane. */
  readonly u: Vec3;
  readonly v: Vec3;
  /** Turn: the radius in mm (to the far side of the moving part, at least a few mm). */
  readonly radius: number;
  /** The value now. */
  readonly value: number;
  /** The stretch drawn: the limits, and where a value has none, half a turn or the size of the part each way. */
  readonly shown: ValueRange;
  /** The stored limits; an open end is infinite. */
  readonly limits: ValueRange;
  /** Slide only: how long the part that moves is along the rail, mm; 100 when it has no box. */
  readonly extent?: number;
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(...a);
  return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : a;
};

/** The point of a mark at a value: on the arc or on the rail. */
export function markPoint(mark: MotionMark, value: number): Vec3 {
  if (mark.shape === "slide") return add(mark.origin, mark.axis, value);
  const t = value * RAD;
  return add(add(mark.origin, mark.u, mark.radius * Math.cos(t)), mark.v, mark.radius * Math.sin(t));
}

/** The value of a turn mark at a point of its plane (degrees, the turn nearest to `near`). */
export function turnValueAt(mark: MotionMark, point: Vec3, near: number): number {
  const d = sub(point, mark.origin);
  const raw = Math.atan2(dot(d, mark.v), dot(d, mark.u)) / RAD;
  return raw + 360 * Math.round((near - raw) / 360);
}

/** The corners of a box. */
const corners = (b: BoundingBox): Vec3[] =>
  Array.from({ length: 8 }, (_, i): Vec3 => [i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z]);

/**
 * The marks of one connection: one per value that turns or slides along a line (a ball and a rigid connection have none, nor has one that is switched off or
 * whose side A is lost). `doc` is the document the view draws, `place` the place the active component is worked at, `boxOf` the box of a body in its own
 * coordinates (for the size of the moving part).
 */
export function motionMarks(doc: HalfCubeDocument, frames: ReadonlyMap<string, JointFrames>, jointId: string, place: string, boxOf: (body: string) => BoundingBox | undefined): MotionMark[] {
  const joint = jointsOf(doc).find((j) => j.id === jointId);
  const f = frames.get(jointId);
  if (!joint || !f || joint.kind === "ball" || joint.kind === "rigid" || joint.suppressed || f.a.state !== "ok") return [];
  const space = spaceLookup(doc)(joint.in);
  if (space === undefined) return [];
  const spacePath = activePlaceOf(doc, space, place);
  const places = new Map(expandPlaces(doc).map((p) => [p.path, p]));
  const placeOf = (side: Joint["a"]): Placement | undefined => {
    const part = side.path[0];
    const path = part === undefined ? spacePath : spacePath === "" ? part : `${spacePath}/${part}`;
    return places.get(path)?.at;
  };
  const atA = placeOf(joint.a);
  if (!atA) return [];
  // The frame of A the motion happens in, in the coordinates of the document.
  const motion = composePlacements(atA, jointOriginOnA(jointSpecOf(joint), f.a.frame));
  const o = applyPlacement(motion, [0, 0, 0]);
  const ax = applyDirection(motion, [1, 0, 0]);
  const ay = applyDirection(motion, [0, 1, 0]);
  const az = applyDirection(motion, [0, 0, 1]);
  // The moving part (side B) in the document, for the size of the shown stretch and the radius of an arc.
  const partB = joint.b.path[0];
  const componentB = partB === undefined ? undefined : occurrencesOf(doc).find((occ) => occ.id === partB)?.component;
  const atB = placeOf(joint.b);
  const box = componentB === undefined ? null : partBox(doc, componentB, boxOf);
  const placedCorners = box && atB ? corners(box).map((c) => applyPlacement(atB, c)) : [];
  const size = box ? Math.hypot(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) : 100;
  // The part that moves (side B unless the connection moves side A) where the model has it, for its length along a rail.
  const moved = joint.moves === "a" ? joint.a : joint.b;
  const movedComponent = occurrencesOf(doc).find((occ) => occ.id === moved.path[0])?.component;
  const movedBox = movedComponent === undefined ? null : partBox(doc, movedComponent, boxOf);
  const atMoved = placeOf(moved);
  const movedCorners = movedBox && atMoved ? corners(movedBox).map((c) => applyPlacement(atMoved, c)) : [];
  const lengthAlong = (axis: Vec3): number => {
    if (movedCorners.length === 0) return 100;
    const along = movedCorners.map((c) => dot(c, axis));
    return Math.max(...along) - Math.min(...along);
  };
  const kinds = valueKindsOf(joint);
  const values = joint.values;
  // The slide of the current values, so an arc stands where the part turns now (cylinder, pin in slot, planar slide first and turn afterwards).
  const slid = applyPlacement(composePlacements(motion, motionPlacement(joint.kind, kinds.map((k, i) => (k === "length" ? (values[i] ?? 0) : 0)))), [0, 0, 0]);
  const out: MotionMark[] = [];
  kinds.forEach((kind, index) => {
    const value = values[index] ?? 0;
    const shown = shownRange(joint, index, size);
    const limits = rangeOf(joint, index);
    if (kind === "length") {
      const axis = joint.kind === "slider" || joint.kind === "cylindrical" ? az : index === 0 ? ax : ay;
      out.push({ index, shape: "slide", origin: o, axis, u: ax, v: ay, radius: 0, value, shown, limits, extent: lengthAlong(axis) });
      return;
    }
    // The radius reaches the far side of the moving part, measured across the axis; the arc starts where that side stood at value 0.
    let radius = 0;
    let far: Vec3 | null = null;
    for (const c of placedCorners) {
      const d = sub(c, slid);
      const across = sub(d, [az[0] * dot(d, az), az[1] * dot(d, az), az[2] * dot(d, az)]);
      const r = Math.hypot(...across);
      if (r > radius) {
        radius = r;
        far = across;
      }
    }
    let u = ax;
    let v = ay;
    if (far && radius > 1e-6) {
      // The direction of the far side now, turned back by the value: the direction at value 0.
      const now = unit(far);
      const t = -value * RAD;
      const back = add([now[0] * Math.cos(t), now[1] * Math.cos(t), now[2] * Math.cos(t)], cross(az, now), Math.sin(t));
      u = unit(back);
      v = cross(az, u);
    }
    out.push({ index, shape: "turn", origin: slid, axis: az, u, v, radius: Math.max(radius, 5), value, shown, limits });
  });
  return out;
}

/** The size of the moving part of a connection (side B): the diagonal of its box, for the stretch shown of a value without limits; 100 mm when it has none. */
export function movingPartSize(doc: HalfCubeDocument, joint: Joint, boxOf: (body: string) => BoundingBox | undefined): number {
  const part = joint.b.path[0];
  const component = part === undefined ? undefined : occurrencesOf(doc).find((occ) => occ.id === part)?.component;
  const box = component === undefined ? null : partBox(doc, component, boxOf);
  return box ? Math.hypot(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) : 100;
}

/** Where the grips of a value stand: at a limit, or where it has none, a little beyond the way the part has gone (a turn) or at the end of the shown stretch. */
export function gripValues(mark: Pick<MotionMark, "shape" | "limits" | "shown" | "value">): { lower: number; upper: number } {
  const { limits, shown, value } = mark;
  if (mark.shape === "slide") return { lower: Number.isFinite(limits.min) ? limits.min : shown.min, upper: Number.isFinite(limits.max) ? limits.max : shown.max };
  const upper = Number.isFinite(limits.max) ? limits.max : Math.max(0, value, Number.isFinite(limits.min) ? limits.min : -Infinity) + 30;
  const lower = Number.isFinite(limits.min) ? limits.min : Math.min(0, value, Number.isFinite(limits.max) ? limits.max : Infinity) - 30;
  return { lower, upper };
}

/**
 * The connection that moves a part chosen in the view (its way of places, "i7/i3"): one that can move and is switched on, with the part as its moving side B
 * first, else as side A. Null when no connection moves the part (a rigid one does not count: the bar would have nothing to move).
 */
export function jointOfPart(doc: HalfCubeDocument, path: string): string | null {
  const id = path.split("/").pop() ?? "";
  if (id === "") return null;
  const list = jointsOf(doc).filter((j) => valueKindsOf(j).length > 0 && !j.suppressed);
  return (list.find((j) => j.b.path[0] === id) ?? list.find((j) => j.a.path[0] === id))?.id ?? null;
}
