// The plane of a section as the user moves it: a frame with two arrows on it, one towards the side that is shown (solid) and one towards the hidden side (hollow, with
// a dashed line inside its solid outline). Where the arrows are drawn and what the pointer hits. Pure functions (no three.js, no DOM), tested in Node. Which offset a
// pointer position means is the reading of every arrow that is dragged along an axis (extrude-handle.ts).
import { cameraBasis, isOrthographic, worldPerPixelAt, worldToScreen, type CameraBasis, type Lens, type ViewState } from "./camera.ts";
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from "./math.ts";
import { pointSegmentDistance2D } from "./picking.ts";
import { planeAxes } from "./section-clip.ts";

/** The frame and the arrows of the plane of a section, in world mm. */
export interface SectionHandle {
  /** The middle of the frame at offset 0. */
  point: Vec3;
  /** Unit normal of the plane: a positive offset moves the plane this way. */
  normal: Vec3;
  /** Where the plane stands now, mm along the normal. */
  offset: number;
  /** Half the width and half the height of the frame. */
  half: readonly [number, number];
  /** Which way along `normal` the hidden side lies (the plane cuts away what is on that side); +1 when left out. The shown side is the other way. */
  hidden?: 1 | -1;
}

/** Sizes in CSS pixels; the arrows have the same size at every zoom. `hollowShaftHalf`: half the width of the hollow shaft; `endOn`: below this length on the screen an arrow is a sign. */
export const SECTION_ARROW_PX = { length: 110, head: 13, headHalfAngleDeg: 28, hit: 8, hollowShaftHalf: 4, hollowHeadGrow: 1.35, endOn: 8 } as const;

/** The sign that stands for an arrow pointing along the line of sight: a circle with a dot (towards the eye) or a cross (away from it), beside the middle of the frame. */
export const SECTION_SYMBOL_PX = { radius: 13, apart: 26, hit: 18, cross: 6, dot: 3.6 } as const;

/** The arrow towards the side that is shown (solid) and the one towards the hidden side (hollow). */
export type SectionSide = "hidden" | "shown";

export function sectionHandleValid(h: SectionHandle): boolean {
  return [...h.point, ...h.normal, h.offset, ...h.half].every(Number.isFinite) && Math.abs(length(h.normal) - 1) < 1e-6;
}

/** Which way along `normal` the hidden side lies. */
export const hiddenSign = (h: SectionHandle): 1 | -1 => h.hidden ?? 1;

/** +1 or -1: the way along the normal the arrow of this side points. */
export const sectionSign = (h: SectionHandle, side: SectionSide): 1 | -1 => (side === "hidden" ? hiddenSign(h) : hiddenSign(h) === 1 ? -1 : 1);

/** The middle of the frame where the plane stands now. */
export const sectionCentre = (h: SectionHandle): Vec3 => add(h.point, scale(h.normal, h.offset));

/** The four corners of the frame, in order around it. */
export function sectionFrame(h: SectionHandle): Vec3[] {
  const c = sectionCentre(h);
  const { u, v } = planeAxes(h.normal);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => add(c, add(scale(u, a * h.half[0]), scale(v, b * h.half[1]))));
}

export interface SectionArrow {
  side: SectionSide;
  /** The way along the normal this arrow points, +1 or -1. */
  sign: 1 | -1;
  from: Vec3;
  tip: Vec3;
  /** The ends of the two arms of the head: open for the solid arrow, corners of the closed outline for the hollow one. */
  armA: Vec3;
  armB: Vec3;
  /** The middle of the base of the head. */
  base: Vec3;
  /** Unit vector across the shaft in the plane facing the eye; zero while the arrow points along the line of sight. */
  across: Vec3;
  /** World mm per CSS px at the arrow. */
  wpp: number;
  /** Set while the arrow points at the eye or away from it (it is no more than a dot on the screen): drawn as a sign at `at`, with the screen's own right and up. */
  endOn: { toward: boolean; at: Vec3; right: Vec3; up: Vec3 } | null;
}

/**
 * One arrow of the plane: from the middle of the frame along the normal (towards the hidden side or the shown one), with a head that lies in the plane facing the eye.
 * The head of the hollow arrow is larger, so its outline has room for the dashed line inside. Null while the frame is behind the camera.
 */
export function sectionArrow(view: ViewState, lens: Lens, h: SectionHandle, grow = 1, basis: CameraBasis = cameraBasis(view), side: SectionSide = "hidden"): SectionArrow | null {
  const from = sectionCentre(h);
  const depth = dot(sub(from, basis.eye), basis.forward);
  if (depth <= 1e-9) return null;
  const wpp = worldPerPixelAt(view, lens, depth);
  const sign = sectionSign(h, side);
  const direction = scale(h.normal, sign);
  const tip = add(from, scale(direction, SECTION_ARROW_PX.length * wpp));
  const sight = isOrthographic(view) ? basis.forward : normalize(sub(tip, basis.eye));
  const across = cross(direction, sight);
  const sin = length(across);
  // The more the arrow points along the line of sight, the shorter it is on the screen: a few pixels and it is a sign instead. The one towards the eye stands left.
  const toward = dot(direction, sight) < 0;
  const endOn = sin * SECTION_ARROW_PX.length < SECTION_ARROW_PX.endOn ? { toward, at: add(from, scale(basis.right, (toward ? -1 : 1) * SECTION_SYMBOL_PX.apart * wpp)), right: basis.right, up: basis.up } : null;
  const across1: Vec3 = sin < 1e-6 ? [0, 0, 0] : normalize(across);
  const back = SECTION_ARROW_PX.head * (side === "hidden" ? SECTION_ARROW_PX.hollowHeadGrow : 1) * grow * wpp;
  const half = (SECTION_ARROW_PX.headHalfAngleDeg * Math.PI) / 180;
  const base = sub(tip, scale(direction, back * Math.cos(half)));
  return { side, sign, from, tip, base, across: across1, wpp, endOn, armA: add(base, scale(across1, back * Math.sin(half))), armB: sub(base, scale(across1, back * Math.sin(half))) };
}

/** Both arrows, the hidden side first. Empty while the frame is behind the camera. */
export function sectionArrows(view: ViewState, lens: Lens, h: SectionHandle, grow: Readonly<Record<SectionSide, number>> = { hidden: 1, shown: 1 }, basis: CameraBasis = cameraBasis(view)): SectionArrow[] {
  return (["hidden", "shown"] as const).flatMap((side) => sectionArrow(view, lens, h, grow[side], basis, side) ?? []);
}

/** The arrow the pointer at (x, y) (CSS px in the view) is on, or null. The frame itself takes no pointer: what lies behind it stays selectable. */
export function sectionArrowAt(view: ViewState, lens: Lens, h: SectionHandle, x: number, y: number): SectionSide | null {
  const basis = cameraBasis(view);
  for (const a of sectionArrows(view, lens, h, undefined, basis)) {
    if (a.endOn) {
      const at = worldToScreen(view, lens, a.endOn.at, basis);
      if (at && Math.hypot(at.x - x, at.y - y) <= SECTION_SYMBOL_PX.hit) return a.side;
      continue;
    }
    const [from, tip, armA, armB] = [a.from, a.tip, a.armA, a.armB].map((p) => worldToScreen(view, lens, p, basis));
    if (!from || !tip) continue;
    if ([from, armA, armB].some((p) => p && pointSegmentDistance2D(x, y, p.x, p.y, tip.x, tip.y).distance <= SECTION_ARROW_PX.hit)) return a.side;
  }
  return null;
}

/** Whether the pointer at (x, y) is on one of the two arrows. */
export const onSectionArrow = (view: ViewState, lens: Lens, h: SectionHandle, x: number, y: number): boolean => sectionArrowAt(view, lens, h, x, y) !== null;

/**
 * The offset a drag of the arrow ends at: rounded, unless it is the same round number as at the start. A click on the arrow and a drag that comes back to where it
 * began leave the offset as it was typed, with all its digits.
 */
export const settledOffset = (value: number, start: number, round: (value: number) => number): number => (round(value) === round(start) ? start : round(value));
