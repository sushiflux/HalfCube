// The plane of a section as the user moves it: a frame with an arrow on it. Where the arrow is drawn and what the pointer hits. Pure functions (no three.js, no
// DOM), tested in Node. Which offset a pointer position means is the reading of every arrow that is dragged along an axis (extrude-handle.ts).
import { cameraBasis, isOrthographic, worldPerPixelAt, worldToScreen, type CameraBasis, type Lens, type ViewState } from "./camera.ts";
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from "./math.ts";
import { pointSegmentDistance2D } from "./picking.ts";
import { planeAxes } from "./section-clip.ts";

/** The frame and the arrow of the plane of a section, in world mm. */
export interface SectionHandle {
  /** The middle of the frame at offset 0. */
  point: Vec3;
  /** Unit normal of the plane: a positive offset moves the plane this way, and the arrow points there. */
  normal: Vec3;
  /** Where the plane stands now, mm along the normal. */
  offset: number;
  /** Half the width and half the height of the frame. */
  half: readonly [number, number];
}

/** Sizes in CSS pixels; the arrow has the same size at every zoom. */
export const SECTION_ARROW_PX = { length: 110, head: 13, headHalfAngleDeg: 28, hit: 8 } as const;

export function sectionHandleValid(h: SectionHandle): boolean {
  return [...h.point, ...h.normal, h.offset, ...h.half].every(Number.isFinite) && Math.abs(length(h.normal) - 1) < 1e-6;
}

/** The middle of the frame where the plane stands now. */
export const sectionCentre = (h: SectionHandle): Vec3 => add(h.point, scale(h.normal, h.offset));

/** The four corners of the frame, in order around it. */
export function sectionFrame(h: SectionHandle): Vec3[] {
  const c = sectionCentre(h);
  const { u, v } = planeAxes(h.normal);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => add(c, add(scale(u, a * h.half[0]), scale(v, b * h.half[1]))));
}

export interface SectionArrow {
  from: Vec3;
  tip: Vec3;
  /** The ends of the two arms of the open head. */
  armA: Vec3;
  armB: Vec3;
}

/** The arrow of the plane: from the middle of the frame along the normal, with an open head that lies in the plane facing the eye. Null while the frame is behind the camera. */
export function sectionArrow(view: ViewState, lens: Lens, h: SectionHandle, grow = 1, basis: CameraBasis = cameraBasis(view)): SectionArrow | null {
  const from = sectionCentre(h);
  const depth = dot(sub(from, basis.eye), basis.forward);
  if (depth <= 1e-9) return null;
  const wpp = worldPerPixelAt(view, lens, depth);
  const tip = add(from, scale(h.normal, SECTION_ARROW_PX.length * wpp));
  const sight = isOrthographic(view) ? basis.forward : normalize(sub(tip, basis.eye));
  const across = cross(h.normal, sight);
  // An arrow that points at the eye has no sideways direction on the screen: its head is a dot then.
  const side: Vec3 = length(across) < 1e-6 ? [0, 0, 0] : normalize(across);
  const back = SECTION_ARROW_PX.head * grow * wpp;
  const half = (SECTION_ARROW_PX.headHalfAngleDeg * Math.PI) / 180;
  const base = sub(tip, scale(h.normal, back * Math.cos(half)));
  return { from, tip, armA: add(base, scale(side, back * Math.sin(half))), armB: sub(base, scale(side, back * Math.sin(half))) };
}

/** Whether the pointer at (x, y) (CSS px in the view) is on the arrow. The frame itself takes no pointer: what lies behind it stays selectable. */
export function onSectionArrow(view: ViewState, lens: Lens, h: SectionHandle, x: number, y: number): boolean {
  const basis = cameraBasis(view);
  const a = sectionArrow(view, lens, h, 1, basis);
  if (!a) return false;
  const [from, tip, armA, armB] = [a.from, a.tip, a.armA, a.armB].map((p) => worldToScreen(view, lens, p, basis));
  if (!from || !tip) return false;
  return [from, armA, armB].some((p) => p && pointSegmentDistance2D(x, y, p.x, p.y, tip.x, tip.y).distance <= SECTION_ARROW_PX.hit);
}

/**
 * The offset a drag of the arrow ends at: rounded, unless it is the same round number as at the start. A click on the arrow and a drag that comes back to where it
 * began leave the offset as it was typed, with all its digits.
 */
export const settledOffset = (value: number, start: number, round: (value: number) => number): number => (round(value) === round(start) ? start : round(value));
