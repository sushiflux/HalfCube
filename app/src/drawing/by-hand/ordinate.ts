// Ordinate dimensions: an origin is picked once, then the holes, and all their numbers are made in one go, each the distance from the origin along one direction of the
// view. They are ordinary dimensions from then on. Numbers that would touch get their place when they are made; nothing that is on the sheet is ever moved. Also what
// is drawn once for an origin: a small open circle and the number 0 for each direction. Pure functions.
import { thingKey } from "../../document/drawings.ts";
import type { DrawingAnchor, DrawingDimension } from "../../document/types.ts";
import { MAX_DRAWING_HOLE_ROWS, MAX_DRAWING_PAPER_MM, type DrawingShape } from "../../engine/generated/protocol.ts";
import type { FlatPoint } from "../curves.ts";
import {
  boxesOverlap, drawOrdinateLine, isLinearPlace, leadsAfter, offsetOfPlace, unionBox,
  type DimensionLabel, type DrawnDimension, type LinearPlace, type PaperView, type Side,
} from "../dimension.ts";
import { NEAR, type Ref } from "../features.ts";
import { DESCENT, FIRST_ROW, ROW_STEP, SNAP_LEAST_OFFSET, TEXT_HEIGHT, rowOffset } from "../paper.ts";
import { estimateWidth, roundNoise } from "../text.ts";
import { dimensionWords, type DimensionFormat } from "../tolerance.ts";
import type { MeasureText, SceneBox } from "../types.ts";
import { basisOf, geomOf, measureDimension, type DimensionEnd, type MeasuredGeometry, type MeasuredView, type ViewBasis, type ViewPoint } from "../viewspace.ts";
import type { NewDimension } from "./chain.ts";

type Axis = "horizontal" | "vertical";
type LinearGeometry = Extract<MeasuredGeometry, { kind: "linear" }>;

/** The radius of the open circle at an origin. */
export const ORIGIN_RADIUS = 1.5;
/** How far numbers stay from each other at the least. */
const APART = 1;
/** The most rows outwards a number looks for room in. */
const MOST_LEVELS = 200;
const AXES: readonly Axis[] = ["horizontal", "vertical"];

export type OrdinateRefusal =
  /** The view takes no dimensions, such as the pictorial one. */
  | { readonly reason: "view" }
  /** The origin has no single place in one of the two directions; `at`: which of the clicked references. */
  | { readonly reason: "origin"; readonly at: number }
  /** The reference at this place of the list is no round thing that is seen as a circle. */
  | { readonly reason: "notHole"; readonly at: number }
  /** More holes than a set takes. */
  | { readonly reason: "tooMany" }
  /** Every hole lies where the origin is, or none was named. */
  | { readonly reason: "nothing" }
  /** There is no row left for a number. */
  | { readonly reason: "place" };

export interface Ordinate {
  /** Those along the horizontal first, each direction from the origin outwards. */
  readonly dimensions: readonly NewDimension[];
  /** Places in the list of holes that count, in the order they were clicked; one hole clicked twice counts once. */
  readonly holes: readonly number[];
  /** The others. */
  readonly skipped: readonly number[];
  /** What gives the places to the right, and upwards where that is another reference: as a table of holes stores them. */
  readonly originX: Ref;
  readonly originY?: Ref;
}

export interface OrdinateInput {
  /** Id of the view the references were clicked in. */
  readonly view: string;
  /** How that view looks at the model, and where it lies on the sheet (ViewFrame.papers.model). */
  readonly basis: MeasuredView;
  readonly paper: PaperView;
  /** One round or cornered place that gives both directions, or two straight things, one upright and one level. */
  readonly origin: readonly Ref[];
  /** In the order they were clicked. */
  readonly holes: readonly Ref[];
  /** The dimensions of the sheet, and where their numbers stand now (SheetScene.dimensions[..].box): the new ones keep off them. */
  readonly dimensions: readonly DrawingDimension[];
  readonly numbers: ReadonlyMap<string, SceneBox>;
  /** Other words beside the view the new numbers keep off, such as the names of the views. */
  readonly words?: readonly SceneBox[];
  /** The paper inside the frame. Numbers that would leave it stand on the other side of the view where they all fit there. */
  readonly frame?: SceneBox;
  readonly format: DimensionFormat;
  readonly measure: MeasureText;
}

const OTHER_SIDE: Readonly<Record<Side, Side>> = { above: "below", below: "above", left: "right", right: "left" };

const isIn = (frame: SceneBox, b: SceneBox): boolean => b.x >= frame.x && b.y >= frame.y && b.x + b.width <= frame.x + frame.width && b.y + b.height <= frame.y + frame.height;

export const isOrdinateRefusal = (value: Omit<Ordinate, "dimensions"> | OrdinateRefusal): value is OrdinateRefusal => "reason" in value;

const viewBasis = (basis: Exclude<MeasuredView, "pictorial">): ViewBasis => (typeof basis === "string" ? basisOf(basis) : basis);

/** Where a reference lies in the measured direction of the picture, as an end of a dimension; null where it has no single place there. */
export function endAlong(basis: MeasuredView, axis: Axis, ref: Ref): DimensionEnd | null {
  const measured = measureDimension({ kind: "distance", axis, a: ref.anchor, b: ref.anchor }, basis, ref.shape, ref.shape);
  return measured?.geometry.kind === "linear" ? measured.geometry.a : null;
}

/** The centre and radius of a round thing that the view sees as a circle. */
export function circleIn(basis: MeasuredView, ref: Ref): (ViewPoint & { readonly r: number }) | null {
  if (basis === "pictorial" || (ref.anchor.kind !== "edge" && ref.anchor.kind !== "face")) return null;
  const found = geomOf(viewBasis(basis), ref.shape, ref.anchor);
  return found?.kind === "circle" && found.flat ? { u: found.u, v: found.v, r: found.r } : null;
}

/** The text of a number and the room it takes. */
function numberOf(value: number, { format, measure }: Pick<OrdinateInput, "format" | "measure">): { text: string; width: number } {
  const { text } = dimensionWords({ kind: "distance" }, value, format);
  return { text, width: Math.max(measure(text, TEXT_HEIGHT, false), estimateWidth(text, TEXT_HEIGHT)) };
}

/** The place of a line that ends this far out: the row where it is one. */
function placeAt(side: Side, offset: number): LinearPlace {
  const row = Math.round((offset - FIRST_ROW) / ROW_STEP);
  return row >= 0 && Math.abs(rowOffset(row) - offset) < 1e-6 ? { kind: "row", side, row } : { kind: "line", side, offset: roundNoise(offset) };
}

/**
 * Where the first row of a new set lies: with that of the set of the same origin that stands on this side already, else in the first row beyond every dimension line
 * of this side.
 */
function baseOffset({ view, dimensions }: OrdinateInput, axis: Axis, origin: DrawingAnchor, side: Side): number {
  let own = Infinity, beyond = FIRST_ROW;
  for (const d of dimensions) {
    if (d.view !== view || !isLinearPlace(d.place) || d.place.side !== side) continue;
    const offset = offsetOfPlace(d.place);
    if (!d.ordinate) {
      while (beyond < offset + ROW_STEP - 1e-6) beyond += ROW_STEP;
    } else if (d.axis === axis && thingKey(d.a) === thingKey(origin)) own = Math.min(own, offset);
  }
  return own < Infinity ? own : beyond;
}

interface Placed {
  readonly ref: Ref;
  /** Where the hole lies on the paper in the measured direction, and across it. */
  readonly along: number;
  readonly across: number;
  readonly value: number;
}

interface Origin {
  readonly horizontal: { readonly ref: Ref; readonly end: DimensionEnd };
  readonly vertical: { readonly ref: Ref; readonly end: DimensionEnd };
}

/** What the picked references give as the origin of both directions. */
function originOf(basis: MeasuredView, origin: readonly Ref[]): Origin | OrdinateRefusal {
  const from: Partial<Record<Axis, { ref: Ref; end: DimensionEnd }>> = {};
  for (const axis of AXES)
    for (const ref of origin) {
      const end = from[axis] ? null : endAlong(basis, axis, ref);
      if (end) from[axis] = { ref, end };
    }
  // Every clicked reference has to give something, and both directions need one.
  const unused = origin.findIndex((ref) => from.horizontal?.ref !== ref && from.vertical?.ref !== ref);
  const { horizontal, vertical } = from;
  if (!horizontal || !vertical) return { reason: "origin", at: 0 };
  return unused >= 0 ? { reason: "origin", at: unused } : { horizontal, vertical };
}

/** The holes that count, each once, by their places in the list. */
function countedHoles(basis: MeasuredView, holes: readonly Ref[]): Pick<Ordinate, "holes" | "skipped"> | OrdinateRefusal {
  const counted: number[] = [];
  const skipped: number[] = [];
  const seen: (ViewPoint & { r: number })[] = [];
  for (const [index, ref] of holes.entries()) {
    const circle = circleIn(basis, ref);
    if (!circle) return { reason: "notHole", at: index };
    // Both rims of a through hole are one hole.
    if (seen.some((c) => Math.abs(c.u - circle.u) < NEAR && Math.abs(c.v - circle.v) < NEAR && Math.abs(c.r - circle.r) < NEAR)) skipped.push(index);
    else {
      seen.push(circle);
      counted.push(index);
    }
  }
  return counted.length > MAX_DRAWING_HOLE_ROWS ? { reason: "tooMany" } : { holes: counted, skipped };
}

/** What a table of holes counts from and the holes in it, from the same picked references as a set of ordinate dimensions. */
export function pickedHoles({ basis, origin, holes }: Pick<OrdinateInput, "basis" | "origin" | "holes">): Omit<Ordinate, "dimensions"> | OrdinateRefusal {
  if (basis === "pictorial") return { reason: "view" };
  const from = originOf(basis, origin);
  if ("reason" in from) return from;
  const found = countedHoles(basis, holes);
  if ("reason" in found) return found;
  if (!found.holes.length) return { reason: "nothing" };
  return { ...found, originX: from.horizontal.ref, ...(from.vertical.ref === from.horizontal.ref ? {} : { originY: from.vertical.ref }) };
}

export interface SaidAlready extends Pick<Ordinate, "originX" | "originY"> {
  readonly view: string;
  readonly basis: MeasuredView;
  readonly dimensions: readonly DrawingDimension[];
  /** Where the two ends of a dimension lie now; undefined for one that is not as it was accepted. */
  readonly endsOf: (id: string) => { readonly a: DrawingShape; readonly b: DrawingShape } | undefined;
  /** The holes of the set. */
  readonly holes: readonly Ref[];
  /** Whether two references are one line across this direction. */
  readonly sameLine: (axis: Axis, a: DrawingAnchor, b: DrawingAnchor) => boolean;
}

/**
 * The dimensions the program made that say the same as the set or the table of these holes: from the same origin to one of the holes. What the user made or changed is
 * never among them, nor is a dimension that changed or is lost, which still has to be looked at.
 */
export function saidAlready({ view, basis, dimensions, endsOf, holes, originX, originY = originX, sameLine }: SaidAlready): ReadonlySet<string> {
  const centres = holes.map((hole) => ({ hole, circle: circleIn(basis, hole) }));
  const oneBody = (p: DrawingAnchor, q: DrawingAnchor): boolean => p.kind !== "extent" && q.kind !== "extent" && JSON.stringify([p.at.body, p.at.path ?? []]) === JSON.stringify([q.at.body, q.at.path ?? []]);
  return new Set(dimensions.flatMap((d) => {
    const { b, axis } = d, ends = d.automatic && d.view === view && d.kind === "distance" && !d.ordinate ? endsOf(d.id) : undefined;
    if (!b || !axis || !ends) return [];
    const circle = circleIn(basis, { anchor: b, shape: ends.b });
    const same = circle && centres.some((c) => c.circle && oneBody(b, c.hole.anchor) && Math.abs(c.circle.u - circle.u) < NEAR && Math.abs(c.circle.v - circle.v) < NEAR);
    return same && sameLine(axis, d.a, (axis === "horizontal" ? originX : originY).anchor) ? [d.id] : [];
  }));
}

/**
 * The ordinate dimensions that were made together with this one: those of the view that count from its origin. Where two edges are the origin, one for each direction,
 * the numbers of the other direction belong to it when they stand at the same holes and count from nothing else.
 */
export function ordinateSet(dimensions: readonly DrawingDimension[], of: DrawingDimension): DrawingDimension[] {
  const near = dimensions.filter((d) => d.ordinate && d.view === of.view && d.arm === of.arm), origin = thingKey(of.a);
  const own = near.filter((d) => thingKey(d.a) === origin);
  if (own.some((d) => d.axis !== of.axis)) return own;
  const holes = new Set(own.flatMap((d) => (d.b ? [thingKey(d.b)] : []))), along = new Set(near.flatMap((d) => (d.axis === of.axis ? [thingKey(d.a)] : [])));
  const across = near.filter((d) => d.axis !== of.axis && !along.has(thingKey(d.a))), others = new Set(across.flatMap((d) => (d.b && holes.has(thingKey(d.b)) ? [thingKey(d.a)] : [])));
  // With two that fit nobody can say which one it is.
  return others.size === 1 ? [...own, ...across.filter((d) => others.has(thingKey(d.a)))] : own;
}

export function makeOrdinate(input: OrdinateInput): Ordinate | OrdinateRefusal {
  const { view, basis, paper, holes } = input;
  if (basis === "pictorial") return { reason: "view" };
  const from = originOf(basis, input.origin);
  if ("reason" in from) return from;
  const { horizontal, vertical } = from;
  const picked = countedHoles(basis, holes);
  if ("reason" in picked) return picked;
  const { holes: counted, skipped } = picked;

  const corner = paper.at(horizontal.end.u, vertical.end.v);
  const sides: Readonly<Record<Axis, Side>> = {
    horizontal: corner.y < paper.y + paper.height / 2 ? "above" : "below",
    vertical: corner.x > paper.x + paper.width / 2 ? "right" : "left",
  };

  const taken: SceneBox[] = [...input.dimensions.flatMap((d) => input.numbers.get(d.id) ?? []), ...(input.words ?? [])];
  const dimensions: NewDimension[] = [];
  for (const axis of AXES) {
    const level = axis === "horizontal", zero = level ? corner.x : corner.y;
    const found: Placed[] = [];
    for (const index of counted) {
      const ref = holes[index]!;
      const measured = measureDimension({ kind: "distance", axis, a: from[axis].ref.anchor, b: ref.anchor }, basis, from[axis].ref.shape, ref.shape);
      if (measured?.geometry.kind !== "linear") return { reason: "notHole", at: index };
      const at = paper.at(measured.geometry.b.u, measured.geometry.b.v);
      const hole: Placed = { ref, along: level ? at.x : at.y, across: level ? at.y : at.x, value: measured.value };
      // What lies level with the origin is said by its 0.
      if (hole.value >= NEAR) found.push(hole);
    }
    if (!found.length) continue;

    /** The whole set of this direction on one side of the view; null: there is no row left. */
    const setOn = (side: Side): { readonly dimensions: readonly NewDimension[]; readonly boxes: readonly SceneBox[] } | null => {
      const after = leadsAfter(level, side), chosen: Placed[] = [];
      // Holes level with each other share one number; its line begins at the one nearest to the numbers.
      for (const hole of found) {
        const same = chosen.findIndex((c) => Math.abs(c.along - hole.along) < NEAR * paper.factor);
        if (same < 0) chosen.push(hole);
        else if ((hole.across - chosen[same]!.across) * (after ? 1 : -1) > 0) chosen[same] = hole;
      }
      chosen.sort((p, q) => p.value - q.value || p.along - q.along);
      const base = baseOffset(input, axis, from[axis].ref.anchor, side);
      const numbers = chosen.map((c) => numberOf(c.value, input));
      const step = Math.max(ROW_STEP, Math.ceil(Math.max(...numbers.map((n) => n.width)) + APART));
      const boxAt = (along: number, offset: number, label: DimensionLabel, width: number): SceneBox =>
        drawOrdinateLine(paper, level, along, along, { kind: "line", side, offset }, label, width).textBox;
      const nought = numberOf(0, input);
      const boxes = [boxAt(zero, base, nought.text, nought.width)], made: NewDimension[] = [];
      for (const [i, hole] of chosen.entries()) {
        const { text, width } = numbers[i]!;
        let offset = base, box = boxAt(hole.along, offset, text, width);
        for (let k = 1; taken.some((other) => boxesOverlap(box, other, APART)) || boxes.some((other) => boxesOverlap(box, other, APART)); k++) {
          offset = base + k * step;
          if (k > MOST_LEVELS || offset > MAX_DRAWING_PAPER_MM) return null;
          box = boxAt(hole.along, offset, text, width);
        }
        boxes.push(box);
        made.push({ view, kind: "distance", a: from[axis].ref.anchor, b: hole.ref.anchor, axis, ordinate: true, place: placeAt(side, offset), was: roundNoise(hole.value) });
      }
      return { dimensions: made, boxes };
    };
    const { frame } = input, fits = (set: ReturnType<typeof setOn>): boolean => set !== null && (!frame || set.boxes.every((b) => isIn(frame, b)));
    // Decided here once: from now on only the user moves them. Where they fit on neither side they stay on their own, and the sheet says that it is too full.
    const first = setOn(sides[axis]), other = fits(first) ? null : setOn(OTHER_SIDE[sides[axis]]);
    const set = fits(other) ? other : (first ?? other);
    if (!set) return { reason: "place" };
    taken.push(...set.boxes);
    dimensions.push(...set.dimensions);
  }
  if (!dimensions.length) return { reason: "nothing" };
  return { dimensions, holes: counted, skipped, originX: horizontal.ref, ...(vertical.ref === horizontal.ref ? {} : { originY: vertical.ref }) };
}

// ------------------------------------------------------------------------------------------------ the origin

/** An ordinate dimension of the sheet as it is drawn. */
export interface ShownOrdinate {
  readonly dimension: DrawingDimension;
  readonly geometry: LinearGeometry;
  /** Whether it is on paper as well: it is not lost and can be measured. */
  readonly onPaper: boolean;
}

/** The 0 of one origin in one direction, with its line and, once per place, the circle at the origin. It belongs to one of the dimensions of the set. */
export interface OrdinateZero {
  /** Id of the innermost dimension of the set: a click on the 0 is one on it. */
  readonly id: string;
  readonly view: string;
  readonly onPaper: boolean;
  readonly drawn: DrawnDimension;
}

const isPoint = ({ span }: DimensionEnd): boolean => !!span && Math.abs(span[1] - span[0]) < NEAR;

/**
 * One 0 for each origin, direction and side of each view, in the row of the innermost dimension that counts from it. `papers`: where the views lie, by their ids.
 * `label` and `width`: the number 0 as the sheet writes it.
 */
export function ordinateZeros(shown: readonly ShownOrdinate[], papers: ReadonlyMap<string, PaperView>, label: DimensionLabel, width: number): OrdinateZero[] {
  const groups = new Map<string, ShownOrdinate[]>();
  for (const one of shown) {
    const { view, a, axis, place } = one.dimension;
    if (!isLinearPlace(place) || !axis) continue;
    const key = JSON.stringify([view, axis, thingKey(a), leadsAfter(axis === "horizontal", place.side)]);
    const group = groups.get(key);
    if (group) group.push(one);
    else groups.set(key, [one]);
  }
  const circles = new Set<string>(), all = shown.map((s) => s.dimension);
  return [...groups.values()].flatMap((group): OrdinateZero[] => {
    const printed = group.filter((g) => g.onPaper);
    const offset = (g: ShownOrdinate) => offsetOfPlace(g.dimension.place as LinearPlace);
    const inner = (printed.length ? printed : group).reduce((best, g) => (offset(g) < offset(best) ? g : best));
    const { view, axis, place } = inner.dimension;
    const paper = papers.get(view);
    if (!paper) return [];
    const level = axis === "horizontal", end = inner.geometry.a;
    const side = (place as LinearPlace).side, after = leadsAfter(level, side);
    // Where the origin lies in the other direction: it says so itself where it is a point; else the numbers made with it for that direction do, as long as they are
    // measured, for a lost one only stands where it stood last; else it ends where its edge does.
    const together = new Set(ordinateSet(all, inner.dimension));
    const partner = shown.find((s) => s.onPaper && s.dimension.axis !== axis && together.has(s.dimension));
    const own = level ? end.v : end.u;
    const nearest = (): number => {
      if (end.span) return end.span[after === level ? 0 : 1];
      const corner = paper.from(after ? { x: paper.x + paper.width, y: paper.y + paper.height } : { x: paper.x, y: paper.y });
      return level ? corner.v : corner.u;
    };
    const across = isPoint(end) ? own : partner ? (level ? partner.geometry.a.v : partner.geometry.a.u) : nearest();
    const centre: FlatPoint = level ? paper.at(end.u, across) : paper.at(across, end.v);
    // Where every number of the innermost row is right beside the origin, the 0 has the row before theirs, which was left to it when they were made.
    const zero = level ? centre.x : centre.y;
    const beside = (printed.length ? printed : group).some((g) => {
      const at = paper.at(g.geometry.b.u, g.geometry.b.v);
      return offset(g) === offset(inner) && Math.abs((level ? at.x : at.y) - zero) < TEXT_HEIGHT * (1 + DESCENT) + APART;
    });
    const at0: LinearPlace = beside ? placeAt(side, Math.max(SNAP_LEAST_OFFSET, offset(inner) - ROW_STEP)) : (place as LinearPlace);
    const drawn = drawOrdinateLine(paper, level, zero, level ? centre.y : centre.x, at0, label, width);
    // One that is on the screen only does not stand in for the one on paper.
    const at = `${view} ${printed.length > 0} ${centre.x.toFixed(3)} ${centre.y.toFixed(3)}`;
    const circle = circles.has(at) ? [] : [{ kind: "circle" as const, center: centre, radius: ORIGIN_RADIUS }];
    circles.add(at);
    const ring: SceneBox = { x: centre.x - ORIGIN_RADIUS, y: centre.y - ORIGIN_RADIUS, width: 2 * ORIGIN_RADIUS, height: 2 * ORIGIN_RADIUS };
    return [{ id: inner.dimension.id, view, onPaper: printed.length > 0, drawn: { ...drawn, curves: circle, bounds: unionBox([drawn.bounds, ...(circle.length ? [ring] : [])]) } }];
  });
}
