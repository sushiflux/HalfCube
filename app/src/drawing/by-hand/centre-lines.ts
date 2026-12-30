// Centre lines the user sets: a line in the middle between two straight edges or axes, the mark of one round edge or face, or the pitch circle through the holes the
// user picks. They are worked out from the references whenever the sheet is shown, so they move with the model; one whose reference is gone is shown as lost and
// nothing is taken in its place. Pure functions.
import type { DrawingAnchor, DrawingCentre } from "../../document/types.ts";
import type { DrawingFactsResult, DrawingShape } from "../../engine/generated/protocol.ts";
import { chainDash, centreStrokes, clearOf, crossRuns, runSegment, type Run } from "../centre.ts";
import type { FlatCurve, FlatPoint, ViewLine } from "../curves.ts";
import type { PaperView, Segment } from "../dimension.ts";
import { NEAR } from "../features.ts";
import { lineCurve, stroke } from "../marks.ts";
import { EXTENSION_GAP } from "../paper.ts";
import { anchorRequestOf, entryOf } from "../requests.ts";
import { LINE_WIDTHS, type AnchorAnswers, type SceneBox, type SceneOwner, type SceneStroke, type ShownBody } from "../types.ts";
import { geomOf, toView, type ViewBasis, type ViewPoint } from "../viewspace.ts";

/** What the line is worked out in: a view, what it draws and, for a drawing of one body that is shown where it was built, its holes and pins. */
export interface CentreContext {
  readonly basis: ViewBasis;
  readonly lines: readonly ViewLine[];
  readonly bodies: readonly ShownBody[];
  readonly rounds?: DrawingFactsResult["rounds"] | undefined;
}

/** In the picture of the view, in mm of the model. */
export type CentreGeometry =
  | { readonly kind: "cross"; readonly u: number; readonly v: number; readonly r: number }
  | { readonly kind: "line"; readonly a: ViewPoint; readonly b: ViewPoint }
  /** A pitch circle, with the holes it goes through and their own radii. */
  | { readonly kind: "circle"; readonly u: number; readonly v: number; readonly r: number; readonly holes: readonly Hole[] };

export interface Hole {
  readonly u: number;
  readonly v: number;
  readonly r: number;
}

export type CentreRefusal =
  /** In a section whose line turns off it would reach into the part behind the bend, where the picture shows another place. */
  | "behindBend"
  /** One reference that is neither a circle seen face-on nor a round face or edge seen from the side. */
  | "notRound"
  /** One of two references is no straight edge and no axis in this view. */
  | "notStraight"
  | "notParallel"
  /** The two lie on one line: there is no middle between them. */
  | "onePlace"
  /** A round face seen from the side whose sides the view does not show, so nobody knows how long its axis is. */
  | "noLength"
  /** A pitch circle needs three holes. */
  | "tooFew"
  /** Two references of a pitch circle have their middle at one place. */
  | "holeTwice"
  /** The holes of a pitch circle do not go the same way. */
  | "axesNotParallel"
  /** They do, and the view does not look along them: the holes are seen from the side or at a slant. */
  | "fromSide"
  /** The middles of the holes lie on one straight line. */
  | "inLine"
  | "notOnCircle";

export type CentreState = "ok" | "lost" | "unknown" | "pending";

export interface CentreReading {
  readonly state: CentreState;
  readonly geometry?: CentreGeometry;
  /** With state lost: the references are there and have no centre line in this view any more. */
  readonly refusal?: CentreRefusal;
  /** With refusal notOnCircle: the circle through the three holes farthest apart, to show on the screen which pitch circle is meant. Never for paper. */
  readonly stray?: CentreGeometry;
}

/** Two directions of length 1 whose cross product is below this run the same way. */
const PARALLEL = 1e-6;
/** How far a line of a view may lie beside the side of a round face and still be that side, in mm of the model. */
const ON_SIDE = 1e-3;

export const isCentreRefusal = (value: CentreGeometry | CentreRefusal): value is CentreRefusal => typeof value === "string";

/** A straight thing in the picture: two ends on its own line and the direction, of length 1 and pointing right or up. */
interface Straight {
  readonly from: ViewPoint;
  readonly to: ViewPoint;
  readonly way: ViewPoint;
}

const dot = (p: ViewPoint, q: ViewPoint): number => p.u * q.u + p.v * q.v;
const plus = (p: ViewPoint, way: ViewPoint, by: number): ViewPoint => ({ u: p.u + way.u * by, v: p.v + way.v * by });
const rightOrUp = (w: ViewPoint): ViewPoint => (w.u < -PARALLEL || (Math.abs(w.u) <= PARALLEL && w.v < 0) ? { u: -w.u, v: -w.v } : w);
const across = (w: ViewPoint): ViewPoint => ({ u: -w.v, v: w.u });

/** Where the lines of a face that run along its axis begin and end, measured along `way` from `axis`; only those that lie `radius` beside the axis. */
function drawnExtent(anchor: DrawingAnchor, axis: ViewPoint, way: ViewPoint, radius: number, context: CentreContext): [number, number] | null {
  if (anchor.kind !== "face") return null;
  const entry = entryOf(anchor.at, context.bodies);
  const normal = across(way);
  const found: number[] = [];
  for (const line of context.lines) {
    if (line.entry !== entry || line.name !== anchor.face || line.curve.kind !== "line") continue;
    const ends = [line.curve.start, line.curve.end].map((p) => ({ u: p.x - axis.u, v: p.y - axis.v }));
    if (ends.every((e) => Math.abs(Math.abs(dot(e, normal)) - radius) < ON_SIDE)) found.push(...ends.map((e) => dot(e, way)));
  }
  return found.length ? [Math.min(...found), Math.max(...found)] : null;
}

/** How far a hole or pin reaches along its axis, from the facts where they name the face or edge, else from what the view draws of the face. */
function roundExtent(anchor: DrawingAnchor, axis: ViewPoint, way: ViewPoint, radius: number, context: CentreContext): [number, number] | null {
  const round = context.rounds?.find((r) =>
    anchor.kind === "face" ? r.faces.includes(anchor.face) : anchor.kind === "edge" && r.edges.some((e) => e.edge === anchor.edge),
  );
  if (round) {
    const ends = [0, round.length].map((t) => {
      const p = toView(context.basis, { ...round.center, [round.axis]: round.center[round.axis] + t });
      return dot({ u: p.u - axis.u, v: p.v - axis.v }, way);
    });
    return [Math.min(...ends), Math.max(...ends)];
  }
  return drawnExtent(anchor, axis, way, radius, context);
}

/** A straight edge as a line, or the axis of a round face seen from the side; with a side, the outline of that face at that side. */
function straightOf(anchor: DrawingAnchor, shape: DrawingShape, context: CentreContext): Straight | "notStraight" | "noLength" {
  const g = geomOf(context.basis, shape, anchor);
  if (g?.kind === "segment") {
    const length = Math.hypot(g.b.u - g.a.u, g.b.v - g.a.v);
    return { from: g.a, to: g.b, way: rightOrUp({ u: (g.b.u - g.a.u) / length, v: (g.b.v - g.a.v) / length }) };
  }
  if (g?.kind !== "cylinder") return "notStraight";
  const way = rightOrUp(g.along);
  const extent = roundExtent(anchor, g, way, g.r, context);
  if (!extent) return "noLength";
  let offset: ViewPoint = { u: 0, v: 0 };
  if (anchor.kind === "face" && anchor.side) {
    // low and high are meant in the direction across the axis that is mostly measured: right for an upright axis, up for a level one.
    const n = across(way);
    const up = (Math.abs(n.u) > Math.abs(n.v) ? n.u : n.v) > 0 ? n : { u: -n.u, v: -n.v };
    offset = { u: up.u * g.r * (anchor.side === "low" ? -1 : 1), v: up.v * g.r * (anchor.side === "low" ? -1 : 1) };
  }
  const start = { u: g.u + offset.u, v: g.v + offset.v };
  return { from: plus(start, way, extent[0]), to: plus(start, way, extent[1]), way };
}

/** The mark of one round thing: a cross where it is seen as a circle, the axis where it is seen from the side. */
function markOf(anchor: DrawingAnchor, shape: DrawingShape, context: CentreContext): CentreGeometry | CentreRefusal {
  const g = geomOf(context.basis, shape, anchor);
  if (g?.kind === "circle" && g.flat) return { kind: "cross", u: g.u, v: g.v, r: g.r };
  if (g?.kind === "cylinder" && !(anchor.kind === "face" && anchor.side)) {
    const extent = roundExtent(anchor, g, g.along, g.r, context);
    return extent ? { kind: "line", a: plus(g, g.along, extent[0]), b: plus(g, g.along, extent[1]) } : "noLength";
  }
  // A round edge seen from the side is a straight line in the picture: its axis runs across it, as long as the hole or pin it ends.
  if (g?.kind === "circle" && shape.kind === "circle") {
    const tip = toView(context.basis, { x: shape.center.x + shape.axis.x, y: shape.center.y + shape.axis.y, z: shape.center.z + shape.axis.z });
    const length = Math.hypot(tip.u - g.u, tip.v - g.v);
    // Leaning out of the sheet the circle is an ellipse, and no line in the picture says where its axis runs.
    if (Math.abs(length - 1) > PARALLEL) return "notRound";
    const way = { u: (tip.u - g.u) / length, v: (tip.v - g.v) / length };
    const extent = roundExtent(anchor, g, way, g.r, context);
    return extent ? { kind: "line", a: plus(g, way, extent[0]), b: plus(g, way, extent[1]) } : "noLength";
  }
  return "notRound";
}

/** How far the middle of a hole may lie beside the pitch circle, in mm of the model. */
const ON_CIRCLE = 0.01;
/** Three middles whose one stands out from the line through the other two by less than this share of their distance are on a line. */
const BOWED = 1e-3;

const apart = (p: ViewPoint, q: ViewPoint): number => Math.hypot(p.u - q.u, p.v - q.v);

/** The holes as the view sees them, each as a circle face-on; refused where one is none, or is not seen along its axis. */
function holesOf(anchors: readonly DrawingAnchor[], shapes: readonly DrawingShape[], basis: ViewBasis): Hole[] | CentreRefusal {
  const axes: { x: number; y: number; z: number }[] = [];
  for (const shape of shapes) {
    if (shape.kind !== "circle" && shape.kind !== "cylinder") return "notRound";
    const length = Math.hypot(shape.axis.x, shape.axis.y, shape.axis.z);
    axes.push({ x: shape.axis.x / length, y: shape.axis.y / length, z: shape.axis.z / length });
  }
  const first = axes[0]!;
  if (axes.some((a) => Math.abs(a.x * first.x + a.y * first.y + a.z * first.z) < 1 - PARALLEL)) return "axesNotParallel";
  const holes: Hole[] = [];
  for (const [i, shape] of shapes.entries()) {
    const g = geomOf(basis, shape, anchors[i]!);
    if (g?.kind !== "circle" || !g.flat) return "fromSide";
    holes.push({ u: g.u, v: g.v, r: g.r });
  }
  return holes;
}

/** The circle through the two middles farthest apart and the one that stands out most from the line between them. */
function circleThrough(holes: readonly Hole[]): { u: number; v: number; r: number } | null {
  let p = holes[0]!, q = holes[1]!;
  for (const [i, one] of holes.entries()) for (const other of holes.slice(i + 1)) if (apart(one, other) > apart(p, q)) [p, q] = [one, other];
  const chord = apart(p, q);
  const off = (h: Hole): number => Math.abs((q.u - p.u) * (h.v - p.v) - (q.v - p.v) * (h.u - p.u)) / chord;
  const third = holes.reduce((best, h) => (off(h) > off(best) ? h : best), p);
  if (off(third) <= Math.max(ON_CIRCLE, BOWED * chord)) return null;
  // Counted from p, so that large coordinates cost no digits.
  const bx = q.u - p.u, by = q.v - p.v, cx = third.u - p.u, cy = third.v - p.v;
  const d = 2 * (bx * cy - by * cx);
  const u = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d;
  const v = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
  return { u: p.u + u, v: p.v + v, r: Math.hypot(u, v) };
}

/** The pitch circle through the holes the user picked. `stray`: the circle that not all of them are on. */
function pitchCircle(anchors: readonly DrawingAnchor[], shapes: readonly DrawingShape[], basis: ViewBasis): { geometry: CentreGeometry } | { refusal: CentreRefusal; stray?: CentreGeometry } {
  if (shapes.length < 3) return { refusal: "tooFew" };
  const holes = holesOf(anchors, shapes, basis);
  if (typeof holes === "string") return { refusal: holes };
  if (holes.some((h, i) => holes.some((other, k) => k > i && apart(h, other) < NEAR))) return { refusal: "holeTwice" };
  const circle = circleThrough(holes);
  if (!circle) return { refusal: "inLine" };
  const geometry: CentreGeometry = { kind: "circle", ...circle, holes };
  return holes.every((h) => Math.abs(apart(h, circle) - circle.r) <= ON_CIRCLE) ? { geometry } : { refusal: "notOnCircle", stray: geometry };
}

/** `more`: the pitch circle through `a` and them. Else `b` absent: a mark at `a`. */
export function centreGeometry(
  centre: Pick<DrawingCentre, "a" | "b" | "more">,
  shapes: { readonly a: DrawingShape; readonly b?: DrawingShape | undefined; readonly more?: readonly DrawingShape[] | undefined },
  context: CentreContext,
): CentreGeometry | CentreRefusal {
  if (centre.more) {
    const found = pitchCircle([centre.a, ...centre.more], [shapes.a, ...(shapes.more ?? [])], context.basis);
    return "geometry" in found ? found.geometry : found.refusal;
  }
  if (!centre.b) return markOf(centre.a, shapes.a, context);
  if (!shapes.b) return "notStraight";
  const first = straightOf(centre.a, shapes.a, context), second = straightOf(centre.b, shapes.b, context);
  if (typeof first === "string") return first;
  if (typeof second === "string") return second;
  const way = first.way;
  if (Math.abs(way.u * second.way.v - way.v * second.way.u) > PARALLEL) return "notParallel";
  const normal = across(way);
  const one = dot(first.from, normal), other = dot(second.from, normal);
  if (Math.abs(one - other) < NEAR) return "onePlace";
  const along = [first.from, first.to, second.from, second.to].map((p) => dot(p, way));
  const middle = plus({ u: 0, v: 0 }, normal, (one + other) / 2);
  return { kind: "line", a: plus(middle, way, Math.min(...along)), b: plus(middle, way, Math.max(...along)) };
}

/** A stored centre line as it stands now. `answers`: what the engine said to its references; absent while it has not. */
export function readCentre(centre: DrawingCentre, context: CentreContext, answers: Pick<AnchorAnswers, "a" | "b" | "more"> | undefined): CentreReading {
  const anchors = [centre.a, ...(centre.b ? [centre.b] : []), ...(centre.more ?? [])];
  if (anchors.some((a) => anchorRequestOf(a, context.bodies) === null)) return { state: "lost" };
  const results = anchors.map((_, i) => (i === 0 ? answers?.a : centre.more ? answers?.more?.[i - 1] : answers?.b));
  if (results.some((r) => r?.state === "lost" || r?.state === "split")) return { state: "lost" };
  if (results.some((r) => r === undefined)) return { state: "pending" };
  if (results.some((r) => r!.state === "notBuilt")) return { state: "unknown" };
  const shapes = results.map((r) => (r as Extract<typeof r, { state: "ok" }>).shape);
  if (centre.more) {
    const found = pitchCircle(anchors, shapes, context.basis);
    return "geometry" in found ? { state: "ok", geometry: found.geometry } : { state: "lost", ...found };
  }
  const geometry = centreGeometry(centre, { a: shapes[0]!, b: shapes[1] }, context);
  return isCentreRefusal(geometry) ? { state: "lost", refusal: geometry } : { state: "ok", geometry };
}

/** A centre line on the paper: level and upright pieces, slanted ones beside them, and a pitch circle with the middles of its holes. */
export interface CentreDrawing {
  readonly runs: readonly Run[];
  readonly slanted: readonly Segment[];
  readonly circle?: { readonly centre: FlatPoint; readonly radius: number };
  readonly holes?: readonly FlatPoint[];
}

/** A pitch circle smaller than this on the paper is not drawn, in mm. */
const LEAST_PITCH = 2;

/** The circle and across it, at each hole, a short stroke along the radius. */
function pitchDrawing(geometry: Extract<CentreGeometry, { kind: "circle" }>, paper: PaperView): CentreDrawing {
  const centre = paper.at(geometry.u, geometry.v), radius = geometry.r * paper.factor;
  if (radius < LEAST_PITCH) return { runs: [], slanted: [] };
  const runs: Run[] = [], slanted: Segment[] = [];
  const holes = geometry.holes.map((hole) => {
    const at = paper.at(hole.u, hole.v);
    const length = Math.hypot(at.x - centre.x, at.y - centre.y);
    const x = (at.x - centre.x) / length, y = (at.y - centre.y) / length;
    const reach = hole.r * paper.factor + EXTENSION_GAP;
    if (Math.abs(y) < PARALLEL) runs.push({ horizontal: true, at: at.y, from: at.x - reach, to: at.x + reach });
    else if (Math.abs(x) < PARALLEL) runs.push({ horizontal: false, at: at.x, from: at.y - reach, to: at.y + reach });
    else slanted.push([{ x: at.x - x * reach, y: at.y - y * reach }, { x: at.x + x * reach, y: at.y + y * reach }]);
    return at;
  });
  return { runs, slanted, circle: { centre, radius }, holes };
}

/** On the paper, a line reaching a little beyond what it belongs to. Empty: a circle too small on this paper to be marked. */
export function centreDrawing(geometry: CentreGeometry, paper: PaperView): CentreDrawing {
  if (geometry.kind === "circle") return pitchDrawing(geometry, paper);
  if (geometry.kind === "cross") return { runs: crossRuns(paper.at(geometry.u, geometry.v), geometry.r * paper.factor), slanted: [] };
  const p = paper.at(geometry.a.u, geometry.a.v), q = paper.at(geometry.b.u, geometry.b.v);
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  if (length < 1e-6) return { runs: [], slanted: [] };
  const way = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
  const beyond = (e: FlatPoint, by: number): FlatPoint => ({ x: e.x + way.x * by, y: e.y + way.y * by });
  const from = beyond(p, -EXTENSION_GAP), to = beyond(q, EXTENSION_GAP);
  if (Math.abs(way.y) < PARALLEL) return { runs: [{ horizontal: true, at: from.y, from: Math.min(from.x, to.x), to: Math.max(from.x, to.x) }], slanted: [] };
  if (Math.abs(way.x) < PARALLEL) return { runs: [{ horizontal: false, at: from.x, from: Math.min(from.y, to.y), to: Math.max(from.y, to.y) }], slanted: [] };
  return { runs: [], slanted: [[from, to]] };
}

/** Lines this near beside each other are one to the eye, and a piece this short left over is no second line, in mm of paper. */
const SAME_LINE = 0.3;
const LEFT_OVER = 0.5;

/** Whether lines that are drawn already cover a piece. */
function covered(run: Run, by: readonly Run[]): boolean {
  let reached = run.from;
  for (const other of by.filter((r) => r.horizontal === run.horizontal && Math.abs(r.at - run.at) < SAME_LINE).sort((a, b) => a.from - b.from)) {
    if (other.from > reached + LEFT_OVER) break;
    reached = Math.max(reached, other.to);
  }
  return reached >= run.to - LEFT_OVER;
}

const anchorKey = (a: DrawingAnchor): string => JSON.stringify(a, (_key, value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([p], [q]) => p.localeCompare(q))) : value);

const centreKey = (c: Pick<DrawingCentre, "view" | "a" | "b" | "more">): string => JSON.stringify([c.view, ...[c.a, ...(c.b ? [c.b] : []), ...(c.more ?? [])].map(anchorKey).sort()]);

/**
 * The centre marks of a view without the crosses at the holes of a pitch circle (CentreDrawing.holes): there the circle and the stroke across it are the mark.
 */
export function withoutHoleCrosses(runs: readonly Run[], holes: readonly FlatPoint[]): Run[] {
  return runs.filter((r) => !holes.some((h) => Math.abs(r.at - (r.horizontal ? h.y : h.x)) < 0.05 && Math.abs((r.from + r.to) / 2 - (r.horizontal ? h.x : h.y)) < 0.05));
}

/**
 * Why a new centre line is not added. there: one with the same references, or a line that is drawn there already (`drawn`: the automatic ones of the view and those of
 * the user). tooSmall: the circle is too small on this paper to be marked.
 */
export function newCentreIssue(
  centre: Pick<DrawingCentre, "view" | "a" | "b" | "more">,
  drawing: CentreDrawing,
  existing: readonly DrawingCentre[],
  drawn: readonly Run[],
): "there" | "tooSmall" | null {
  const key = centreKey(centre);
  if (existing.some((c) => centreKey(c) === key)) return "there";
  // A pitch circle is never "there" because marks cover its strokes: the circle itself is new.
  if (drawing.circle) return null;
  if (!drawing.runs.length && !drawing.slanted.length) return "tooSmall";
  return !drawing.slanted.length && drawing.runs.every((r) => covered(r, drawn)) ? "there" : null;
}

/** How far a pitch circle stops before a text, and the shortest piece of it that is still drawn, in mm. */
const CIRCLE_CLEAR = 0.6;
const LEAST_ARC = 1;
const TURN = 2 * Math.PI;

/** A chain around a whole circle: the pattern fits a whole number of times, so no two long dashes meet where it closes. Undefined: too small for a chain. */
function ringDash(length: number): number[] | undefined {
  const chain = chainDash(length);
  if (!chain) return undefined;
  const [, gap, dot] = chain as [number, number, number];
  const between = 2 * gap + dot;
  const periods = Math.max(2, Math.round(length / (7 + between)));
  return [Math.round((length / periods - between) * 1000) / 1000, gap, dot, gap];
}

/** The pitch circle, interrupted where a text stands. */
function circleStrokes(owner: SceneOwner, { centre, radius }: NonNullable<CentreDrawing["circle"]>, inTheWay: readonly SceneBox[]): SceneStroke[] {
  const boxes = inTheWay
    .map((b) => ({ left: b.x - CIRCLE_CLEAR, right: b.x + b.width + CIRCLE_CLEAR, top: b.y - CIRCLE_CLEAR, bottom: b.y + b.height + CIRCLE_CLEAR }))
    // Only a text that the circle can run through: not one that lies wholly inside or wholly outside of it.
    .filter((b) => {
      const near = Math.hypot(Math.max(b.left - centre.x, 0, centre.x - b.right), Math.max(b.top - centre.y, 0, centre.y - b.bottom));
      const far = Math.hypot(Math.max(centre.x - b.left, b.right - centre.x), Math.max(centre.y - b.top, b.bottom - centre.y));
      return near <= radius + CIRCLE_CLEAR && far >= radius - CIRCLE_CLEAR;
    });
  // Angles as the eye sees them, counter-clockwise from the right.
  const point = (t: number): FlatPoint => ({ x: centre.x + radius * Math.cos(t), y: centre.y - radius * Math.sin(t) });
  const hidden = (p: FlatPoint): boolean => boxes.some((b) => p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom);
  const cuts: number[] = [];
  const cut = (x: number, y: number): void => void cuts.push((Math.atan2(centre.y - y, x - centre.x) + TURN) % TURN);
  for (const b of boxes) {
    for (const x of [b.left, b.right]) {
      const h = Math.sqrt(radius * radius - (x - centre.x) ** 2);
      for (const y of [centre.y - h, centre.y + h]) if (y >= b.top && y <= b.bottom) cut(x, y);
    }
    for (const y of [b.top, b.bottom]) {
      const w = Math.sqrt(radius * radius - (y - centre.y) ** 2);
      for (const x of [centre.x - w, centre.x + w]) if (x >= b.left && x <= b.right) cut(x, y);
    }
  }
  cuts.sort((a, b) => a - b);
  const pieces = cuts.map((from, i) => ({ from, to: i + 1 < cuts.length ? cuts[i + 1]! : cuts[0]! + TURN }));
  const shown: { from: number; to: number }[] = [];
  let broken = false;
  for (const piece of pieces) {
    if (hidden(point((piece.from + piece.to) / 2))) broken = true;
    else if (shown.length && shown[shown.length - 1]!.to === piece.from) shown[shown.length - 1]!.to = piece.to;
    else shown.push({ ...piece });
  }
  if (!broken) {
    // No cut at all can also mean that the whole circle lies under one text.
    if (!pieces.length && hidden(point(0))) return [];
    return [stroke(owner, [{ kind: "circle", center: centre, radius }], LINE_WIDTHS.thin, ringDash(TURN * radius))];
  }
  // The piece that ends at the first cut and the one that begins there are one.
  const first = shown[0], last = shown[shown.length - 1];
  if (first && last && first !== last && last.to === first.from + TURN) {
    last.to = first.to + TURN;
    shown.shift();
  }
  return shown
    .filter((p) => (p.to - p.from) * radius >= LEAST_ARC)
    .map((p) => {
      const arc: FlatCurve = { kind: "arc", center: centre, radius, start: point(p.from), end: point(p.to) };
      return stroke(owner, [arc], LINE_WIDTHS.thin, chainDash((p.to - p.from) * radius));
    });
}

/** The marks of one centre line: interrupted where a text stands (`inTheWay`), and without what `drawn` already shows. `screenOnly`: never on paper. */
export function centreMarks(owner: SceneOwner, drawing: CentreDrawing, inTheWay: readonly SceneBox[], drawn: readonly Run[], screenOnly?: true): SceneStroke[] {
  const runs = clearOf(drawing.runs.filter((r) => !covered(r, drawn)), inTheWay);
  // Beside a pitch circle the lines are the short strokes across it: full ones, no chain.
  const across = drawing.circle !== undefined;
  const straight = (p: FlatPoint, q: FlatPoint): SceneStroke => stroke(owner, [lineCurve(p.x, p.y, q.x, q.y)], LINE_WIDTHS.thin, across ? undefined : chainDash(Math.hypot(q.x - p.x, q.y - p.y)));
  const marks = [
    ...(drawing.circle ? circleStrokes(owner, drawing.circle, inTheWay) : []),
    ...(across ? runs.map((r) => straight(...runSegment(r))) : centreStrokes(owner, runs)),
    ...drawing.slanted.map(([p, q]) => straight(p, q)),
  ];
  return screenOnly ? marks.map((m) => ({ ...m, screenOnly })) : marks;
}
