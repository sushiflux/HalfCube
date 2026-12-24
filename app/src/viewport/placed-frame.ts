// A body that is placed somewhere keeps its own coordinates: its mesh, its edges and its corners are never moved. What looks at it is moved instead. Here the
// camera, a ray, the plane of a section and the viewer of an outline become what they are in the coordinates of the part, and what was found there goes back to
// the world. A placement only turns and moves, so every length, every depth and every distance in pixels is the same on both sides.
//
// "Nothing placed" is the absence of a placement: then the very same objects come back. Plain arithmetic in 64-bit numbers, tested in Node.
import { applyDirection, applyPlacement, conjugate, type Placement } from "../assembly/placement.ts";
import type { CameraBasis, Ray } from "./camera.ts";
import { boundsCorners, emptyBounds, expandBounds, isEmptyBounds, sub, type Bounds, type Vec3 } from "./math.ts";
import { quatRotate } from "./rotation.ts";
import type { CutPlane, Outline } from "./section-clip.ts";
import type { SilhouetteViewer } from "./silhouette.ts";

export type At = Placement | null;

/** A world point in the coordinates of the part: the difference first, then the turn, so parts far from the origin lose nothing. */
export const pointIn = (at: At, p: Vec3): Vec3 => (at ? quatRotate(conjugate(at.turn), sub(p, at.move)) : p);
export const directionIn = (at: At, d: Vec3): Vec3 => (at ? quatRotate(conjugate(at.turn), d) : d);
/** A point of the part in the world. */
export const pointOut = (at: At, p: Vec3): Vec3 => (at ? applyPlacement(at, p) : p);
export const directionOut = (at: At, d: Vec3): Vec3 => (at ? applyDirection(at, d) : d);

export const rayIn = (at: At, ray: Ray): Ray => (at ? { origin: pointIn(at, ray.origin), dir: directionIn(at, ray.dir) } : ray);

export const basisIn = (at: At, b: CameraBasis): CameraBasis =>
  at ? { eye: pointIn(at, b.eye), right: directionIn(at, b.right), up: directionIn(at, b.up), forward: directionIn(at, b.forward) } : b;

export const planeIn = <P extends CutPlane>(at: At, plane: P): CutPlane => (at ? { point: pointIn(at, plane.point), normal: directionIn(at, plane.normal) } : plane);

/** An outline worked out in the coordinates of the part, as it lies in the world. */
export const outlineOut = (at: At, o: Outline): Outline => (at ? { ...o, anchor: pointOut(at, o.anchor), u: directionOut(at, o.u), v: directionOut(at, o.v) } : o);

export const viewerIn = (at: At, v: SilhouetteViewer): SilhouetteViewer =>
  !at ? v : v.kind === "perspective" ? { kind: v.kind, eye: pointIn(at, v.eye) } : { kind: v.kind, forward: directionIn(at, v.forward) };

/** The box around a placed box: cheap, and never too small. For a part that is being moved. */
export function boundsOut(at: At, b: Bounds): Bounds {
  if (!at || isEmptyBounds(b)) return b;
  return boundsCorners(b).reduce((box, c) => expandBounds(box, pointOut(at, c)), emptyBounds());
}

/** The box around placed points, as tight as if they had been moved themselves. `own`: the box around the points where they are. */
export function tightBoundsOut(at: At, positions: ArrayLike<number>, own: Bounds): Bounds {
  if (!at || isEmptyBounds(own)) return own;
  const [x, y, z] = at.turn;
  if (x === 0 && y === 0 && z === 0) return { min: pointOut(at, own.min), max: pointOut(at, own.max) };
  // The rows of the turn, so a large mesh costs nine products per point and no objects.
  const ex = directionOut(at, [1, 0, 0]), ey = directionOut(at, [0, 1, 0]), ez = directionOut(at, [0, 0, 1]);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const px = positions[i]!, py = positions[i + 1]!, pz = positions[i + 2]!;
    for (let k = 0; k < 3; k++) {
      const v = ex[k]! * px + ey[k]! * py + ez[k]! * pz;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
  }
  const m = at.move;
  return { min: [min[0]! + m[0], min[1]! + m[1], min[2]! + m[2]], max: [max[0]! + m[0], max[1]! + m[1], max[2]! + m[2]] };
}

/** The very same place, number by number: nothing has to be made again. */
export function samePlace(a: At, b: At): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.move.every((v, i) => v === b.move[i]) && a.turn.every((v, i) => v === b.turn[i]);
}
