// A rigid placement: a translation in millimetres plus a unit quaternion. The vector and quaternion helpers are the ones of the viewport
// (plain tuples, no three.js), so everything here runs and is tested in Node.
//
// Precision far from the origin: a placement is never turned into a 4x4 matrix. Chains are composed as quaternion products plus one
// rotated translation per step, and the placement of one part relative to another is formed by subtracting the two translations FIRST
// and rotating the small difference afterwards. Two parts a metre apart that both sit 10 km from the origin therefore keep their
// relative position to about 1e-9 mm instead of losing the difference in the rounding of two huge numbers.
import { add, sub, type Vec3 } from "../viewport/math.ts";
import { IDENTITY_QUAT, quatMultiply, quatNormalize, quatRotate, type Quat } from "../viewport/rotation.ts";

export type { Quat, Vec3 };

export interface Placement {
  /** Where the origin of the part lies, mm. */
  readonly move: Vec3;
  /** The orientation of the part, a unit quaternion [x, y, z, w]. */
  readonly turn: Quat;
}

export const IDENTITY_PLACEMENT: Placement = { move: [0, 0, 0], turn: IDENTITY_QUAT };

export const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

/** A placement with the turn normalised to length 1 (a zero or non-finite turn becomes the identity turn). */
export function normalisePlacement(p: Placement): Placement {
  const finite = p.turn.every(Number.isFinite);
  let turn = finite ? quatNormalize(p.turn) : IDENTITY_QUAT;
  // q and -q are the same orientation: keep w >= 0 so equal placements have equal numbers.
  if (turn[3] < 0) turn = [-turn[0], -turn[1], -turn[2], -turn[3]];
  return { move: p.move, turn };
}

/** The placement `a` followed by `b` in a's own system: the point p of the child lands at a.move + a.turn * (b.move + b.turn * p). */
export function composePlacements(a: Placement, b: Placement): Placement {
  return { move: add(a.move, quatRotate(a.turn, b.move)), turn: quatNormalize(quatMultiply(a.turn, b.turn)) };
}

export function invertPlacement(p: Placement): Placement {
  const turn = conjugate(p.turn);
  const m = quatRotate(turn, p.move);
  return { move: [-m[0], -m[1], -m[2]], turn };
}

/**
 * The placement of `b` as seen from `a`, that is invert(a) * b. Formed directly (subtract first, rotate the difference) because that is
 * the numerically safe order for parts far from the origin.
 */
export function relativePlacement(a: Placement, b: Placement): Placement {
  const turn = conjugate(a.turn);
  return { move: quatRotate(turn, sub(b.move, a.move)), turn: quatNormalize(quatMultiply(turn, b.turn)) };
}

/** A point of the part's own coordinates in the coordinates of the space the placement lives in. */
export const applyPlacement = (p: Placement, point: Vec3): Vec3 => add(p.move, quatRotate(p.turn, point));

/** A direction (no translation). */
export const applyDirection = (p: Placement, direction: Vec3): Vec3 => quatRotate(p.turn, direction);

/** The angle in radians of the shortest turn between two orientations, stable for tiny angles (no acos near 1). */
export function turnAngleBetween(a: Quat, b: Quat): number {
  const d = quatMultiply(a, conjugate(b));
  return 2 * Math.atan2(Math.hypot(d[0], d[1], d[2]), Math.abs(d[3]));
}

export interface PlacementTolerance {
  /** mm */
  readonly distance: number;
  /** radians */
  readonly angle: number;
}

/** How far two placements are apart. */
export function placementDeviation(a: Placement, b: Placement): { distance: number; angle: number } {
  return { distance: Math.hypot(a.move[0] - b.move[0], a.move[1] - b.move[1], a.move[2] - b.move[2]), angle: turnAngleBetween(a.turn, b.turn) };
}

/** Equal within the tolerance (q and -q count as equal). */
export function placementsClose(a: Placement, b: Placement, tolerance: PlacementTolerance): boolean {
  const d = placementDeviation(a, b);
  return d.distance <= tolerance.distance && d.angle <= tolerance.angle;
}

// Rounding noise. A placement that is worked out (composed from frames, solved) lands a few ulps beside the clean value: z = 1e-13 where it should be 0, a
// turn component of 1e-17 where there is no turn. Written into the document as it is, that noise shows up as a place that "moved" and as digits nobody typed.
// Below these thresholds a number is noise and becomes exactly 0. They are far below what a model can show (1e-9 mm is the precision the composition above keeps
// for parts a metre apart) and far above double rounding (about 1e-13 mm at 500 mm from the origin, 1e-16 on a quaternion).

/** A length (mm) below this is noise. */
export const SNAP_MM = 1e-9;
/** An angle (degrees) below this is noise. */
export const SNAP_DEGREES = 1e-9;

const RADIANS_PER_DEGREE = Math.PI / 180;

/** A component of a unit quaternion for a turn of SNAP_DEGREES about an axis (sin of the half angle); a component below it is noise. */
const SNAP_QUAT_COMPONENT = Math.sin((SNAP_DEGREES * RADIANS_PER_DEGREE) / 2);

/** What two placements may differ by and still be the same place: the noise thresholds. */
export const SNAP_TOLERANCE: PlacementTolerance = { distance: SNAP_MM, angle: SNAP_DEGREES * RADIANS_PER_DEGREE };

/** A length in mm, or 0 when it is noise. */
export const snapLength = (mm: number): number => (Math.abs(mm) < SNAP_MM ? 0 : mm);

/** An angle in degrees, or 0 when it is noise. */
export const snapDegrees = (degrees: number): number => (Math.abs(degrees) < SNAP_DEGREES ? 0 : degrees);

/**
 * The placement with every component that is noise set to exactly 0 (never -0). When a component of the turn is snapped the turn is normalised again, so it stays a
 * unit quaternion with w >= 0 (the clean values 0 and 1 stay exact, as 1 / 1 is 1).
 */
export function snapPlacement(p: Placement): Placement {
  const move = p.move.map(snapLength) as [number, number, number];
  const turn = p.turn.map((c) => (Math.abs(c) < SNAP_QUAT_COMPONENT ? 0 : c)) as unknown as Quat;
  const sameMove = move.every((v, i) => Object.is(v, p.move[i]));
  const sameTurn = turn.every((v, i) => Object.is(v, p.turn[i]));
  if (sameMove && sameTurn) return p;
  if (sameTurn) return { move, turn: p.turn };
  // Flipping the sign of w (q and -q are the same turn) must not leave a -0 behind: a sum with 0 makes 0 of -0.
  const normalised = normalisePlacement({ move, turn }).turn.map((c) => c + 0) as unknown as Quat;
  return { move, turn: normalised };
}

/** No move and no turn at all, exactly (after snapPlacement: within the noise thresholds). */
export const isIdentityPlacement = (p: Placement): boolean => p.move.every((v) => v === 0) && p.turn[0] === 0 && p.turn[1] === 0 && p.turn[2] === 0;

/** Finite numbers everywhere and a turn that is a unit quaternion within 1e-6. */
export function isValidPlacement(p: Placement): boolean {
  return p.move.every(Number.isFinite) && p.turn.every(Number.isFinite) && Math.abs(Math.hypot(p.turn[0], p.turn[1], p.turn[2], p.turn[3]) - 1) < 1e-6;
}
