// The picking side of construction geometry: planes, axes and points that the host registers (setConstructionPickables), each named by the id of
// the timeline step that makes it. Only the picking is here (rays and pixel distances to a few items, pure functions, no three.js, no DOM,
// tested in Node); drawing them is a separate matter (they draw nothing in this module).
//
// What a hit is: `{ kind: "construction", stepId }`, which the host turns into the protocol's ConstructionGeomRef ({ kind: "construction", step }).
// The viewport never asks what an item is made of; it only needs where it is.
import { cameraBasis, type CameraBasis, type Lens, type Ray, type ViewState } from "./camera.ts";
import { planeNormal, type SegmentBuffers } from "./geometry.ts";
import { dot, sub, type Vec3 } from "./math.ts";
import { nearestPoint, nearestSegment, rayPlane, VERTEX_PICK_PX, type PickCandidate } from "./picking.ts";
import type { PlaneFrame } from "./types.ts";

/** A construction point: where it is. */
export interface ConstructionPointItem {
  type: "point";
  /** The id of the timeline step that makes it. */
  stepId: string;
  point: Vec3;
}

/** A construction axis, as the finite piece of its line that can be picked (the host decides how long it is). */
export interface ConstructionAxisItem {
  type: "axis";
  stepId: string;
  from: Vec3;
  to: Vec3;
}

/** A construction plane, as the rectangle of it that can be picked: `frame.origin` is the middle, the half sizes are along `frame.xAxis` and `frame.yAxis` (mm). */
export interface ConstructionPlaneItem {
  type: "plane";
  stepId: string;
  frame: PlaneFrame;
  halfWidth: number;
  halfHeight: number;
}

export type ConstructionPickable = ConstructionPointItem | ConstructionAxisItem | ConstructionPlaneItem;

/** How far from a construction axis (CSS px) the pointer still picks it. Fixed in pixels like every pick distance. */
export const CONSTRUCTION_AXIS_PICK_PX = 6;
/** How far from a construction point (CSS px) the pointer still picks it: that of a body's corner. */
export const CONSTRUCTION_POINT_PICK_PX = VERTEX_PICK_PX;

/** What the pointer is on: the camera, the lens, the ray through the pointer and the pointer itself (CSS px inside the canvas). */
export interface ConstructionPickContext {
  view: ViewState;
  lens: Lens;
  ray: Ray;
  x: number;
  y: number;
  basis?: CameraBasis;
}

/** The nearest construction point, axis and plane under the pointer (each null when none). */
export interface ConstructionCandidates {
  point: PickCandidate | null;
  axis: PickCandidate | null;
  plane: PickCandidate | null;
}

/** Depth of a plane's hit in front of the camera, or null when the ray misses the rectangle (or runs parallel to the plane). */
function planeHit(item: ConstructionPlaneItem, ray: Ray, basis: CameraBasis): { point: Vec3; depth: number } | null {
  const hit = rayPlane(ray, item.frame.origin, planeNormal(item.frame));
  if (!hit) return null;
  const rel = sub(hit.point, item.frame.origin);
  if (Math.abs(dot(rel, item.frame.xAxis)) > item.halfWidth || Math.abs(dot(rel, item.frame.yAxis)) > item.halfHeight) return null;
  return { point: hit.point, depth: dot(sub(hit.point, basis.eye), basis.forward) };
}

/** The one segment of an axis as the segment buffers picking works on. */
function axisBuffers(axis: ConstructionAxisItem): SegmentBuffers {
  return { positions: Float32Array.from([...axis.from, ...axis.to]), distanceStart: new Float32Array(1), distanceEnd: new Float32Array(1), owners: new Uint32Array(1), segmentCount: 1 };
}

const candidate = (stepId: string, point: Vec3, depth: number, distancePx: number): PickCandidate => ({ ref: { kind: "construction", stepId }, point, depth, distancePx });

/** Every construction item under the pointer, each kind nearest first: the points and axes by their distance on the screen, the planes by their depth. */
export function constructionHits(items: readonly ConstructionPickable[], ctx: ConstructionPickContext): { point: PickCandidate[]; axis: PickCandidate[]; plane: PickCandidate[] } {
  const basis = ctx.basis ?? cameraBasis(ctx.view);
  const out = { point: [] as PickCandidate[], axis: [] as PickCandidate[], plane: [] as PickCandidate[] };
  const points = items.filter((i): i is ConstructionPointItem => i.type === "point");
  for (const p of points) {
    const hit = nearestPoint(ctx.view, ctx.lens, Float32Array.from(p.point), ctx.x, ctx.y, CONSTRUCTION_POINT_PICK_PX, basis);
    if (hit) out.point.push(candidate(p.stepId, hit.point, hit.depth, hit.distancePx));
  }
  const axes = items.filter((i): i is ConstructionAxisItem => i.type === "axis");
  for (const a of axes) {
    const hit = nearestSegment(ctx.view, ctx.lens, axisBuffers(a), ctx.x, ctx.y, CONSTRUCTION_AXIS_PICK_PX, basis);
    if (hit) out.axis.push(candidate(a.stepId, hit.point, hit.depth, hit.distancePx));
  }
  for (const p of items) {
    if (p.type !== "plane") continue;
    const hit = planeHit(p, ctx.ray, basis);
    if (hit) out.plane.push(candidate(p.stepId, hit.point, hit.depth, 0));
  }
  out.point.sort((a, b) => a.distancePx - b.distancePx);
  out.axis.sort((a, b) => a.distancePx - b.distancePx);
  out.plane.sort((a, b) => a.depth - b.depth);
  return out;
}

/** The one point, axis and plane a click would take: the nearest of each kind. */
export function constructionCandidates(items: readonly ConstructionPickable[], ctx: ConstructionPickContext): ConstructionCandidates {
  const hits = constructionHits(items, ctx);
  return { point: hits.point[0] ?? null, axis: hits.axis[0] ?? null, plane: hits.plane[0] ?? null };
}
