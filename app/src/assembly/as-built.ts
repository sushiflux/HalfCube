// "As built": the joint is made where the two parts already are, and nothing moves. The difference between the two frames is stored as
// a residual placement (it replaces offset and angle), and all values start at zero. Works for every type; the residual is the full
// placement between the (flipped) frame A and frame B, so it also holds a sideways shift or a tilt that offset and angle could not.
//
// The residual is worked out from several frames and placements, so what should be 0 comes out as 1e-13: that noise is set to exactly 0 (placement.ts, snapPlacement).
// When the two frames lie on each other the residual is exactly the identity, and it is still stored: the joint was made as built, and the document keeps saying so
// (a change of a side or of the flip makes it as built again from where the parts lie then).
import type { Frame } from "./frame.ts";
import { framePlacement } from "./frame.ts";
import { FLIP_PLACEMENT } from "./joint-motion.ts";
import { jointDof, type JointSpec } from "./joint-types.ts";
import { composePlacements, normalisePlacement, relativePlacement, snapPlacement, type Placement } from "./placement.ts";

/** The residual to store so that, at zero values, part B stays at `placementB` while part A stays at `placementA`. Rounding noise below the thresholds of placement.ts is exactly 0. */
export function asBuiltResidual(placementA: Placement, frameA: Frame, flip: boolean, placementB: Placement, frameB: Frame): Placement {
  const a = composePlacements(placementA, framePlacement(frameA));
  const onA = flip ? composePlacements(a, FLIP_PLACEMENT) : a;
  return snapPlacement(normalisePlacement(relativePlacement(onA, composePlacements(placementB, framePlacement(frameB)))));
}

/** The spec and the values of the joint as built: the given spec with the residual instead of offset and angle, and zero values. */
export function asBuiltJoint(spec: JointSpec, placementA: Placement, frameA: Frame, placementB: Placement, frameB: Frame): { spec: JointSpec; values: number[] } {
  const built: { -readonly [K in keyof JointSpec]: JointSpec[K] } = { ...spec, asBuilt: asBuiltResidual(placementA, frameA, spec.flip ?? false, placementB, frameB) };
  delete built.offset;
  delete built.angle;
  return { spec: built, values: new Array<number>(jointDof(spec.type)).fill(0) };
}
