// Shared helpers of the assembly tests: a seeded random source and random placements, frames and joints.
import { makeFrame, type Frame } from "../../../app/src/assembly/frame.ts";
import { JOINT_TYPES, VALUE_KINDS, type JointSpec, type JointType } from "../../../app/src/assembly/joint-types.ts";
import { normalisePlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

/** A small seeded generator (mulberry32): the same seed always gives the same numbers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Random = () => number;

export const between = (r: Random, lo: number, hi: number): number => lo + (hi - lo) * r();

/** A random direction, uniform on the sphere. */
export function randomDirection(r: Random): Vec3 {
  for (;;) {
    const v: Vec3 = [between(r, -1, 1), between(r, -1, 1), between(r, -1, 1)];
    const l = Math.hypot(v[0], v[1], v[2]);
    if (l > 0.1 && l <= 1) return [v[0] / l, v[1] / l, v[2] / l];
  }
}

export function randomPlacement(r: Random, extent: number, centre: Vec3 = [0, 0, 0]): Placement {
  const q = [between(r, -1, 1), between(r, -1, 1), between(r, -1, 1), between(r, -1, 1)] as const;
  return normalisePlacement({
    move: [centre[0] + between(r, -extent, extent), centre[1] + between(r, -extent, extent), centre[2] + between(r, -extent, extent)],
    turn: q,
  });
}

/** A random frame in part coordinates; half of them with an X direction given, half without. */
export function randomFrame(r: Random, extent: number): Frame {
  const origin: Vec3 = [between(r, -extent, extent), between(r, -extent, extent), between(r, -extent, extent)];
  const result = makeFrame(origin, randomDirection(r), r() < 0.5 ? randomDirection(r) : undefined);
  if (!result.ok) throw new Error("random frame");
  return result.frame;
}

export function randomValues(r: Random, type: JointType): number[] {
  return VALUE_KINDS[type].map((kind) => (kind === "angle" ? between(r, -3, 3) : between(r, -80, 80)));
}

export function randomSpec(r: Random, type: JointType = JOINT_TYPES[Math.floor(r() * JOINT_TYPES.length)]!): JointSpec {
  return { type, offset: r() < 0.5 ? between(r, -30, 30) : 0, angle: r() < 0.5 ? between(r, -3, 3) : 0, flip: r() < 0.5 };
}
