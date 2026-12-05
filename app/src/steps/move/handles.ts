// The host side of the arrows and rings in the 3D view, independent of React and of three.js. The view reports a drag as total values (the offset
// of the pivot, the angle since the drag started); this file turns them into the motion the dialog holds, writes it through the seam of the command
// (setTranslation / setFree), and puts the dialog back to what it was when a drag is cancelled. It also keeps the algebra: a rigid motion is "turn about the
// pivot by R, then move by d", p -> R (p - c) + c + d, where c is the centre of the chosen bodies' bounding box before the step.
//
// The handles never add to what the preview already shows: the step computes from the state before it, so every drag starts from the numbers of the draft
// (not from the bodies the preview moved) and writes totals. A drag of an arrow keeps the turn the motion has; a drag of a ring keeps the offset. A motion
// without a turn is written as a translation (the dialog's three fields), one with a turn as a free motion (a 3 x 4 matrix, the step's own kind for it).
import { add, cross, dot, length, normalize, scale, sub, type Bounds, type Vec3 } from "../../viewport/math.ts";
import type { AxisIndex, MoveHandleChange, MoveHandlesData } from "../../viewport/types.ts";
import type { MoveKind } from "./spec.ts";

/** A 3 x 3 rotation in rows (9 numbers). */
export type Mat3 = readonly number[];

export const IDENTITY3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The motion the handles show and change: turn by `rotation` about the pivot, then move by `offset` (mm). */
export interface RigidMotion {
  rotation: Mat3;
  offset: Vec3;
}

const IDENTITY_TOLERANCE = 1e-12;

export const isIdentityRotation = (r: Mat3): boolean => r.every((v, i) => Math.abs(v - IDENTITY3[i]!) <= IDENTITY_TOLERANCE);

const apply3 = (r: Mat3, v: Vec3): Vec3 => [r[0]! * v[0] + r[1]! * v[1] + r[2]! * v[2], r[3]! * v[0] + r[4]! * v[1] + r[5]! * v[2], r[6]! * v[0] + r[7]! * v[1] + r[8]! * v[2]];

function mul3(a: Mat3, b: Mat3): Mat3 {
  const out: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!);
  return out;
}

/** The right-handed turn by `angle` (radians) about a world axis: counter-clockwise looking down the axis. */
export function rotationAbout(axis: AxisIndex, angle: number): Mat3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  if (axis === 0) return [1, 0, 0, 0, c, -s, 0, s, c];
  if (axis === 1) return [c, 0, s, 0, 1, 0, -s, 0, c];
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

/** Makes the rows orthonormal again with determinant +1 (a turn composed many times drifts by rounding; the step refuses anything beyond 1e-9). */
export function orthonormalise(r: Mat3): Mat3 {
  const r0 = normalize([r[0]!, r[1]!, r[2]!]);
  const raw1: Vec3 = [r[3]!, r[4]!, r[5]!];
  const r1 = normalize(sub(raw1, scale(r0, dot(raw1, r0))));
  const r2 = cross(r0, r1);
  return [...r0, ...r1, ...r2];
}

// --- the motion of the draft ---------------------------------------------------------------------------------------------------

/** What the dialog's draft holds, for the handles: the kind, the three lengths of a translation (mm) and the matrix of a free motion (3 rows of 4, mm). */
export interface HandleMotion {
  kind: MoveKind;
  vector: readonly [number, number, number];
  matrix: readonly number[];
}

/**
 * The motion of the draft as the handles show it, given the pivot, or null for a kind they cannot show (a turn about a chosen reference, a move from
 * point to point): the handles are not offered there. The matrix of a free motion is read as rows [R | t] with t = c - R c + d.
 */
export function motionOfDraft(draft: HandleMotion, pivot: Vec3): RigidMotion | null {
  if (draft.kind === "translate") return { rotation: IDENTITY3, offset: draft.vector };
  if (draft.kind !== "free" || draft.matrix.length !== 12) return null;
  const m = draft.matrix;
  const rotation: Mat3 = [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!];
  const t: Vec3 = [m[3]!, m[7]!, m[11]!];
  const offset = add(sub(t, pivot), apply3(rotation, pivot));
  return { rotation, offset };
}

/** The 3 x 4 matrix in rows of a motion about the pivot: [R | c - R c + d]. */
export function matrixOfMotion(motion: RigidMotion, pivot: Vec3): number[] {
  const r = orthonormalise(motion.rotation);
  const t = add(sub(pivot, apply3(r, pivot)), motion.offset);
  return [r[0]!, r[1]!, r[2]!, t[0], r[3]!, r[4]!, r[5]!, t[1], r[6]!, r[7]!, r[8]!, t[2]];
}

/** The same turn, another offset. */
export const withOffset = (motion: RigidMotion, offset: Vec3): RigidMotion => ({ rotation: motion.rotation, offset });

/** The motion turned further by `angle` (radians) about a world axis through the pivot (where the bodies are now: the pivot moves with the offset). */
export const withTurn = (motion: RigidMotion, axis: AxisIndex, angle: number): RigidMotion => ({ rotation: orthonormalise(mul3(rotationAbout(axis, angle), motion.rotation)), offset: motion.offset });

// --- the data for the view -------------------------------------------------------------------------------------------------------

/** The box that holds all of them, or null for none. */
export function unionOf(boxes: readonly Bounds[]): Bounds | null {
  const first = boxes[0];
  if (!first) return null;
  const min: [number, number, number] = [...first.min];
  const max: [number, number, number] = [...first.max];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, b.min[i]!);
      max[i] = Math.max(max[i]!, b.max[i]!);
    }
  }
  return { min, max };
}

/** A box of the engine's bounding-box type ({x, y, z} corners) as the view's: corners as triples. */
export const boundsOf = (box: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }): Bounds => ({ min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] });

export const centreOf = (b: Bounds): Vec3 => scale(add(b.min, b.max), 0.5);

/**
 * The bounding box a body had before the step, from the one the view shows. A new step shows the body where it still is, so the box is as it is. A step
 * that is being edited (without copy) shows the body already moved by what `moved` says: a translation is taken back exactly. A free motion is taken
 * back through its matrix p -> R p + t: the centre of the shown box goes back to where the body stood (exact when the box is turned about its own centre,
 * as the handles do it, and for bodies that are symmetric about their centre); the extents are exchanged back exactly for a turn by a multiple of a
 * right angle and kept as shown for any other turn, which the shown box cannot give back.
 */
export function startBoxOf(shown: Bounds, moved: HandleMotion | null): Bounds {
  if (!moved) return shown;
  if (moved.kind === "translate") return { min: sub(shown.min, moved.vector), max: sub(shown.max, moved.vector) };
  if (moved.kind !== "free" || moved.matrix.length !== 12) return shown;
  const m = moved.matrix;
  const rotation: Mat3 = [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!];
  const transposed: Mat3 = [rotation[0]!, rotation[3]!, rotation[6]!, rotation[1]!, rotation[4]!, rotation[7]!, rotation[2]!, rotation[5]!, rotation[8]!];
  const centre = apply3(transposed, sub(centreOf(shown), [m[3]!, m[7]!, m[11]!]));
  const half = scale(sub(shown.max, shown.min), 0.5);
  const permutes = rotation.every((v) => Math.abs(Math.abs(v) - 1) <= 1e-9 || Math.abs(v) <= 1e-9);
  const back: Vec3 = permutes ? apply3(transposed.map(Math.abs), half) : half;
  return { min: sub(centre, back), max: add(centre, back) };
}

/**
 * The boxes the chosen bodies had before the step, for the ones the model shows. Only the bodies the step had moved when its dialog was opened
 * (`movedIds`) are taken back: a body chosen in the dialog afterwards is still where it was, whatever the step holds, because the preview that moves
 * it has not come back yet.
 */
export function startBoxesOf(ids: readonly string[], bodies: readonly { id: string; bbox: Parameters<typeof boundsOf>[0] }[], movedIds: ReadonlySet<string>, moved: HandleMotion | null): Map<string, Bounds> {
  const out = new Map<string, Bounds>();
  for (const id of ids) {
    const body = bodies.find((b) => b.id === id);
    if (body) out.set(id, startBoxOf(boundsOf(body.bbox), movedIds.has(id) ? moved : null));
  }
  return out;
}

/** What the view needs, or null when nothing can be shown (no body chosen, or a kind the handles cannot show). */
export function handlesDataOf(boxes: readonly Bounds[], draft: HandleMotion | null, dimension: AxisIndex | null): { data: MoveHandlesData; pivot: Vec3; motion: RigidMotion } | null {
  const union = unionOf(boxes);
  if (!union || !draft) return null;
  const pivot = centreOf(union);
  const motion = motionOfDraft(draft, pivot);
  if (!motion) return null;
  return { data: { start: pivot, offset: motion.offset, bounds: union, turned: !isIdentityRotation(motion.rotation), dimension }, pivot, motion };
}

// --- a drag --------------------------------------------------------------------------------------------------------------------

/** What a drag needs of the command (MoveCommand has all of it). */
export interface HandleSeam {
  handleMotion(): HandleMotion | null;
  /** Everything the dialog holds that a drag can change (kind, the fields with the formulas in them, the matrix), to be given back by restoreHandleForm. */
  captureHandleForm(): unknown;
  restoreHandleForm(snapshot: unknown): void;
  /** Writes numbers into the fields of the given directions and switches to a translation; the other fields keep their text. */
  setTranslation(v: { x?: number; y?: number; z?: number }): void;
  setFree(matrix: readonly number[]): void;
}

/** Two lengths or turns are the same when they differ by less than this (mm or the entries of a rotation): a click is not a move. */
const SAME_TOLERANCE = 1e-9;

/**
 * Writes a motion into the dialog: a translation when it has no turn, else a free motion. A translation writes only the directions in `axes` (the
 * others keep their text, a formula for instance); without `axes` it writes all three.
 */
export function writeMotion(seam: Pick<HandleSeam, "setTranslation" | "setFree">, motion: RigidMotion, pivot: Vec3, axes: readonly AxisIndex[] = [0, 1, 2]): void {
  if (!isIdentityRotation(motion.rotation)) return seam.setFree(matrixOfMotion(motion, pivot));
  const v: { x?: number; y?: number; z?: number } = {};
  if (axes.includes(0)) v.x = motion.offset[0];
  if (axes.includes(1)) v.y = motion.offset[1];
  if (axes.includes(2)) v.z = motion.offset[2];
  seam.setTranslation(v);
}

/**
 * One drag of an arrow or a ring: it remembers what the dialog held when the drag started, writes each change of the view as the total motion, and puts
 * everything back on cancel (Esc, the right button). It writes only what the drag really changes: a click without a move writes nothing, an arrow writes
 * its own direction only, and a drag that comes back to where it started gives the dialog back as it was, so a formula in a field is never replaced by
 * its number unless that field is what the user moved.
 */
export class HandleDrag {
  private readonly seam: HandleSeam;
  private readonly pivot: Vec3;
  private readonly from: RigidMotion;
  private readonly snapshot: HandleMotion;
  private readonly form: unknown;
  /** The dialog differs from the snapshot because of this drag. */
  private written = false;

  private constructor(seam: HandleSeam, pivot: Vec3, from: RigidMotion, snapshot: HandleMotion) {
    this.seam = seam;
    this.pivot = pivot;
    this.from = from;
    this.snapshot = snapshot;
    this.form = seam.captureHandleForm();
  }

  /** Starts a drag from the motion the dialog holds now; null when it holds none the handles can show. */
  static begin(seam: HandleSeam, pivot: Vec3): HandleDrag | null {
    const snapshot = seam.handleMotion();
    if (!snapshot) return null;
    const from = motionOfDraft(snapshot, pivot);
    return from ? new HandleDrag(seam, pivot, from, snapshot) : null;
  }

  /** The motion for a change of the view. */
  motionOf(change: MoveHandleChange): RigidMotion {
    if (change.kind === "translate") {
      // Only the dragged axis changed; the others stay what the motion had (the view's copy may be a rounding behind).
      const offset: [number, number, number] = [this.from.offset[0], this.from.offset[1], this.from.offset[2]];
      offset[change.axis] = change.offset[change.axis];
      return withOffset(this.from, offset);
    }
    return withTurn(this.from, change.axis, (change.angleDeg * Math.PI) / 180);
  }

  apply(change: MoveHandleChange): void {
    const motion = this.motionOf(change);
    if (sameMotion(motion, this.from, SAME_TOLERANCE)) {
      // Nothing is different from the start (a click, or a drag that came back): what an earlier move of this drag wrote is taken back.
      this.restore();
      return;
    }
    // A translation that stays a translation changes the directions that differ; a free motion that becomes a plain translation writes all three.
    const axes = this.snapshot.kind === "translate" ? ([0, 1, 2] as const).filter((i) => Math.abs(motion.offset[i] - this.from.offset[i]) > SAME_TOLERANCE) : undefined;
    writeMotion(this.seam, motion, this.pivot, axes);
    this.written = true;
  }

  /** Puts the dialog back to what it held at the start of the drag: kind, fields (formulas included) and the motion. */
  restore(): void {
    if (!this.written) return;
    this.seam.restoreHandleForm(this.form);
    this.written = false;
  }
}

/** For tests: whether two motions are the same within a tolerance. */
export function sameMotion(a: RigidMotion, b: RigidMotion, tolerance = 1e-9): boolean {
  return a.rotation.every((v, i) => Math.abs(v - b.rotation[i]!) <= tolerance) && length(sub(a.offset, b.offset)) <= tolerance;
}
