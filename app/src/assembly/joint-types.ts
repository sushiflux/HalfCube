// The seven joint types, what values each one has and what the joint is made of. Pure data and checks; the motions are in
// joint-motion.ts, the limits in joint-limits.ts.
import type { Placement } from "./placement.ts";

export type JointType = "rigid" | "revolute" | "slider" | "cylindrical" | "pinSlot" | "planar" | "ball";

export const JOINT_TYPES: readonly JointType[] = ["rigid", "revolute", "slider", "cylindrical", "pinSlot", "planar", "ball"];

/** A length is in millimetres, an angle in radians. */
export type ValueKind = "length" | "angle";

/**
 * The values of each type, in the order they are stored:
 * - revolute: [angle about Z]
 * - slider: [distance along Z]
 * - cylindrical: [distance along Z, angle about Z]
 * - pinSlot: [distance along X, angle about Z]; the turn happens about the Z axis through the moved origin
 * - planar: [distance along X, distance along Y, angle about Z]
 * - ball: the rotation vector [x, y, z] in radians (axis times angle); free rotation about the frame origin
 */
export const VALUE_KINDS: Readonly<Record<JointType, readonly ValueKind[]>> = {
  rigid: [],
  revolute: ["angle"],
  slider: ["length"],
  cylindrical: ["length", "angle"],
  pinSlot: ["length", "angle"],
  planar: ["length", "length", "angle"],
  ball: ["angle", "angle", "angle"],
};

/** Free values of the joint = the degrees of freedom it leaves between its two parts. */
export const jointDof = (type: JointType): number => VALUE_KINDS[type].length;

/** The limit of one value. Both ends are optional; `rest` is the value of the rest position. */
export interface ValueLimit {
  readonly min?: number;
  readonly max?: number;
  readonly rest?: number;
}

/**
 * The limits of a ball joint. `cone` is the largest angle (radians, 0 to pi) between the Z axes of the two sides. `twistMin` and
 * `twistMax` bound the turn about Z that remains once the swing is taken out (radians, within -pi to pi).
 */
export interface BallLimits {
  readonly cone?: number;
  readonly twistMin?: number;
  readonly twistMax?: number;
}

/**
 * Everything that describes a joint apart from its two frames and its values. B sits on A like this: frame A, then the flip (a half
 * turn about the X axis of the frame, so that the Z axes face each other), then the offset along Z and the angle about Z, then the
 * motion of the type, then the inverse of frame B.
 */
export interface JointSpec {
  readonly type: JointType;
  /** Distance along Z of the (flipped) frame, mm. Ignored when `asBuilt` is set. */
  readonly offset?: number;
  /** Turn about Z of the (flipped) frame, radians. Ignored when `asBuilt` is set. */
  readonly angle?: number;
  readonly flip?: boolean;
  /** The stored residual of an "as built" joint; replaces offset and angle (see as-built.ts). */
  readonly asBuilt?: Placement;
  /** One entry per value (not for ball). */
  readonly limits?: readonly ValueLimit[];
  /** Only for ball. */
  readonly ball?: BallLimits;
}

export type JointProblem =
  | { readonly kind: "valueCount"; readonly expected: number; readonly actual: number }
  | { readonly kind: "notFinite"; readonly what: "values" | "offset" | "angle" | "limits" | "asBuilt" }
  | { readonly kind: "limitOrder"; readonly index: number }
  | { readonly kind: "ballLimit" };

const isNumber = (v: number | undefined): boolean => v === undefined || Number.isFinite(v);

/** The problems that make a joint unusable. An empty list means it can be calculated. A value outside its limits is no problem; it is cut. */
export function checkJoint(spec: JointSpec, values: readonly number[]): JointProblem[] {
  const problems: JointProblem[] = [];
  const expected = jointDof(spec.type);
  if (values.length !== expected) problems.push({ kind: "valueCount", expected, actual: values.length });
  if (!values.every(Number.isFinite)) problems.push({ kind: "notFinite", what: "values" });
  if (!isNumber(spec.offset)) problems.push({ kind: "notFinite", what: "offset" });
  if (!isNumber(spec.angle)) problems.push({ kind: "notFinite", what: "angle" });
  if (spec.asBuilt && !(spec.asBuilt.move.every(Number.isFinite) && spec.asBuilt.turn.every(Number.isFinite))) problems.push({ kind: "notFinite", what: "asBuilt" });
  (spec.limits ?? []).forEach((l, index) => {
    if (![l.min, l.max, l.rest].every(isNumber)) problems.push({ kind: "notFinite", what: "limits" });
    else if (l.min !== undefined && l.max !== undefined && l.min > l.max) problems.push({ kind: "limitOrder", index });
  });
  const b = spec.ball;
  if (b) {
    if (![b.cone, b.twistMin, b.twistMax].every(isNumber)) problems.push({ kind: "notFinite", what: "limits" });
    else if ((b.cone !== undefined && b.cone < 0) || (b.twistMin !== undefined && b.twistMax !== undefined && b.twistMin > b.twistMax)) problems.push({ kind: "ballLimit" });
  }
  return problems;
}
