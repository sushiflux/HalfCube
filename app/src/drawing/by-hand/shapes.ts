// Lines, rectangles and circles drawn freely on the paper. They belong to nothing on the sheet and follow no part. All numbers are mm of paper, y down. Pure functions.
import type { DrawingPoint, DrawingSheetShape } from "../../document/types.ts";
import { MAX_DRAWING_PAPER_MM } from "../../engine/generated/protocol.ts";
import type { FlatCurve, FlatPoint } from "../curves.ts";
import { boxCurves, lineCurve, stroke } from "../marks.ts";
import { LINE_WIDTHS, type SceneOwner, type SceneStroke } from "../types.ts";

export type ShapeKind = DrawingSheetShape["kind"];
export interface ShapeStyle {
  readonly wide?: boolean | undefined;
  readonly dashed?: boolean | undefined;
}

/** A shape that still needs its id from the document counter. */
export type NewShape = DrawingSheetShape extends infer S ? (S extends DrawingSheetShape ? Omit<S, "id"> : never) : never;

/** How near the pointer has to come to a point or the grid to snap to it, in pixels of the screen: the same at every zoom. */
export const SNAP_PIXELS = 8;
/** The raster on the paper the pointer snaps to, in mm. */
export const GRID_MM = 5;
/** The strokes and gaps of a dashed shape, in mm. */
export const SHAPE_DASH = [2, 1.1] as const;

const round = (n: number): number => Math.round(n * 100) / 100;
const rounded = (p: DrawingPoint): DrawingPoint => ({ x: round(p.x), y: round(p.y) });
const onPaper = (p: DrawingPoint): boolean => Math.abs(p.x) <= MAX_DRAWING_PAPER_MM && Math.abs(p.y) <= MAX_DRAWING_PAPER_MM;

/** The same limits as the document has for a stored shape. */
function sound<S extends NewShape>(shape: S): S | null {
  if (shape.kind === "circle") return onPaper(shape.centre) && shape.radius > 0 && shape.radius <= MAX_DRAWING_PAPER_MM ? shape : null;
  const { a, b } = shape;
  const wide = a.x !== b.x, high = a.y !== b.y;
  return onPaper(a) && onPaper(b) && (shape.kind === "line" ? wide || high : wide && high) ? shape : null;
}

/**
 * The shape between two clicks: the ends of a line, opposite corners of a rectangle, the centre of a circle and a point on it. Null when it has no size or leaves what
 * a document can hold.
 */
export function makeShape(kind: ShapeKind, from: DrawingPoint, to: DrawingPoint, style: ShapeStyle = {}): NewShape | null {
  const look = { ...(style.wide ? { wide: true as const } : {}), ...(style.dashed ? { dashed: true as const } : {}) };
  if (kind === "circle") return sound({ kind, centre: rounded(from), radius: round(Math.hypot(to.x - from.x, to.y - from.y)), ...look });
  return sound({ kind, a: rounded(from), b: rounded(to), ...look });
}

/** Moved by a way on the paper; null when it would leave what a document can hold. */
export function moveShape<S extends NewShape>(shape: S, by: DrawingPoint): S | null {
  const move = (p: DrawingPoint): DrawingPoint => rounded({ x: p.x + by.x, y: p.y + by.y });
  const it: NewShape = shape;
  return sound(it.kind === "circle" ? { ...shape, centre: move(it.centre) } : { ...shape, a: move(it.a), b: move(it.b) });
}

/** The points a chosen shape is dragged at: both ends of a line, the four corners of a rectangle, the centre of a circle and four points on it. */
export function shapeHandles(shape: NewShape): FlatPoint[] {
  if (shape.kind === "circle") {
    const { x, y } = shape.centre, r = shape.radius;
    return [{ x, y }, { x: x + r, y }, { x, y: y - r }, { x: x - r, y }, { x, y: y + r }];
  }
  const { a, b } = shape;
  return shape.kind === "line" ? [{ ...a }, { ...b }] : [{ ...a }, { x: b.x, y: a.y }, { ...b }, { x: a.x, y: b.y }];
}

/** The shape with the handle of this place in shapeHandles dragged to `to`; null when nothing would be left of it. */
export function dragShape<S extends NewShape>(shape: S, handle: number, to: DrawingPoint): S | null {
  const p = rounded(to);
  const it: NewShape = shape;
  if (it.kind === "circle") {
    if (handle === 0) return moveShape(shape, { x: p.x - it.centre.x, y: p.y - it.centre.y });
    return sound({ ...shape, radius: round(Math.hypot(p.x - it.centre.x, p.y - it.centre.y)) });
  }
  if (it.kind === "line") return sound({ ...shape, ...(handle === 0 ? { a: p } : { b: p }) });
  // The corner that is dragged takes its own x and y with it; the opposite one stays.
  const a = { x: handle === 0 || handle === 3 ? p.x : it.a.x, y: handle === 0 || handle === 1 ? p.y : it.a.y };
  const b = { x: handle === 1 || handle === 2 ? p.x : it.b.x, y: handle === 2 || handle === 3 ? p.y : it.b.y };
  return sound({ ...shape, a, b });
}

export interface SnapTarget {
  readonly point: FlatPoint;
  readonly kind: "end" | "middle";
}

const between = (p: DrawingPoint, q: DrawingPoint): FlatPoint => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });

/** The ends and middles of the shapes; `without`: the shape that is being drawn or dragged. */
export function snapTargets(shapes: readonly DrawingSheetShape[], without?: string): SnapTarget[] {
  return shapes.flatMap((shape): SnapTarget[] => {
    if (shape.id === without) return [];
    if (shape.kind === "circle") return [{ point: shape.centre, kind: "middle" }];
    const corners = shapeHandles(shape);
    const ends: SnapTarget[] = corners.map((point) => ({ point, kind: "end" }));
    if (shape.kind === "line") return [...ends, { point: between(shape.a, shape.b), kind: "middle" }];
    return [...ends, ...corners.map((c, i): SnapTarget => ({ point: between(c, corners[(i + 1) % 4]!), kind: "middle" })), { point: between(shape.a, shape.b), kind: "middle" }];
  });
}

/** Where a click lands: on the nearest end or middle within reach, else on the raster within reach, else where the pointer is. */
export function snapPoint(pointer: FlatPoint, shapes: readonly DrawingSheetShape[], pixelsPerMm: number, without?: string): { readonly point: FlatPoint; readonly on: SnapTarget["kind"] | "grid" | "none" } {
  const reach = SNAP_PIXELS / pixelsPerMm;
  const away = (p: FlatPoint): number => Math.hypot(p.x - pointer.x, p.y - pointer.y);
  let best: SnapTarget | undefined;
  for (const target of snapTargets(shapes, without)) if (away(target.point) <= reach && (!best || away(target.point) < away(best.point))) best = target;
  if (best) return { point: best.point, on: best.kind };
  const grid = { x: Math.round(pointer.x / GRID_MM) * GRID_MM, y: Math.round(pointer.y / GRID_MM) * GRID_MM };
  return away(grid) <= reach ? { point: grid, on: "grid" } : { point: pointer, on: "none" };
}

export function shapeCurves(shape: NewShape): FlatCurve[] {
  if (shape.kind === "circle") return [{ kind: "circle", center: shape.centre, radius: shape.radius }];
  const { a, b } = shape;
  if (shape.kind === "line") return [lineCurve(a.x, a.y, b.x, b.y)];
  return boxCurves({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) });
}

export const shapeStroke = (owner: SceneOwner, shape: NewShape): SceneStroke =>
  stroke(owner, shapeCurves(shape), shape.wide ? LINE_WIDTHS.edge : LINE_WIDTHS.thin, shape.dashed ? SHAPE_DASH : undefined);
