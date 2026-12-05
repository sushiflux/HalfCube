// From a drag in the 3D view to the region it selects, and how the frame looks meanwhile. Pure functions (tested in Node); the rules of
// inside and touching are the ones of viewport/region-select.ts, this file only turns the pointer path into a region.
import type { MessageKey } from "../../i18n/types.ts";
import { lassoRegion, paintRegion, rectRegion, type Region } from "../../viewport/region-select.ts";
import type { Vec2 } from "../../viewport/types.ts";
import type { SelectTool } from "./select-bar-model.ts";

/** The path of the pointer so far: where it was pressed and every point since (the first point is the start). */
export interface DragPath {
  tool: SelectTool;
  points: readonly Vec2[];
}

/** A point is added only when the pointer moved at least this far (CSS px): a freehand loop of a slow hand stays small. */
const MIN_STEP_PX = 2;

export function startPath(tool: SelectTool, start: Vec2): DragPath {
  return { tool, points: [start] };
}

/** The path with the new pointer position. A frame needs only its two ends; the other tools keep the whole way. */
export function extendPath(path: DragPath, point: Vec2): DragPath {
  const first = path.points[0]!;
  if (path.tool === "window") return { tool: path.tool, points: [first, point] };
  const last = path.points[path.points.length - 1]!;
  if (Math.hypot(point[0] - last[0], point[1] - last[1]) < MIN_STEP_PX) return path;
  return { tool: path.tool, points: [...path.points, point] };
}

/** A finger paints with a bigger brush than a mouse: it covers what it hides. */
export function brushRadiusFor(radius: number, pointerType: string): number {
  return pointerType === "touch" ? Math.round(radius * 1.5) : radius;
}

/** The region of a path: a frame from the first to the last point, a lasso through all points, a brush stroke of `radius`. Null while it has no area. */
export function regionOf(path: DragPath, radius: number): Region | null {
  const first = path.points[0]!;
  const last = path.points[path.points.length - 1]!;
  switch (path.tool) {
    case "window": return rectRegion(first, last);
    case "freehand": return lassoRegion(path.points);
    case "paint": return paintRegion(path.points, radius);
  }
}

/** How the frame is drawn: "enclose" (solid line, light fill: only what is entirely inside) or "touch" (dashed, hatched: also what it touches). */
export type FrameLook = "enclose" | "touch";

export function frameLook(region: Region | null): FrameLook {
  if (!region) return "enclose";
  if (region.kind === "paint") return "touch";
  return region.mode === "touching" ? "touch" : "enclose";
}

/** The words of the tag next to the pointer: the tool, the direction and what it means. */
export function tagKey(tool: SelectTool, look: FrameLook): MessageKey {
  if (tool === "window") return look === "touch" ? "main.select.tagWindowLeft" : "main.select.tagWindowRight";
  if (tool === "freehand") return look === "touch" ? "main.select.tagFreeCounter" : "main.select.tagFreeClockwise";
  return "main.select.tagPaint";
}

/** SVG path data of a polyline (points rounded to a tenth of a pixel). */
export function polylineD(points: readonly Vec2[], close = false): string {
  if (points.length === 0) return "";
  const body = points.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  return close ? `${body} Z` : body;
}

/** The widest the tag next to the pointer gets before its text wraps. */
export const TAG_MAX_WIDTH = 460;
const TAG_EDGE = 8;

/**
 * Where the tag next to the pointer goes in a view of `size`: right of the pointer, or left of it when the right side has less
 * than the full width and the left one has more; below, or above when below has less than `needHeight` and above has more.
 * `maxWidth` is the room of the chosen side (at most TAG_MAX_WIDTH), so a long result wraps inside the view instead of leaving it.
 */
export function tagPlacement(
  point: Vec2,
  size: { width: number; height: number },
  margin: number,
  needHeight = 90,
): { anchorRight: boolean; anchorBottom: boolean; maxWidth: number } {
  if (size.width <= 0 || size.height <= 0) return { anchorRight: false, anchorBottom: false, maxWidth: TAG_MAX_WIDTH };
  const roomRight = size.width - point[0] - margin - TAG_EDGE;
  const roomLeft = point[0] - margin - TAG_EDGE;
  const anchorRight = roomRight < TAG_MAX_WIDTH && roomLeft > roomRight;
  const roomBelow = size.height - point[1] - margin - TAG_EDGE;
  const roomAbove = point[1] - margin - TAG_EDGE;
  const anchorBottom = roomBelow < needHeight && roomAbove > roomBelow;
  return { anchorRight, anchorBottom, maxWidth: Math.max(120, Math.min(TAG_MAX_WIDTH, anchorRight ? roomLeft : roomRight)) };
}
