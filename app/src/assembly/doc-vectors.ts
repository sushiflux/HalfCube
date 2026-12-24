// The two shapes of a vector: the stored document and the engine's messages write {x, y, z} (and quaternions {x, y, z, w}), the assembly maths works with
// plain tuples. The conversion lives here once, so no module converts by hand.
import type { Quat, Vec3 } from "./placement.ts";

export interface Xyz {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Xyzw extends Xyz {
  readonly w: number;
}

export const tupleOf = (v: Xyz): Vec3 => [v.x, v.y, v.z];
export const xyzOf = (v: Vec3): { x: number; y: number; z: number } => ({ x: v[0], y: v[1], z: v[2] });
export const quatOf = (q: Xyzw): Quat => [q.x, q.y, q.z, q.w];
export const xyzwOf = (q: Quat): { x: number; y: number; z: number; w: number } => ({ x: q[0], y: q[1], z: q[2], w: q[3] });
