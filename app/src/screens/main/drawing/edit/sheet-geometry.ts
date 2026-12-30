// What editing on the sheet needs from a finished scene: the edges of the views that can be picked, what a pick measures, where a new dimension stands for a
// click, and where a dragged line or view goes. All in mm of paper unless said otherwise. Pure functions, so every handhold is tested without a page.
import type { DrawingAnchor, DrawingBodyRef, DrawingDimension, DrawingDimensionPlace, DrawingPoint, DrawingSheet, DrawingView } from "../../../../document/types.ts";
import { isDerivedKind, isPlainView, type ProjectionMethod } from "../../../../document/drawings.ts";
import type { BodyEdge, BodyVertex, DrawingShape, OccurrencePlace } from "../../../../engine/generated/protocol.ts";
import { arcPlaceAt, firstArcPlace, isLinearPlace, leaderTo, offsetOfPlace, orientationOf, paperView, snapLinePlace, touchPoint, type LinearPlace, type PaperView, type Side } from "../../../../drawing/dimension.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { alignedAxis } from "../../../../drawing/layout.ts";
import { FIRST_ROW, ROW_STEP, SNAP, SNAP_LEAST_OFFSET, rowOffset } from "../../../../drawing/paper.ts";
import type { FlatCurve, FlatPoint, SheetInput, SheetScene, ShownBody } from "../../../../drawing/types.ts";
import { basisOf, toView, type MeasuredGeometry, type MeasuredView, type ViewPoint } from "../../../../drawing/viewspace.ts";
import { basisOfView, takesDimensions } from "../../../../drawing/view-basis.ts";
import { anchorOfCut, measuredByCut } from "./cut-edges.ts";

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** A view as it lies on the paper of this scene, or null while it has no lines. Of a shortened one where places of the model are drawn. */
export function viewOnPaper(scene: SheetScene, input: SheetInput, view: string): PaperView | null {
  const own = input.sheet.views.find((v) => v.id === view);
  if (own && (isDerivedKind(own.kind) || own.shorten)) return frameOf(input, scene, view)?.papers.model ?? null;
  const box = scene.views.get(view);
  const lines = input.answers.views.get(view);
  if (!box || !lines?.box) return null;
  const width = lines.box.maxU - lines.box.minU;
  const height = lines.box.maxV - lines.box.minV;
  const factor = width > 1e-9 ? box.width / width : height > 1e-9 ? box.height / height : 1;
  return paperView(lines.box, box.x, box.y, factor);
}

// ------------------------------------------------------------------------------------------------ edges

/** A visible line of a view: an edge of a body, one outline line of a curved face, or in a section a line where a face was cut. Its pieces belong together. */
export interface PaperEdge {
  readonly key: string;
  readonly view: string;
  readonly entry: number;
  readonly name: string;
  readonly outline: boolean;
  /** The line of a cut: `name` is that of the face that was cut there, never of an edge. */
  readonly cut?: true;
  /** Of a line of a cut a dimension can hang on: how its face lies there (cut-edges.ts). Absent: not known, or not exactly at the line. */
  readonly exact?: { readonly kind: "flat" | "slanted" | "round" | "wall"; readonly side?: "low" | "high" };
  readonly curves: readonly FlatCurve[];
}

/** Which line of the paper a piece of an outline or of a cut lies on: a round face has one at each side, and each is picked by itself. */
function lineOf(c: FlatCurve): string {
  const n = (value: number) => Math.round(value * 10) / 10 + 0;
  if (c.kind === "arc" || c.kind === "circle") return `${n(c.center.x)} ${n(c.center.y)} ${n(c.radius)}`;
  if (c.kind !== "line") return "";
  const dx = c.end.x - c.start.x, dy = c.end.y - c.start.y;
  const length = Math.hypot(dx, dy) || 1;
  // The same direction whichever way round the piece was drawn.
  const turn = dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0) ? -1 : 1;
  const x = (dx / length) * turn, y = (dy / length) * turn;
  return `${n(x * 100)} ${n(y * 100)} ${n(c.start.y * x - c.start.x * y)}`;
}

export function edgesOfScene(scene: SheetScene): PaperEdge[] {
  const found = new Map<string, { edge: Omit<PaperEdge, "curves">; curves: FlatCurve[] }>();
  for (const mark of scene.marks) {
    const owner = mark.owner;
    if (mark.kind !== "stroke" || mark.dash !== undefined || owner.kind !== "line") continue;
    for (const curve of mark.curves) {
      const key = `${owner.view} ${owner.entry} ${owner.outline ? `o ${lineOf(curve)}` : owner.cut ? `c ${lineOf(curve)}` : "e"} ${owner.name}`;
      let at = found.get(key);
      if (!at) found.set(key, (at = { edge: { key, view: owner.view, entry: owner.entry, name: owner.name, outline: owner.outline, ...(owner.cut ? { cut: true as const } : {}) }, curves: [] }));
      at.curves.push(curve);
    }
  }
  return [...found.values()].map(({ edge, curves }) => ({ ...edge, curves }));
}

/** The views that take no dimensions (a pictorial one): "Maß" and "Neu anhängen" offer no edges there. */
export const viewsWithoutDimensions = (views: readonly DrawingView[]): string[] => views.filter((v) => !takesDimensions(v, views)).map((v) => v.id);

/** How a view looks at the model, for measuring in it; "pictorial" where nothing can be measured. */
export function looksOf(views: readonly DrawingView[], id: string): MeasuredView {
  const view = views.find((v) => v.id === id);
  return (view && takesDimensions(view, views) ? basisOfView(view, views) : null) ?? "pictorial";
}

export type EdgeShape = "straight" | "circle" | "arc" | "other";

const TURN = 2 * Math.PI;

/** How far an arc runs on the paper, where an arc without `clockwise` runs counter-clockwise for the eye. */
function sweepOf(c: Extract<FlatCurve, { kind: "arc" }>): number {
  const a = Math.atan2(c.start.y - c.center.y, c.start.x - c.center.x);
  const b = Math.atan2(c.end.y - c.center.y, c.end.x - c.center.x);
  let sweep = (c.clockwise ? b - a : a - b) % TURN;
  if (sweep <= 1e-9) sweep += TURN;
  return sweep;
}

/** `curve`: what the edge of the body is, so that a circle seen from the side still counts as one. */
export function edgeShape(edge: PaperEdge, curve: BodyEdge["curve"]): EdgeShape {
  const kinds = new Set(edge.curves.map((c) => c.kind));
  if (kinds.has("circle")) return "circle";
  if (kinds.size === 1 && kinds.has("arc")) {
    const total = edge.curves.reduce((n, c) => n + (c.kind === "arc" ? sweepOf(c) : 0), 0);
    return total >= TURN - 0.05 ? "circle" : "arc";
  }
  if (kinds.size === 1 && kinds.has("line")) return curve === "circle" ? "circle" : "straight";
  return "other";
}

/** The middle of an edge on the paper, for the order the keyboard walks them in. */
export function edgeMiddle(edge: PaperEdge): FlatPoint {
  const points = edge.curves.flatMap((c): FlatPoint[] =>
    c.kind === "line" ? [c.start, c.end] : c.kind === "circle" || c.kind === "arc" || c.kind === "ellipse" || c.kind === "ellipseArc" ? [c.center] : c.kind === "spline" ? [...c.poles] : [c.at],
  );
  const n = points.length || 1;
  return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n };
}

// ------------------------------------------------------------------------------------------------ what a pick measures

/** A body as the model has it, for the corners an edge ends in. */
export interface PickBody {
  readonly id: string;
  readonly edges: readonly BodyEdge[];
  readonly vertices?: readonly BodyVertex[] | undefined;
  /** The points the edges run through, in the coordinates of the body. */
  readonly mesh?: { readonly edgePoints: ArrayLike<number> } | undefined;
}

export interface PickContext {
  readonly views: readonly DrawingView[];
  readonly shown: readonly (ShownBody & { readonly place?: OccurrencePlace | undefined })[];
  readonly bodies: readonly PickBody[];
  readonly edges: readonly PaperEdge[];
  readonly paper: (view: string) => PaperView | null;
}

export const refOf = (body: ShownBody): DrawingBodyRef => ({ body: body.body, ...(body.path.length > 0 ? { path: [...body.path] } : {}) });

export function bodyEdgeOf(edge: PaperEdge, context: Pick<PickContext, "shown" | "bodies">): BodyEdge | undefined {
  if (edge.cut) return undefined;
  const shown = context.shown[edge.entry];
  const body = shown && context.bodies.find((b) => b.id === shown.body);
  return body?.edges.find((e) => e.name === edge.name || e.refName === edge.name);
}

/** Which outline of a round face this is: the one at the lower or the higher value of the direction measured across it. */
function outlineSide(edge: PaperEdge, context: PickContext): "low" | "high" {
  const line = edge.curves.find((c) => c.kind === "line");
  const upright = !line || Math.abs(line.start.x - line.end.x) <= Math.abs(line.start.y - line.end.y);
  const at = (e: PaperEdge) => (upright ? edgeMiddle(e).x : edgeMiddle(e).y);
  const others = context.edges.filter((e) => e.view === edge.view && e.entry === edge.entry && e.name === edge.name && e.outline && e.key !== edge.key);
  const paper = context.paper(edge.view);
  const middle = others.length > 0 ? (at(edge) + others.reduce((n, e) => n + at(e), 0) / others.length) / 2 : paper ? (upright ? paper.x + paper.width / 2 : paper.y + paper.height / 2) : 0;
  // Paper y runs down and the value of the view up.
  return upright ? (at(edge) < middle ? "low" : "high") : at(edge) > middle ? "low" : "high";
}

/**
 * The side of a picked outline against the axis of its round face, as the model names it: exact also when this is the only line of the face that is seen
 * (a rounded corner, or the other line is hidden). `shape` is what the anchor was found to be.
 */
export function sidedAnchor(anchor: DrawingAnchor, edge: PaperEdge, shape: DrawingShape | undefined, looks: MeasuredView, paper: PaperView): DrawingAnchor {
  const line = edge.curves.find((c) => c.kind === "line");
  if (anchor.kind !== "face" || !anchor.side || !edge.outline || shape?.kind !== "cylinder" || !line) return anchor;
  const on = toView(typeof looks === "string" ? basisOf(looks) : looks, shape.at);
  const axis = paper.at(on.u, on.v);
  const upright = Math.abs(line.start.x - line.end.x) <= Math.abs(line.start.y - line.end.y);
  // Paper y runs down and the value of the view up.
  return { ...anchor, side: (upright ? line.start.x < axis.x : line.start.y > axis.y) ? "low" : "high" };
}

export function anchorOfEdge(edge: PaperEdge, context: PickContext): DrawingAnchor | null {
  const shown = context.shown[edge.entry];
  if (!shown) return null;
  if (edge.cut) return anchorOfCut(edge, context.shown);
  return edge.outline ? { kind: "face", at: refOf(shown), face: edge.name, side: outlineSide(edge, context) } : { kind: "edge", at: refOf(shown), edge: edge.name };
}

const rotate = (q: OccurrencePlace["turn"], p: { x: number; y: number; z: number }): { x: number; y: number; z: number } => {
  const tx = 2 * (q.y * p.z - q.z * p.y), ty = 2 * (q.z * p.x - q.x * p.z), tz = 2 * (q.x * p.y - q.y * p.x);
  return { x: p.x + q.w * tx + (q.y * tz - q.z * ty), y: p.y + q.w * ty + (q.z * tx - q.x * tz), z: p.z + q.w * tz + (q.x * ty - q.y * tx) };
};

/** A corner of a body as a view shows it: its place in the model, in the coordinates of the view, and on the paper. */
export interface Corner {
  readonly name: string;
  readonly at: ViewPoint;
  readonly on: FlatPoint;
}

/**
 * The two corners the picked edge itself ends in, never a corner of another edge that only lies at the same place of the picture. Null when the edge does not end
 * in two corners of the body. Left to right and top to bottom in the view: the same pick always gives the same dimension.
 */
export function cornersOf(edge: PaperEdge, context: PickContext): [Corner, Corner] | null {
  const shown = context.shown[edge.entry];
  const view = context.views.find((v) => v.id === edge.view);
  const paper = context.paper(edge.view);
  const body = shown && context.bodies.find((b) => b.id === shown.body);
  const own = bodyEdgeOf(edge, context);
  const points = body?.mesh?.edgePoints;
  if (!shown || !view || !isPlainView(view) || !paper || !body?.vertices || !own || !points || own.pointCount < 2) return null;
  const basis = basisOf(view.kind);
  const corners = [own.pointStart, own.pointStart + own.pointCount - 1].map((i) => {
    const end = { x: points[3 * i]!, y: points[3 * i + 1]!, z: points[3 * i + 2]! };
    // The points of the edges are single precision: as close as that allows.
    const near = Math.max(1e-3, Math.hypot(end.x, end.y, end.z) * 1e-6);
    const vertex = body.vertices!.find((v) => Math.hypot(v.point.x - end.x, v.point.y - end.y, v.point.z - end.z) <= near);
    if (!vertex) return null;
    let p = vertex.point;
    if (shown.place) {
      const turned = rotate(shown.place.turn, p);
      p = { x: turned.x + shown.place.move.x, y: turned.y + shown.place.move.y, z: turned.z + shown.place.move.z };
    }
    const at = toView(basis, p);
    return { name: vertex.refName ?? vertex.name, at, on: paper.at(at.u, at.v) };
  });
  const [a, b] = corners;
  if (!a || !b || a.name === b.name) return null;
  const inOrder = a.on.x - b.on.x < -1e-6 || (Math.abs(a.on.x - b.on.x) <= 1e-6 && a.on.y <= b.on.y);
  return inOrder ? [a, b] : [b, a];
}

/** `needs`: nothing is measured by this one alone, a second line has to be picked. */
export type Picked =
  | { readonly kind: DrawingDimension["kind"]; readonly a: DrawingAnchor; readonly b?: DrawingAnchor | undefined }
  | { readonly refused: "noCorners" | "noSize" }
  | { readonly needs: "second" };

/**
 * What one or two picked edges measure: one straight edge its length (between its two corners), one circle its diameter, one arc its radius, two edges their
 * distance. Which of them it is follows from the picks alone.
 */
/** Lines closer than this to each other run the same way. */
const LEAST_CROSSING = Math.sin((0.1 * Math.PI) / 180);

function crossing(first: PaperEdge, second: PaperEdge, context: PickContext): boolean {
  const way = (edge: PaperEdge): FlatPoint | null => {
    if (edgeShape(edge, bodyEdgeOf(edge, context)?.curve) !== "straight") return null;
    const line = edge.curves.find((c) => c.kind === "line");
    if (line?.kind !== "line") return null;
    const x = line.end.x - line.start.x, y = line.end.y - line.start.y;
    const length = Math.hypot(x, y);
    return length > 0 ? { x: x / length, y: y / length } : null;
  };
  const a = way(first), b = way(second);
  return a !== null && b !== null && Math.abs(a.x * b.y - a.y * b.x) > LEAST_CROSSING;
}

export function measuredBy(picks: readonly PaperEdge[], context: PickContext): Picked {
  const [first, second] = picks;
  if (!first) return { refused: "noSize" };
  if (second) {
    const a = anchorOfEdge(first, context), b = anchorOfEdge(second, context);
    // Two straight lines that do not run the same way take an angle, two parallel ones their distance.
    return a && b ? { kind: crossing(first, second, context) ? "angle" : "distance", a, b } : { refused: "noSize" };
  }
  if (first.cut) return measuredByCut(first, context.edges, context.shown);
  const shown = context.shown[first.entry];
  const shape = edgeShape(first, bodyEdgeOf(first, context)?.curve);
  if (first.outline) {
    // One outline of a round face: its diameter.
    return shown ? { kind: "diameter", a: { kind: "face", at: refOf(shown), face: first.name } } : { refused: "noSize" };
  }
  if (shape === "circle" || shape === "arc") {
    const a = anchorOfEdge(first, context);
    return a ? { kind: shape === "circle" ? "diameter" : "radius", a } : { refused: "noSize" };
  }
  if (!shown || shape !== "straight") return { refused: "noSize" };
  const corners = cornersOf(first, context);
  // In a section or detail the corners of an edge may lie outside the picture: only its distance to something is measured there.
  const view = context.views.find((v) => v.id === first.view);
  if (!corners) return view && isDerivedKind(view.kind) ? { needs: "second" } : { refused: "noCorners" };
  const [from, to] = corners;
  const at = refOf(shown);
  return { kind: "distance", a: { kind: "vertex", at, vertex: from.name }, b: { kind: "vertex", at, vertex: to.name } };
}

/** Whether one new hole is enough for an ordinate dimension: the place it counts from is still there and stays. */
export const keepsOrigin = (old: DrawingDimension | undefined, answers: Pick<SheetInput["answers"], "anchors">): boolean => !!old?.ordinate && answers.anchors.get(old.id)?.a.state === "ok";

/**
 * What a dimension hangs on from now on, from the picks for it; null: it needs a second one. `kept`: keepsOrigin. One pick is enough for a dimension with one place, for one
 * between the two corners of a straight edge, and for the hole of an ordinate dimension.
 */
export function reattachedBy(old: DrawingDimension | undefined, picks: number, measured: Extract<Picked, { kind: string }>, kept: boolean): Extract<Picked, { kind: string }> | null {
  if (picks > 1 || old?.b === undefined) return measured;
  if (old.ordinate) return kept && !measured.b ? { kind: old.kind, a: old.a, b: measured.a } : null;
  return old.a.kind === "vertex" && measured.b ? measured : null;
}

// ------------------------------------------------------------------------------------------------ where a dimension goes

const SIDE_WAY: Readonly<Record<Side, FlatPoint>> = { above: { x: 0, y: -1 }, below: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** The normal of a slanted dimension line on this side, and how far from its first end the outline of the view reaches in that way. */
function slanted(geometry: Extract<MeasuredGeometry, { kind: "linear" }>, view: PaperView, side: Side): { a: FlatPoint; n: FlatPoint; reach: number } {
  const a = view.at(geometry.a.u, geometry.a.v), b = view.at(geometry.b.u, geometry.b.v);
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const way = SIDE_WAY[side];
  const turn = -d.y * way.x + d.x * way.y < 0 ? -1 : 1;
  const n = { x: -d.y * turn, y: d.x * turn };
  const reach = Math.max(...([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map(([i, k]) => (view.x + i * view.width - a.x) * n.x + (view.y + k * view.height - a.y) * n.y));
  return { a, n, reach };
}

/** A line through exactly this point of the paper: no snapping, the dimension stays where it was clicked. */
function linePlaceAt(geometry: Extract<MeasuredGeometry, { kind: "linear" }>, view: PaperView, p: FlatPoint): LinearPlace {
  const orientation = orientationOf(geometry);
  if (orientation === "slanted") {
    const sides: readonly Side[] = Math.abs(geometry.direction.u) >= Math.abs(geometry.direction.v) ? ["above", "below"] : ["left", "right"];
    const best = sides
      .map((side) => ({ side, at: slanted(geometry, view, side) }))
      .map(({ side, at }) => ({ side, out: (p.x - at.a.x) * at.n.x + (p.y - at.a.y) * at.n.y, reach: at.reach }))
      .sort((x, y) => y.out - x.out)[0]!;
    return { kind: "line", side: best.side, offset: round1(best.out - best.reach) };
  }
  const horizontal = orientation === "horizontal";
  const value = horizontal ? p.y : p.x;
  const low = horizontal ? view.y : view.x;
  const high = low + (horizontal ? view.height : view.width);
  const first = value < (low + high) / 2;
  const side: Side = horizontal ? (first ? "above" : "below") : first ? "left" : "right";
  return { kind: "line", side, offset: round1(first ? low - value : value - high) };
}

/**
 * The way to the text from the nearer of two places. It says by its direction which of them it starts at, so it never leads from one towards the other: for a pointer
 * between them the text stands straight beside the nearer one.
 */
function leaderToSide(one: FlatPoint, other: FlatPoint, p: FlatPoint): DrawingPoint {
  const far = (at: FlatPoint): number => Math.hypot(p.x - at.x, p.y - at.y);
  const [from, away] = far(one) <= far(other) ? [one, other] : [other, one];
  const apart = Math.hypot(from.x - away.x, from.y - away.y), out = { x: (from.x - away.x) / apart, y: (from.y - away.y) / apart };
  const inwards = Math.min(0, (p.x - from.x) * out.x + (p.y - from.y) * out.y - LEAST_OUT);
  return leaderTo(from, { x: p.x - inwards * out.x, y: p.y - inwards * out.y });
}

/** So far out a text stands at least, in mm: enough to tell the side after rounding. */
const LEAST_OUT = 0.1;

/** The way from the touched point of a round shape to the text at the pointer; the point touched follows the direction of the text. */
function leaderAt(geometry: Exclude<MeasuredGeometry, { kind: "linear" }>, view: PaperView, p: FlatPoint): DrawingPoint {
  if (geometry.kind === "spot" && geometry.other) return leaderToSide(view.at(geometry.u, geometry.v), view.at(geometry.other.u, geometry.other.v), p);
  const centre = view.at(geometry.u, geometry.v);
  let to = leaderTo(centre, p);
  for (let i = 0; i < 2; i++) to = leaderTo(touchPoint(view, geometry, to), p);
  return to;
}

export function placeAt(geometry: MeasuredGeometry, view: PaperView, p: FlatPoint): DrawingDimensionPlace {
  if (geometry.kind === "angle") return arcPlaceAt(view, geometry, p);
  return geometry.kind === "linear" ? linePlaceAt(geometry, view, p) : { kind: "leader", to: leaderAt(geometry, view, p) };
}

/** Where a new dimension stands before the pointer says otherwise: in the first row below or left of its view, or a short leader. */
export function firstPlace(geometry: MeasuredGeometry): DrawingDimensionPlace {
  if (geometry.kind === "angle") return firstArcPlace;
  if (geometry.kind !== "linear") return { kind: "leader", to: { x: 8, y: -8 } };
  const vertical = Math.abs(geometry.direction.v) > Math.abs(geometry.direction.u);
  return { kind: "row", side: vertical ? "left" : "below", row: 0 };
}

// ------------------------------------------------------------------------------------------------ dragging a dimension

export const isHorizontal = (d: DrawingDimension, geometry: MeasuredGeometry | undefined): boolean =>
  geometry?.kind === "linear" ? orientationOf(geometry) === "horizontal" : d.axis ? d.axis === "horizontal" : isLinearPlace(d.place) && (d.place.side === "above" || d.place.side === "below");

/** The other dimension lines of the same view and direction: the only lines a dragged one snaps to besides the fixed rows. */
export function linesBeside(sheet: DrawingSheet, dimension: DrawingDimension, horizontal: boolean): LinearPlace[] {
  return sheet.dimensions.flatMap((d) => {
    if (d.id === dimension.id || d.view !== dimension.view || !isLinearPlace(d.place)) return [];
    return (d.place.side === "above" || d.place.side === "below") === horizontal ? [d.place] : [];
  });
}

export interface LineDrag {
  readonly view: PaperView;
  readonly geometry: MeasuredGeometry | undefined;
  /** How far the pointer moved on the paper. */
  readonly delta: FlatPoint;
  readonly others: readonly LinearPlace[];
}

/** The line follows the pointer by as much as it moved, wherever it was grabbed, and snaps to a fixed row or to one other line of its side. */
export function draggedLine(dimension: DrawingDimension, place: LinearPlace, { view, geometry, delta, others }: LineDrag): LinearPlace {
  if (geometry?.kind === "linear" && orientationOf(geometry) === "slanted") {
    const { n } = slanted(geometry, view, place.side);
    let offset = Math.max(SNAP_LEAST_OFFSET, offsetOfPlace(place) + delta.x * n.x + delta.y * n.y);
    const row = Math.round((offset - FIRST_ROW) / ROW_STEP);
    if (row >= 0 && Math.abs(rowOffset(row) - offset) < SNAP) return { kind: "row", side: place.side, row };
    offset = round1(offset);
    return { kind: "line", side: place.side, offset };
  }
  const horizontal = isHorizontal(dimension, geometry);
  const offset = offsetOfPlace(place);
  const first = place.side === "above" || place.side === "left";
  const at = horizontal ? (first ? view.y - offset : view.y + view.height + offset) : first ? view.x - offset : view.x + view.width + offset;
  const pointer = horizontal ? { x: 0, y: at + delta.y } : { x: at + delta.x, y: 0 };
  return snapLinePlace(view, horizontal, pointer, others);
}

/** Which end the text goes to when it does not fit between the arrows: the one the pointer is nearer to along the line. */
export function textEndFor(geometry: MeasuredGeometry | undefined, view: PaperView, pointer: FlatPoint): "a" | "b" | undefined {
  if (geometry?.kind !== "linear") return undefined;
  const a = view.at(geometry.a.u, geometry.a.v), b = view.at(geometry.b.u, geometry.b.v);
  return Math.hypot(pointer.x - a.x, pointer.y - a.y) < Math.hypot(pointer.x - b.x, pointer.y - b.y) ? "a" : "b";
}

const KEY_WAYS: Readonly<Record<string, FlatPoint>> = { ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 } };

export const arrowWay = (key: string): FlatPoint | undefined => KEY_WAYS[key];

/**
 * An arrow key on a chosen dimension: across its line one fixed row farther from or nearer to the view, along it the text to that end; a leader moves its text
 * by 1 mm (10 with Shift).
 */
export function keyedPlace(
  dimension: DrawingDimension,
  geometry: MeasuredGeometry | undefined,
  view: PaperView | null,
  key: string,
  far: boolean,
): { place?: DrawingDimensionPlace; textAt?: "a" | "b" } | null {
  const way = KEY_WAYS[key];
  if (!way) return null;
  const place = dimension.place;
  if (place.kind === "leader") {
    const by = far ? 10 : 1;
    return { place: { kind: "leader", to: { x: round1(place.to.x + way.x * by), y: round1(place.to.y + way.y * by) } } };
  }
  if (!isLinearPlace(place)) return null;
  const across = place.side === "above" || place.side === "below" ? way.y : way.x;
  if (across === 0) {
    const end = view ? textEndFor(geometry, view, endProbe(geometry, view, way)) : undefined;
    return end ? { textAt: end } : null;
  }
  const outwards = place.side === "above" || place.side === "left" ? -across : across;
  const offset = offsetOfPlace(place);
  const rows = (offset - FIRST_ROW) / ROW_STEP;
  const row = outwards > 0 ? Math.floor(rows + 1 + 1e-6) : Math.ceil(rows - 1 - 1e-6);
  return { place: { kind: "row", side: place.side, row: Math.max(0, row) } };
}

/** A point far beyond the line in this way, to tell which of its ends lies that way. */
function endProbe(geometry: MeasuredGeometry | undefined, view: PaperView, way: FlatPoint): FlatPoint {
  const from = geometry?.kind === "linear" ? view.at(geometry.a.u, geometry.a.v) : { x: view.x, y: view.y };
  return { x: from.x + way.x * 10_000, y: from.y + way.y * 10_000 };
}

// ------------------------------------------------------------------------------------------------ moving a view

/** The views that stand beside this one, directly or over others. */
export function besideOf(views: readonly DrawingView[], id: string): DrawingView[] {
  const out: DrawingView[] = [];
  const seen = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const view of views) {
      if (seen.has(view.id) || view.from === undefined || !seen.has(view.from)) continue;
      seen.add(view.id);
      out.push(view);
      grew = true;
    }
  }
  return out;
}

export interface ViewMove {
  readonly view: string;
  readonly place: DrawingPoint;
  readonly along?: { view: string; place: DrawingPoint }[];
}

/**
 * The view moved by `delta`: a view beside another one only along the line between the two; the views beside it that have a place of their own go along, the others
 * follow by themselves. `scene` is the sheet before the move.
 */
export function movedView(sheet: DrawingSheet, scene: SheetScene, projection: ProjectionMethod, id: string, delta: FlatPoint): ViewMove | null {
  const view = sheet.views.find((v) => v.id === id);
  const box = scene.views.get(id);
  if (!view || !box) return null;
  const base = view.from === undefined ? undefined : sheet.views.find((v) => v.id === view.from);
  const axis = base && isPlainView(base) && isPlainView(view) ? alignedAxis(base.kind, view.kind, projection) : null;
  const by = { x: axis === "y" ? 0 : delta.x, y: axis === "x" ? 0 : delta.y };
  const moved = (p: DrawingPoint): DrawingPoint => ({ x: round1(p.x + by.x), y: round1(p.y + by.y) });
  const along = besideOf(sheet.views, id).flatMap((v) => (v.place ? [{ view: v.id, place: moved(v.place) }] : []));
  return { view: id, place: moved({ x: box.x + box.width / 2, y: box.y + box.height / 2 }), ...(along.length > 0 ? { along } : {}) };
}

export function sheetWithViewMoved(sheet: DrawingSheet, move: ViewMove): DrawingSheet {
  const places = new Map([[move.view, move.place], ...(move.along ?? []).map((a) => [a.view, a.place] as const)]);
  return { ...sheet, views: sheet.views.map((v) => (places.has(v.id) ? { ...v, place: places.get(v.id)! } : v)) };
}
