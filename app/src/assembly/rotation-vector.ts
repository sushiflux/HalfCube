// The rotation vector (axis times angle, radians) of a ball joint, and the quaternion it stands for. The vector is the stored form of
// the ball's three values; the quaternion is what the maths uses. Reading a vector back from a quaternion has two singular cases,
// both handled here: no turn at all (the axis is undefined) and a half turn (both signs of the axis are the same turn).
import { dot, length, type Vec3 } from "../viewport/math.ts";
import { IDENTITY_QUAT, quatAxisAngle, quatNormalize, type Quat } from "../viewport/rotation.ts";

const TWO_PI = 2 * Math.PI;

export function quatFromRotationVector(v: Vec3): Quat {
  const l = length(v);
  return l < 1e-300 ? IDENTITY_QUAT : quatAxisAngle(v, l);
}

/**
 * The rotation vector of a quaternion. Without `near` the angle is in 0..pi; at a half turn the axis gets a fixed sign (its first
 * non-zero component positive). With `near` (the previous vector) the equivalent vector closest to it is taken, so that a
 * motion that goes past pi continues instead of jumping to the other side. A turn of zero gives the zero vector (or, after whole turns, the nearest whole number of turns about the previous axis).
 */
export function rotationVectorFromQuat(q: Quat, near?: Vec3): Vec3 {
  let n = quatNormalize(q);
  if (n[3] < 0) n = [-n[0], -n[1], -n[2], -n[3]];
  const s = Math.hypot(n[0], n[1], n[2]);
  if (s < 1e-12) {
    // No turn, or a whole number of turns: the axis is undefined. After full turns the previous vector's axis is kept, so the value goes on.
    const l = near ? length(near) : 0;
    const turns = Math.round(l / TWO_PI);
    return near && turns > 0 ? [(near[0] / l) * TWO_PI * turns, (near[1] / l) * TWO_PI * turns, (near[2] / l) * TWO_PI * turns] : [0, 0, 0];
  }
  const theta = 2 * Math.atan2(s, n[3]);
  let axis: Vec3 = [n[0] / s, n[1] / s, n[2] / s];
  if (!near) {
    if (Math.PI - theta < 1e-9) {
      const first = axis.find((c) => Math.abs(c) > 1e-12) ?? 1;
      if (first < 0) axis = [-axis[0], -axis[1], -axis[2]];
    }
    return [axis[0] * theta, axis[1] * theta, axis[2] * theta];
  }
  // The same turn is theta + 2*pi*k about the same axis (the negative axis is k = -1 with the supplement angle).
  const k0 = Math.round((dot(near, axis) - theta) / TWO_PI);
  let best: Vec3 = [0, 0, 0];
  let bestDistance = Infinity;
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    const t = theta + TWO_PI * k;
    const c: Vec3 = [axis[0] * t, axis[1] * t, axis[2] * t];
    const d = Math.hypot(c[0] - near[0], c[1] - near[1], c[2] - near[2]);
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  return best;
}
