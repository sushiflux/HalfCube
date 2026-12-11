// What the measure tool draws over the 3D view, as screen geometry: from the end points of the shortest distance, the angle's apex and arms and a
// function that says where a point of the world is on the screen, this works out the lines, foot points, arrows, the arc of the angle and where the
// value chip or card sits for each of the three looks ("ruler", "dimension", "leader"). Pure functions with no DOM, so the layout is tested in Node;
// MeasureLayer.tsx draws the result with the theme's colours. The drawing lies over the view and ignores depth on purpose (a measured line is a
// working aid, not part of the model, and has to stay readable behind the body it measures).
import type { Vec3 } from "../engine/generated/protocol.ts";
import type { MeasureLook } from "../prefs/settings.ts";

export interface Pt {
  x: number;
  y: number;
}

/** Where a point of the world is on the screen (px, in the layer's own coordinates); null where it cannot be drawn (behind the camera). */
export type Project = (p: Vec3) => Pt | null;

/** What to draw: the pair of foot points, the angle with its text, and single places (a corner, a centre). */
export interface MeasureDrawInput {
  look: MeasureLook;
  project: Project;
  size: { width: number; height: number };
  pair?: {
    from: Vec3;
    to: Vec3;
    /** The text of the distance. */
    text: string;
    angle?: { apex: Vec3; a: Vec3; b: Vec3; text: string };
  };
  places: readonly Vec3[];
}

export interface DrawnLine {
  a: Pt;
  b: Pt;
  /** "measure": the measured segment or the dimension line; "extension": an extension line of the dimension look; "leg": a dashed arm of the angle; "leader": the line to the card. */
  role: "measure" | "extension" | "leg" | "leader";
}

export interface DrawnArrow {
  /** The point the arrow touches. */
  tip: Pt;
  /** Unit direction the arrow points in. */
  dir: Pt;
}

export interface MeasureDrawing {
  lines: DrawnLine[];
  /** The foot points of the distance; "hollow" in the leader look. */
  feet: { at: Pt; hollow: boolean }[];
  /** Single places the measurement is about (a picked corner, a centre). */
  places: Pt[];
  arrows: DrawnArrow[];
  /** The arc of the angle as an SVG path, and where its value sits. */
  arc: { d: string; label: Pt; text: string } | null;
  /** The value of the distance on the line (ruler, dimension). */
  chip: { at: Pt; text: string } | null;
  /** The top left of the card of the leader look; it is as wide and as high as the layer's CARD_* say at least. */
  card: Pt | null;
}

/** The radius of the angle's arc on the screen, px. */
export const ARC_PX = 52;
/** How far a dimension line stands off the measured segment, px. */
export const DIMENSION_OFFSET_PX = 28;
/** The length of an arrow tip of the dimension look, px. */
export const ARROW_PX = 9;
/** The room the card of the leader look is given, px (its text decides its real size; this keeps it inside the view). */
export const CARD_W = 176;
export const CARD_H = 112;
/** Where the card sits from the middle of the segment, px. */
const CARD_OFFSET: Pt = { x: 52, y: -64 };
/** A segment shorter than this on the screen is drawn as one place (its ends coincide). */
const MIN_SEGMENT_PX = 3;
const ARC_STEPS = 24;
/** The arms of the angle are drawn this much longer than the arc's radius. */
const LEG_FACTOR = 1.4;

const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len3 = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
const unit3 = (a: Vec3): Vec3 | null => {
  const l = len3(a);
  return l > 1e-12 && Number.isFinite(l) ? mul(a, 1 / l) : null;
};
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist2 = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** The size of the value of an angle on the screen: the font is monospaced, 12 px high; with the halo around it and a little air. */
const ANGLE_TEXT = { charPx: 6.8, heightPx: 12, airPx: 6 } as const;
/** An arc that is thinner than this on the screen is seen from its side: it would be a line on an arm, so it is left out. */
const MIN_ARC_DEPTH_PX = 1.5;
const RADIUS_STEPS = 12;

/** A unit vector across `a`, towards `b`. Arms that point away from each other have none: the one that is seen best is taken then. */
function acrossOf(a: Vec3, b: Vec3, seen: (direction: Vec3) => number): Vec3 {
  const towards = add(b, mul(a, -dot3(a, b)));
  if (len3(towards) > 1e-6) return unit3(towards)!;
  const first = unit3(cross3(a, Math.abs(a.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }))!;
  const second = cross3(a, first);
  return seen(second) > seen(first) ? second : first;
}

const segmentMeetsBox = (a: Pt, b: Pt, middle: Pt, half: Pt): boolean => {
  let from = 0, to = 1;
  for (const k of ["x", "y"] as const) {
    const start = a[k] - middle[k], way = b[k] - a[k];
    if (way === 0) {
      if (Math.abs(start) > half[k]) return false;
      continue;
    }
    const t0 = (-half[k] - start) / way, t1 = (half[k] - start) / way;
    from = Math.max(from, Math.min(t0, t1));
    to = Math.min(to, Math.max(t0, t1));
  }
  return from <= to;
};

/** The arc of an angle: the points between arm a and arm b at the same world distance from the apex, the line segments to its arms, and the value outside of it. */
function angleDrawing(input: MeasureDrawInput, angle: NonNullable<NonNullable<MeasureDrawInput["pair"]>["angle"]>): { lines: DrawnLine[]; arc: NonNullable<MeasureDrawing["arc"]> } | null {
  const apex = input.project(angle.apex);
  const a = unit3(angle.a);
  const b = unit3(angle.b);
  if (!apex || !a || !b) return null;
  const at = (direction: Vec3, radius: number): Pt | null => input.project(add(angle.apex, mul(direction, radius)));
  /** How far a place in this direction is from the apex on the screen. */
  const reach = (direction: Vec3, radius: number): number => {
    const p = at(direction, radius);
    return p ? dist2(apex, p) : 0;
  };
  const across = acrossOf(a, b, (direction) => reach(direction, 1));
  const total = Math.atan2(dot3(b, across), dot3(a, b));
  const directions = Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const turn = (total * i) / ARC_STEPS;
    return add(mul(a, Math.cos(turn)), mul(across, Math.sin(turn)));
  });
  // The world radius whose farthest point is ARC_PX from the apex on the screen, whichever arm is seen short. In perspective the size of a mm changes along the
  // arc, so the radius is corrected until it fits; later corrections are half as large, so they settle in a steep view too.
  let radius = 1;
  let points: Pt[] | null = null;
  for (let step = 0; step < RADIUS_STEPS; step++) {
    const found = directions.map((d) => at(d, radius));
    // A part of it lies behind the camera: the apex is very near.
    if (found.some((p) => p === null)) {
      radius /= 4;
      continue;
    }
    points = found as Pt[];
    const far = Math.max(...points.map((p) => dist2(apex, p)));
    if (far < 1e-9) return null;
    const correction = ARC_PX / far;
    if (Math.abs(correction - 1) < 0.005) break;
    radius *= step < 3 ? correction : Math.sqrt(correction);
    points = null;
  }
  points ??= directions.flatMap((d) => at(d, radius) ?? []);
  if (points.length <= ARC_STEPS) return null;

  // The middle of the arc as seen from the apex; the points of an arc that is seen from its side all lie on one line through the apex.
  const farthest = points.reduce((best, p) => (dist2(apex, p) > dist2(apex, best) ? p : best));
  const axis = { x: (farthest.x - apex.x) / dist2(apex, farthest), y: (farthest.y - apex.y) / dist2(apex, farthest) };
  if (Math.max(...points.map((p) => Math.abs((p.x - apex.x) * axis.y - (p.y - apex.y) * axis.x))) < MIN_ARC_DEPTH_PX) return null;
  const lines = [a, b].flatMap((arm): DrawnLine[] => {
    const end = at(arm, radius * LEG_FACTOR);
    return end ? [{ a: apex, b: end, role: "leg" }] : [];
  });

  // The value stands outside the arc, beyond its middle: so far out that its box stays clear of the whole arc, and clear of the arms where they are close together.
  const middle = points[Math.floor(ARC_STEPS / 2)]!;
  const out = dist2(apex, middle) > 1e-6 ? { x: (middle.x - apex.x) / dist2(apex, middle), y: (middle.y - apex.y) / dist2(apex, middle) } : axis;
  const half = { x: (angle.text.length * ANGLE_TEXT.charPx) / 2 + ANGLE_TEXT.airPx, y: ANGLE_TEXT.heightPx / 2 + ANGLE_TEXT.airPx };
  const along = (p: Pt): number => (p.x - apex.x) * out.x + (p.y - apex.y) * out.y;
  const beyond = (way: number): Pt => {
    const d = way + Math.abs(out.x) * half.x + Math.abs(out.y) * half.y;
    return { x: apex.x + out.x * d, y: apex.y + out.y * d };
  };
  let label = beyond(Math.max(...points.map(along)));
  if (lines.some((l) => segmentMeetsBox(l.a, l.b, label, half))) label = beyond(Math.max(...points.map(along), ...lines.map((l) => along(l.b))));
  return { lines, arc: { d: points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" "), label, text: angle.text } };
}

/** The drawing of a measurement for a look; empty where nothing of it can be placed on the screen. */
export function layoutMeasure(input: MeasureDrawInput): MeasureDrawing {
  const out: MeasureDrawing = { lines: [], feet: [], places: [], arrows: [], arc: null, chip: null, card: null };
  for (const place of input.places) {
    const p = input.project(place);
    if (p) out.places.push(p);
  }
  const pair = input.pair;
  if (!pair) return out;
  const a = input.project(pair.from);
  const b = input.project(pair.to);
  const hollow = input.look === "leader";
  if (pair.angle) {
    const drawn = angleDrawing(input, pair.angle);
    if (drawn) {
      out.lines.push(...drawn.lines);
      out.arc = drawn.arc;
    }
  }
  if (!a || !b) return out;
  out.feet.push({ at: a, hollow }, { at: b, hollow });
  // The two ends on one place of the screen: the distance is along the line of sight, there is nothing to draw between the feet; the value sits next to them.
  if (dist2(a, b) < MIN_SEGMENT_PX) {
    // The card of the leader look says the value already.
    if (input.look === "leader") out.card = cardAt(a, input.size);
    else out.chip = { at: { x: a.x + 18, y: a.y - 18 }, text: pair.text };
    return out;
  }
  const dx = (b.x - a.x) / dist2(a, b);
  const dy = (b.y - a.y) / dist2(a, b);
  if (input.look === "dimension") {
    // A normal that points up on the screen (to the left of a horizontal segment's direction when it runs left to right).
    let nx = -dy;
    let ny = dx;
    if (ny > 0 || (ny === 0 && nx < 0)) {
      nx = -nx;
      ny = -ny;
    }
    const a2: Pt = { x: a.x + nx * DIMENSION_OFFSET_PX, y: a.y + ny * DIMENSION_OFFSET_PX };
    const b2: Pt = { x: b.x + nx * DIMENSION_OFFSET_PX, y: b.y + ny * DIMENSION_OFFSET_PX };
    // Extension lines start a little off the foot points and run a little past the dimension line.
    out.lines.push({ a: { x: a.x + nx * 4, y: a.y + ny * 4 }, b: { x: a2.x + nx * 6, y: a2.y + ny * 6 }, role: "extension" });
    out.lines.push({ a: { x: b.x + nx * 4, y: b.y + ny * 4 }, b: { x: b2.x + nx * 6, y: b2.y + ny * 6 }, role: "extension" });
    out.lines.push({ a: a2, b: b2, role: "measure" });
    if (dist2(a2, b2) >= 2.5 * ARROW_PX) {
      out.arrows.push({ tip: a2, dir: { x: -dx, y: -dy } }, { tip: b2, dir: { x: dx, y: dy } });
    }
    out.chip = { at: mid(a2, b2), text: pair.text };
    return out;
  }
  out.lines.push({ a, b, role: "measure" });
  const middle = mid(a, b);
  out.chip = input.look === "ruler" ? { at: middle, text: pair.text } : null;
  if (input.look === "leader") {
    const card = cardAt(middle, input.size);
    out.card = card;
    out.lines.push({ a: middle, b: { x: card.x, y: card.y + 16 }, role: "leader" });
  }
  return out;
}

/** The top left of the card of the leader look for a segment that has its middle at `from`: up and to the right, kept inside the view. */
function cardAt(from: Pt, size: { width: number; height: number }): Pt {
  const x = clamp(from.x + CARD_OFFSET.x, 8, size.width - CARD_W - 8);
  const y = clamp(from.y + CARD_OFFSET.y, 8, size.height - CARD_H - 8);
  return { x, y };
}
