// A joint side is a frame: an origin, the axis Z and the direction X, all in the coordinates of the part. Y is Z x X. The frame is the
// only thing the joint maths needs from a geometry reference; turning a reference into a frame is done elsewhere.
import { cross, dot, length, scale, sub, type Vec3 } from "../viewport/math.ts";
import { quatFromBasis } from "../viewport/rotation.ts";
import type { Placement } from "./placement.ts";

export interface Frame {
  readonly origin: Vec3;
  /** Unit length. */
  readonly z: Vec3;
  /** Unit length, perpendicular to z. */
  readonly x: Vec3;
}

export type FrameResult =
  | {
      readonly ok: true;
      readonly frame: Frame;
      /** True when no usable X was given and the frame chose one; the caller stores `frame.x` so that it never changes later. */
      readonly xDerived: boolean;
    }
  | { readonly ok: false; readonly reason: "badOrigin" | "badAxis" };

/** An axis shorter than this (or one that is not a number) has no direction. */
const MIN_LENGTH = 1e-12;
/** A given X whose part perpendicular to Z is shorter than this (x is a unit vector) counts as parallel to Z. */
const MIN_PERPENDICULAR = 1e-9;

const finite = (v: Vec3): boolean => v.every(Number.isFinite);

/**
 * The X direction chosen when none is given: the world axis that is least aligned with Z (the first one on an exact tie), with its
 * part along Z removed. It depends on Z only, so the same axis always gives the same frame.
 */
export function defaultXFor(z: Vec3): Vec3 {
  const a = [Math.abs(z[0]), Math.abs(z[1]), Math.abs(z[2])];
  const k = a[0]! <= a[1]! && a[0]! <= a[2]! ? 0 : a[1]! <= a[2]! ? 1 : 2;
  const helper: Vec3 = k === 0 ? [1, 0, 0] : k === 1 ? [0, 1, 0] : [0, 0, 1];
  const d = sub(helper, scale(z, dot(helper, z)));
  return scale(d, 1 / length(d));
}

/** Builds an orthonormal right-handed frame. The axis Z wins, X is made perpendicular to it (Gram-Schmidt). */
export function makeFrame(origin: Vec3, axis: Vec3, direction?: Vec3): FrameResult {
  if (!finite(origin)) return { ok: false, reason: "badOrigin" };
  const l = length(axis);
  if (!finite(axis) || !(l > MIN_LENGTH)) return { ok: false, reason: "badAxis" };
  const z = scale(axis, 1 / l);
  if (direction && finite(direction)) {
    const lx = length(direction);
    if (lx > MIN_LENGTH) {
      const u = scale(direction, 1 / lx);
      const perpendicular = sub(u, scale(z, dot(u, z)));
      const lp = length(perpendicular);
      if (lp > MIN_PERPENDICULAR) return { ok: true, frame: { origin, z, x: scale(perpendicular, 1 / lp) }, xDerived: false };
    }
  }
  return { ok: true, frame: { origin, z, x: defaultXFor(z) }, xDerived: true };
}

/** The third axis. */
export const frameY = (f: Frame): Vec3 => cross(f.z, f.x);

/** The placement that moves the world system onto the frame (origin and axes become the part's origin and axes). */
export function framePlacement(f: Frame): Placement {
  return { move: f.origin, turn: quatFromBasis(f.x, frameY(f), f.z) };
}
