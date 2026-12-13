// What a thing picked in the 3D view is for a wall dialog: a curve of a sketch or an edge of a body, turned at once into the reference the step stores.
// What a link is, and whether it is closed, comes from the shared chain choice (steps/common/chain-pick.ts); a wall adds its own rules on top: it
// needs open curves, and the sketch curves must come from one sketch (a body edge stands in the plane the engine finds for it). A curve a sketch
// projects from a body (world.projected) is a sketch curve too; the engine reads it from the solved sketch (reference_unsuitable with the reason
// projected_curve_gone once the sketch no longer projects it). Everything finer
// (a spline that closes on itself, curves that do not make a chain, a gap, an edge off the plane of the sketch) is the engine's answer at the rebuild
// (reference_unsuitable). The order of the clicks does not matter (the engine orders the curves by their ends). Pure functions, run in Node.
import type { GeomRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { chainElementOf, entityOfChainRef, isChainRef, sameChainRef, type ChainRef, type ChainWorld } from "../common/chain-pick.ts";

/** Why a pick serves nothing: a closed curve, a thing that is no curve or edge, or a sketch curve of another sketch than the ones already chosen. */
export type CurveRefusal = "closed" | "notUsable" | "otherSketch";

export type CurvePick = { geom: ChainRef } | { refusal: CurveRefusal };

/** The curve or edge a pick of the view stands for, as a reference. `chosen` is what is chosen already: all sketch curves must come from one sketch. */
export function curvePick(ref: EntityRef, world: ChainWorld, chosen: readonly GeomRef[]): CurvePick {
  const element = chainElementOf(ref, world);
  if ("refusal" in element) return { refusal: "notUsable" };
  if (element.closed) return { refusal: "closed" };
  const geom = element.geom;
  if (geom.kind === "sketchCurve" && chosen.some((g) => g.kind === "sketchCurve" && g.sketch !== geom.sketch)) return { refusal: "otherSketch" };
  return { geom };
}

/** The view's entity of a stored reference (to mark it as chosen); null for a reference that is no curve or edge, or that the shown model does not have. */
export function entityOfCurve(geom: GeomRef, bodies: readonly BodyView[], projected?: ChainWorld["projected"]): EntityRef | null {
  return isChainRef(geom) ? entityOfChainRef(geom, bodies, projected) : null;
}

export const sameCurve = (a: GeomRef, b: GeomRef): boolean => sameChainRef(a, b);
