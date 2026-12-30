// How a dimension stands on paper: its lines, arrows and text beside a view, whether two of them get in each other's way, and where a dragged one snaps. The automatic
// dimensions and the finished sheet draw with the same functions, so what was placed free of each other stays so. All in mm of paper, y down. Pure functions.
import type { DrawingDimensionPlace, DrawingPoint } from "../document/types.ts";
import { MAX_DRAWING_PAPER_MM } from "../engine/generated/protocol.ts";
import { fieldOf, sectorAt, type AngleLeg } from "./angle.ts";
import type { FlatCurve, FlatPoint } from "./curves.ts";
import { ARROW_HALF_WIDTH, ARROW_LENGTH, DESCENT, EXTENSION_GAP, EXTENSION_OVER, FIRST_ROW, ROW_STEP, SNAP, SNAP_LEAST_OFFSET, TEXT_HEIGHT, rowOffset } from "./paper.ts";
import type { DimensionWords, SceneBox } from "./types.ts";
import type { MeasuredGeometry, ViewPoint } from "./viewspace.ts";

export type Side = "above" | "below" | "left" | "right";
type LinearGeometry = Extract<MeasuredGeometry, { kind: "linear" }>;
export type LinearPlace = Extract<DrawingDimensionPlace, { kind: "row" | "line" }>;

/** Whether a place is a line beside the view: that of a distance. */
export const isLinearPlace = (place: DrawingDimensionPlace): place is LinearPlace => place.kind === "row" || place.kind === "line";

/** A view as it lies on the paper: its outline and where a point of its own coordinates is. */
export interface PaperView extends SceneBox {
  readonly factor: number;
  readonly at: (u: number, v: number) => FlatPoint;
  /** The other way round: which place of the model is drawn here. */
  readonly from: (p: FlatPoint) => ViewPoint;
}

export function paperView(box: { minU: number; maxV: number; maxU: number; minV: number }, x: number, y: number, factor: number): PaperView {
  return {
    x,
    y,
    width: (box.maxU - box.minU) * factor,
    height: (box.maxV - box.minV) * factor,
    factor,
    at: (u, v) => ({ x: x + (u - box.minU) * factor, y: y + (box.maxV - v) * factor }),
    from: (p) => ({ u: box.minU + (p.x - x) / factor, v: box.maxV - (p.y - y) / factor }),
  };
}

export type Segment = readonly [FlatPoint, FlatPoint];

export interface DimensionText extends DimensionWords {
  readonly at: FlatPoint;
  readonly anchor: "start" | "middle" | "end";
  readonly upright?: true;
}

/** A piece of the words of a dimension, set on its own from the start of its base line. */
export interface LabelText {
  readonly text: string;
  readonly at: FlatPoint;
  readonly upright?: true;
}

/** Words that take more than one line of text: each piece by itself, with the frame and the tall brackets that are drawn as lines. */
export interface LabelMarks {
  readonly texts: readonly LabelText[];
  readonly lines: readonly Segment[];
  readonly curves: readonly FlatCurve[];
}

/** Words with two deviations on top of each other, or in a frame, laid out. All measures count from the left end of the base line, x along it, y down. */
export interface DimensionBlock extends LabelMarks {
  readonly words: DimensionWords;
  readonly width: number;
  /** How far the block reaches above the base line, and below it. */
  readonly rise: number;
  readonly fall: number;
}

/** What a dimension is labelled with: a line of text, or a block. */
export type DimensionLabel = string | DimensionBlock;

export interface DrawnDimension {
  /** The dimension line or the leader. */
  readonly lines: readonly Segment[];
  readonly extensions: readonly Segment[];
  /** The dimension line of an angle: an arc, drawn like `lines`. */
  readonly curves?: readonly FlatCurve[];
  /** `direction`: the way the arrow points, of length 1. */
  readonly arrows: readonly { readonly tip: FlatPoint; readonly direction: FlatPoint }[];
  readonly text: DimensionText;
  /** Of a block: what is drawn in the place of `text`, which then only says what it reads. */
  readonly block?: LabelMarks;
  readonly textBox: SceneBox;
  readonly bounds: SceneBox;
  /** Of a horizontal or vertical dimension line: where it lies and what it spans, so two in one row are told apart. */
  readonly row?: { readonly horizontal: boolean; readonly at: number; readonly low: number; readonly high: number };
  /** Its extension lines go on from the centre lines they lie on, as those of a distance with two arrows do. */
  readonly trim?: true;
}

export const arrowPoints = (a: DrawnDimension["arrows"][number]): FlatPoint[] => {
  const { x, y } = a.tip, { x: dx, y: dy } = a.direction;
  const bx = x - dx * ARROW_LENGTH, by = y - dy * ARROW_LENGTH;
  return [a.tip, { x: bx - dy * ARROW_HALF_WIDTH, y: by + dx * ARROW_HALF_WIDTH }, { x: bx + dy * ARROW_HALF_WIDTH, y: by - dx * ARROW_HALF_WIDTH }];
};

export function unionBox(boxes: readonly SceneBox[]): SceneBox {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const b of boxes) {
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.width);
    bottom = Math.max(bottom, b.y + b.height);
  }
  return boxes.length ? { x: left, y: top, width: right - left, height: bottom - top } : { x: 0, y: 0, width: 0, height: 0 };
}

const boxOfPoints = (points: readonly FlatPoint[]): SceneBox => unionBox(points.map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 })));

// ------------------------------------------------------------------------------------------------ words of more than one line

/** Between the lower and the upper of two lines on top of each other. */
export const STACK_GAP = 1.1;
/** Between the number and what is stacked behind it. */
const STACK_APART = 1;
/** The room of a tall bracket, and between it and what it holds. */
const BRACKET_WIDTH = 1.4;
const BRACKET_APART = 0.3;
/** Between the number and its frame. */
const FRAME_PAD = 1;

/** The part of a line before its decimal mark; a whole number is all of it. It is what brings the marks of two lines under each other. */
const beforeMark = (text: string): string => /^[^.,°]*/.exec(text)![0];

/** A tall bracket from y `top` to y `bottom` in the room from x to x + BRACKET_WIDTH. */
function bracketArc(x: number, top: number, bottom: number, opening: boolean): FlatCurve {
  const half = (bottom - top) / 2, radius = (BRACKET_WIDTH * BRACKET_WIDTH + half * half) / (2 * BRACKET_WIDTH);
  const end = opening ? x + BRACKET_WIDTH : x;
  const center = { x: opening ? x + radius : x + BRACKET_WIDTH - radius, y: (top + bottom) / 2 };
  // Arcs run counter-clockwise for the eye: an opening bracket from its upper end, a closing one from its lower end.
  return { kind: "arc", center, radius, start: { x: end, y: opening ? top : bottom }, end: { x: end, y: opening ? bottom : top } };
}

/**
 * The label of a dimension from its words. Words of one line stay a string. `measure`: the width of a line of text of the height of a dimension. The base line of the
 * number is that of the lower line.
 */
export function dimensionLabel(words: DimensionWords, measure: (text: string) => number): DimensionLabel {
  const { stack, framed } = words;
  let main = words.text, tail = words.tail ?? "";
  if (!stack && !framed) return `${main}${tail}`;
  const bracket = !!stack && main.endsWith("(") && tail.startsWith(")");
  if (bracket) [main, tail] = [main.slice(0, -1).trimEnd(), tail.slice(1)];
  const upperBase = -(TEXT_HEIGHT + STACK_GAP);
  const inner = stack ? TEXT_HEIGHT - upperBase : TEXT_HEIGHT;
  const rise = inner + (framed ? FRAME_PAD : bracket ? BRACKET_APART : 0);
  const fall = framed ? FRAME_PAD : TEXT_HEIGHT * DESCENT;
  const texts: LabelText[] = [];
  const curves: FlatCurve[] = [];
  let x = framed ? FRAME_PAD : 0;
  const put = (text: string, from: number, y: number): void => {
    if (text) texts.push({ text, at: { x: from, y } });
  };
  if (main) {
    put(main.trimEnd(), x, 0);
    x += measure(main);
  }
  if (stack) {
    if (main && !/\s$/.test(main)) x += STACK_APART;
    const top = -inner - BRACKET_APART, bottom = BRACKET_APART;
    if (bracket) {
      curves.push(bracketArc(x, top, bottom, true));
      x += BRACKET_WIDTH + BRACKET_APART;
    }
    const lines = [[stack.upper, upperBase], [stack.lower, 0]] as const;
    const lead = Math.max(...lines.map(([text]) => measure(beforeMark(text))));
    let widest = 0;
    for (const [text, y] of lines) {
      const from = x + lead - measure(beforeMark(text));
      put(text, from, y);
      widest = Math.max(widest, from - x + measure(text));
    }
    x += widest;
    if (bracket) {
      curves.push(bracketArc(x + BRACKET_APART, top, bottom, false));
      x += BRACKET_APART + BRACKET_WIDTH;
    }
  }
  const lines: Segment[] = [];
  if (framed) {
    const right = x + FRAME_PAD;
    const corners = [{ x: 0, y: -rise }, { x: right, y: -rise }, { x: right, y: fall }, { x: 0, y: fall }];
    lines.push(...corners.map((c, i): Segment => [c, corners[(i + 1) % 4]!]));
    x = right;
  }
  if (tail) {
    const apart = tail.length - tail.trimStart().length;
    if (apart) x += measure(tail.slice(0, apart));
    put(tail.slice(apart), x, 0);
    x += measure(tail.slice(apart));
  }
  return { words, width: x, rise, fall, texts, lines, curves };
}

/** How far a label reaches above and below its base line. */
const heightsOf = (label: DimensionLabel): { rise: number; fall: number } => (typeof label === "string" ? { rise: TEXT_HEIGHT, fall: TEXT_HEIGHT * DESCENT } : label);

/** How far the base line of words beside a line is raised, so that nothing of them reaches further down than the letters of one line. */
const liftOf = (label: DimensionLabel): number => heightsOf(label).fall - TEXT_HEIGHT * DESCENT;

/** A block at its place on the paper: `at` is on its base line, at the start, the middle or the end of it, like that of a text. */
function placeBlock(block: DimensionBlock, at: FlatPoint, anchor: DimensionText["anchor"], upright: boolean): LabelMarks {
  const shift = anchor === "start" ? 0 : anchor === "middle" ? -block.width / 2 : -block.width;
  // Reading from below, along the line is up the paper and down is to the right.
  const on = (p: FlatPoint): FlatPoint => (upright ? { x: at.x + p.y, y: at.y - (p.x + shift) } : { x: at.x + p.x + shift, y: at.y + p.y });
  return {
    texts: block.texts.map((t) => ({ text: t.text, at: on(t.at), ...(upright ? { upright: true as const } : {}) })),
    lines: block.lines.map(([p, q]): Segment => [on(p), on(q)]),
    curves: block.curves.map((c) => (c.kind === "arc" ? { ...c, center: on(c.center), start: on(c.start), end: on(c.end) } : c)),
  };
}

/** The text of a drawn dimension, and of a block what is drawn for it. */
function labelled(label: DimensionLabel, at: FlatPoint, anchor: DimensionText["anchor"], upright = false): Pick<DrawnDimension, "text" | "block"> {
  const place = { at, anchor, ...(upright ? { upright: true as const } : {}) };
  return typeof label === "string" ? { text: { text: label, ...place } } : { text: { ...label.words, ...place }, block: placeBlock(label, at, anchor, upright) };
}

function finish(d: Omit<DrawnDimension, "bounds">): DrawnDimension {
  const points = [...d.lines, ...d.extensions].flat();
  for (const a of d.arrows) points.push(...arrowPoints(a));
  return { ...d, bounds: unionBox([boxOfPoints(points), d.textBox]) };
}

/** Where a number stands along its own line: moved by `shift` mm from the middle between the arrows, or beyond an end of the line, so much further out. */
export interface TextSpot {
  readonly end?: "a" | "b";
  readonly shift: number;
}

export const offsetOfPlace = (place: LinearPlace): number => (place.kind === "row" ? rowOffset(place.row) : place.offset);

/** Whether a measured direction runs along the paper: horizontal, vertical or neither (slanted). */
export const orientationOf = (g: LinearGeometry): "horizontal" | "vertical" | "slanted" =>
  Math.abs(g.direction.v) < 1e-6 ? "horizontal" : Math.abs(g.direction.u) < 1e-6 ? "vertical" : "slanted";

/** `width`: that of the label. `textAt`: the end the text goes to when it does not fit between the arrows. `spot`: another place of it on the line than the usual one. */
export function drawLinear(view: PaperView, g: LinearGeometry, place: LinearPlace, textAt: "a" | "b" | undefined, text: DimensionLabel, width: number, spot?: TextSpot): DrawnDimension {
  const orientation = orientationOf(g);
  if (orientation === "slanted") return drawAligned(view, g, place, text, width);
  const horizontal = orientation === "horizontal";
  // A side that does not go with the direction is turned by a quarter.
  const after = horizontal ? place.side === "below" || place.side === "right" : place.side === "right" || place.side === "below";
  const direction = after ? 1 : -1;
  const offset = offsetOfPlace(place);
  const at = horizontal ? (after ? view.y + view.height + offset : view.y - offset) : after ? view.x + view.width + offset : view.x - offset;
  const point = (along: number, across: number): FlatPoint => (horizontal ? { x: along, y: across } : { x: across, y: along });
  const along = (e: LinearGeometry["a"]): number => (horizontal ? view.at(e.u, 0).x : view.at(0, e.v).y);
  const ends = [g.a, g.b] as const;
  const extensions: Segment[] = [];
  for (const e of ends) {
    let near: number;
    if (e.span) {
      const [p, q] = e.span.map((c) => (horizontal ? view.at(0, c).y : view.at(c, 0).x)) as [number, number];
      near = after ? Math.max(p, q) : Math.min(p, q);
    } else near = horizontal ? (after ? view.y + view.height : view.y) : after ? view.x + view.width : view.x;
    const from = near + EXTENSION_GAP * direction;
    if ((at - from) * direction > 0) extensions.push([point(along(e), from), point(along(e), at + EXTENSION_OVER * direction)]);
  }
  const x1 = along(g.a), x2 = along(g.b);
  const sign = x2 < x1 ? -1 : 1;
  const length = Math.abs(x2 - x1);
  // With a tolerance: the planner and the finished sheet lay the same view at other places of the paper and must decide alike.
  const inside = length > 2 * ARROW_LENGTH + 0.4 - 1e-6;
  const fits = spot?.end === undefined && width + 1.6 < length + 1e-6;
  const toA = (spot?.end ?? textAt) === "a", shift = spot?.shift ?? 0;
  let tailA = inside ? 0 : 2 * ARROW_LENGTH, tailB = tailA;
  if (!fits) {
    const tail = ARROW_LENGTH + 1 + width + 1 + shift;
    if (toA) tailA = Math.max(tailA, tail);
    else tailB = Math.max(tailB, tail);
  }
  const line: Segment = [point(x1 - sign * tailA, at), point(x2 + sign * tailB, at)];
  const way = (s: number): FlatPoint => point(s, 0);
  const arrows = [
    { tip: point(x1, at), direction: way(inside ? -sign : sign) },
    { tip: point(x2, at), direction: way(inside ? sign : -sign) },
  ];
  const beyond = ARROW_LENGTH + 1 + width / 2 + shift;
  const middle = fits ? (x1 + x2) / 2 + shift : toA ? x1 - sign * beyond : x2 + sign * beyond;
  const { rise, fall } = heightsOf(text);
  const base = at - 1 - liftOf(text);
  const textBox: SceneBox = horizontal
    ? { x: middle - width / 2, y: base - rise, width, height: rise + fall }
    : { x: base - rise, y: middle - width / 2, width: rise + fall, height: width };
  return finish({
    lines: [line],
    extensions,
    arrows,
    ...labelled(text, point(middle, base), "middle", !horizontal),
    textBox,
    // What the line covers with its arrows and text, so that a neighbour in the same row keeps clear of it.
    row: { horizontal, at, low: Math.min(x1 - sign * tailA, x2 + sign * tailB), high: Math.max(x1 - sign * tailA, x2 + sign * tailB) },
  });
}

// ------------------------------------------------------------------------------------------------ ordinate dimensions

/** Between the end of the line of an ordinate dimension and its number. */
export const ORDINATE_TEXT_GAP = 1;

/** Which way an ordinate dimension leads out of its view: down or to the right. A side that does not go with the direction is turned by a quarter, as for a distance. */
export function leadsAfter(horizontal: boolean, side: Side): boolean {
  return horizontal ? side === "below" || side === "right" : side === "right" || side === "below";
}

/**
 * A line straight out of the view and the number at its end, reading in the direction of the line: no dimension line and no arrows. `horizontal`: the measured
 * direction, so the line is upright. `along`: where on the paper the line lies in that direction, `from`: where across it the line begins. The offset of `place` is
 * how far beyond the view the line ends.
 */
export function drawOrdinateLine(view: PaperView, horizontal: boolean, along: number, from: number, place: LinearPlace, text: DimensionLabel, width: number): DrawnDimension {
  const after = leadsAfter(horizontal, place.side);
  const direction = after ? 1 : -1;
  const offset = offsetOfPlace(place);
  const at = horizontal ? (after ? view.y + view.height + offset : view.y - offset) : after ? view.x + view.width + offset : view.x - offset;
  const point = (a: number, across: number): FlatPoint => (horizontal ? { x: a, y: across } : { x: across, y: a });
  const start = from + EXTENSION_GAP * direction;
  const { rise, fall } = heightsOf(text);
  // The middle of the capitals lies on the line; of words on several lines the middle of the whole block.
  const lift = typeof text === "string" ? TEXT_HEIGHT / 2 : (rise - fall) / 2;
  const number = at + ORDINATE_TEXT_GAP * direction;
  const base = point(along + lift, number);
  const textBox: SceneBox = horizontal
    ? { x: base.x - rise, y: after ? number : number - width, width: rise + fall, height: width }
    : { x: after ? number : number - width, y: base.y - rise, width, height: rise + fall };
  return finish({
    lines: [],
    extensions: (at - start) * direction > 0 ? [[point(along, start), point(along, at)]] : [],
    arrows: [],
    // Upright words read from below: a line that leads down ends where they end.
    ...labelled(text, base, horizontal === after ? "end" : "start", horizontal),
    textBox,
    trim: true,
  });
}

/** The ordinate dimension of the place `g.b`, counted from `g.a`: its line begins at that place. */
export function drawOrdinate(view: PaperView, g: LinearGeometry, place: LinearPlace, text: DimensionLabel, width: number): DrawnDimension {
  const horizontal = orientationOf(g) !== "vertical";
  const after = leadsAfter(horizontal, place.side);
  const { u, v, span } = g.b;
  const along = horizontal ? view.at(u, v).x : view.at(u, v).y;
  let from: number;
  if (span) {
    const [p, q] = span.map((c) => (horizontal ? view.at(0, c).y : view.at(c, 0).x)) as [number, number];
    from = after ? Math.max(p, q) : Math.min(p, q);
  } else from = horizontal ? (after ? view.y + view.height : view.y) : after ? view.x + view.width : view.x;
  return drawOrdinateLine(view, horizontal, along, from, place, text, width);
}

const SIDE_WAY: Readonly<Record<Side, FlatPoint>> = { above: { x: 0, y: -1 }, below: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** A slanted distance: the line runs beside the two points, clear of the view by the offset; the text stays level. */
function drawAligned(view: PaperView, g: LinearGeometry, place: LinearPlace, text: DimensionLabel, width: number): DrawnDimension {
  const a = view.at(g.a.u, g.a.v), b = view.at(g.b.u, g.b.v);
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const side = SIDE_WAY[place.side];
  const turn = -d.y * side.x + d.x * side.y < 0 ? -1 : 1;
  const n = { x: -d.y * turn, y: d.x * turn };
  const corners = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
  const out = Math.max(...corners.map(([i, k]) => (view.x + i * view.width - a.x) * n.x + (view.y + k * view.height - a.y) * n.y)) + offsetOfPlace(place);
  const shift = (p: FlatPoint, by: number): FlatPoint => ({ x: p.x + n.x * by, y: p.y + n.y * by });
  const from = shift(a, out), to = shift(b, out);
  const { rise, fall } = heightsOf(text);
  const clear = 1.2 + (Math.abs(n.x) * width) / 2 + (Math.abs(n.y) * rise) / 2;
  const centre = shift({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, clear);
  return finish({
    lines: [[from, to]],
    extensions: [a, b].map((p): Segment => [shift(p, EXTENSION_GAP), shift(p, out + EXTENSION_OVER)]),
    arrows: [
      { tip: from, direction: { x: -d.x, y: -d.y } },
      { tip: to, direction: d },
    ],
    ...labelled(text, { x: centre.x, y: centre.y + rise / 2 }, "middle"),
    textBox: { x: centre.x - width / 2, y: centre.y - rise / 2, width, height: rise + fall },
  });
}

/** The point a leader touches: the middle of an arc, of two places of the same thing the one on the side of the text, else the point of the circle or of the outline on the side of the text. */
export function touchPoint(view: PaperView, g: Exclude<MeasuredGeometry, { kind: "linear" }>, to: DrawingPoint): FlatPoint {
  if (g.kind === "spot" && g.other) {
    const one = view.at(g.u, g.v), other = view.at(g.other.u, g.other.v);
    return (other.x - one.x) * to.x + (other.y - one.y) * to.y > 1e-6 ? other : one;
  }
  if (g.kind === "spot" || g.kind === "angle") return view.at(g.u, g.v);
  return g.drawn ? ontoDrawn(view, g.drawn, roundTouch(view, g, to)) : roundTouch(view, g, to);
}

/** An arrow this near to a drawn line ends on it, in mm of the paper. */
const ON_LINE = 0.05;

/** The arrow of a hole that is cut open stays where it is as long as it ends on a drawn line, else it goes to the nearest place on one. */
function ontoDrawn(view: PaperView, drawn: readonly (readonly ViewPoint[])[], touch: FlatPoint): FlatPoint {
  let best = touch, away = Infinity;
  for (const piece of drawn) {
    const points = piece.map((p) => view.at(p.u, p.v));
    points.slice(1).forEach((b, i) => {
      const a = points[i]!, dx = b.x - a.x, dy = b.y - a.y, long = dx * dx + dy * dy;
      const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((touch.x - a.x) * dx + (touch.y - a.y) * dy) / long)), p = { x: a.x + t * dx, y: a.y + t * dy };
      const far = Math.hypot(p.x - touch.x, p.y - touch.y);
      if (far < away) [best, away] = [p, far];
    });
  }
  return away < ON_LINE ? touch : best;
}

function roundTouch(view: PaperView, g: Extract<MeasuredGeometry, { kind: "round" }>, to: DrawingPoint): FlatPoint {
  const centre = view.at(g.u, g.v), r = g.r * view.factor;
  if (g.along) {
    const d = { x: g.along.v, y: g.along.u };
    const turn = d.x * to.x + d.y * to.y < 0 ? -1 : 1;
    return { x: centre.x + d.x * turn * r, y: centre.y + d.y * turn * r };
  }
  if (g.middle) return view.at(g.middle.u, g.middle.v);
  const length = Math.hypot(to.x, to.y);
  return length > 0 ? { x: centre.x + (to.x / length) * r, y: centre.y + (to.y / length) * r } : { x: centre.x + r, y: centre.y };
}

/** A text at the end of a line that points at `touch`; `to` leads from there to where the text begins. Without `arrow` nothing is pointed at (a lost dimension).
 * `width` is the room kept free for the text, `written` how wide it really is: the line under it ends with it. */
export function drawLeader(touch: FlatPoint, to: DrawingPoint, text: DimensionLabel, width: number, arrow = true, written = width): DrawnDimension {
  const elbow = { x: touch.x + to.x, y: touch.y + to.y };
  const way = to.x >= 0 ? 1 : -1;
  const shelf = { x: elbow.x + way * (written + 1), y: elbow.y };
  const length = Math.hypot(to.x, to.y);
  const { rise, fall } = heightsOf(text);
  const base = elbow.y - 1 - liftOf(text);
  return finish({
    lines: [[touch, elbow], [elbow, shelf]],
    extensions: [],
    arrows: arrow && length > 0 ? [{ tip: touch, direction: { x: -to.x / length, y: -to.y / length } }] : [],
    ...labelled(text, { x: elbow.x + way * 0.5, y: base }, way > 0 ? "start" : "end"),
    textBox: { x: way > 0 ? elbow.x + 0.5 : elbow.x - 0.5 - width, y: base - rise, width, height: rise + fall },
  });
}

// ------------------------------------------------------------------------------------------------ angles

type AngleGeometry = Extract<MeasuredGeometry, { kind: "angle" }>;

/** The radius of an arc that nobody has placed yet, and the smallest one a pointer gives. */
const ARC_FIRST = 15;
const ARC_LEAST = 5;

/** Where a new angle stands until the pointer says otherwise: in the field between the two lines. */
export const firstArcPlace: Extract<DrawingDimensionPlace, { kind: "arc" }> = { kind: "arc", radius: ARC_FIRST, sector: 0 };

/** The place of an angle under the pointer: the arc runs through it, in the field it lies in. Its value is then that of this field (measureAngle). */
export function arcPlaceAt(view: PaperView, g: AngleGeometry, p: FlatPoint): Extract<DrawingDimensionPlace, { kind: "arc" }> {
  const centre = view.at(g.u, g.v);
  const radius = Math.round(Math.hypot(p.x - centre.x, p.y - centre.y) * 10) / 10;
  return {
    kind: "arc",
    radius: Math.min(MAX_DRAWING_PAPER_MM, Math.max(ARC_LEAST, radius)),
    sector: sectorAt(g, { u: g.u + (p.x - centre.x) / view.factor, v: g.v - (p.y - centre.y) / view.factor }),
  };
}

/**
 * What is drawn of a line of an angle along the ray from the crossing, as far as the paper shows it: of an edge its own length, of a face seen edge-on the lines of the
 * view that lie on it. In mm of paper from the crossing, negative behind it.
 */
function drawnAlong(leg: AngleLeg, angle: number, view: PaperView, centre: FlatPoint, outline: readonly Segment[]): [number, number][] {
  const dx = Math.cos(angle), dy = -Math.sin(angle);
  if (leg.reach) {
    const way = Math.sign(dx * leg.du - dy * leg.dv);
    const [p, q] = leg.reach.map((t) => t * way * view.factor) as [number, number];
    return [[Math.min(p, q), Math.max(p, q)]];
  }
  return outline.flatMap(([p, q]): [number, number][] => {
    const off = (e: FlatPoint) => Math.abs((e.x - centre.x) * dy - (e.y - centre.y) * dx);
    if (off(p) > 0.01 || off(q) > 0.01) return [];
    const a = (p.x - centre.x) * dx + (p.y - centre.y) * dy, b = (q.x - centre.x) * dx + (q.y - centre.y) * dy;
    return [[Math.min(a, b), Math.max(a, b)]];
  });
}

/**
 * The part of an extension line that leads from what is drawn to an end of the arc; null where the arc already ends on it. Where the drawn line ends before the
 * crossing, it runs on through it, so that the arc never ends on a line that comes from nowhere.
 */
function arcExtension(drawn: readonly (readonly [number, number])[], radius: number): [number, number] | null {
  if (!drawn.length || drawn.some(([low, high]) => radius >= low - 1e-6 && radius <= high + 1e-6)) return null;
  const below = Math.max(...drawn.map(([, high]) => high).filter((high) => high < radius));
  if (below > -Infinity) {
    const from = below + EXTENSION_GAP, to = radius + EXTENSION_OVER;
    return from < to ? [from, to] : null;
  }
  // All of it lies beyond the arc.
  const from = Math.max(0, radius - EXTENSION_OVER), to = Math.min(...drawn.map(([low]) => low)) - EXTENSION_GAP;
  return from < to ? [from, to] : null;
}

/**
 * An angle: an arc about the crossing of the two lines with an arrow at each line, and the number outside its middle. `outline`: the straight lines of the view on
 * paper, which tell how far a face seen edge-on is drawn.
 */
export function drawAngle(view: PaperView, g: AngleGeometry, radius: number, text: DimensionLabel, width: number, outline: readonly Segment[]): DrawnDimension {
  const centre = view.at(g.u, g.v);
  const { from, to } = fieldOf(g, g.sector);
  const point = (angle: number, distance = radius): FlatPoint => ({ x: centre.x + distance * Math.cos(angle), y: centre.y - distance * Math.sin(angle) });
  const head = ARROW_LENGTH / radius;
  // A field too narrow for both arrows has them outside, pointing in, on an arc that goes on past the lines.
  const inside = (to - from) * radius > 2 * ARROW_LENGTH + 0.4;
  const tail = inside ? 0 : Math.min(2 * head, (2 * Math.PI - (to - from)) / 2 - 1e-3);
  const arrow = (at: number, base: number): DrawnDimension["arrows"][number] => {
    const tip = point(at), back = point(base);
    const length = Math.hypot(tip.x - back.x, tip.y - back.y);
    return { tip, direction: { x: (tip.x - back.x) / length, y: (tip.y - back.y) / length } };
  };
  const arrows = [arrow(from, from + (inside ? head : -head)), arrow(to, to + (inside ? -head : head))];
  const arc: FlatCurve = { kind: "arc", center: centre, radius, start: point(from - tail), end: point(to + tail) };

  const extensions: Segment[] = [];
  for (const angle of [from, to]) {
    for (const leg of g.legs) {
      if (Math.abs(Math.cos(angle) * leg.du + Math.sin(angle) * leg.dv) < 1 - 1e-9) continue;
      const part = arcExtension(drawnAlong(leg, angle, view, centre, outline), radius);
      if (part) extensions.push([point(angle, part[0]), point(angle, part[1])]);
    }
  }

  const { rise, fall } = heightsOf(text);
  const middle = (from + to) / 2, height = rise + fall;
  const cos = Math.cos(middle), sin = Math.sin(middle);
  // Far enough out that no corner of the text comes back to the arc.
  const out = radius + 1 + (Math.abs(cos) * width) / 2 + (Math.abs(sin) * height) / 2;
  const at = point(middle, out);
  const textBox: SceneBox = { x: at.x - width / 2, y: at.y - height / 2, width, height };
  const drawn = finish({ lines: [], extensions, curves: [arc], arrows, ...labelled(text, { x: at.x, y: textBox.y + rise }, "middle"), textBox });
  // The arc bulges beyond its ends.
  const steps = Math.max(2, Math.ceil((to - from + 2 * tail) / (Math.PI / 36)));
  const along = Array.from({ length: steps + 1 }, (_, i) => point(from - tail + ((to - from + 2 * tail) * i) / steps));
  return { ...drawn, bounds: unionBox([drawn.bounds, boxOfPoints(along)]) };
}

// ------------------------------------------------------------------------------------------------ what gets in the way

/** How far words stay away from the edges of the part, at least. */
export const EDGE_CLEAR = 1;

/** Words and lines this near to the end of a shelf, at about its height, read as one with what stands on it. */
export const SHELF_CLEAR = 8;
/** About its height: less than a line of words. */
export const SHELF_LEVEL = 2.5;

/** Whether the shelf of a leader runs on in this line: "30" on a dimension line and "through" on a shelf beside it would read as "30 through". */
export function readsOn([p, q]: Segment, [a, b]: Segment): boolean {
  if (Math.abs(p.y - q.y) > 1e-6 || Math.abs(a.y - b.y) > 1e-6 || Math.abs(a.y - p.y) > SHELF_LEVEL) return false;
  return Math.min(Math.max(a.x, b.x), Math.max(p.x, q.x) + SHELF_CLEAR) - Math.max(Math.min(a.x, b.x), Math.min(p.x, q.x) - SHELF_CLEAR) > 0.05;
}

const TOUCH = 0.05;

export const boxesOverlap = (a: SceneBox, b: SceneBox, margin = 0.2): boolean =>
  a.x < b.x + b.width + margin && b.x < a.x + a.width + margin && a.y < b.y + b.height + margin && b.y < a.y + a.height + margin;

/** Whether a segment runs through the inside of a box. */
export function crossesBox([p, q]: Segment, box: SceneBox): boolean {
  let from = 0, to = 1;
  const clip = (start: number, delta: number, low: number, high: number): boolean => {
    if (Math.abs(delta) < 1e-12) return start > low && start < high;
    const t1 = (low - start) / delta, t2 = (high - start) / delta;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
    return from < to;
  };
  return clip(p.x, q.x - p.x, box.x + TOUCH, box.x + box.width - TOUCH) && clip(p.y, q.y - p.y, box.y + TOUCH, box.y + box.height - TOUCH);
}

/** Two segments that cross each other away from their ends; lying along each other is not crossing. */
export function crosses([a, b]: Segment, [c, d]: Segment): boolean {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const denominator = rx * sy - ry * sx;
  const la = Math.hypot(rx, ry), lc = Math.hypot(sx, sy);
  if (Math.abs(denominator) <= 1e-9 * la * lc) return false;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denominator;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denominator;
  return t * la > TOUCH && (1 - t) * la > TOUCH && u * lc > TOUCH && (1 - u) * lc > TOUCH;
}

/** How near two straight lines come to each other. */
export function apart(s: Segment, t: Segment): number {
  if (crosses(s, t)) return 0;
  const off = ([a, b]: Segment, p: FlatPoint): number => {
    const dx = b.x - a.x, dy = b.y - a.y, along = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(a.x + along * dx - p.x, a.y + along * dy - p.y);
  };
  return Math.min(off(s, t[0]), off(s, t[1]), off(t, s[0]), off(t, s[1]));
}

const onSegment = ([a, b]: Segment, p: FlatPoint): boolean => {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length < TOUCH;
};

/**
 * Whether a line of `d` is crossed by an extension line where that must not be. Where the extension line passes through an arrow head it is the common one of two
 * dimensions, which is how drawings are read; a leader may cross extension lines.
 */
const cutBy = (d: DrawnDimension, extension: Segment): boolean =>
  !!d.row && d.lines.some((line) => crosses(line, extension) && !d.arrows.some((a) => onSegment(extension, a.tip)));

/** Two segments on one straight line that share more than a point. */
function liesAlong([a, b]: Segment, [c, d]: Segment): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const way = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const off = (p: FlatPoint) => Math.abs((p.x - a.x) * way.y - (p.y - a.y) * way.x);
  const on = (p: FlatPoint) => (p.x - a.x) * way.x + (p.y - a.y) * way.y;
  // Half a millimetre apart is one line to the eye.
  return off(c) < 0.5 && off(d) < 0.5 && Math.min(length, Math.max(on(c), on(d))) - Math.max(0, Math.min(on(c), on(d))) > TOUCH;
}

/** Whether a leader runs through an arrow head of the other: then nobody can tell which of the two points there. */
const pierces = (leader: DrawnDimension, other: DrawnDimension): boolean =>
  !leader.row &&
  other.arrows.some(({ tip }) =>
    leader.lines.some(([a, b]) => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.min(1, Math.max(0, ((tip.x - a.x) * dx + (tip.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a.x + t * dx - tip.x, a.y + t * dy - tip.y) < 0.8;
    }),
  );

/** What must never be: texts on texts or lines, dimension lines crossing each other, two in one row over the same stretch. */
export function collides(p: DrawnDimension, q: DrawnDimension): boolean {
  if (!boxesOverlap(p.bounds, q.bounds, 0.5)) return false;
  if (boxesOverlap(p.textBox, q.textBox)) return true;
  if ([q.lines, q.extensions].some((list) => list.some((s) => crossesBox(s, p.textBox)))) return true;
  if ([p.lines, p.extensions].some((list) => list.some((s) => crossesBox(s, q.textBox)))) return true;
  if (p.lines.some((s) => q.lines.some((t) => crosses(s, t) || (!(p.row && q.row) && liesAlong(s, t))))) return true;
  if (pierces(p, q) || pierces(q, p)) return true;
  const a = p.row, b = q.row;
  return !!a && !!b && a.horizontal === b.horizontal && Math.abs(a.at - b.at) < 0.5 && Math.min(a.high, b.high) - Math.max(a.low, b.low) > TOUCH;
}

/**
 * How often an extension line of one of the two runs across the dimension line of the other. Drawings avoid it, but where the stretches of two dimensions overlap only
 * in part it cannot be helped, so it is taken where there is no cleaner place.
 */
export const cuts = (p: DrawnDimension, q: DrawnDimension): number =>
  boxesOverlap(p.bounds, q.bounds, 0.5) ? q.extensions.filter((t) => cutBy(p, t)).length + p.extensions.filter((t) => cutBy(q, t)).length : 0;

// ------------------------------------------------------------------------------------------------ dragging

/**
 * Where the line of the dragged dimension goes for the pointer: the side of the view it is on, snapped to a fixed row or to one other dimension line of that side, and
 * to nothing else. `others`: the places of the other dimensions of the same view and direction. No other dimension is moved.
 */
export function snapLinePlace(view: SceneBox, horizontal: boolean, pointer: FlatPoint, others: readonly LinearPlace[]): LinearPlace {
  const value = horizontal ? pointer.y : pointer.x;
  const low = horizontal ? view.y : view.x;
  const high = low + (horizontal ? view.height : view.width);
  const first = value < (low + high) / 2;
  const side: Side = horizontal ? (first ? "above" : "below") : first ? "left" : "right";
  const offset = Math.max(SNAP_LEAST_OFFSET, first ? low - value : value - high);
  const row = Math.round((offset - FIRST_ROW) / ROW_STEP);
  if (row >= 0 && row <= 1000 && Math.abs(rowOffset(row) - offset) < SNAP) return { kind: "row", side, row };
  let best: number | undefined;
  for (const other of others) {
    if (other.side !== side) continue;
    const o = offsetOfPlace(other);
    if (Math.abs(o - offset) < SNAP && (best === undefined || Math.abs(o - offset) < Math.abs(best - offset))) best = o;
  }
  return { kind: "line", side, offset: best ?? Math.round(offset * 10) / 10 };
}

/** The way from the touched point to where the text of a leader begins, for the pointer. */
export const leaderTo = (touch: FlatPoint, pointer: FlatPoint): DrawingPoint => ({ x: Math.round((pointer.x - touch.x) * 10) / 10, y: Math.round((pointer.y - touch.y) * 10) / 10 });
