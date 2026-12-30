// A section: from the cutting line on a view to what the engine is asked, where the line lies when it hangs on an edge or a face of the part, and how it is drawn with its
// arrows and letters. Coordinates of a view are mm of the model, u to the right and v up; marks are in mm of paper. Pure functions.
import type { PlainViewKind } from "../document/drawings.ts";
import type { DrawingBodyRef, DrawingCircle, DrawingCut, DrawingCutLeg, DrawingHold, Vec3 } from "../document/types.ts";
import { MAX_PROJECTED_REACH_MM, type DrawingAnchorResult, type DrawingBox, type DrawingSectionCommand, type DrawingShape } from "../engine/generated/protocol.ts";
import type { FlatPoint } from "./curves.ts";
import { Taken } from "./clear.ts";
import { LETTER_HEIGHT, letterPlace, range, type LetterRoom } from "./detail.ts";
import { arrowPoints, unionBox, type PaperView } from "./dimension.ts";
import { fill, lineCurve, stroke, text } from "./marks.ts";
import { ARROW_LENGTH } from "./paper.ts";
import { VIEW_DIRECTIONS, entryOf } from "./requests.ts";
import { LINE_WIDTHS, type MeasureText, type SceneBox, type SceneMark, type SceneOwner, type SheetWords, type ShownBody } from "./types.ts";
import { basisOf, toView, type ViewBasis, type ViewPoint } from "./viewspace.ts";

/** Two places nearer than this, in mm of the model, are one. */
const SAME = 1e-6;

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
/** Without a minus before a zero, which would make two equal requests look different. */
const sum = (a: Vec3, p: number, b: Vec3, q: number): Vec3 => ({ x: a.x * p + b.x * q + 0, y: a.y * p + b.y * q + 0, z: a.z * p + b.z * q + 0 });
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y + 0, y: a.z * b.x - a.x * b.z + 0, z: a.x * b.y - a.y * b.x + 0 });

/** The way across the line, to the left of it: `at` of its pieces is counted along it. */
export const acrossOf = (cut: Pick<DrawingCut, "along">): ViewPoint => ({ u: -cut.along.v + 0, v: cut.along.u });
const times = (a: ViewPoint, b: ViewPoint): number => a.u * b.u + a.v * b.v;

/** Exactly level or upright where it is meant so. */
const straight = (n: number): number => (Math.abs(n) < 1e-9 ? 0 : Math.abs(Math.abs(n) - 1) < 1e-15 ? Math.sign(n) : n);

/** The part of a line behind its bend. */
export interface BehindBend {
  /** Where the line turns off. */
  readonly at: ViewPoint;
  /** Which way it runs on, of length 1, and the way to the left of it, like acrossOf. */
  readonly along: ViewPoint;
  readonly across: ViewPoint;
}

/** Null for a line without a bend. One whose point behind the bend lies on the bend itself says no direction and runs straight on; bendIssue tells of it. */
export function behindBend(cut: DrawingCut): BehindBend | null {
  const { along, bend } = cut;
  if (!bend) return null;
  const beside = cut.legs[0]!.at, at = { u: along.u * bend.at - along.v * beside, v: along.v * bend.at + along.u * beside };
  const u = bend.to.u - at.u, v = bend.to.v - at.v, length = Math.hypot(u, v);
  const on = length < SAME ? along : { u: straight(u / length), v: straight(v / length) };
  return { at, along: on, across: acrossOf({ along: on }) };
}

// ------------------------------------------------------------------------------------------------ what the engine is asked

/** The sides a section is held against; of two that are equally near the first one counts. */
const SIDES = ["front", "left", "right", "back", "top", "bottom"] as const satisfies readonly PlainViewKind[];

/**
 * How a section looks at the model. What is up in it is taken from the side view it comes nearest to, so a section along an edge of the part stands on the sheet exactly
 * like that view, and a slanted one hardly turned against it.
 */
export function sectionBasis(from: PlainViewKind, cut: Pick<DrawingCut, "along" | "flip">): ViewBasis {
  const base = basisOf(from), across = acrossOf(cut), way = cut.flip ? 1 : -1;
  const towards = sum(base.right, way * across.u, base.up, way * across.v);
  let nearest: PlainViewKind = SIDES[0];
  for (const side of SIDES) if (dot(VIEW_DIRECTIONS[side].towards, towards) > dot(VIEW_DIRECTIONS[nearest].towards, towards) + 1e-9) nearest = side;
  const { up } = VIEW_DIRECTIONS[nearest];
  const level = sum(up, 1, towards, -dot(up, towards));
  const length = Math.hypot(level.x, level.y, level.z);
  const upright = sum(level, 1 / length, level, 0);
  return { right: cross(upright, towards), up: upright, towards };
}

export type SectionRequest = Pick<DrawingSectionCommand, "view" | "along" | "legs" | "pockets" | "whole">;

/** In front of every body: a piece of the cut that lies there takes nothing away. */
const BEFORE_ALL = MAX_PROJECTED_REACH_MM;
/** Behind every body: one that lies there takes everything away. */
export const BEHIND_ALL = -MAX_PROJECTED_REACH_MM;

/**
 * The part of the request that says where is cut. `cut`: where the line lies now (followCut); one that goes only as far as an axis has a second piece in front of
 * everything, and of one with a bend this asks for the part before it alone (bend.ts, bentSection asks for both). `whole`: the bodies that stay whole, by their place in
 * the list.
 */
export function sectionRequest(from: PlainViewKind, cut: DrawingCut, whole: readonly number[] = []): SectionRequest {
  const base = basisOf(from), { towards, up } = sectionBasis(from, cut);
  // The engine counts towards the eye, the document to the left of the line.
  const way = cut.flip ? 1 : -1, { half, bend } = cut;
  const pieces = cut.legs.map((leg) => ({ at: way * leg.at + 0, ...(leg.to === undefined ? {} : { to: leg.to }) }));
  const legs = bend ? [{ at: pieces[0]!.at, to: bend.at }, { at: BEHIND_ALL }] : pieces;
  return {
    view: { towards, up, hidden: true, smooth: true },
    along: sum(base.right, cut.along.u, base.up, cut.along.v),
    legs: !half ? legs : half.keep === "before" ? [{ at: BEFORE_ALL, to: half.at }, { at: legs[0]!.at }] : [{ at: legs[0]!.at, to: half.at }, { at: BEFORE_ALL }],
    ...(whole.length ? { whole: [...whole] } : {}),
  };
}

/** The places of the bodies that are never cut in the list of the shown ones. A sheet of one body alone cuts it all the same, or it would show nothing. */
export function wholeEntries(whole: readonly DrawingBodyRef[] | undefined, bodies: readonly ShownBody[]): number[] {
  if (bodies.length < 2) return [];
  const entries = (whole ?? []).flatMap((ref) => entryOf(ref, bodies) ?? []);
  return [...new Set(entries)].sort((a, b) => a - b);
}

/** "Schnitt A–A", of one that goes only as far as an axis "Halbschnitt A–A"; `letter`: null when no line on another view has to be named (standsAlone). */
export const sectionLabel = (words: Pick<SheetWords, "views" | "halfSection">, letter: string | null, half = false): string =>
  `${half ? words.halfSection : words.views.section}${letter === null ? "" : ` ${letter}–${letter}`}`;

// ------------------------------------------------------------------------------------------------ what a line or a circle hangs on

/** pending: no answer yet; unknown: the body is not built, so nobody can say; lost: the edge, corner or face is gone or has no place in this view. */
export type HoldState = "ok" | "pending" | "unknown" | "lost";

/** Where a reference lies in a view. `only`: it says something in this direction alone (length 1), such as a flat face seen from its edge. */
export interface Place extends ViewPoint {
  readonly only?: ViewPoint;
}

export function placeOf(basis: ViewBasis, shape: DrawingShape): Place | null {
  const flat = (p: Vec3): ViewPoint => {
    const { u, v } = toView(basis, p);
    return { u, v };
  };
  switch (shape.kind) {
    case "point":
      return flat(shape.at);
    case "line": {
      const a = flat(shape.start), b = flat(shape.end);
      return { u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 };
    }
    case "circle":
      return flat(shape.center);
    case "cylinder": {
      const at = flat(shape.at), axis = flat(shape.axis), length = Math.hypot(axis.u, axis.v);
      return length < 1e-6 ? at : { ...at, only: { u: -axis.v / length, v: axis.u / length } };
    }
    case "plane": {
      const normal = flat(shape.normal), length = Math.hypot(normal.u, normal.v);
      return Math.abs(length - 1) < 1e-6 ? { ...flat(shape.at), only: { u: normal.u / length, v: normal.v / length } } : null;
    }
    case "range":
    case "other":
      return null;
  }
}

/** What a hold on this shape stores so that the held point is `at`; null when the shape has no place in the view and nothing can hang on it. */
export function holdOffset(basis: ViewBasis, shape: DrawingShape, at: ViewPoint): ViewPoint | null {
  const place = placeOf(basis, shape);
  return place && { u: at.u - place.u, v: at.v - place.v };
}

/** The place of a held piece across its line; null when the reference does not say it. */
function heldAcross(basis: ViewBasis, shape: DrawingShape, hold: DrawingHold, across: ViewPoint): number | null {
  const place = placeOf(basis, shape);
  if (!place || (place.only && Math.abs(times(place.only, across)) < 1 - 1e-6)) return null;
  return times({ u: place.u + hold.u, v: place.v + hold.v }, across);
}

/** A held point, such as the centre of a circle. What the reference does not say stays as it was last. */
export function heldPoint(basis: ViewBasis, shape: DrawingShape, hold: DrawingHold, last: ViewPoint): ViewPoint | null {
  const place = placeOf(basis, shape);
  if (!place) return null;
  const at = { u: place.u + hold.u, v: place.v + hold.v };
  if (!place.only) return at;
  const by = times({ u: at.u - last.u, v: at.v - last.v }, place.only);
  return { u: last.u + place.only.u * by, v: last.v + place.only.v * by };
}

/** What the answer says now, or what was so last when it says nothing. */
export function follow<T>(answer: DrawingAnchorResult | undefined, last: T, now: (shape: DrawingShape) => T | null): { at: T; state: HoldState } {
  if (!answer) return { at: last, state: "pending" };
  if (answer.state === "notBuilt") return { at: last, state: "unknown" };
  const at = answer.state === "ok" ? now(answer.shape) : null;
  return at === null ? { at: last, state: "lost" } : { at, state: "ok" };
}

export interface FollowedCut {
  /** The line as it lies now; a piece whose reference is gone stays where it was last. */
  readonly cut: DrawingCut;
  /** Of each piece, and last of the axis when the line ends at one, or of the bend and of the part behind it; what hangs on nothing is ok. */
  readonly states: readonly HoldState[];
}

/**
 * The cutting line after the model changed. `basis`: of the view it lies on. `answers`: one per held piece in their order and then that of a held axis, or those of a held
 * bend and of a held part behind it, as in holdsOfView. Whether the line still turns off where it now lies is asked again (bendIssue).
 */
export function followCut(cut: DrawingCut, basis: ViewBasis, answers: readonly (DrawingAnchorResult | undefined)[]): FollowedCut {
  const across = acrossOf(cut);
  let held = 0;
  const found = cut.legs.map((leg): { leg: DrawingCutLeg; state: HoldState } => {
    const { hold } = leg;
    if (!hold) return { leg, state: "ok" };
    const { at, state } = follow(answers[held++], leg.at, (shape) => heldAcross(basis, shape, hold, across));
    return { leg: at === leg.at ? leg : { ...leg, at }, state };
  });
  const legs = found.map((f) => f.leg), states = found.map((f) => f.state), { half, bend } = cut;
  if (bend) {
    const { hold, toHold } = bend, ok = "ok" as const;
    const at = hold ? follow(answers[held++], bend.at, (shape) => heldAcross(basis, shape, hold, cut.along)) : { at: bend.at, state: ok };
    const to = toHold ? follow(answers[held], bend.to, (shape) => heldPoint(basis, shape, toHold, bend.to)) : { at: bend.to, state: ok };
    return { cut: { ...cut, legs, bend: at.at === bend.at && to.at === bend.to ? bend : { ...bend, at: at.at, to: to.at } }, states: [...states, at.state, to.state] };
  }
  if (!half) return { cut: { ...cut, legs }, states };
  const { hold } = half;
  const axis = hold ? follow(answers[held], half.at, (shape) => heldAcross(basis, shape, hold, cut.along)) : { at: half.at, state: "ok" as const };
  return { cut: { ...cut, legs, half: axis.at === half.at ? half : { ...half, at: axis.at } }, states: [...states, axis.state] };
}

/** The circle of a detail after the model changed, like followCut. */
export function followCircle(circle: DrawingCircle, basis: ViewBasis, answer: DrawingAnchorResult | undefined): { circle: DrawingCircle; state: HoldState } {
  const { hold, u, v } = circle;
  if (!hold) return { circle, state: "ok" };
  const { at, state } = follow(answer, { u, v }, (shape) => heldPoint(basis, shape, hold, { u, v }));
  return { circle: { ...circle, ...at }, state };
}

// ------------------------------------------------------------------------------------------------ the line

/**
 * The cutting line through points put down one by one. The first two give its direction; each further one goes on along it or steps across it, whichever is the longer
 * way, and never back. An end outside of `box`, the outline of the view, is not kept: the line then always reaches a little beyond the part. Null: no line yet.
 */
export function cutThrough(points: readonly ViewPoint[], box: DrawingBox): DrawingCut | null {
  const [a, b, ...others] = points;
  if (!a || !b) return null;
  const length = Math.hypot(b.u - a.u, b.v - a.v);
  if (length < SAME) return null;
  const along = { u: straight((b.u - a.u) / length), v: straight((b.v - a.v) / length) }, across = acrossOf({ along });
  const legs: { at: number; to?: number }[] = [{ at: times(a, across) }];
  let end = times(b, along);
  for (const p of others) {
    const on = times(p, along) - end, step = times(p, across) - legs.at(-1)!.at;
    if (Math.abs(step) <= Math.abs(on)) {
      if (on > 0) end += on;
    } else if (Math.abs(end - (legs.at(-2)?.to ?? -Infinity)) < SAME) legs.at(-1)!.at += step;
    else {
      legs.at(-1)!.to = end;
      legs.push({ at: legs.at(-1)!.at + step });
    }
  }
  // A step at the very end cuts nothing.
  const before = legs.at(-2);
  if (before?.to !== undefined && end - before.to < SAME) {
    legs.pop();
    delete before.to;
  }
  const start = times(a, along), [low, high] = reachOf(box, along);
  return { along, legs, ...(start > low + SAME ? { start } : {}), ...(end < high - SAME ? { end } : {}) };
}

/** How far the outline of a view reaches along a direction. */
export function reachOf(box: DrawingBox, along: ViewPoint): [number, number] {
  const corners = [box.minU, box.maxU].flatMap((u) => [box.minV, box.maxV].map((v) => times({ u, v }, along)));
  return [Math.min(...corners), Math.max(...corners)];
}

/** Where a half line enters and leaves the outline of a view, as lengths from its beginning (0 when it begins inside); null: it does not meet it. */
export function throughBox(box: DrawingBox, from: ViewPoint, way: ViewPoint): readonly [number, number] | null {
  let near = 0, far = Infinity;
  for (const [at, by, low, high] of [[from.u, way.u, box.minU, box.maxU], [from.v, way.v, box.minV, box.maxV]] as const) {
    if (Math.abs(by) < 1e-12) {
      if (at <= low || at >= high) return null;
      continue;
    }
    const a = (low - at) / by, b = (high - at) / by;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return far - near > SAME ? [near, far] : null;
}

/** How far a line without ends of its own runs out over the view, in mm of paper. */
const CUT_OVER = 2;
/** The wide pieces at its ends and at each side of a corner, in mm. */
const WIDE_END = 6;
const WIDE_CORNER = 3;
const WIDE = 0.7;
const SHAFT_WIDTH = 0.35;
const ARROW_REACH = 8.5;
/** Dash, gap, dot, gap. */
const CUT_DASH = [7, 1.2, 0.8, 1.2] as const;
/** From the arrow to the letter beside it, and how far up the arrow its middle lies: the usual place first, then further out and further along, at last behind the line. */
const LETTER_GAPS = [1.5, 2.5, 4, 5.5] as const;
const LETTER_UPS = [5.5, 6.5, 7.5, 4.5, 9, 10.5, 12, -4.5, -5.5, -7, -9] as const;
/** Where the letter goes when a dimension or an edge leaves none of these free: in small steps, up to beyond the line and the number of the dimension. */
const LETTER_FURTHER_GAPS = range(1.05, 14, 0.25);
const LETTER_FURTHER_UPS = range(-12, 16, 1);
/** Outside of the arrow, or on the side of the part. */
const LETTER_SIDES = [1, -1] as const;

/** The corners of the line in the view, from its first end to its last; one that goes only as far as an axis ends there. `factor`: mm of paper per mm of the model. */
export function cutPoints(cut: DrawingCut, box: DrawingBox, factor: number): ViewPoint[] {
  const { along, legs } = cut, across = acrossOf(cut), over = CUT_OVER / factor;
  const [low, high] = reachOf(box, along);
  // A part that became shorter than the line has steps keeps all of them.
  let start = cut.start ?? Math.min(low, legs[0]?.to ?? Infinity) - over, end = cut.end ?? Math.max(high, legs.at(-2)?.to ?? -Infinity) + over;
  // Where the part no longer reaches the axis, a short line still shows on which side of it is cut.
  if (cut.half?.keep === "before") [start, end] = [cut.half.at, Math.max(end, cut.half.at + over)];
  else if (cut.half) [start, end] = [Math.min(start, cut.half.at - over), cut.half.at];
  const behind = behindBend(cut);
  // A bend that moved to before the start of the line keeps a short piece of it.
  if (cut.bend) [start, end] = [start < cut.bend.at ? start : cut.bend.at - over, cut.bend.at];
  const out: ViewPoint[] = [];
  const add = (on: number, at: number): void => {
    const p = { u: along.u * on + across.u * at, v: along.v * on + across.v * at }, last = out.at(-1);
    if (!last || Math.hypot(p.u - last.u, p.v - last.v) > SAME) out.push(p);
  };
  legs.forEach((leg, i) => {
    add(legs[i - 1]?.to ?? start, leg.at);
    add(leg.to ?? end, leg.at);
  });
  if (behind) {
    // Only as far as it runs over this view: at a slant the corners reach further, and there another view may stand.
    const long = cut.bend!.end ?? (throughBox(box, behind.at, behind.along)?.[1] ?? 0) + over;
    out.push({ u: behind.at.u + behind.along.u * long, v: behind.at.v + behind.along.v * long });
  }
  return out;
}

export interface CutLine {
  readonly marks: readonly SceneMark[];
  /** Its corners on the paper, for clicking and dragging: the pieces of the cut and the steps between them, or the two parts beside a bend. */
  readonly points: readonly FlatPoint[];
  /** Around the two letters, so that the hatching and other texts make way for them. */
  readonly letterBoxes: readonly SceneBox[];
  /** A letter found no free place at its arrow: it is nearer than 1 mm to a line or a text. */
  readonly crowded: boolean;
  readonly box: SceneBox;
}

/**
 * The cutting line on the view it lies on: a thin chain line, wide at its ends and corners, with an arrow at each end the way the section looks and its letter beside it.
 * Behind a bend it looks across the part of the line there.
 * `box`: the outline of the whole view. `paper`: the view on the sheet; of a shortened one that for places of the model (shortenedPapers). `room`: what is drawn there
 * already, without the hatching; the letters keep away from it, from the line itself with its corners, and from each other.
 */
export function cutLine(owner: SceneOwner, paper: PaperView, box: DrawingBox, cut: DrawingCut, letter: string, measure: MeasureText, room?: LetterRoom): CutLine {
  const points: FlatPoint[] = [];
  for (const { u, v } of cutPoints(cut, box, paper.factor)) {
    const p = paper.at(u, v), last = points.at(-1);
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > SAME) points.push(p);
  }
  const segments = points.slice(1).map((q, i) => ({ p: points[i]!, q, length: Math.hypot(q.x - points[i]!.x, q.y - points[i]!.y) }));
  const curve = (p: FlatPoint, q: FlatPoint) => lineCurve(p.x, p.y, q.x, q.y);
  /** The place on a segment this far from one of its ends. */
  const from = (p: FlatPoint, q: FlatPoint, by: number): FlatPoint => {
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: p.x + ((q.x - p.x) * by) / length, y: p.y + ((q.y - p.y) * by) / length };
  };
  const marks: SceneMark[] = [stroke(owner, segments.map((s) => curve(s.p, s.q)), LINE_WIDTHS.thin, CUT_DASH)];
  const first = segments[0], last = segments.at(-1);
  // The ends never run into the corners next to them.
  if (first) marks.push(stroke(owner, [curve(first.p, from(first.p, first.q, Math.min(WIDE_END, first.length / 2)))], WIDE));
  if (last) marks.push(stroke(owner, [curve(last.q, from(last.q, last.p, Math.min(WIDE_END, last.length / 2)))], WIDE));
  segments.slice(1).forEach((s, i) => {
    const before = segments[i]!, short = (length: number) => Math.min(WIDE_CORNER, length / 2);
    marks.push(stroke(owner, [curve(from(s.p, before.p, short(before.length)), s.p), curve(s.p, from(s.p, s.q, short(s.length)))], WIDE));
  });

  // On the paper y points down.
  const width = measure(letter, LETTER_HEIGHT, true), way = cut.flip ? -1 : 1;
  /** An end of the line, with the part of it that ends there. `out`: 1 when that part runs towards the end. */
  const endOf = (end: FlatPoint, out: 1 | -1, line: ViewPoint) => {
    const along = { x: line.u, y: -line.v }, across = acrossOf({ along: line });
    const looks = { x: across.u * way, y: -across.v * way };
    const half = (Math.abs(along.x) * width) / 2 + (Math.abs(along.y) * LETTER_HEIGHT) / 2;
    return { end, out, along, looks, half, tip: { x: end.x + looks.x * ARROW_REACH, y: end.y + looks.y * ARROW_REACH } };
  };
  const ends = [endOf(points[0]!, -1, cut.along), endOf(points.at(-1)!, 1, behindBend(cut)?.along ?? cut.along)];
  const own = new Taken(measure, [stroke(owner, [...segments.map((s) => curve(s.p, s.q)), ...ends.map(({ end, tip }) => curve(end, tip))])]);
  const letterBoxes: SceneBox[] = [];
  let crowded = false;
  for (const { end, out, along, looks, half, tip } of ends) {
    marks.push(stroke(owner, [curve(end, { x: end.x + looks.x * (ARROW_REACH - ARROW_LENGTH / 2), y: end.y + looks.y * (ARROW_REACH - ARROW_LENGTH / 2) })], SHAFT_WIDTH), fill(owner, arrowPoints({ tip, direction: looks })));
    const placesAt = (gaps: readonly number[], ups: readonly number[]) => LETTER_SIDES.flatMap((side) => gaps.flatMap((gap) => ups.map((up): SceneBox => {
      const beside = out * side * (gap + half);
      return { x: end.x + along.x * beside + looks.x * up - width / 2, y: end.y + along.y * beside + looks.y * up - LETTER_HEIGHT / 2, width, height: LETTER_HEIGHT };
    })));
    const place = letterPlace(placesAt(LETTER_GAPS, LETTER_UPS), () => placesAt(LETTER_FURTHER_GAPS, LETTER_FURTHER_UPS), room ? [own, room.taken] : [own], room?.frame);
    const mark = text(owner, letter, place.box.x + width / 2, place.box.y + LETTER_HEIGHT, { height: LETTER_HEIGHT, anchor: "middle", bold: true });
    marks.push(mark);
    own.add(mark);
    letterBoxes.push(place.box);
    crowded ||= place.crowded;
  }
  const spots = [...points, ...ends.map((e) => e.tip)];
  return { marks, points, letterBoxes, crowded, box: unionBox([...letterBoxes, ...spots.map((p) => ({ ...p, width: 0, height: 0 }))]) };
}
