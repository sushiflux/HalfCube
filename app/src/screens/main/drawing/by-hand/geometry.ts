// Where the pointer lands while something is drawn by hand, which point the arrow keys go to, and what a chain of dimensions will look like before it is made. All
// numbers are mm of paper, y down, unless they say otherwise. Pure functions.
import type { DrawingSheetShape } from "../../../../document/types.ts";
import { snapPoint, SNAP_PIXELS } from "../../../../drawing/by-hand/shapes.ts";
import type { LinearPlace } from "../../../../drawing/dimension.ts";
import type { FlatCurve, FlatPoint } from "../../../../drawing/curves.ts";
import { NEAR } from "../../../../drawing/features.ts";
import { ROW_STEP, TEXT_HEIGHT, rowOffset } from "../../../../drawing/paper.ts";
import type { SceneBox } from "../../../../drawing/types.ts";
import type { ViewPoint } from "../../../../drawing/viewspace.ts";

export interface Snapped {
  readonly point: FlatPoint;
  readonly on: "end" | "middle" | "grid" | "none";
}

const distance = (p: FlatPoint, q: FlatPoint): number => Math.hypot(p.x - q.x, p.y - q.y);

/** The ends and middles of the straight lines the views draw, and the centres of their circles. */
function viewTargets(curves: readonly FlatCurve[]): Snapped[] {
  return curves.flatMap((c): Snapped[] => {
    if (c.kind === "line") return [{ point: c.start, on: "end" }, { point: c.end, on: "end" }, { point: { x: (c.start.x + c.end.x) / 2, y: (c.start.y + c.end.y) / 2 }, on: "middle" }];
    return c.kind === "circle" ? [{ point: c.center, on: "middle" }] : [];
  });
}

/** An end or middle of a shape drawn by hand or of a line of a view within reach of the pointer, else the raster, else where the pointer is. */
export function handSnap(pointer: FlatPoint, shapes: readonly DrawingSheetShape[], curves: readonly FlatCurve[], pixelsPerMm: number, without?: string): Snapped {
  const own = snapPoint(pointer, shapes, pixelsPerMm, without);
  let best: Snapped | undefined = own.on === "end" || own.on === "middle" ? own : undefined;
  const reach = SNAP_PIXELS / pixelsPerMm;
  for (const target of viewTargets(curves)) {
    const away = distance(target.point, pointer);
    if (away <= reach && (!best || away < distance(best.point, pointer))) best = target;
  }
  return best ?? own;
}

/** The point an arrow key goes to from `from`: the nearest one in that direction, preferring those straight ahead. Null when there is none that way. */
export function pointAhead<P extends FlatPoint>(points: readonly P[], from: FlatPoint, way: FlatPoint): P | null {
  let best: { point: P; cost: number } | null = null;
  for (const point of points) {
    const x = point.x - from.x, y = point.y - from.y;
    const ahead = x * way.x + y * way.y, aside = Math.abs(x * way.y - y * way.x);
    if (ahead <= 1e-6 || aside > 3 * ahead) continue;
    const cost = ahead + 2 * aside;
    if (!best || cost < best.cost) best = { point, cost };
  }
  return best?.point ?? null;
}

/** A clicked point with its place in the model: a view that is shortened draws two of them closer together than they are. */
export interface ChainPoint extends FlatPoint {
  readonly at: ViewPoint;
}

/** Where a point lies along the direction, from left to right and from top to bottom as on the paper, in mm of the model. */
const alongOf = (axis: "horizontal" | "vertical") => (p: ChainPoint): number => (axis === "horizontal" ? p.at.u : -p.at.v);

export interface PreviewMeasure {
  /** The ends of the dimension line. */
  readonly from: FlatPoint;
  readonly to: FlatPoint;
  /** The two clicked points it measures. */
  readonly a: FlatPoint;
  readonly b: FlatPoint;
  /** How far the two are apart, in mm of the model. */
  readonly length: number;
}

/**
 * The dimensions a chain (each from one point to the next) or a baseline set (all from the first clicked point, each a row further out) will have, measured along
 * `axis`. Points that lie where an earlier one is in that direction are left out, as when they are made.
 */
export function chainPreview(kind: "chain" | "baseline", points: readonly ChainPoint[], axis: "horizontal" | "vertical", place: LinearPlace, view: SceneBox): PreviewMeasure[] {
  const along = alongOf(axis);
  const distinct = points.filter((p, i) => !points.slice(0, i).some((q) => Math.abs(along(p) - along(q)) < NEAR));
  const first = place.side === "above" || place.side === "left";
  const offset = place.kind === "row" ? rowOffset(place.row) : place.offset;
  const lineAt = (step: number): number => {
    const out = offset + step * ROW_STEP;
    if (axis === "horizontal") return first ? view.y - out : view.y + view.height + out;
    return first ? view.x - out : view.x + view.width + out;
  };
  const made = (a: ChainPoint, b: ChainPoint, step: number): PreviewMeasure => {
    const level = lineAt(step);
    const on = (p: FlatPoint): FlatPoint => (axis === "horizontal" ? { x: p.x, y: level } : { x: level, y: p.y });
    return { from: on(a), to: on(b), a, b, length: Math.abs(along(b) - along(a)) };
  };
  if (kind === "chain") {
    const sorted = [...distinct].sort((p, q) => along(p) - along(q));
    return sorted.slice(1).map((p, i) => made(sorted[i]!, p, 0));
  }
  const [base, ...others] = distinct;
  if (!base) return [];
  return others.sort((p, q) => Math.abs(along(p) - along(base)) - Math.abs(along(q) - along(base))).map((p, i) => made(base, p, i));
}

/** A number of the preview is read on the screen: smaller than this many pixels it is set larger than on the paper, as far as its row has room. */
const READABLE_PX = 10;
/** So far above its dimension line a number of the preview stands, in mm of paper. */
export const PREVIEW_TEXT_GAP = 1;

/**
 * The type size of a number of the preview, in mm of paper: that of the finished dimension, and for a sheet shown small at least what can be read, but never more
 * than the row holds, or it would run into the numbers of the next one. `k`: pixels per mm of paper.
 */
export function previewTextSize(k: number, font: { readonly unitsPerEm: number; readonly capHeight: number }): number {
  const onPaper = (TEXT_HEIGHT * font.unitsPerEm) / font.capHeight;
  return Math.max(onPaper, Math.min(READABLE_PX / k, ROW_STEP - PREVIEW_TEXT_GAP));
}

/** The directions in which at least two of the points differ. */
export const previewAxes = (points: readonly ChainPoint[]): ("horizontal" | "vertical")[] =>
  (["horizontal", "vertical"] as const).filter((axis) => {
    const along = alongOf(axis);
    return points.some((p) => Math.abs(along(p) - along(points[0]!)) >= NEAR);
  });
