// The tolerance frames, datum letters and surface signs of a sheet. Each points at a line of a view and goes along with it; one about an axis or a middle plane sits at
// the dimension of that feature instead, in line with its dimension line or under its number, because a leader to the line itself would mean the surface. A symbol
// whose line is gone stays where it was, is said to be lost and is not printed; nothing else is taken in its place. Pure functions; all places in mm of paper, y down.
import type { DrawingAnchor, DrawingBodyRef, DrawingDimension, DrawingView } from "../../document/types.ts";
import type { DrawingSymbol } from "../../engine/generated/protocol.ts";
import { calloutPieces, curvePoints, pointAt } from "../callouts.ts";
import type { FlatPoint, ViewLine, ViewLines } from "../curves.ts";
import { arrowPoints, type DrawnDimension, type PaperView } from "../dimension.ts";
import { fill, lineCurve, stroke } from "../marks.ts";
import { entryOf } from "../requests.ts";
import type { ViewFrame } from "../frames.ts";
import type { DimensionFormat } from "../tolerance.ts";
import type { MeasureText, SceneBox, SceneMark, SceneMeasure, SceneOwner, SheetWarning, ShownBody } from "../types.ts";
import { BOX_HEIGHT, datumBlock, frameBlock, surfaceAt, type Block } from "./blocks.ts";
import { SURFACE_LEFT, datumTriangle } from "./glyphs.ts";

/** A line that reaches this much further or less far than it did, in mm of the model, counts as changed. */
export const REACH_TOL = 0.05;

/** noSize: the symbol is about an axis and no dimension of that feature stands in its view. */
export type SymbolState = "ok" | "changed" | "lost" | "unknown" | "noSize" | "pending";

const matches = (spot: DrawingSymbol["spot"], entry: number, line: ViewLine): boolean =>
  line.entry === entry && (spot.kind === "edge" ? (line.class === "sharp" || line.class === "smooth") && line.name === spot.edge : line.class === (spot.kind === "outline" ? "outline" : "cut") && line.name === spot.face);

/** The pieces of the line a symbol points at, in the whole view in mm of the model; what a shortened view or a detail leaves out counts too. */
const wholeLines = (spot: DrawingSymbol["spot"], whole: ViewLines, bodies: readonly ShownBody[]): ViewLine[] => {
  const entry = entryOf(spot.at, bodies);
  return entry === undefined ? [] : whole.lines.filter((l) => matches(spot, entry, l));
};

/** How far the line reaches across the picture: the diagonal of the box around all its pieces, so a covered piece in its middle changes nothing. null: it is not there. */
export function reachOf(spot: DrawingSymbol["spot"], whole: ViewLines, bodies: readonly ShownBody[]): number | null {
  const points = wholeLines(spot, whole, bodies).flatMap((l) => curvePoints(l.curve));
  if (points.length === 0) return null;
  let left = Infinity, low = Infinity, right = -Infinity, high = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    low = Math.min(low, p.y);
    high = Math.max(high, p.y);
  }
  return Math.round(Math.hypot(right - left, high - low) * 1000) / 1000;
}

const sameBody = (a: DrawingBodyRef, b: DrawingBodyRef): boolean => a.body === b.body && (a.path ?? []).join("/") === (b.path ?? []).join("/");

/** A dimension that gives the size of a feature, so an axis symbol can sit at it. */
export interface SymbolDimension {
  readonly id: string;
  readonly view: string;
  /** diameter: of a round feature. width: between two straight sides, or a thickness. */
  readonly size: "diameter" | "width";
  readonly anchors: readonly DrawingAnchor[];
  readonly drawn: DrawnDimension;
  /** The circle it measures, on the paper. */
  readonly circle?: { readonly centre: FlatPoint; readonly radius: number };
}

const attachedTo = (anchor: DrawingAnchor, spot: DrawingSymbol["spot"]): boolean =>
  spot.kind === "edge" ? anchor.kind === "edge" && anchor.edge === spot.edge && sameBody(anchor.at, spot.at) : anchor.kind === "face" && anchor.face === spot.face && sameBody(anchor.at, spot.at);

/**
 * The size dimension of the feature a line belongs to. A round line takes a diameter only, since a distance to it says where it is and not how large. A straight one
 * takes a diameter or a width, a diameter first.
 */
export function dimensionOf(spot: DrawingSymbol["spot"], view: string, round: boolean, touch: FlatPoint, dimensions: readonly SymbolDimension[]): SymbolDimension | undefined {
  const own = dimensions.filter((d) => d.view === view && (d.size === "diameter" || !round));
  const named = own.filter((d) => d.anchors.some((a) => attachedTo(a, spot)));
  const onCircle = round ? own.filter((d) => d.circle && Math.abs(Math.hypot(touch.x - d.circle.centre.x, touch.y - d.circle.centre.y) - d.circle.radius) < 0.1) : [];
  return named.find((d) => d.size === "diameter") ?? named[0] ?? onCircle[0];
}

const isRound = (curve: ViewLine["curve"]): boolean => curve.kind === "circle" || curve.kind === "arc" || curve.kind === "ellipse" || curve.kind === "ellipseArc";

/** Whether an end of a distance is a circle or an axis seen end-on; a distance to one says where something is, not how wide it is. */
function atCircle(anchor: DrawingAnchor, whole: ViewLines | undefined, bodies: readonly ShownBody[]): boolean {
  if (!whole || (anchor.kind !== "edge" && anchor.kind !== "face")) return false;
  const entry = entryOf(anchor.at, bodies), name = anchor.kind === "edge" ? anchor.edge : anchor.face;
  return whole.lines.some((l) => l.entry === entry && l.name === name && isRound(l.curve));
}

export interface SymbolView {
  readonly view: DrawingView;
  /** The lines as they are drawn, and the whole view behind them. */
  readonly lines: ViewLines | undefined;
  readonly whole: ViewLines | undefined;
  readonly paper: PaperView | null;
}

export interface PlacedSymbol {
  readonly state: SymbolState;
  /** The room its box or sign takes; absent while it is not drawn. */
  readonly box?: SceneBox;
  /** Where its line points. */
  readonly touch?: FlatPoint;
  /** It sits at a dimension and goes where that goes. */
  readonly atDimension?: true;
}

export interface SymbolsDrawing {
  readonly marks: readonly SceneMark[];
  readonly symbols: ReadonlyMap<string, PlacedSymbol>;
  /** The room of those that are printed; hatching and centre lines make way for it. */
  readonly boxes: readonly SceneBox[];
  readonly warnings: readonly SheetWarning[];
  readonly pending: boolean;
}

const SAID: Partial<Record<SymbolState, "symbolLost" | "symbolUnknown" | "symbolChanged" | "symbolNoSize">> = { lost: "symbolLost", unknown: "symbolUnknown", changed: "symbolChanged", noSize: "symbolNoSize" };

export const symbolViews = (frames: readonly ViewFrame[]): ReadonlyMap<string, SymbolView> =>
  new Map(frames.filter((f) => !f.view.off).map((f) => [f.view.id, { view: f.view, lines: f.lines, whole: f.whole, paper: f.papers.lines }]));

/** The size dimensions that are printed, as an axis symbol looks for them. */
export function symbolDimensions(
  dimensions: readonly DrawingDimension[],
  drawn: readonly { readonly id: string; readonly drawn: DrawnDimension; readonly onPaper: boolean }[],
  measures: readonly SceneMeasure[],
  views: ReadonlyMap<string, SymbolView>,
  bodies: readonly ShownBody[],
): SymbolDimension[] {
  return drawn.flatMap(({ id, drawn, onPaper }): SymbolDimension[] => {
    const d = onPaper ? dimensions.find((x) => x.id === id) : undefined;
    // An ordinate says where a hole is, not how large it is.
    if (!d || d.ordinate) return [];
    const anchors = [d.a, ...(d.b ? [d.b] : []), ...(d.more ?? [])];
    const whole = views.get(d.view)?.whole;
    const size = d.kind === "diameter" ? "diameter" : d.kind === "thickness" || (d.kind === "distance" && !anchors.some((x) => atCircle(x, whole, bodies))) ? "width" : null;
    if (!size) return [];
    const round = measures.find((m) => m.dimension === id)?.geometry;
    return [{ id, view: d.view, size, anchors, drawn, ...(round?.kind === "round" ? { circle: { centre: round.centre, radius: round.radius } } : {}) }];
  });
}

export interface SymbolsInput {
  readonly symbols: readonly DrawingSymbol[];
  /** The views that are on the sheet, by id. */
  readonly views: ReadonlyMap<string, SymbolView>;
  readonly bodies: readonly ShownBody[];
  readonly dimensions: readonly SymbolDimension[];
  /** The frame of the sheet: a symbol stays inside it. */
  readonly frame: SceneBox;
  readonly measure: MeasureText;
  readonly format: DimensionFormat;
}

interface Built {
  readonly marks: SceneMark[];
  readonly box: SceneBox;
}

const unit = (x: number, y: number): FlatPoint => {
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
};

const arrowAt = (owner: SceneOwner, tip: FlatPoint, from: FlatPoint): SceneMark => fill(owner, arrowPoints({ tip, direction: unit(tip.x - from.x, tip.y - from.y) }));

const line = (owner: SceneOwner, ...points: readonly FlatPoint[]): SceneMark => stroke(owner, points.slice(1).map((p, i) => lineCurve(points[i]!.x, points[i]!.y, p.x, p.y)));

/** The direction across the line at the touched place, of length 1, on the side the symbol stands. */
export function normalAt(pieces: readonly (readonly FlatPoint[])[], touch: FlatPoint, towards: FlatPoint): FlatPoint {
  let best = Infinity, along: FlatPoint = { x: 1, y: 0 };
  for (const piece of pieces) {
    for (let i = 1; i < piece.length; i++) {
      const a = piece[i - 1]!, b = piece[i]!, dx = b.x - a.x, dy = b.y - a.y, long = dx * dx + dy * dy;
      if (long === 0) continue;
      const t = Math.min(1, Math.max(0, ((touch.x - a.x) * dx + (touch.y - a.y) * dy) / long));
      const away = Math.hypot(a.x + dx * t - touch.x, a.y + dy * t - touch.y);
      if (away < best) [best, along] = [away, unit(dx, dy)];
    }
  }
  const across = { x: -along.y, y: along.x };
  return across.x * towards.x + across.y * towards.y >= 0 ? across : { x: -across.x, y: -across.y };
}

/** A block beside the end of a line: its side or edge middle lies on `end`, on the far side of where the line comes from. */
function besideEnd(end: FlatPoint, from: FlatPoint, block: Block): SceneBox {
  const dx = end.x - from.x, dy = end.y - from.y;
  return Math.abs(dx) >= Math.abs(dy)
    ? { x: dx >= 0 ? end.x : end.x - block.width, y: end.y - block.height / 2, width: block.width, height: block.height }
    : { x: end.x - block.width / 2, y: dy >= 0 ? end.y : end.y - block.height, width: block.width, height: block.height };
}

/** The symbol at the end of its own leader: an arrow or a datum triangle on the line, the rest where it was put. */
function onLeader(input: SymbolsInput, owner: SceneOwner, symbol: DrawingSymbol, pieces: readonly (readonly FlatPoint[])[], touch: FlatPoint, knee: FlatPoint): Built {
  const way = symbol.to.x >= 0 ? 1 : -1;
  const pointed = Math.hypot(knee.x - touch.x, knee.y - touch.y) > 0;
  if (symbol.kind === "surface") {
    // The sign stands on a short shelf at the end of the leader and reads from left to right on both sides.
    const probe = surfaceAt(owner, symbol, { x: 0, y: 0 }, input.measure, input.format.decimalComma);
    const right = probe.box.x + probe.box.width;
    const tip = { x: way > 0 ? knee.x + 1 + SURFACE_LEFT : knee.x - 1 - right, y: knee.y };
    const sign = surfaceAt(owner, symbol, tip, input.measure, input.format.decimalComma);
    const shelf = { x: knee.x + way * (2 + probe.box.width), y: knee.y };
    return { box: sign.box, marks: [line(owner, touch, knee, shelf), ...(pointed ? [arrowAt(owner, touch, knee)] : []), ...sign.marks] };
  }
  if (symbol.kind === "frame") {
    const block = frameBlock(owner, symbol, input.measure, input.format);
    const start = { x: knee.x + way * 2, y: knee.y };
    const box = { x: way > 0 ? start.x : start.x - block.width, y: knee.y - block.height / 2, width: block.width, height: block.height };
    return { box, marks: [line(owner, touch, knee, start), ...(pointed ? [arrowAt(owner, touch, knee)] : []), ...block.at(box.x, box.y)] };
  }
  const out = normalAt(pieces, touch, symbol.to);
  const triangle = datumTriangle(touch, out);
  const block = datumBlock(owner, symbol.letter, input.measure);
  const box = besideEnd(knee, triangle.apex, block);
  return { box, marks: [fill(owner, triangle.points), line(owner, triangle.apex, knee), ...block.at(box.x, box.y)] };
}

/** Directly under what already stands there: a frame edge on edge, a datum with its triangle on the upper edge. */
function under(input: SymbolsInput, owner: SceneOwner, symbol: Exclude<DrawingSymbol, { kind: "surface" }>, above: SceneBox, gap: number): Built {
  if (symbol.kind === "frame") {
    const block = frameBlock(owner, symbol, input.measure, input.format);
    const box = { x: above.x, y: above.y + above.height + gap, width: block.width, height: block.height };
    return { box, marks: block.at(box.x, box.y) };
  }
  const block = datumBlock(owner, symbol.letter, input.measure);
  const base = { x: above.x + Math.min(above.width, block.width) / 2, y: above.y + above.height + gap };
  const triangle = datumTriangle(base, { x: 0, y: 1 });
  const box = { x: base.x - block.width / 2, y: triangle.apex.y + 2, width: block.width, height: block.height };
  return { box, marks: [fill(owner, triangle.points), line(owner, triangle.apex, { x: base.x, y: box.y }), ...block.at(box.x, box.y)] };
}

/** At a dimension with two arrows: beyond the arrow nearer to `knee`, in line with the dimension line. */
function inLine(input: SymbolsInput, owner: SceneOwner, symbol: Exclude<DrawingSymbol, { kind: "surface" }>, drawn: DrawnDimension, knee: FlatPoint): Built {
  const [first, second] = drawn.arrows as [DrawnDimension["arrows"][number], DrawnDimension["arrows"][number]];
  const near = (p: FlatPoint) => Math.hypot(p.x - knee.x, p.y - knee.y);
  const [at, other] = near(first.tip) <= near(second.tip) ? [first.tip, second.tip] : [second.tip, first.tip];
  const d = unit(at.x - other.x, at.y - other.y);
  const along = (p: FlatPoint) => (p.x - at.x) * d.x + (p.y - at.y) * d.y;
  let long = Math.max(6, along(knee));
  // A number that stands outside on this side stays readable: the symbol comes behind it.
  const b = drawn.textBox;
  const corners = [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x, y: b.y + b.height }, { x: b.x + b.width, y: b.y + b.height }];
  if (along({ x: b.x + b.width / 2, y: b.y + b.height / 2 }) > 0) long = Math.max(long, ...corners.map((c) => along(c) + 1.5));
  const end = { x: at.x + d.x * long, y: at.y + d.y * long };
  const marks: SceneMark[] = [];
  let from = at;
  if (symbol.kind === "datum") {
    const triangle = datumTriangle(at, d);
    marks.push(fill(owner, triangle.points));
    from = triangle.apex;
  }
  const block = symbol.kind === "frame" ? frameBlock(owner, symbol, input.measure, input.format) : datumBlock(owner, symbol.letter, input.measure);
  if (Math.abs(d.x) >= Math.abs(d.y)) {
    const box = besideEnd(end, at, block);
    return { box, marks: [...marks, line(owner, from, end), ...block.at(box.x, box.y)] };
  }
  // An upright dimension line: a short level piece leads into the side of the box.
  const way = knee.x >= end.x ? 1 : -1;
  const start = { x: end.x + way * 2, y: end.y };
  const box = { x: way > 0 ? start.x : start.x - block.width, y: end.y - BOX_HEIGHT / 2, width: block.width, height: block.height };
  return { box, marks: [...marks, line(owner, from, end, start), ...block.at(box.x, box.y)] };
}

/** How far a stretch has to be moved to lie within another, a millimetre from its ends. */
const inward = (from: number, size: number, within: number, width: number): number => (from < within + 1 ? within + 1 - from : Math.min(0, within + width - 1 - from - size));

const screenOnly = (marks: readonly SceneMark[]): SceneMark[] => marks.map((m) => ({ ...m, screenOnly: true as const }));

export function symbolsOnSheet(input: SymbolsInput): SymbolsDrawing {
  const marks: SceneMark[] = [];
  const symbols = new Map<string, PlacedSymbol>();
  /** What already stands at a dimension, by its id. */
  const stacked = new Map<string, SceneBox>();
  for (const symbol of input.symbols) {
    const at = input.views.get(symbol.view);
    if (!at) continue;
    if (!at.lines || !at.whole || !at.paper) {
      symbols.set(symbol.id, { state: "pending" });
      continue;
    }
    const owner: SceneOwner = { kind: "symbol", id: symbol.id };
    const pieces = calloutPieces(symbol.spot, at.view, at.lines, at.paper, input.bodies);
    if (pieces.length === 0) {
      const entry = entryOf(symbol.spot.at, input.bodies);
      const unbuilt = entry !== undefined && at.lines.leftOut.some((l) => l.entry === entry);
      // Where it was: its own way from the middle of the view.
      const x = at.paper.x + at.paper.width / 2 + symbol.to.x, y = at.paper.y + at.paper.height / 2 + symbol.to.y;
      let built: Built;
      if (symbol.kind === "surface") built = surfaceAt(owner, symbol, { x, y }, input.measure, input.format.decimalComma);
      else {
        const block = symbol.kind === "frame" ? frameBlock(owner, symbol, input.measure, input.format) : datumBlock(owner, symbol.letter, input.measure);
        built = { box: { x, y: y - block.height / 2, width: block.width, height: block.height }, marks: block.at(x, y - block.height / 2) };
      }
      marks.push(...screenOnly(built.marks));
      symbols.set(symbol.id, { state: unbuilt ? "unknown" : "lost", box: built.box });
      continue;
    }
    const touch = pointAt(pieces, symbol.share);
    const reach = reachOf(symbol.spot, at.whole, input.bodies);
    const changed = symbol.was !== undefined && reach !== null && Math.abs(reach - symbol.was) > REACH_TOL;
    let state: SymbolState = changed ? "changed" : "ok";
    let knee = { x: touch.x + symbol.to.x, y: touch.y + symbol.to.y };
    let built: Built | undefined;
    let atDimension = false;
    if (symbol.kind !== "surface" && symbol.axis) {
      const round = wholeLines(symbol.spot, at.whole, input.bodies).some((l) => l.curve.kind !== "line" && l.curve.kind !== "spline" && l.curve.kind !== "point");
      const size = dimensionOf(symbol.spot, symbol.view, round, touch, input.dimensions);
      if (size) {
        const above = stacked.get(size.id);
        if (above) built = under(input, owner, symbol, above, 0);
        else if (size.drawn.arrows.length === 2) built = inLine(input, owner, symbol, size.drawn, knee);
        else {
          const t = size.drawn.textBox;
          const width = symbol.kind === "frame" ? frameBlock(owner, symbol, input.measure, input.format).width : datumBlock(owner, symbol.letter, input.measure).width;
          // Flush with the end of the number the leader came from.
          const x = size.drawn.text.anchor === "end" ? t.x + t.width - width : t.x - 0.5;
          built = under(input, owner, symbol, { x, y: t.y, width, height: t.height }, 0.9);
        }
        stacked.set(size.id, built.box);
        atDimension = true;
      } else state = "noSize";
    }
    if (!built) {
      built = onLeader(input, owner, symbol, pieces, touch, knee);
      const dx = inward(built.box.x, built.box.width, input.frame.x, input.frame.width);
      const dy = inward(built.box.y, built.box.height, input.frame.y, input.frame.height);
      if (dx !== 0 || dy !== 0) {
        knee = { x: knee.x + dx, y: knee.y + dy };
        built = onLeader(input, owner, symbol, pieces, touch, knee);
      }
    }
    // A leader to the line would mean the surface, so it is shown here and not printed.
    marks.push(...(state === "noSize" ? screenOnly(built.marks) : built.marks));
    symbols.set(symbol.id, { state, box: built.box, touch, ...(atDimension ? { atDimension: true as const } : {}) });
  }
  const found = [...symbols];
  return {
    marks,
    symbols,
    boxes: found.flatMap(([, s]) => (s.box && (s.state === "ok" || s.state === "changed") ? [s.box] : [])),
    warnings: found.flatMap(([symbol, s]) => {
      const kind = SAID[s.state];
      return kind ? [{ kind, symbol }] : [];
    }),
    pending: found.some(([, s]) => s.state === "pending"),
  };
}
