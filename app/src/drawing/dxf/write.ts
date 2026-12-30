// One view of a drawing as a DXF file in true size, for laser and CNC: the visible lines without frame, dimensions, hatching and centre lines, the lower left
// corner of what is written at the origin. The result is saved as format "dxf" (files/export-types.ts).
//
// Layers: VISIBLE holds what is cut: sharp edges, the outlines of curved faces, the cut faces of a section and those tangent edges the contour consists of.
// TANGENT (the other edges where faces run into each other) and HIDDEN are written only when asked for; a machine would cut them like any other line.
// Lines, circles and arcs stay exact; ellipses and splines become polylines within 0.01 mm. Pure functions.
import type { DrawingView } from "../../document/types.ts";
import { sanitizeFileName } from "../../export/export-file.ts";
import { EXPORT_FORMATS } from "../../files/export-types.ts";
import type { FlatPoint, ViewLine, ViewLines } from "../curves.ts";
import { entryOf } from "../requests.ts";
import type { ShownBody } from "../types.ts";
import { clean, extentOf, openEnds, pointsOf, type Item, type Shaped } from "./clean.ts";
import { dxfText, type Entity } from "./file.ts";
import { conicPoint, distance, DxfError, FLATTEN_MM, JOIN_MM, MAX_VERTICES, positive, shapesOf, TURN, type DxfProblem } from "./shapes.ts";

/** More curves than the engine answers for a view. */
export const MAX_DXF_CURVES = 100_000;

export interface DxfViewOptions {
  /** Also the hidden lines, on the layer HIDDEN. */
  readonly hidden?: boolean;
  /** Also every edge where two faces run into each other, on the layer TANGENT. */
  readonly tangent?: boolean;
  /** Lines the user removed from the view (omittedFrom). */
  readonly leaveOut?: (line: ViewLine) => boolean;
}

export interface DxfView {
  readonly ok: true;
  readonly bytes: Uint8Array;
  /** Lines, circles, arcs and polylines. */
  readonly entities: number;
  /** Width and height of what is written, in mm. */
  readonly width: number;
  readonly height: number;
  /** Tangent edges that are not in the file. */
  readonly tangentLeftOut: number;
  /** Places where a line on VISIBLE stops without meeting another one: more than 0 means the contour may not be closed. */
  readonly openEnds: number;
}

/** empty: the view has no line to write; tooLarge: more than a file may hold; badGeometry: the lines of the view are broken. */
export type DxfViewResult = DxfView | { readonly ok: false; readonly reason: "empty" | DxfProblem };

/** Which lines of a view the user removed from it, as the sheet leaves them out too (lines.ts, viewStrokes). */
export function omittedFrom(view: Pick<DrawingView, "omitted">, bodies: readonly ShownBody[]): (line: ViewLine) => boolean {
  const wholeBodies = new Set<number>();
  const single = new Set<string>();
  for (const l of view.omitted) {
    const entry = entryOf(l.at, bodies) ?? -1;
    if (l.kind === "body") wholeBodies.add(entry);
    else if (l.kind === "edge") single.add(`${entry} edge ${l.edge}`);
    else single.add(`${entry} outline ${l.face}`);
  }
  return (line) => wholeBodies.has(line.entry) || single.has(`${line.entry} ${line.class === "outline" ? "outline" : "edge"} ${line.name}`);
}

/** The name the save dialog starts with. */
export const dxfFileName = (drawingName: string, viewName: string): string => `${sanitizeFileName(`${drawingName}-${viewName}`)}${EXPORT_FORMATS.dxf.extension}`;

const degrees = (angle: number): number => {
  const value = (positive(angle) * 180) / Math.PI;
  // What would be written as 360 is 0.
  return value > 360 - 5e-10 ? 0 : value;
};

/**
 * An arc through exactly its two shared points. Its ends follow from centre, radius and angles in the program that reads it, so where an end was moved to meet a
 * neighbour, the centre moves onto the middle line between the two ends.
 */
function arcOf(item: Item & { readonly ends: readonly [FlatPoint, FlatPoint] }): Entity | undefined {
  if (item.shape.kind !== "conic") return undefined;
  const { shape, layer, ends: [a, b] } = item;
  let center = shape.center;
  let radius = shape.a;
  if (Math.abs(distance(center, a) - radius) > 1e-7 || Math.abs(distance(center, b) - radius) > 1e-7) {
    const chord = distance(a, b);
    const nx = (a.y - b.y) / chord;
    const ny = (b.x - a.x) / chord;
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const along = (center.x - middle.x) * nx + (center.y - middle.y) * ny;
    const moved = { x: middle.x + along * nx, y: middle.y + along * ny };
    // A tiny gap in an almost whole circle would throw the centre far off: then the arc stays, its ends within JOIN_MM.
    if (distance(moved, center) <= 2 * JOIN_MM) {
      center = moved;
      radius = (distance(moved, a) + distance(moved, b)) / 2;
    }
  }
  return { kind: "arc", layer, center, radius, from: degrees(Math.atan2(a.y - center.y, a.x - center.x)), to: degrees(Math.atan2(b.y - center.y, b.x - center.x)) };
}

function entitiesOf(items: readonly Item[]): Entity[] {
  let vertices = 0;
  return items.map((item): Entity => {
    const { shape, layer } = item;
    if (shape.kind === "segment") return { kind: "line", layer, start: shape.a, end: shape.b };
    if (shape.kind === "conic" && shape.a === shape.b) {
      return item.ends ? arcOf({ ...item, ends: item.ends })! : { kind: "circle", layer, center: shape.center, radius: shape.a };
    }
    const line = pointsOf(item, FLATTEN_MM);
    const closed = shape.kind === "conic" ? !item.ends : line[0] === line[line.length - 1];
    const points = closed ? line.slice(0, -1) : line;
    vertices += points.length;
    if (vertices > MAX_VERTICES) throw new DxfError("tooLarge");
    return { kind: "polyline", layer, points, closed };
  });
}

/** The points that bound an entity. */
function bounds(e: Entity): readonly FlatPoint[] {
  if (e.kind === "line") return [e.start, e.end];
  if (e.kind === "polyline") return e.points;
  const circle = { kind: "conic", center: e.center, mx: 1, my: 0, a: e.radius, b: e.radius, from: 0, sweep: TURN } as const;
  const quarters = [0, 1, 2, 3].map((q) => (q * Math.PI) / 2);
  if (e.kind === "circle") return quarters.map((t) => conicPoint(circle, t));
  const from = (e.from * Math.PI) / 180;
  const sweep = positive(((e.to - e.from) * Math.PI) / 180);
  return [from, from + sweep, ...quarters.filter((t) => positive(t - from) <= sweep)].map((t) => conicPoint(circle, t));
}

function movedBy(e: Entity, to: (p: FlatPoint) => FlatPoint): Entity {
  if (e.kind === "line") return { ...e, start: to(e.start), end: to(e.end) };
  if (e.kind === "polyline") return { ...e, points: e.points.map(to) };
  return { ...e, center: to(e.center) };
}

/**
 * The DXF file of the lines of one view, in mm of the model. A shortened view is given its whole lines, a detail view its lines cut at the circle. The caller asks
 * the user first where `lines.trust` is not "exact" or `lines.leftOut` names bodies.
 */
export function writeViewDxf(lines: Pick<ViewLines, "lines">, options: DxfViewOptions = {}): DxfViewResult {
  if (lines.lines.length > MAX_DXF_CURVES) return { ok: false, reason: "tooLarge" };
  try {
    const shaped: Shaped[] = [];
    for (const line of lines.lines) {
      if ((!line.visible && !options.hidden) || options.leaveOut?.(line)) continue;
      const smooth = line.class === "smooth";
      if (!line.visible && smooth && !options.tangent) continue;
      for (const shape of shapesOf(line.curve)) {
        const tangent = smooth && line.visible;
        shaped.push({ shape, tangent, layer: !line.visible ? 2 : smooth ? 1 : 0 });
      }
    }
    const { items, tangentLeftOut } = clean(shaped, options.tangent === true);
    if (items.length === 0) return { ok: false, reason: "empty" };
    const written = entitiesOf(items);
    const { low, high } = extentOf(written.flatMap(bounds));
    const entities = written.map((e) => movedBy(e, (p) => ({ x: p.x - low.x, y: p.y - low.y })));
    const size = { x: high.x - low.x, y: high.y - low.y };
    const bytes = new TextEncoder().encode(dxfText(entities, size, EXPORT_FORMATS.dxf.maxBytes));
    return { ok: true, bytes, entities: entities.length, width: size.x, height: size.y, tangentLeftOut, openEnds: openEnds(items.filter((i) => i.layer === 0)).length };
  } catch (error) {
    if (error instanceof DxfError) return { ok: false, reason: error.problem };
    throw error;
  }
}
