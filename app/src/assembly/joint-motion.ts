// Values -> motion: what each joint type allows, as a placement of side B relative to its own joint frame, and how that joint
// puts part B in the coordinates of part A. The same formula runs for every type, the rigid one included (it just has no values).
import { quatAxisAngle, type Quat } from "../viewport/rotation.ts";
import { framePlacement, type Frame } from "./frame.ts";
import type { JointSpec, JointType } from "./joint-types.ts";
import { quatFromRotationVector } from "./rotation-vector.ts";
import { composePlacements, IDENTITY_PLACEMENT, invertPlacement, type Placement } from "./placement.ts";

const Z: readonly [number, number, number] = [0, 0, 1];
const turnAboutZ = (angle: number): Quat => quatAxisAngle(Z, angle);
const at = (v: readonly number[], i: number): number => v[i] ?? 0;

/**
 * The motion of a type for the given values, in the joint frame. Pin-slot and planar slide first and turn afterwards, so the
 * turn is about the Z axis through the moved origin.
 */
export function motionPlacement(type: JointType, values: readonly number[]): Placement {
  switch (type) {
    case "rigid":
      return IDENTITY_PLACEMENT;
    case "revolute":
      return { move: [0, 0, 0], turn: turnAboutZ(at(values, 0)) };
    case "slider":
      return { move: [0, 0, at(values, 0)], turn: IDENTITY_PLACEMENT.turn };
    case "cylindrical":
      return { move: [0, 0, at(values, 0)], turn: turnAboutZ(at(values, 1)) };
    case "pinSlot":
      return { move: [at(values, 0), 0, 0], turn: turnAboutZ(at(values, 1)) };
    case "planar":
      return { move: [at(values, 0), at(values, 1), 0], turn: turnAboutZ(at(values, 2)) };
    case "ball":
      return { move: [0, 0, 0], turn: quatFromRotationVector([at(values, 0), at(values, 1), at(values, 2)]) };
  }
}

/** The half turn about the X axis of a frame: the Z axes of the two sides then face each other. */
export const FLIP_PLACEMENT: Placement = { move: [0, 0, 0], turn: [1, 0, 0, 0] };

/** What lies between the (flipped) frame A and the motion: the stored as-built residual, or the offset along Z and the angle about Z. */
export function jointBase(spec: JointSpec): Placement {
  if (spec.asBuilt) return spec.asBuilt;
  return { move: [0, 0, spec.offset ?? 0], turn: turnAboutZ(spec.angle ?? 0) };
}

/** Frame A, the flip and the base: the frame of A in which the motion happens, in the coordinates of part A. */
export function jointOriginOnA(spec: JointSpec, frameA: Frame): Placement {
  const a = framePlacement(frameA);
  return composePlacements(spec.flip ? composePlacements(a, FLIP_PLACEMENT) : a, jointBase(spec));
}

/** Part B in the coordinates of part A. */
export function relativeJointPlacement(spec: JointSpec, values: readonly number[], frameA: Frame, frameB: Frame): Placement {
  const onA = composePlacements(jointOriginOnA(spec, frameA), motionPlacement(spec.type, values));
  return composePlacements(onA, invertPlacement(framePlacement(frameB)));
}

/** B is placed from an already placed A. */
export const placeFromA = (pa: Placement, rel: Placement): Placement => composePlacements(pa, rel);

/** A is placed from an already placed B (the joint is walked the other way round). */
export const placeFromB = (pb: Placement, rel: Placement): Placement => composePlacements(pb, invertPlacement(rel));
