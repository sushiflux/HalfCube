// Limits: cut values to their range and say whether a limit was hit. A value exactly on a limit counts as a hit (the part stands at the
// stop) but is not changed; a value beyond it is cut to the limit.
import type { Vec3 } from "../viewport/math.ts";
import { normalize } from "../viewport/math.ts";
import { quatAxisAngle, quatMultiply, quatNormalize, type Quat } from "../viewport/rotation.ts";
import { jointDof, type BallLimits, type JointSpec, type ValueLimit } from "./joint-types.ts";
import { quatFromRotationVector, rotationVectorFromQuat } from "./rotation-vector.ts";
import { conjugate } from "./placement.ts";

export type LimitHit =
  | { readonly what: "value"; readonly index: number; readonly side: "min" | "max"; /** How far the value was beyond the limit; 0 = exactly on it. */ readonly excess: number }
  | { readonly what: "cone"; readonly excess: number }
  | { readonly what: "twist"; readonly side: "min" | "max"; readonly excess: number };

export interface ClampResult {
  /** The values to use. */
  readonly values: number[];
  readonly hits: LimitHit[];
  /** True when at least one value was changed (as opposed to only touching a limit). */
  readonly changed: boolean;
}

/** The turn about Z (radians, -pi..pi) and the swing that remains, q = swing * twist. At a swing of exactly half a turn the twist is undefined and is 0. */
export function swingTwist(q: Quat): { swing: Quat; twist: number } {
  let n = quatNormalize(q);
  if (n[3] < 0) n = [-n[0], -n[1], -n[2], -n[3]];
  const l = Math.hypot(n[3], n[2]);
  if (l < 1e-12) return { swing: n, twist: 0 };
  const t: Quat = [0, 0, n[2] / l, n[3] / l];
  return { swing: quatNormalize(quatMultiply(n, conjugate(t))), twist: 2 * Math.atan2(n[2], n[3]) };
}

const twistQuat = (angle: number): Quat => quatAxisAngle([0, 0, 1], angle);

function clampBall(values: readonly number[], limits: BallLimits): ClampResult {
  const v: Vec3 = [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
  const hits: LimitHit[] = [];
  const q = quatFromRotationVector(v);
  const { swing, twist } = swingTwist(q);
  let newSwing = swing;
  let newTwist = twist;
  let changed = false;

  if (limits.cone !== undefined && limits.cone < Math.PI) {
    const phi = 2 * Math.atan2(Math.hypot(swing[0], swing[1], swing[2]), swing[3]);
    if (phi >= limits.cone) {
      hits.push({ what: "cone", excess: phi - limits.cone });
      if (phi > limits.cone) {
        newSwing = quatAxisAngle(normalize([swing[0], swing[1], 0]), limits.cone);
        changed = true;
      }
    }
  }
  if (limits.twistMin !== undefined && twist <= limits.twistMin) {
    hits.push({ what: "twist", side: "min", excess: limits.twistMin - twist });
    if (twist < limits.twistMin) {
      newTwist = limits.twistMin;
      changed = true;
    }
  } else if (limits.twistMax !== undefined && twist >= limits.twistMax) {
    hits.push({ what: "twist", side: "max", excess: twist - limits.twistMax });
    if (twist > limits.twistMax) {
      newTwist = limits.twistMax;
      changed = true;
    }
  }
  if (!changed) return { values: [...values], hits, changed };
  // The input vector is the reference for continuity, so a cut near half a turn does not jump to the other side.
  const out = rotationVectorFromQuat(quatMultiply(newSwing, twistQuat(newTwist)), v);
  return { values: [out[0], out[1], out[2]], hits, changed };
}

export function clampToLimit(value: number, limit: ValueLimit | undefined, index: number): { value: number; hit?: LimitHit } {
  if (!limit) return { value };
  if (limit.min !== undefined && value <= limit.min) return { value: limit.min, hit: { what: "value", index, side: "min", excess: limit.min - value } };
  if (limit.max !== undefined && value >= limit.max) return { value: limit.max, hit: { what: "value", index, side: "max", excess: value - limit.max } };
  return { value };
}

/** Cuts the values of a joint to its limits. */
export function clampValues(spec: JointSpec, values: readonly number[]): ClampResult {
  if (spec.type === "ball") return spec.ball ? clampBall(values, spec.ball) : { values: [...values], hits: [], changed: false };
  const out: number[] = [];
  const hits: LimitHit[] = [];
  let changed = false;
  values.forEach((value, i) => {
    const r = clampToLimit(value, spec.limits?.[i], i);
    if (r.value !== value) changed = true;
    if (r.hit) hits.push(r.hit);
    out.push(r.value);
  });
  return { values: out, hits, changed };
}

/** The values of the rest position: the stored rest value of each, else 0, cut to the limits. A ball rests at no turn. */
export function restValues(spec: JointSpec): number[] {
  if (spec.type === "ball") return [0, 0, 0];
  const rest = Array.from({ length: jointDof(spec.type) }, (_, i) => spec.limits?.[i]?.rest ?? 0);
  return clampValues(spec, rest).values;
}
