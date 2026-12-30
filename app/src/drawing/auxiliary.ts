// An auxiliary view: straight at a flat face that none of the six sides shows in its true size. Where it looks from follows the face with every change of the part; an arrow
// with a letter on the view it is taken from says so, and the same letter stands above it. Coordinates of a view are mm of the model, u to the right and v up; marks are in
// mm of paper. Pure functions.
import type { PlainViewKind } from "../document/drawings.ts";
import type { DrawingFacing, Vec3 } from "../document/types.ts";
import type { DrawingAnchorResult, DrawingShape, DrawingViewRequest } from "../engine/generated/protocol.ts";
import { Taken } from "./clear.ts";
import type { FlatPoint, ViewLines } from "./curves.ts";
import { LETTER_HEIGHT, letterPlace, range, type LetterRoom } from "./detail.ts";
import { apart, arrowPoints, unionBox, type PaperView, type Segment } from "./dimension.ts";
import { fill, lineCurve, stroke, text } from "./marks.ts";
import { ARROW_LENGTH, TEXT_HEIGHT } from "./paper.ts";
import { VIEW_DIRECTIONS } from "./requests.ts";
import { follow, type HoldState } from "./section.ts";
import { dimensionText } from "./text.ts";
import { LINE_WIDTHS, type MeasureText, type SceneBox, type SceneMark, type SceneOwner, type SheetWords } from "./types.ts";
import { basisOf, toView, type ViewBasis, type ViewPoint } from "./viewspace.ts";

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
/** Without a minus before a zero, which would make two equal requests look different. */
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y + 0, y: a.z * b.x - a.x * b.z + 0, z: a.x * b.y - a.y * b.x + 0 });
const unit = (a: Vec3): Vec3 | null => {
  const length = Math.hypot(a.x, a.y, a.z);
  return length > SAME ? { x: a.x / length + 0, y: a.y / length + 0, z: a.z / length + 0 } : null;
};
/** Two directions of the length 1 that differ by less than this are the same. */
const SAME = 1e-6;

// ------------------------------------------------------------------------------------------------ where it looks from

/**
 * How an auxiliary view looks at the model: up in it is what is up in the view it is taken from, laid onto the new picture, or what is right there when the face looks just
 * that way. `towards`: from the face to the eye, of length 1.
 */
export function auxiliaryBasis(from: PlainViewKind, towards: Vec3): ViewBasis {
  const base = basisOf(from), by = dot(base.up, towards);
  const up = unit({ x: base.up.x - towards.x * by, y: base.up.y - towards.y * by, z: base.up.z - towards.z * by }) ?? base.right;
  return { right: cross(up, towards), up, towards };
}

export const auxiliaryRequest = ({ towards, up }: ViewBasis): DrawingViewRequest => ({ towards, up, hidden: true, smooth: true });

/** The face after the model changed: `last` is where it looks now, or where it last did when it is lost or not flat any more. */
export function followFacing(facing: DrawingFacing, answer: DrawingAnchorResult | undefined): { facing: DrawingFacing; state: HoldState } {
  const { at, state } = follow(answer, facing.last, (shape) => (shape.kind === "plane" ? unit(shape.normal) : null));
  return { facing: at === facing.last ? facing : { ...facing, last: at }, state };
}

const SIDES = ["front", "top", "left", "right", "back", "bottom"] as const satisfies readonly PlainViewKind[];

/** The one of the six sides that looks at such a face already; null when none does and an auxiliary view is worth making. */
export const sideShowing = (towards: Vec3): (typeof SIDES)[number] | null =>
  SIDES.find((side) => {
    const s = VIEW_DIRECTIONS[side].towards;
    return Math.hypot(s.x - towards.x, s.y - towards.y, s.z - towards.z) < SAME;
  }) ?? null;

/** Where a direction points in a picture, of length 1; null when it runs along the sight. */
function wayIn(basis: ViewBasis, d: Vec3): ViewPoint | null {
  const u = dot(d, basis.right), v = dot(d, basis.up), length = Math.hypot(u, v);
  return length > SAME ? { u: u / length + 0, v: v / length + 0 } : null;
}

/** Turned by less than this, in degrees, a view counts as not turned: the sheet would say 0°. */
const LEAST_TURN = 0.05;

/**
 * How far the picture is turned against where it would lie if it were folded out of the view it is taken from, in degrees, counter-clockwise, above -180 and up to 180.
 * What lies across the arrow is in both pictures: folded out it keeps its direction.
 */
export function turnOf(from: PlainViewKind, basis: ViewBasis): number {
  const mother = basisOf(from), way = wayIn(mother, basis.towards);
  if (!way) return 0;
  const across: ViewPoint = { u: -way.v, v: way.u };
  const inBoth: Vec3 = {
    x: mother.right.x * across.u + mother.up.x * across.v,
    y: mother.right.y * across.u + mother.up.y * across.v,
    z: mother.right.z * across.u + mother.up.z * across.v,
  };
  const now = { u: dot(inBoth, basis.right), v: dot(inBoth, basis.up) };
  const turn = (Math.atan2(across.u * now.v - across.v * now.u, across.u * now.u + across.v * now.v) * 180) / Math.PI;
  return Math.abs(turn) < LEAST_TURN ? 0 : turn <= -180 + LEAST_TURN ? 180 : turn;
}

// ------------------------------------------------------------------------------------------------ the arrow on the other view

/** How near a line has to lie to a face seen from its edge to be one of its own, in mm of the model. */
const ON_FACE = 1e-3;

/** Along the line of a face, as parts of its length: where the arrow points when the places before are taken. */
const PLACES = [0.5, 0.35, 0.65, 0.2, 0.8] as const;

/**
 * Where the arrow may point at in the view the auxiliary one is taken from, the usual place first: along the longest line the face shows there when it is seen from its edge,
 * from the middle outwards, otherwise the place nearest to what the engine says of it inside the outline. `entry`: the body of the face, by its place in the list of the lines.
 */
export function facePlaces(basis: ViewBasis, shape: Extract<DrawingShape, { kind: "plane" }>, lines: ViewLines, entry: number): ViewPoint[] {
  const { u, v } = toView(basis, shape.at), way = { u: dot(shape.normal, basis.right), v: dot(shape.normal, basis.up) };
  let best: ViewPoint[] | null = null, longest = SAME;
  if (Math.abs(Math.hypot(way.u, way.v) - 1) < SAME) {
    for (const { curve, visible, entry: of } of lines.lines) {
      if (!visible || of !== entry || curve.kind !== "line") continue;
      const { start, end } = curve, length = Math.hypot(end.x - start.x, end.y - start.y);
      if (length <= longest || [start, end].some((p) => Math.abs((p.x - u) * way.u + (p.y - v) * way.v) > ON_FACE)) continue;
      [best, longest] = [PLACES.map((part) => ({ u: start.x + (end.x - start.x) * part, v: start.y + (end.y - start.y) * part })), length];
    }
  }
  if (best) return best;
  const { box } = lines, within = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));
  return [box ? { u: within(u, box.minU, box.maxU), v: within(v, box.minV, box.maxV) } : { u, v }];
}

/** The arrow: how long, how wide, and how far its tip stays from the face, in mm. */
const REACH = 12;
const SHAFT_WIDTH = 0.35;
const TIP_GAP = 1.5;
/** How far off the face the arrow may stand where another sign points at the same place, and the least distance to one. */
const TIP_GAPS = [TIP_GAP, 5, 9] as const;
const SIGN_CLEAR = 3;
/** From the arrow to its letter, and how far from the tip its middle lies: the usual places first. */
const LETTER_GAPS = [1.5, 2.5, 4] as const;
const LETTER_ALONG = [8, 10, 6, 12, 14] as const;
const LETTER_FURTHER_GAPS = range(1.05, 14, 0.5);
const LETTER_FURTHER_ALONG = range(0, 20, 1);

export interface FacingArrow {
  /** The place it points at. */
  readonly at: ViewPoint;
  readonly marks: readonly SceneMark[];
  /** Around the letter, so that the hatching and other texts make way for it. */
  readonly letterBox: SceneBox;
  /** The letter found no free place at the arrow. */
  readonly crowded: boolean;
  readonly box: SceneBox;
}

/**
 * The arrow on the view an auxiliary one is taken from: it points the way that one looks, and its letter stands upright above it or to the right of it where there is room.
 * Null when the face looks straight at the eye or away from it: no arrow can show that. `paper`: the view on the sheet, for places of the model. `basis`: how it looks.
 * `places`: facePlaces; the first one with free paper is taken, or else the usual one. `room`: what is drawn there already.
 */
export function facingArrow(owner: SceneOwner, paper: PaperView, basis: ViewBasis, towards: Vec3, places: readonly ViewPoint[], letter: string, measure: MeasureText, room?: LetterRoom): FacingArrow | null {
  const way = wayIn(basis, towards);
  if (!way) return null;
  // On the paper y points down. `back`: from the face out to where the eye is.
  const back = { x: way.u, y: -way.v + 0 };
  const shafts = TIP_GAPS.flatMap((gap) => places.map((at) => {
    const touch = paper.at(at.u, at.v), from = (by: number): FlatPoint => ({ x: touch.x + back.x * (gap + by), y: touch.y + back.y * (gap + by) });
    return { at, from, tip: from(0), tail: from(REACH) };
  }));
  const { at, from, tip, tail } = firstFree(shafts, back, room), neck = from(ARROW_LENGTH / 2);
  const marks: SceneMark[] = [stroke(owner, [lineCurve(tail.x, tail.y, neck.x, neck.y)], SHAFT_WIDTH), fill(owner, arrowPoints({ tip, direction: { x: -back.x, y: -back.y } }))];
  const width = measure(letter, LETTER_HEIGHT, true);
  // Above the arrow, or to the right of an upright one.
  const left = { x: back.y, y: -back.x }, up = left.y < -SAME || (Math.abs(left.y) <= SAME && left.x > 0) ? left : { x: -left.x, y: -left.y };
  const half = (Math.abs(up.x) * width) / 2 + (Math.abs(up.y) * LETTER_HEIGHT) / 2;
  const placesAt = (gaps: readonly number[], alongs: readonly number[]): SceneBox[] =>
    [1, -1].flatMap((side) => gaps.flatMap((gap) => alongs.map((along): SceneBox => {
      const p = from(along), by = side * (gap + half);
      return { x: p.x + up.x * by - width / 2, y: p.y + up.y * by - LETTER_HEIGHT / 2, width, height: LETTER_HEIGHT };
    })));
  const own = new Taken(measure, [stroke(owner, [lineCurve(tail.x, tail.y, tip.x, tip.y)])]);
  const place = letterPlace(placesAt(LETTER_GAPS, LETTER_ALONG), () => placesAt(LETTER_FURTHER_GAPS, LETTER_FURTHER_ALONG), room ? [own, room.taken] : [own], room?.frame);
  marks.push(text(owner, letter, place.box.x + width / 2, place.box.y + LETTER_HEIGHT, { height: LETTER_HEIGHT, anchor: "middle", bold: true }));
  return { at, marks, letterBox: place.box, crowded: place.crowded, box: unionBox([place.box, ...[tip, tail].map((p) => ({ ...p, width: 0, height: 0 }))]) };
}

/** The first of the arrows that comes near no other sign, no word and not the frame; when there is none, the usual one. */
function firstFree<T extends { readonly tip: FlatPoint; readonly tail: FlatPoint }>(shafts: readonly T[], back: FlatPoint, room: LetterRoom | undefined): T {
  if (!room) return shafts[0]!;
  const { taken, frame, signs = [] } = room;
  const beside = ({ tip, tail }: T, by: number): Segment => [{ x: tip.x - back.y * by, y: tip.y + back.x * by }, { x: tail.x - back.y * by, y: tail.y + back.x * by }];
  const onSheet = ({ tail }: T) => !frame || (tail.x > frame.x + 1 && tail.y > frame.y + 1 && tail.x < frame.x + frame.width - 1 && tail.y < frame.y + frame.height - 1);
  const isFree = (shaft: T) => onSheet(shaft) && ![-1, 0, 1].some((by) => taken.crossesWord(beside(shaft, by))) && !signs.some((s) => apart(s, [shaft.tip, shaft.tail]) < SIGN_CLEAR);
  return shafts.find(isFree) ?? shafts[0]!;
}

// ------------------------------------------------------------------------------------------------ what stands above the view

/** Between the letter, the arrow bent the way the view is turned, and the angle, in mm. */
const NAME_SPACE = 2;
/** The bent arrow is a half circle as high as the letter. */
const BEND = LETTER_HEIGHT;

/**
 * The name of an auxiliary view: its letter, and when the view is turned against how it would fold out an arrow bent that way and the angle. `x`, `y`: where the base line
 * begins. `turn`: turnOf. `width`: how much room it takes.
 */
export function auxiliaryName(owner: SceneOwner, x: number, y: number, letter: string, turn: number, words: Pick<SheetWords, "number">, measure: MeasureText): { marks: readonly SceneMark[]; width: number } {
  const marks: SceneMark[] = [text(owner, letter, x, y, { height: LETTER_HEIGHT, bold: true })], letterWidth = measure(letter, LETTER_HEIGHT, true);
  if (turn === 0) return { marks, width: letterWidth };
  const middle = { x: x + letterWidth + NAME_SPACE + BEND, y }, side = turn > 0 ? -1 : 1;
  // Over the top to the side it turns to; the line ends inside the arrow head.
  const start = { x: middle.x - side * BEND, y }, tip = { x: middle.x + side * BEND, y }, angle = ARROW_LENGTH / 2 / BEND;
  const end = { x: middle.x + side * BEND * Math.cos(angle), y: y - BEND * Math.sin(angle) };
  const length = Math.hypot(tip.x - end.x, tip.y - end.y);
  marks.push(
    stroke(owner, [{ kind: "arc", center: middle, radius: BEND, start, end, ...(side > 0 ? { clockwise: true as const } : {}) }], LINE_WIDTHS.thin),
    fill(owner, arrowPoints({ tip, direction: { x: (tip.x - end.x) / length, y: (tip.y - end.y) / length } })),
  );
  const angleText = dimensionText({ kind: "angle" }, Math.abs(turn), words.number), angleX = middle.x + BEND + NAME_SPACE;
  marks.push(text(owner, angleText, angleX, y));
  return { marks, width: angleX + measure(angleText, TEXT_HEIGHT, false) - x };
}
