// Motion -> values: the inverse read-out. Given where the two parts really are, which values does the joint have? Angles are read
// relative to a previous value, so a motion that runs past half a turn (or several turns) continues instead of jumping back.
import type { Vec3 } from "../viewport/math.ts";
import { framePlacement, type Frame } from "./frame.ts";
import { jointOriginOnA, motionPlacement } from "./joint-motion.ts";
import type { JointSpec, ValueLimit } from "./joint-types.ts";
import { rotationVectorFromQuat } from "./rotation-vector.ts";
import { composePlacements, placementDeviation, relativePlacement, type Placement } from "./placement.ts";

const TWO_PI = 2 * Math.PI;

/** The angle that is the same direction as `raw`, shifted by whole turns: the one nearest `previous`, else the one that fits the limit, else in -pi..pi. */
export function unwrapAngle(raw: number, previous?: number, limit?: ValueLimit): number {
  const wrapped = raw - TWO_PI * Math.round(raw / TWO_PI);
  if (previous !== undefined && Number.isFinite(previous)) return previous + (raw - previous) - TWO_PI * Math.round((raw - previous) / TWO_PI);
  if (limit?.min === undefined && limit?.max === undefined) return wrapped;
  const lo = limit.min ?? -Infinity;
  const hi = limit.max ?? Infinity;
  let best = wrapped;
  let bestDistance = Infinity;
  for (let k = -3; k <= 3; k++) {
    const c = wrapped + TWO_PI * k;
    const d = c < lo ? lo - c : c > hi ? c - hi : 0;
    if (d < bestDistance - 1e-12 || (Math.abs(d - bestDistance) <= 1e-12 && Math.abs(c) < Math.abs(best))) {
      best = c;
      bestDistance = d;
    }
  }
  return best;
}

/** The angle about Z of a turn, ignoring any tilt (the tilt is the residual, not part of the value). */
const twistAboutZ = (turn: Placement["turn"]): number => 2 * Math.atan2(turn[2], turn[3]);

/** The values that give the motion `m` (the part of the joint after frame A, flip and base). */
export function valuesFromMotion(spec: JointSpec, m: Placement, previous?: readonly number[]): number[] {
  const angle = (raw: number, i: number): number => unwrapAngle(raw, previous?.[i], spec.limits?.[i]);
  switch (spec.type) {
    case "rigid":
      return [];
    case "revolute":
      return [angle(twistAboutZ(m.turn), 0)];
    case "slider":
      return [m.move[2]];
    case "cylindrical":
      return [m.move[2], angle(twistAboutZ(m.turn), 1)];
    case "pinSlot":
      return [m.move[0], angle(twistAboutZ(m.turn), 1)];
    case "planar":
      return [m.move[0], m.move[1], angle(twistAboutZ(m.turn), 2)];
    case "ball": {
      const near: Vec3 | undefined = previous && previous.length >= 3 ? [previous[0]!, previous[1]!, previous[2]!] : undefined;
      const v = rotationVectorFromQuat(m.turn, near);
      return [v[0], v[1], v[2]];
    }
  }
}

export interface ReadOut {
  readonly values: number[];
  /** How far the real placement is from the nearest placement the joint can make: mm and radians. Near 0 when the parts really sit in the joint. */
  readonly residual: { readonly distance: number; readonly angle: number };
}

/** Reads the values of a joint from the current placements of its two parts (any pair of placements, also ones far from the joint's motion). */
export function readValues(spec: JointSpec, frameA: Frame, frameB: Frame, placementA: Placement, placementB: Placement, previous?: readonly number[]): ReadOut {
  const onA = composePlacements(placementA, jointOriginOnA(spec, frameA));
  const onB = composePlacements(placementB, framePlacement(frameB));
  const m = relativePlacement(onA, onB);
  const values = valuesFromMotion(spec, m, previous);
  return { values, residual: placementDeviation(motionPlacement(spec.type, values), m) };
}
