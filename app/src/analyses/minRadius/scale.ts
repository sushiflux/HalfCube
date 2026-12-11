// The look of the minimum radius display and what it says in numbers. The colour of a point is its radius of curvature on the side that counts, from the tightest
// (value 0) up to the limit; every point that is not tighter than the limit (flat ones included) has the neutral end of the scale. The number and the place of the
// smallest radius come from the engine, which reads the surface itself, so they are exact between the points of the mesh. Pure functions, tested in Node.
import type { Vec3 } from "../../document/types.ts";
import type { MinRadiusFace } from "../../engine/generated/protocol.ts";
import { RADIUS_STOPS } from "../../theme/analysis-scales.ts";
import type { AnalysisScale } from "../../viewport/types.ts";

export type RadiusSide = "both" | "convex" | "concave";

/** One object: the colours are uploaded once. */
export const RADIUS_SCALE: AnalysisScale = { kind: "smooth", stops: RADIUS_STOPS };

/** A curvature below this (1/mm, a radius of ten metres) counts as flat: the points of a plane have rounding noise there. */
export const FLAT_CURVATURE = 1e-4;

/** The ends of the scale: 0 and the limit (mm). */
export const radiusRange = (limit: number): { lo: number; hi: number } => ({ lo: 0, hi: limit });

/**
 * The radius (mm) of every point on the side that counts, held to the limit: the curvatures k1 and k2 are positive where the surface is convex seen from outside.
 * A point that is flat on that side has the limit.
 */
export function radiusValues(k1: ArrayLike<number>, k2: ArrayLike<number>, limit: number, side: RadiusSide): Float32Array {
  const out = new Float32Array(k1.length);
  for (let i = 0; i < out.length; i++) {
    const a = k1[i]!, b = k2[i]!;
    const convex = Math.max(a, b, 0);
    const concave = Math.max(-a, -b, 0);
    const tightest = side === "convex" ? convex : side === "concave" ? concave : Math.max(convex, concave);
    out[i] = tightest > FLAT_CURVATURE ? Math.min(1 / tightest, limit) : limit;
  }
  return out;
}

/** A smallest radius and where it lies. */
export interface RadiusSpot {
  /** mm */
  readonly radius: number;
  readonly point: Vec3;
  /** The persistent name of the face. */
  readonly face: string;
  readonly body: string;
  /** In closed form (plane, cylinder, cone, sphere, torus), not found by sampling. */
  readonly exact: boolean;
}

/** What the properties and the legend read of an entry: the smallest radius of the target on each side (null: the target is nowhere curved that way). */
export interface RadiusFacts {
  readonly convex: RadiusSpot | null;
  readonly concave: RadiusSpot | null;
}

/** The smallest of a number of spots; the first one wins a tie. */
const smaller = (a: RadiusSpot | null, b: RadiusSpot | null): RadiusSpot | null => (a && b ? (b.radius < a.radius ? b : a) : (a ?? b));

/** The smallest radius on each side over the faces of all bodies. */
export function radiusFacts(answers: readonly { body: string; faces: readonly MinRadiusFace[] }[]): RadiusFacts {
  let convex: RadiusSpot | null = null;
  let concave: RadiusSpot | null = null;
  for (const { body, faces } of answers) {
    for (const f of faces) {
      if (f.convex) convex = smaller(convex, { radius: f.convex.radius, point: f.convex.point, face: f.name, body, exact: f.exact });
      if (f.concave) concave = smaller(concave, { radius: f.concave.radius, point: f.concave.point, face: f.name, body, exact: f.exact });
    }
  }
  return { convex, concave };
}

/** The smallest radius on the side that counts, and which side it is on; null when there is none. */
export function smallestSpot(facts: RadiusFacts, side: RadiusSide): { spot: RadiusSpot; side: "convex" | "concave" } | null {
  const convex = side === "concave" ? null : facts.convex;
  const concave = side === "convex" ? null : facts.concave;
  if (convex && concave) return concave.radius < convex.radius ? { spot: concave, side: "concave" } : { spot: convex, side: "convex" };
  if (convex) return { spot: convex, side: "convex" };
  return concave ? { spot: concave, side: "concave" } : null;
}

/** The place of the smallest radius on the side that counts, as the viewport's triple; null when there is none. */
export function placeOf(facts: RadiusFacts | null, side: RadiusSide): readonly [number, number, number] | null {
  const smallest = facts ? smallestSpot(facts, side) : null;
  return smallest ? [smallest.spot.point.x, smallest.spot.point.y, smallest.spot.point.z] : null;
}

/** The facts of a status, or null when it carries none of this kind. */
export function factsOf(facts: unknown): RadiusFacts | null {
  const f = facts as Partial<RadiusFacts> | null | undefined;
  return f && typeof f === "object" && "convex" in f && "concave" in f ? (f as RadiusFacts) : null;
}

/** The five tick values of the bar, from the tightest to the limit (mm). */
export const radiusTicks = (limit: number): number[] => [0, 1, 2, 3, 4].map((i) => (limit * i) / 4);

/** The CSS gradient of the colour bar in the window: the same stops as the surface. */
export const radiusGradientCss = (): string => `linear-gradient(90deg,${RADIUS_STOPS.map((s) => `${s.colour} ${(s.at * 100).toFixed(1)}%`).join(",")})`;
