// Where the guides of the analysis displays stand: the start of the arrow that shows a direction. Pure functions, tested in Node.
import type { Vec3 } from "../../document/types.ts";
import type { BodyView } from "../../model/index.ts";

/**
 * The point where a ray from the middle of the bodies along `direction` leaves their common box: an arrow that starts there lies on the side of the
 * bodies it points away from and shows the direction without covering them.
 */
export function directionArrowStart(bodies: readonly Pick<BodyView, "bbox">[], direction: Vec3): Vec3 {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { bbox } of bodies) {
    for (const [i, key] of (["x", "y", "z"] as const).entries()) {
      lo[i] = Math.min(lo[i]!, bbox.min[key]);
      hi[i] = Math.max(hi[i]!, bbox.max[key]);
    }
  }
  const centre = lo.map((v, i) => (v + hi[i]!) / 2);
  const d = [direction.x, direction.y, direction.z];
  // How far the ray goes before it leaves the box: the smallest distance over the axes it moves along.
  const reach = Math.min(...d.map((c, i) => (Math.abs(c) > 1e-12 ? (hi[i]! - lo[i]!) / 2 / Math.abs(c) : Infinity)));
  const t = Number.isFinite(reach) ? reach : 0;
  return { x: centre[0]! + d[0]! * t, y: centre[1]! + d[1]! * t, z: centre[2]! + d[2]! * t };
}

/** The bounding boxes of bodies as one string: the part of a memo's dependencies that says whether an arrow has to be placed again. */
export const boxKey = (bodies: readonly Pick<BodyView, "id" | "bbox">[]): string =>
  bodies.map((b) => `${b.id}:${b.bbox.min.x},${b.bbox.min.y},${b.bbox.min.z},${b.bbox.max.x},${b.bbox.max.y},${b.bbox.max.z}`).join("|");
