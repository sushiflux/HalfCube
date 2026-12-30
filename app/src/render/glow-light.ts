// How much brighter a small glowing part is made for the render program. The strength of a glow is the brightness of its surface, so a small bulb would light next to
// nothing beside a lamp shade at the same setting. Glowing parts that lie close together (a bulb, the diodes of a strip) count as one lamp: a lamp whose glowing
// surface is smaller than a share of the square of the scene radius is made brighter until it gives off as much light as a surface of that size. A larger surface stays
// as it is set, and lamps far from each other do not touch each other. Pure.
import type { Vec3 } from "../viewport/math.ts";

/** The reference surface of one lamp, as a share of the square of the scene radius. */
export const GLOW_AREA_SHARE = 0.5;
const MAX_GLOW_BOOST = 100;
/** Glowing parts with less room between their boxes than this share of the scene radius belong to the same lamp. */
const SAME_LAMP = 0.15;

/** `area` of the glowing surface of one lamp and `radius` of the scene in the same unit of length. */
export const glowBoost = (area: number, radius: number): number => Math.min(MAX_GLOW_BOOST, Math.max(1, (GLOW_AREA_SHARE * radius * radius) / area));

/** The glowing surface of one part at one of its places. */
export interface GlowingPart {
  /** What gets one strength: the mesh of the part, which all its places share. */
  readonly key: string;
  readonly area: number;
  readonly min: Vec3;
  readonly max: Vec3;
}

/** Along one axis. */
const apart = (a: GlowingPart, b: GlowingPart, axis: 0 | 1 | 2): number => Math.max(0, a.min[axis] - b.max[axis], b.min[axis] - a.max[axis]);
/** Asked for every two of thousands of parts, so it makes nothing. */
function closer(a: GlowingPart, b: GlowingPart, near: number): boolean {
  const y = apart(a, b, 1), z = apart(a, b, 2);
  return y <= near && z <= near && Math.hypot(apart(a, b, 0), y, z) <= near;
}

/** The boost by key. A part that stands in several lamps gets the smallest, so none of them is brighter than asked. */
export function glowBoosts(parts: readonly GlowingPart[], radius: number): Map<string, number> {
  const lamp = parts.map((_, i) => i);
  const root = (i: number): number => {
    while (lamp[i] !== i) i = lamp[i] = lamp[lamp[i]!]!;
    return i;
  };
  const near = SAME_LAMP * radius;
  // In the order along x, so that only neighbours are compared.
  const order = parts.map((_, i) => i).sort((a, b) => parts[a]!.min[0] - parts[b]!.min[0]);
  for (let i = 0; i < order.length; i++) {
    const a = parts[order[i]!]!;
    for (let j = i + 1; j < order.length && parts[order[j]!]!.min[0] - a.max[0] <= near; j++) {
      if (closer(a, parts[order[j]!]!, near)) lamp[root(order[j]!)] = root(order[i]!);
    }
  }
  const areas = new Map<number, number>();
  parts.forEach((p, i) => areas.set(root(i), (areas.get(root(i)) ?? 0) + p.area));
  const out = new Map<string, number>();
  parts.forEach((p, i) => out.set(p.key, Math.min(out.get(p.key) ?? Infinity, glowBoost(areas.get(root(i))!, radius))));
  return out;
}
