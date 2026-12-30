// The automatic dimensions of a new sheet, by fixed rules: the whole list first, then each one into the first free row beside its view, inner ones before outer ones, all
// made in one go. Nothing here moves a dimension that already exists. The room these dimensions take also decides scale and places of the views, so the finished sheet
// computes them again from the facts: adding, deleting or dragging a dimension changes neither. Pure functions.
import { anchorsOfDimension, emptySheet, isPlainView, plainSheet, referenceCount, type PlainSheet, type PlainView } from "../document/drawings.ts";
import type { ProjectionMethod } from "../document/drawings.ts";
import type { Drawing, DrawingAnchor, DrawingBodyRef, DrawingDimension, DrawingDimensionPlace, DrawingPoint, DrawingScale, DrawingSheet, DrawingView, Vec3 } from "../document/types.ts";
import { MAX_DRAWING_ANCHORS, type DrawingBox, type DrawingFactsResult } from "../engine/generated/protocol.ts";
import { BALLOON_ROOM, ringsFor, roomForRings } from "./balloons.ts";
import { crossRuns, runSegment } from "./centre.ts";
import {
  EDGE_CLEAR, collides, crosses, crossesBox, cuts, dimensionLabel, drawLeader, drawLinear, isLinearPlace, paperView, readsOn, touchPoint, type DrawnDimension, type PaperView, type Segment,
  type DimensionLabel, type Side, type TextSpot,
} from "./dimension.ts";
import { fullHole, fullHoleLine, fullHoleWords, saidWith, type HoleSource } from "./full-hole.ts";
import {
  AXES, NEAR, cornerArcs, depthSuffix, edgeRef, endRef, extraViews, openingsOf, pinView, placesOf, sheetViewKinds, stepsOf, turnedAxis, viewAlong, viewAxes,
  type DepthWords, type FeaturePoint, type Opening, type Ref,
} from "./features.ts";
import { clearSpot } from "./give-way.ts";
import type { HoleCallout } from "./hole-text.ts";
import { NO_STRIP, arrangeViews, roomOf, type Room, type RoomTakers, type Strip, type ViewSpec } from "./layout.ts";
import { MOST_DIMENSIONS_PER_VIEW, SCALES, TABLE_MOST_ROWS, TEXT_HEIGHT, factorOf } from "./paper.ts";
import { breakOf, shortenedBox } from "./shorten.ts";
import { templateTitle } from "./template.ts";
import { dimensionText, estimateWidth, roundNoise } from "./text.ts";
import { readHoleOf } from "./hole-numbers.ts";
import { dimensionWords, type DimensionFormat } from "./tolerance.ts";
import type { MakeSheet, NewSheetInput, SceneBox } from "./types.ts";
import { basisOf, measureDimension, toView, type Axis, type Measured, type ViewKind } from "./viewspace.ts";
import { zonesByDefault } from "./zones.ts";

/** What the automatic dimensions follow from. */
export interface PlanSource {
  readonly facts?: DrawingFactsResult | undefined;
  readonly low: Vec3;
  readonly high: Vec3;
  readonly way: Drawing["way"];
  /** The single body the facts are of; without it only the outer sizes are made. */
  readonly body?: DrawingBodyRef | undefined;
  /** How a length is written, for the room its text takes. */
  readonly number: (mm: number) => string;
  /** The words for how deep an opening goes, for the same reason. */
  readonly words?: DepthWords | undefined;
  /** What tells everything about a hole, when the diameters are to say it (DrawingDimension.full); absent: they say how deep it is. */
  readonly holes?: HoleSource | undefined;
  /** Dimensions of the user that stand where one of these would, with a number that a tolerance or a frame has made larger: the others are placed around them. */
  readonly standing?: { readonly dimensions: readonly Standing[]; readonly format: DimensionFormat } | undefined;
}

export interface Standing {
  readonly view: ViewKind;
  readonly dimension: DrawingDimension;
}

export interface PlannedDimension {
  readonly view: ViewKind;
  readonly kind: DrawingDimension["kind"];
  readonly a: DrawingAnchor;
  readonly b?: DrawingAnchor;
  readonly more?: DrawingAnchor[];
  readonly axis?: "horizontal" | "vertical";
  readonly place: DrawingDimensionPlace;
  readonly textAt?: "a" | "b";
  readonly bracket?: true;
  readonly value: number;
}

export interface Plan {
  readonly dimensions: readonly PlannedDimension[];
  readonly strips: ReadonlyMap<ViewKind, Strip>;
  /** The openings the table lists (at most as many as fit on a sheet). */
  readonly table: readonly Opening[];
  /** A view had too many or too crowded dimensions and kept only the outer sizes. */
  readonly tooFine: boolean;
  /** As tooFine, because rows ran out rather than because of the cap: a larger sheet may do. */
  readonly crowded: boolean;
}

/** The size of a part as each view sees it. */
export function boxOf(kind: ViewKind, low: Vec3, high: Vec3): DrawingBox {
  const basis = basisOf(kind);
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  for (const x of [low.x, high.x])
    for (const y of [low.y, high.y])
      for (const z of [low.z, high.z]) {
        const p = toView(basis, { x, y, z });
        minU = Math.min(minU, p.u);
        maxU = Math.max(maxU, p.u);
        minV = Math.min(minV, p.v);
        maxV = Math.max(maxV, p.v);
      }
  return { minU, minV, maxU, maxV };
}

// ------------------------------------------------------------------------------------------------ the list of what to dimension

type Category = "feature" | "outer";
const RANK: Readonly<Record<Category, number>> = { feature: 0, outer: 1 };

interface LinearItem {
  readonly view: ViewKind;
  readonly axis: "horizontal" | "vertical";
  readonly from: Ref;
  readonly to: Ref;
  readonly category: Category;
  readonly sides: readonly [Side, Side];
  /** A text that does not fit goes beyond `from` first: for a dimension from the common edge that is outwards. */
  readonly textToFrom: boolean;
  readonly bracket: boolean;
  readonly measured: Measured;
}

interface LeaderItem {
  readonly view: ViewKind;
  readonly kind: "radius" | "diameter";
  readonly refs: readonly Ref[];
  /** Ways the text may go, in the view (v up), the preferred one first. */
  readonly ways: readonly (readonly [number, number])[];
  readonly measured: Measured;
  /** How deep what it points at goes. */
  readonly suffix: string;
  /** The whole text, where it says all of a hole. */
  readonly text?: string | undefined;
  readonly callout?: HoleCallout | null | undefined;
}

/** Stand-ins where the words of the sheet are not at hand: as long as the real ones, so that the rows leave them room. */
const ROOM_WORDS: DepthWords = { deep: (value) => `${value} deep`, through: "through", depthOpen: "depth open" };

const DIAGONALS: readonly (readonly [number, number])[] = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
/** Flatter and steeper ways, when no diagonal is free. */
const SLOPES: readonly (readonly [number, number])[] = DIAGONALS.flatMap(([x, y]): [number, number][] => [[x * 1.3, y * 0.6], [x * 0.6, y * 1.3]]);
const waysFrom = (first: readonly [number, number]): (readonly [number, number])[] => [first, ...DIAGONALS.filter(([x, y]) => x !== first[0] || y !== first[1])];

const opposite: Readonly<Record<Side, Side>> = { above: "below", below: "above", left: "right", right: "left" };
const sides = (first: Side): readonly [Side, Side] => [first, opposite[first]];

interface Items {
  readonly linear: LinearItem[];
  readonly leaders: LeaderItem[];
}

function listDimensions(source: PlanSource, kinds: readonly ViewKind[], openings: readonly Opening[], tabled: ReadonlySet<Opening>): Items {
  const { facts, low, high, way, body } = source;
  const linear: LinearItem[] = [];
  const leaders: LeaderItem[] = [];
  const seen = new Set<string>();

  const add = (view: ViewKind, direction: "h" | "v", from: Ref, to: Ref, category: Category, side: Side, textToFrom: boolean, bracket = false): void => {
    const axis = direction === "h" ? "horizontal" : "vertical";
    const measured = measureDimension({ kind: "distance", axis, a: from.anchor, b: to.anchor }, view, from.shape, to.shape);
    if (!measured || measured.value < NEAR || measured.geometry.kind !== "linear") return;
    const { a, b } = measured.geometry;
    const at = [direction === "h" ? a.u : a.v, direction === "h" ? b.u : b.v].sort((p, q) => p - q);
    // Two dimensions over the same stretch in the same view say the same.
    const key = `${view} ${axis} ${Math.round(at[0]! / NEAR)} ${Math.round(at[1]! / NEAR)}`;
    if (seen.has(key)) return;
    seen.add(key);
    linear.push({ view, axis, from, to, category, sides: sides(side), textToFrom, bracket, measured });
  };

  const axisOf = (view: ViewKind, direction: "h" | "v"): Axis => viewAxes(view)[direction].axis;
  const directionOf = (view: ViewKind, axis: Axis): "h" | "v" | null => (axisOf(view, "h") === axis ? "h" : axisOf(view, "v") === axis ? "v" : null);
  const end = (view: ViewKind, axis: Axis, which: "low" | "high"): Ref => endRef(facts, body, view, axis, which, low, high);
  const turned = facts && body ? turnedAxis(facts) : null;

  // The outer sizes first, so that a feature over the same stretch does not take their place; they are placed outermost.
  const outer = (axis: Axis): void => {
    const has = (k: ViewKind) => kinds.includes(k) && directionOf(k, axis) !== null;
    const zInFront = axis === "z" && has("front") && facts && body && (stepsOf(facts, body, openings, kinds).some((s) => s.axis === "z" && s.view === "front") || openings.some((o) => (o.axis === "z" && !o.through) || o.axis === "y"));
    const first: ViewKind[] = axis === "x" ? ["top", "front"] : axis === "y" ? ["top", "left"] : zInFront ? ["front", "left"] : ["left", "front"];
    const view = first.find(has) ?? kinds.find((k) => directionOf(k, axis) !== null);
    if (!view) return;
    const direction = directionOf(view, axis)!;
    const side: Side = direction === "h" ? "below" : view === "left" ? "right" : "left";
    add(view, direction, end(view, axis, "low"), end(view, axis, "high"), "outer", side, true);
  };
  for (const axis of AXES) if (!turned || axis === turned) outer(axis);

  if (!facts || !body) return { linear, leaders };

  for (const view of kinds) {
    const features = openings.filter((o) => o.view === view && !tabled.has(o));
    const axes = viewAxes(view);
    const middle = axes.h.sign * ((low[axes.h.axis] + high[axes.h.axis]) / 2);
    const sideOf = (o: Opening): Side => (axes.h.sign * ((o.min[axes.h.axis] + o.max[axes.h.axis]) / 2) > middle + NEAR ? "right" : "left");
    const along = (direction: "h" | "v"): void => {
      const axis = axisOf(view, direction);
      const groups = new Map<Side, { o: Opening; points: FeaturePoint[] }[]>();
      for (const o of features) {
        const points = placesOf(o, body, axis);
        if (points.length === 0) continue;
        const side: Side = direction === "h" ? "below" : sideOf(o);
        (groups.get(side) ?? groups.set(side, []).get(side)!).push({ o, points });
      }
      for (const [side, group] of groups) {
        if (way === "chain") {
          const byPlace = new Map<number, FeaturePoint>();
          const put = (p: FeaturePoint) => {
            const key = Math.round(p.value / NEAR);
            if (!byPlace.has(key)) byPlace.set(key, p);
          };
          put({ ...end(view, axis, "low"), value: low[axis] });
          put({ ...end(view, axis, "high"), value: high[axis] });
          for (const { points } of group) points.forEach(put);
          const chain = [...byPlace.values()].sort((p, q) => p.value - q.value);
          // The last link follows from the others and the outer size, so it stands in brackets.
          chain.slice(1).forEach((to, i) => add(view, direction, chain[i]!, to, "feature", side, i === 0, i === chain.length - 2 && chain.length > 2));
          continue;
        }
        const reference: Ref = end(view, axis, "low");
        for (const { points } of group) {
          add(view, direction, reference, points[0]!, "feature", side, true);
          if (points.length === 2) add(view, direction, points[0]!, points[1]!, "feature", direction === "h" ? "above" : side, false);
        }
      }
    };
    along("h");
    along("v");
  }

  for (const step of stepsOf(facts, body, openings, kinds)) {
    const direction = directionOf(step.view, step.axis);
    if (direction) add(step.view, direction, end(step.view, step.axis, "low"), step.ref, "feature", direction === "h" ? "below" : "left", true);
  }

  // Radii and diameters: the same size in one view said once, with how often it is there. Holes count together only when they are equally deep as well.
  const allThrough = openings.every((o) => o.through);
  const words = source.words ?? ROOM_WORDS;
  const leader = (view: ViewKind, kind: LeaderItem["kind"], refs: Ref[], way: readonly [number, number], suffix = "", text?: string, callout?: HoleCallout | null): void => {
    const first = refs[0];
    if (!first) return;
    const measured = measureDimension({ kind, a: first.anchor }, view, first.shape, undefined);
    if (measured) leaders.push({ view, kind, refs, ways: waysFrom(way), measured, suffix, text, callout });
  };
  const grouped = <T>(list: readonly T[], key: (t: T) => string): T[][] => {
    const out = new Map<string, T[]>();
    for (const item of list) {
      const k = key(item);
      (out.get(k) ?? out.set(k, []).get(k)!).push(item);
    }
    return [...out.values()];
  };
  // What is printed as another number is another size, however near it is.
  const size = (n: number, shown = n) => `${Math.round(n / NEAR)} ${source.number(shown)}`;

  for (const view of kinds) {
    const here = openings.filter((o) => o.view === view && !tabled.has(o));
    for (const group of grouped(here.filter((o) => o.form === "rectangle" && o.radius), (o) => size(o.radius!))) {
      const arcs = group.flatMap(cornerArcs);
      leader(view, "radius", arcs.map((c) => edgeRef(body, c.edge)), arcs[0]?.inward ?? [1, 1]);
    }
    const deep = (o: Opening): string => (o.through ? "through" : o.depth === undefined ? "open" : size(o.depth));
    const round = here.filter((o) => o.form === "circle").map((o) => {
      const [edge] = placesOf(o, body, axisOf(view, "h"));
      const full = source.holes && edge && o.radius !== undefined ? fullHole([edge.anchor], 2 * o.radius, source.holes) : undefined;
      const { callout, hole } = full ?? {};
      return { o, hole, callout, text: callout ? (count: number) => fullHoleLine(count, 2 * o.radius!, callout, source.number) : undefined };
    });
    // A hole with its counterbore is one hole and one text, at the smaller of its circles.
    const alone = round.filter(({ o, hole }) => !hole || !round.some((p) => p.o !== o && p.o.radius! < o.radius! && saidWith(hole, o, p.o)));
    for (const group of grouped(alone, ({ o, text }) => `${size(o.radius ?? 0, 2 * (o.radius ?? 0))} ${deep(o)} ${text?.(1) ?? ""}`)) {
      const refs = group.flatMap(({ o }) => placesOf(o, body, axisOf(view, "h")));
      leader(view, "diameter", refs, [1, 1], depthSuffix(group[0]!.o, words, source.number, allThrough) ?? "", group[0]!.text?.(refs.length), group[0]!.callout);
    }
    const axes = viewAxes(view);
    const nearest = (edges: readonly { edge: string; shape: Ref["shape"] }[]) =>
      edges
        .filter((e) => e.shape.kind === "circle")
        .sort((p, q) => axes.d.sign * ((q.shape as { center: Vec3 }).center[axes.d.axis] - (p.shape as { center: Vec3 }).center[axes.d.axis]))[0];
    const corners = facts.corners.filter((c) => viewAlong(c.axis) === view);
    for (const group of grouped(corners, (c) => `${size(c.radius)} ${c.inside}`)) {
      const arcs = group.flatMap((c) => {
        const e = nearest(c.edges);
        return e ? [edgeRef(body, e)] : [];
      });
      if (!arcs[0]) continue;
      const measured = measureDimension({ kind: "radius", a: arcs[0].anchor }, view, arcs[0].shape, undefined);
      if (!measured || measured.geometry.kind !== "round" || !measured.geometry.middle) continue;
      const g = measured.geometry;
      // A hollow corner is named from the hollow, a round one from outside.
      const turn = group[0]!.inside ? -1 : 1;
      leader(view, "radius", arcs, [(g.middle!.u - g.u >= 0 ? 1 : -1) * turn, (g.middle!.v - g.v >= 0 ? 1 : -1) * turn]);
    }
    const pins = facts.rounds.filter((r) => !r.inside && pinView(facts, r) === view);
    for (const group of grouped(pins, (r) => size(r.radius, 2 * r.radius))) {
      leader(view, "diameter", group.flatMap((r) => {
        const e = nearest(r.edges);
        return e ? [edgeRef(body, e)] : [];
      }), [1, 1]);
    }
  }
  return { linear, leaders };
}

// ------------------------------------------------------------------------------------------------ into the rows

const ROWS = 20;
const LEADER_LENGTHS = [7, 10, 14, 19, 25, 32, 40];
/** A leader may point at any one of the equal features; this many are tried. */
const LEADER_TOUCHES = 6;

interface Placed {
  /** Absent: it stands there already. */
  readonly dimension?: PlannedDimension;
  readonly drawn: DrawnDimension;
}

const measuredAt = (d: Pick<DrawingDimension, "kind" | "axis">, anchors: readonly DrawingAnchor[]): string => JSON.stringify([d.kind, d.axis ?? "", anchors.map((a) => JSON.stringify(a, sorted)).sort((a, b) => a.localeCompare(b))]);

/**
 * The dimensions of the user that stand in a view already, drawn where they are and with the number at the spot it takes on the sheet, and the items without them. One that
 * measures something the program does not dimension by itself is not known here.
 */
function standingIn(items: Items, kind: ViewKind, view: PaperView, obstacles: readonly Segment[], standing: PlanSource["standing"]): { items: Items; placed: Placed[] } {
  const placed: Placed[] = [], there = new Set<LinearItem | LeaderItem>();
  for (const { dimension: d } of standing?.dimensions.filter((s) => s.view === kind) ?? []) {
    const target = measuredAt(d, anchorsOfDimension(d));
    const label = (value: number, item?: LeaderItem) =>
      dimensionLabel((d.full && item?.callout && fullHoleWords(d, value, item.callout, standing!.format)) || dimensionWords(d, value, standing!.format, item?.suffix), (text) => estimateWidth(text, TEXT_HEIGHT));
    const widthOf = (l: DimensionLabel) => (typeof l === "string" ? estimateWidth(l, TEXT_HEIGHT) : l.width);
    const linear = items.linear.find((i) => measuredAt({ kind: "distance", axis: i.axis }, [i.from.anchor, i.to.anchor]) === target);
    const { place } = d;
    if (linear && isLinearPlace(place) && linear.measured.geometry.kind === "linear") {
      const { geometry, value } = linear.measured, text = label(value);
      const draw = (spot?: TextSpot) => drawLinear(view, geometry, place, d.textAt, text, widthOf(text), spot);
      const isFree = (b: SceneBox) => !obstacles.some((s) => crossesBox(s, { x: b.x - EDGE_CLEAR, y: b.y - EDGE_CLEAR, width: b.width + 2 * EDGE_CLEAR, height: b.height + 2 * EDGE_CLEAR }));
      placed.push({ drawn: draw(clearSpot(draw, d.textAt, { others: placed.map((p) => p.drawn), isFree, blocked: [view], frame: EVERYWHERE })) });
      there.add(linear);
      continue;
    }
    const leader = items.leaders.find((i) => measuredAt(i, i.refs.map((r) => r.anchor)) === target);
    const first = leader?.refs.find((r) => JSON.stringify(r.anchor, sorted) === JSON.stringify(d.a, sorted));
    const measured = leader && first && measureDimension({ kind: leader.kind, a: first.anchor }, kind, first.shape, undefined);
    if (!leader || !measured || measured.geometry.kind === "linear" || place.kind !== "leader") continue;
    const text = label(measured.value, leader);
    placed.push({ drawn: drawLeader(touchPoint(view, measured.geometry, place.to), place.to, text, widthOf(text)) });
    there.add(leader);
  }
  return { items: there.size ? { linear: items.linear.filter((i) => !there.has(i)), leaders: items.leaders.filter((i) => !there.has(i)) } : items, placed };
}

/** The plan knows no paper, only the views. */
const EVERYWHERE: SceneBox = { x: -1e6, y: -1e6, width: 2e6, height: 2e6 };

function outline(view: PaperView, low: { u: number; v: number }, high: { u: number; v: number }): Segment[] {
  const a = view.at(low.u, low.v), b = view.at(high.u, high.v);
  const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  return corners.map((p, i): Segment => [p, corners[(i + 1) % 4]!]);
}

const startOf = (i: LinearItem): number => {
  const g = i.measured.geometry;
  return g.kind !== "linear" ? 0 : i.axis === "horizontal" ? Math.min(g.a.u, g.b.u) : Math.min(g.a.v, g.b.v);
};

type Order = (p: LinearItem, q: LinearItem) => number;
/**
 * The orders in which rows are filled, inner ones first and the outer sizes always last. The first is the usual one, shortest inside; where a dimension finds no
 * place with it, the sizes of the features first or their places first is tried.
 */
const ORDERS: readonly Order[] = [
  (p, q) => RANK[p.category] - RANK[q.category] || p.measured.value - q.measured.value || startOf(p) - startOf(q),
  (p, q) => RANK[p.category] - RANK[q.category] || Number(p.textToFrom) - Number(q.textToFrom) || p.measured.value - q.measured.value || startOf(p) - startOf(q),
  (p, q) => RANK[p.category] - RANK[q.category] || Number(q.textToFrom) - Number(p.textToFrom) || p.measured.value - q.measured.value || startOf(p) - startOf(q),
];

/** Places the dimensions of one view beside those that stand there, or says null when one of them finds no free place in any order. */
function placeView(items: Items, view: PaperView, obstacles: readonly Segment[], number: (mm: number) => string, standing: readonly Placed[] = []): Placed[] | null {
  for (const order of ORDERS) {
    const placed = placeInOrder(items, order, view, obstacles, number, standing);
    if (placed) return placed;
  }
  return null;
}

function placeInOrder(items: Items, order: Order, view: PaperView, obstacles: readonly Segment[], number: (mm: number) => string, standing: readonly Placed[]): Placed[] | null {
  const placed: Placed[] = [...standing];
  const free = (d: DrawnDimension) => !placed.some((p) => collides(d, p.drawn));
  for (const item of [...items.linear].sort(order)) {
    const geometry = item.measured.geometry;
    if (geometry.kind !== "linear") continue;
    const text = dimensionText({ kind: "distance", ...(item.bracket ? { bracket: true } : {}) }, item.measured.value, number);
    const width = estimateWidth(text, TEXT_HEIGHT);
    const ends: ("a" | "b")[] = item.textToFrom ? ["a", "b"] : ["b", "a"];
    // The first place nothing gets in the way of; failing that, the one with the fewest extension lines across dimension lines.
    let done: Placed | undefined;
    let fewest = Infinity;
    search: for (const side of item.sides) {
      for (let row = 0; row < ROWS; row++) {
        for (const textAt of ends) {
          const drawn = drawLinear(view, geometry, { kind: "row", side, row }, textAt, text, width);
          if (!free(drawn)) continue;
          const crossed = placed.reduce((n, p) => n + cuts(drawn, p.drawn), 0);
          if (crossed >= fewest) continue;
          fewest = crossed;
          // Which end the text would go to matters only where it does not fit between the arrows.
          const stays = drawLinear(view, geometry, { kind: "row", side, row }, undefined, text, width);
          const needed = textAt === "a" && (stays.textBox.x !== drawn.textBox.x || stays.textBox.y !== drawn.textBox.y);
          done = {
            drawn,
            dimension: {
              view: item.view, kind: "distance", a: item.from.anchor, b: item.to.anchor, axis: item.axis, place: { kind: "row", side, row },
              ...(needed ? { textAt: "a" as const } : {}), ...(item.bracket ? { bracket: true as const } : {}), value: item.measured.value,
            },
          };
          if (crossed === 0) break search;
        }
      }
    }
    if (!done) return null;
    placed.push(done);
  }
  for (const item of items.leaders) {
    const geometry = item.measured.geometry;
    if (geometry.kind === "linear") continue;
    const beside = (shelf: Segment) => placed.some((p) => [...p.drawn.lines, ...p.drawn.extensions].some((s) => readsOn(shelf, s)));
    const done = placeLeader(item, view, free, beside, obstacles, number);
    if (!done) return null;
    placed.push(done);
  }
  return placed;
}

/** Far more than the lines a leader can cross. */
const READS_ON = 1000;

/**
 * The shortest leader that is free; among those the one that runs across the fewest lines of the part. Diagonals first, then flatter and steeper ways.
 */
function placeLeader(item: LeaderItem, view: PaperView, free: (d: DrawnDimension) => boolean, beside: (shelf: Segment) => boolean, obstacles: readonly Segment[], number: (mm: number) => string): Placed | null {
  const touches = item.refs.slice(0, LEADER_TOUCHES).flatMap((first, index) => {
    // The one pointed at stands first; the others are only counted.
    const measured = index === 0 ? item.measured : measureDimension({ kind: item.kind, a: first.anchor }, item.view, first.shape, undefined);
    const geometry = measured?.geometry;
    if (!geometry || geometry.kind === "linear") return [];
    const more = item.refs.filter((_, i) => i !== index).map((r) => r.anchor);
    const text = item.text ?? dimensionText({ kind: item.kind, more }, item.measured.value, number) + item.suffix;
    return [{ a: first.anchor, more, geometry, text, width: estimateWidth(text, TEXT_HEIGHT) }];
  });
  let best: Placed | null = null;
  let fewest = Infinity;
  for (const ways of [item.ways, SLOPES]) {
    for (const length of LEADER_LENGTHS) {
      for (const [x, y] of ways) {
        for (const { a, more, geometry, text, width } of touches) {
          const to: DrawingPoint = { x: roundNoise(x * length), y: roundNoise(-y * length) };
          const drawn = drawLeader(touchPoint(view, geometry, to), to, text, width);
          const { x: left, y: top, width: wide, height: high } = drawn.textBox;
          const clear = { x: left - EDGE_CLEAR, y: top - EDGE_CLEAR, width: wide + 2 * EDGE_CLEAR, height: high + 2 * EDGE_CLEAR };
          if (!free(drawn) || obstacles.some((s) => crossesBox(s, clear))) continue;
          const shelf = drawn.lines[1]!;
          // Better to cross any number of lines than to have the words read on from a line beside them.
          const crossed = obstacles.filter((s) => drawn.lines.some((line) => crosses(line, s))).length + (obstacles.some((s) => readsOn(shelf, s)) || beside(shelf) ? READS_ON : 0);
          if (crossed >= fewest) continue;
          fewest = crossed;
          best = { drawn, dimension: { view: item.view, kind: item.kind, a, ...(more.length ? { more } : {}), place: { kind: "leader", to }, value: item.measured.value } };
          if (crossed === 0) return best;
        }
      }
    }
    if (best && fewest < READS_ON) return best;
  }
  return best;
}

function stripOf(view: PaperView, placed: readonly Placed[]): Strip {
  let left = 0, right = 0, top = 0, bottom = 0;
  for (const { drawn } of placed) {
    const b = drawn.bounds;
    left = Math.max(left, view.x - b.x);
    right = Math.max(right, b.x + b.width - view.x - view.width);
    top = Math.max(top, view.y - b.y);
    bottom = Math.max(bottom, b.y + b.height - view.y - view.height);
  }
  return { left, right, top, bottom };
}

/** The dimensions of a sheet at one scale. `outerOnly`: the outer sizes alone, when nothing more fits on any paper. */
export function planDimensions(source: PlanSource, kinds: readonly ViewKind[], factor: number, outerOnly = false): Plan {
  const { facts, body, way, low, high } = source;
  const openings = facts && body ? openingsOf(facts) : [];
  const onTop = openings.filter((o) => o.view === "top" && kinds.includes("top") && o.form !== "other");
  let tabled: ReadonlySet<Opening> = new Set(way === "table" && !outerOnly ? onTop : []);
  const items = listDimensions(source, kinds, openings, tabled);

  const dimensions: PlannedDimension[] = [];
  const strips = new Map<ViewKind, Strip>();
  let tooFine = facts?.complete === false || tabled.size > TABLE_MOST_ROWS;
  let crowded = false;
  let anchors = 0;
  for (const kind of kinds) {
    const box = boxOf(kind, low, high);
    const view = paperView(box, 0, 0, factor);
    const obstacles = outline(view, { u: box.minU, v: box.minV }, { u: box.maxU, v: box.maxV });
    for (const o of openings) {
      if (viewAxes(kind).d.axis !== o.axis) continue;
      const p = toView(basisOf(kind), o.min), q = toView(basisOf(kind), o.max);
      obstacles.push(...outline(view, p, q));
    }
    // The other straight edges of the part, such as those of steps: no text is put on them either.
    const hidden = new Set(kind === "front" ? [] : openings.filter((o) => !o.through && o.view !== kind).flatMap((o) => o.edges));
    for (const level of facts && body ? facts.levels : [])
      for (const { edge, shape } of level.edges) {
        if (shape.kind !== "line" || hidden.has(edge)) continue;
        const p = toView(basisOf(kind), shape.start), q = toView(basisOf(kind), shape.end);
        if (Math.abs(p.u - q.u) > NEAR || Math.abs(p.v - q.v) > NEAR) obstacles.push([view.at(p.u, p.v), view.at(q.u, q.v)]);
      }
    // Nor on the two sides of a hole or pin that is seen from the side: the front view shows those of a hole as hidden lines.
    for (const r of facts && body ? facts.rounds : []) {
      const axes = viewAxes(kind);
      if (axes.d.axis === r.axis || (r.inside && kind !== "front")) continue;
      const beside = axes.h.axis === r.axis ? axes.v.axis : axes.h.axis;
      for (const side of [-r.radius, r.radius]) {
        const from = toView(basisOf(kind), { ...r.center, [beside]: r.center[beside] + side });
        const to = toView(basisOf(kind), { ...r.center, [beside]: r.center[beside] + side, [r.axis]: r.center[r.axis] + r.length });
        obstacles.push([view.at(from.u, from.v), view.at(to.u, to.v)]);
      }
    }
    // No text is put on the cross of a hole or a pin.
    const round = [
      ...openings.filter((o) => o.form === "circle").map((o) => ({ axis: o.axis, radius: (o.max.x - o.min.x || o.max.y - o.min.y) / 2, centre: { x: (o.min.x + o.max.x) / 2, y: (o.min.y + o.max.y) / 2, z: (o.min.z + o.max.z) / 2 } })),
      ...(facts && body ? facts.rounds.map((r) => ({ axis: r.axis, radius: r.radius, centre: r.center })) : []),
    ];
    for (const r of round) {
      if (viewAxes(kind).d.axis !== r.axis) continue;
      const c = toView(basisOf(kind), r.centre);
      obstacles.push(...crossRuns(view.at(c.u, c.v), r.radius * factor).map(runSegment));
    }
    const { items: here, placed: standing } = standingIn({ linear: items.linear.filter((i) => i.view === kind), leaders: items.leaders.filter((i) => i.view === kind) }, kind, view, obstacles, source.standing);
    const outer: Items = { linear: here.linear.filter((i) => i.category === "outer"), leaders: [] };
    let placed: Placed[] | null = null;
    if (!outerOnly && here.linear.length + here.leaders.length <= MOST_DIMENSIONS_PER_VIEW) {
      placed = placeView(here, view, obstacles, source.number, standing);
      if (!placed) crowded = true;
    }
    if (!placed) {
      if (!outerOnly || here.linear.length + here.leaders.length > outer.linear.length) tooFine = true;
      // Too much for this view: it keeps the outer sizes, and what was cut out of it from above goes into the table.
      if (kind === "top" && !outerOnly) tabled = new Set(onTop);
      placed = placeView(outer, view, obstacles, source.number, standing) ?? [];
    }
    strips.set(kind, stripOf(view, placed));
    for (const { dimension } of placed) {
      if (!dimension) continue;
      const count = 1 + (dimension.b ? 1 : 0) + (dimension.more?.length ?? 0);
      // A drawing holds only so many references; what would go beyond is left to the user.
      if (anchors + count > MAX_DRAWING_ANCHORS) {
        tooFine = true;
        continue;
      }
      anchors += count;
      dimensions.push(dimension);
    }
  }
  const table = [...tabled];
  if (table.length > TABLE_MOST_ROWS) tooFine = true;
  return { dimensions, strips, table: table.slice(0, TABLE_MOST_ROWS), tooFine, crowded };
}

// ------------------------------------------------------------------------------------------------ paper and scale

export interface SheetShape {
  readonly paper: DrawingSheet["paper"];
  readonly landscape: boolean;
  /** The user's scale; absent: the largest usual one that fits. */
  readonly scale?: DrawingScale | undefined;
  readonly views: readonly Pick<PlainView, "id" | "kind" | "from" | "place" | "shorten" | "scale" | "explode">[];
  readonly notes: number;
  readonly takers?: RoomTakers | undefined;
  /** The views with numbers of parts beside them, which need room for their circles. */
  readonly numbered?: ReadonlySet<string> | undefined;
  /** How many numbers stand around an exploded view that has the sheet to itself. */
  readonly around?: number | undefined;
  /** How wide the names of the views are, in mm of paper, where the words and the font are at hand. */
  readonly labelOf?: ((kind: ViewKind) => number) | undefined;
}

/**
 * The views numbers of parts stand beside. The pictorial one always counts while the sheet has any number, so that the scale does not change with the last number of
 * another view.
 */
export function numberedViews(sheet: Pick<DrawingSheet, "views" | "balloons">): ReadonlySet<string> | undefined {
  if (!sheet.balloons?.length) return undefined;
  return new Set([...sheet.views.filter((v) => v.kind === "pictorial" && !v.off).map((v) => v.id), ...sheet.balloons.map((b) => b.view)]);
}

/** Whether a sheet has an exploded view and nothing else, not even a view that is taken off it, which keeps its place. */
export const isLoneExploded = (sheet: Pick<DrawingSheet, "views">): boolean => sheet.views.length === 1 && sheet.views[0]!.explode !== undefined;

/** `revisions`: the table of changes of the drawing. */
export const shapeOf = (sheet: PlainSheet, revisions?: Drawing["revisions"]): SheetShape => ({
  paper: sheet.paper,
  landscape: sheet.landscape,
  scale: sheet.scale,
  views: sheet.views,
  notes: sheet.notes.length,
  takers: { ...(sheet.size ? { size: sheet.size } : {}), title: sheet.title, revisions },
  numbered: numberedViews(sheet),
  ...(sheet.balloons?.length && isLoneExploded(sheet) ? { around: sheet.balloons.length } : {}),
});

export interface SheetPlan {
  readonly scale: DrawingScale;
  readonly plan: Plan;
  readonly room: Room;
  readonly specs: readonly ViewSpec[];
  readonly fits: boolean;
  /** Nothing fitted with all dimensions, so only the outer sizes were kept. */
  readonly outerOnly: boolean;
}

/** How many usual scales below the largest one for the views alone may be taken to make room for the dimensions. */
const SHRINK_STEPS = 2;

/** Room for numbers left and right of a view. Above and below they take what is free: room on all sides would halve the scale of most sheets. */
const widened = (s: Strip, by: number): Strip => ({ ...s, left: s.left + by, right: s.right + by });

/** Room for so many numbers around a view: one row above and below, and as many beside it as it takes. */
function ringed(s: Strip, box: DrawingBox, factor: number, count: number): Strip {
  const by = roomForRings(ringsFor(count, (box.maxU - box.minU) * factor, (box.maxV - box.minV) * factor));
  return { left: s.left + by, right: s.right + by, top: s.top + BALLOON_ROOM, bottom: s.bottom + BALLOON_ROOM };
}

const scaled = (b: DrawingBox, by: number): DrawingBox => (by === 1 ? b : { minU: b.minU * by, minV: b.minV * by, maxU: b.maxU * by, maxV: b.maxV * by });

/**
 * The largest usual scale at which views and dimensions fit the paper, and the dimensions at it. `boxes`: the size of each kind of view in mm of the model.
 *
 * An exploded view that has the sheet to itself counts as it is drawn, with all its numbers, and lies in the middle, so that the room for them is there on every side. Beside other views it counts with its parts together: how far they are moved
 * apart never changes the scale of the others, and `fits` says when there is no room for it.
 */
export function planSheet(source: PlanSource, shape: SheetShape, boxes: (kind: ViewKind, view?: SheetShape["views"][number]) => DrawingBox, projection: ProjectionMethod): SheetPlan {
  const kinds = [...new Set(shape.views.map((v) => v.kind))].filter((k) => k !== "pictorial");
  const together = shape.views.some((v) => !v.explode) && shape.views.some((v) => v.explode);
  /** `drawn`: the views as they lie on the sheet, else what they count for the scale. */
  const specsFor = (strips: ReadonlyMap<ViewKind, Strip> | undefined, factor: number, drawn = false): ViewSpec[] => {
    const used = new Set<ViewKind>();
    return shape.views.map((v) => {
      // The room of the dimensions belongs to the first view of a kind.
      const strip = used.has(v.kind) ? NO_STRIP : (strips?.get(v.kind) ?? NO_STRIP);
      used.add(v.kind);
      // A view with a scale of its own takes the room it has at that one.
      const own = v.scale ? factorOf(v.scale) / factor : 1;
      const whole = scaled(boxes(v.kind, drawn || !together ? v : { ...v, explode: undefined }), own), cut = v.shorten ? breakOf(v.shorten, whole, factor) : null;
      const room = shape.around ? (drawn ? strip : ringed(strip, whole, factor, shape.around)) : shape.numbered?.has(v.id) ? widened(strip, BALLOON_ROOM) : strip;
      return { id: v.id, kind: v.kind, from: v.from, place: v.place, box: cut ? shortenedBox(cut, whole) : whole, strip: room, ...(shape.labelOf ? { label: shape.labelOf(v.kind) } : {}) };
    });
  };
  /** The plan with the views as they are drawn. */
  const finished = (plan: SheetPlan): SheetPlan => {
    if (!together && !shape.around) return plan;
    const specs = specsFor(plan.plan.strips, factorOf(plan.scale), true);
    return { ...plan, specs, fits: arrangeViews(specs, factorOf(plan.scale), plan.room.views, projection).fits };
  };
  const attempt = (scale: DrawingScale, outerOnly: boolean): SheetPlan => {
    const plan = planDimensions(source, kinds, factorOf(scale), outerOnly);
    const room = roomOf(shape.paper, shape.landscape, plan.table.length, shape.notes, shape.takers);
    const specs = specsFor(plan.strips, factorOf(scale));
    return { scale, plan, room, specs, fits: arrangeViews(specs, factorOf(scale), room.views, projection).fits, outerOnly };
  };
  // Where every view has a scale of its own, that of the first one is what the title block says.
  const given = shape.scale ?? (shape.views.every((v) => v.scale) ? shape.views[0]?.scale : undefined);
  const scales = given ? [given] : SCALES;
  const bare = roomOf(shape.paper, shape.landscape, 0, shape.notes, shape.takers);
  for (const outerOnly of [false, true]) {
    let crowded: SheetPlan | undefined;
    let tried = 0;
    let smaller = 0;
    for (const scale of scales) {
      // The views alone have to fit before it is worth placing any dimension.
      if (!given && !arrangeViews(specsFor(undefined, factorOf(scale)), factorOf(scale), bare.views, projection).fits) continue;
      // A view shrunk far only to hold every dimension shows nothing: then the outer sizes at a readable size are worth more.
      if (!outerOnly && smaller++ > SHRINK_STEPS) break;
      const result = attempt(scale, outerOnly);
      // Where dimensions found no free place at the largest fitting scale, one smaller scale is tried before that is accepted.
      if (result.fits && !result.plan.crowded) return finished(result);
      if (result.fits) crowded ??= result;
      if (crowded && ++tried > 1) break;
    }
    if (crowded) return finished(crowded);
  }
  return finished(attempt(scales[scales.length - 1]!, false));
}

// ------------------------------------------------------------------------------------------------ a new sheet

export type NewSheetOptions = NewSheetInput & {
  /** How the document writes a length, so that the rows are planned with the texts the sheet will show; millimetres without it. */
  readonly number?: (mm: number) => string;
  /** DocumentSettings.projection, on which it depends what fits on a paper; first angle without it. */
  readonly projection?: ProjectionMethod | undefined;
  /** The words of the sheet for how deep an opening goes, for the room they take in the rows. */
  readonly words?: DepthWords | undefined;
  /** What the diameters of holes are written from. Every new one says all of its hole. */
  readonly holes?: HoleSource | undefined;
  /** renewSheet: how numbers are written, for the room that those with a tolerance take, which stay where they are. */
  readonly format?: DimensionFormat | undefined;
  /** renewSheet: the table of changes of the drawing, which takes room on the sheet. */
  readonly revisions?: Drawing["revisions"];
  /** makeSheet: bodies that are no part of the drawing; every view lists them as omitted. */
  readonly leftOut?: readonly DrawingBodyRef[] | undefined;
  /**
   * renewSheet, after another paper, scale or projection (not another way of dimensioning): the sheet as it was laid out until now. What that layout gives and the
   * sheet lacks was deleted by the user and stays away. What neither layout gives (the part changed meanwhile) stays as it is; what stays keeps its id and its
   * accepted value. Absent: every automatic dimension is made anew.
   */
  readonly before?: { readonly sheet: DrawingSheet; readonly projection: ProjectionMethod } | undefined;
};

const plainNumber = (mm: number): string => String(Math.round(mm * 100) / 100);

function sourceOf(input: NewSheetOptions): PlanSource {
  const body = input.bodies.length === 1 ? input.bodies[0] : undefined;
  // Facts of a body that is shown somewhere else than it was built do not describe the picture.
  const fit = input.facts && AXES.every((a) => Math.abs(input.facts!.min[a] - input.low[a]) < 0.01 && Math.abs(input.facts!.max[a] - input.high[a]) < 0.01);
  return {
    facts: body && fit ? input.facts : undefined,
    low: input.low,
    high: input.high,
    way: input.way,
    body: body && { body: body.body, ...(body.path.length ? { path: [...body.path] } : {}) },
    number: input.number ?? plainNumber,
    words: input.words,
    holes: input.holes,
  };
}

/** A diameter is made with what its text says about the hole, so that a change of that is seen. */
function dimensionOf(planned: PlannedDimension, view: string, id: string, holes: HoleSource | undefined): DrawingDimension {
  const made = plainDimension(planned, view, id);
  if (made.kind !== "diameter") return made;
  const whole: DrawingDimension = { ...made, full: true }, numbers = holes && readHoleOf(whole, planned.value, holes).numbers;
  return numbers ? { ...whole, wasHole: numbers } : whole;
}

const plainDimension = (planned: PlannedDimension, view: string, id: string): DrawingDimension => ({
  id,
  view,
  kind: planned.kind,
  a: planned.a,
  ...(planned.b ? { b: planned.b } : {}),
  ...(planned.more ? { more: planned.more } : {}),
  ...(planned.axis ? { axis: planned.axis } : {}),
  place: planned.place,
  ...(planned.textAt ? { textAt: planned.textAt } : {}),
  ...(planned.bracket ? { bracket: true } : {}),
  automatic: true,
  was: roundNoise(planned.value),
});

/** A further view, placed by the one it unfolds from: the view from behind beyond the one from the left, all others by the front. */
function viewBeside(id: string, kind: ViewKind, ids: ReadonlyMap<ViewKind, string>, omitted: DrawingView["omitted"]): PlainView {
  const from = (kind === "back" ? ids.get("left") : undefined) ?? ids.get("front");
  return { id, kind, ...(from === undefined ? {} : { from }), shown: [], omitted, sight: [] };
}

/**
 * The first sheet of a new drawing with the views and all automatic dimensions: on the paper of the template, else A3, or A2 when it does not go on A3. A template
 * also gives fields, notes and fields of the title block; its way of dimensioning counts only as far as the caller passes it as `way`.
 */
export const makeSheet: MakeSheet = (input: NewSheetOptions) => {
  const source = sourceOf(input);
  const sheet = emptySheet(input.newId());
  const kinds = sheetViewKinds(source.facts);
  const ids = new Map(kinds.map((k) => [k, input.newId()]));
  const omitted = () => (input.leftOut ?? []).map((at) => ({ kind: "body" as const, at }));
  const views: PlainView[] = kinds.map((kind) => (kind === "front" ? { id: ids.get(kind)!, kind, hidden: true, shown: [], omitted: omitted(), sight: [] } : viewBeside(ids.get(kind)!, kind, ids, omitted())));
  const boxes = (kind: ViewKind) => boxOf(kind, input.low, input.high);
  const numbered = (used: number, plan: Plan): DrawingDimension[] =>
    within(used, plan.dimensions.map((d) => dimensionOf(d, ids.get(d.view)!, "", source.holes))).map((d) => ({ ...d, id: input.newId() }));
  const template = input.template;
  if (template) {
    // The paper is the user's: a part that does not go on it gets a smaller scale, never a larger paper.
    const { paper, size, landscape, zones, notes } = template;
    const made: DrawingSheet = { ...sheet, paper, ...(size ? { size: { ...size } } : {}), landscape, ...(zones ? { zones } : {}), views, title: templateTitle({}, template), notes: [...notes] };
    const takers = { ...(size ? { size } : {}), title: made.title, revisions: input.revisions };
    const { plan } = planSheet(source, { paper, landscape, views, notes: notes.length, takers }, boxes, input.projection ?? "first");
    return { ...made, dimensions: numbered(referencesBeside(made), plan) };
  }
  const on = (paper: DrawingSheet["paper"]) => planSheet(source, { paper, landscape: true, views, notes: 0 }, boxes, input.projection ?? "first");
  const good = (p: SheetPlan) => p.fits && !p.outerOnly && !p.plan.crowded;
  let paper: DrawingSheet["paper"] = "A3";
  let result = on(paper);
  if (!good(result)) {
    const larger = on("A2");
    if (good(larger) || !result.fits) [paper, result] = ["A2", larger];
  }
  const dimensions = numbered(referencesBeside({ ...sheet, views }), result.plan);
  return { ...sheet, paper, ...(zonesByDefault(paper, true) ? { zones: true } : {}), views, dimensions };
};

const sorted = (_key: string, value: unknown): unknown => (value !== null && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);

/** What a dimension measures and where: the same for two that differ only in their places, texts, ids or in which of several equal features a leader points at. */
const targetOf = (d: DrawingDimension): string => `${d.view} ${measuredAt(d, anchorsOfDimension(d))}`;

/** Everything else on a sheet that refers to the model counts to what it holds at most, as the dimensions do. */
const referencesBeside = (sheet: DrawingSheet): number => referenceCount({ ...sheet, dimensions: [] });

/** Those of the dimensions that still have room beside `used` references; what would go beyond is left to the user. */
function within(used: number, dimensions: readonly DrawingDimension[]): DrawingDimension[] {
  let total = used;
  return dimensions.filter((d) => {
    const count = anchorsOfDimension(d).length;
    if (total + count > MAX_DRAWING_ANCHORS) return false;
    total += count;
    return true;
  });
}

/**
 * The sheet with its automatic dimensions made again for its paper, scale, views and projection: after another way of dimensioning, another paper, scale or
 * projection, or a changed part. The dimensions the user made or changed stay exactly as they are, the deleted ones stay away when `before` is given.
 */
export function renewSheet(old: DrawingSheet, input: NewSheetOptions): DrawingSheet {
  const source = sourceOf(input);
  // A part that changed may have got an opening only another side shows: the sheet gets that view as well. Views it has stay as they are, also those taken off.
  const ids = new Map(old.views.filter(isPlainView).map((v) => [v.kind, v.id]));
  const omitted = old.views.find((v) => v.kind === "front")?.omitted ?? [];
  const added = extraViews(source.facts)
    .filter((kind) => !ids.has(kind))
    .map((kind) => {
      const view = viewBeside(input.newId(), kind, ids, [...omitted]);
      ids.set(kind, view.id);
      return view;
    });
  const sheet = added.length ? { ...old, views: [...old.views, ...added] } : old;
  const boxes = (kind: ViewKind) => boxOf(kind, input.low, input.high);
  const automaticOf = (sheet: DrawingSheet, projection: ProjectionMethod, format?: DimensionFormat): DrawingDimension[] => {
    const of = plainSheet(sheet);
    const sheetPlan = planSheet(source, shapeOf(of, input.revisions), boxes, projection);
    // Scale and places of the views follow from the plain numbers alone, on the finished sheet too: a tolerance changes neither. At that scale the rows leave room for it.
    const kinds = new Map(of.views.map((v) => [v.id, v.kind]));
    const standing = of.dimensions.flatMap((d): Standing[] => (!d.automatic && (d.tolerance || d.exact) ? [{ view: kinds.get(d.view)!, dimension: d }] : []));
    const around = format && standing.length ? planDimensions({ ...source, standing: { dimensions: standing, format } }, [...new Set(of.views.map((v) => v.kind))].filter((k) => k !== "pictorial"), factorOf(sheetPlan.scale), sheetPlan.outerOnly) : null;
    return (around && !around.crowded ? around : sheetPlan.plan).dimensions.flatMap((p) => {
      const view = of.views.find((v) => v.kind === p.view);
      return view ? [dimensionOf(p, view.id, "", source.holes)] : [];
    });
  };
  const planned = automaticOf(sheet, input.projection ?? "first", input.format);
  const own = sheet.dimensions.filter((d) => !d.automatic);
  const away = new Set(own.map(targetOf));
  const known = new Map<string, DrawingDimension>();
  let stale: DrawingDimension[] = [];
  if (input.before) {
    const earlier = automaticOf(input.before.sheet, input.before.projection).map(targetOf);
    const there = new Set(input.before.sheet.dimensions.map(targetOf));
    for (const target of earlier) if (!there.has(target)) away.add(target);
    const automatic = input.before.sheet.dimensions.filter((d) => d.automatic);
    for (const d of automatic) known.set(targetOf(d), d);
    const either = new Set([...earlier, ...planned.map(targetOf)]);
    stale = automatic.filter((d) => !either.has(targetOf(d)));
  }
  const stay = [...own, ...stale];
  const used = referencesBeside(sheet) + stay.reduce((n, d) => n + anchorsOfDimension(d).length, 0);
  const made = within(used, planned.filter((d) => !away.has(targetOf(d)))).map((d) => {
    const old = known.get(targetOf(d));
    known.delete(targetOf(d));
    if (!old) return { ...d, id: input.newId() };
    const { full: _full, wasHole: _wasHole, ...rest } = d;
    return { ...rest, ...(old.full ? { full: true as const } : {}), id: old.id, was: old.was, ...(old.wasHole ? { wasHole: old.wasHole } : {}) };
  });
  return { ...sheet, dimensions: [...stay, ...made] };
}
