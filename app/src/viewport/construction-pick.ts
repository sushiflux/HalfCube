// The picking side of construction geometry: planes, axes and points that the host registers (setConstructionPickables), each named by the id of
// the timeline step that makes it. Only the picking is here (rays and pixel distances to a few items, pure functions, no three.js, no DOM,
// tested in Node); drawing them is a separate matter (they draw nothing in this module).
//
// What a hit is: `{ kind: "construction", stepId }`, which the host turns into the protocol's ConstructionGeomRef ({ kind: "construction", step }).
// The viewport never asks what an item is made of; it only needs where it is.
//
// A coordinate system is one step with seven things to pick: each is an item of its own whose id is the step's with the part behind it ("f3:xy"), so
// it is drawn, hovered and selected like any plane, axis or point, and coordinateSystemPartOfRef reads the pick back.
import { cameraBasis, type CameraBasis, type Lens, type Ray, type ViewState } from "./camera.ts";
import { planeNormal, type SegmentBuffers } from "./geometry.ts";
import { add, dot, scale, sub, type Vec3 } from "./math.ts";
import { nearestPoint, nearestSegment, rayPlane, VERTEX_PICK_PX, type PickCandidate } from "./picking.ts";
import { xyzFrom } from "./render-origin.ts";
import type { EntityRef, PlaneFrame } from "./types.ts";

/** A construction point: where it is. */
export interface ConstructionPointItem<Id = string> {
  type: "point";
  /** The id of the timeline step that makes it (for a part of a coordinate system: coordinateSystemPartId). */
  stepId: Id;
  point: Vec3;
  /** The name of a coordinate system, on the item of its origin: the permanent tag of the system in the view (coordinate-system-view.ts). */
  label?: string;
}

/** A construction axis, as the finite piece of its line that can be picked (the host decides how long it is). */
export interface ConstructionAxisItem<Id = string> {
  type: "axis";
  stepId: Id;
  from: Vec3;
  to: Vec3;
}

/** A construction plane, as the rectangle of it that can be picked: `frame.origin` is the middle, the half sizes are along `frame.xAxis` and `frame.yAxis` (mm). */
export interface ConstructionPlaneItem<Id = string> {
  type: "plane";
  stepId: Id;
  frame: PlaneFrame;
  halfWidth: number;
  halfHeight: number;
}

/**
 * A 3D curve (the curve3d step): its pieces as polylines in model coordinates, each from its start to its end, in the curve's order.
 * It is picked like an axis (by its distance on the screen) and drawn by three-curves.ts in the line type "curve3d", not by the datum drawing.
 */
export interface ConstructionCurveItem<Id = string> {
  type: "curve";
  stepId: Id;
  polylines: readonly (readonly Vec3[])[];
  /** One part whose end meets its start: no arrow at an end, the start dot shows where it begins. */
  closed: boolean;
}

export type ConstructionPickable<Id = string> = ConstructionPointItem<Id> | ConstructionAxisItem<Id> | ConstructionPlaneItem<Id> | ConstructionCurveItem<Id>;

// --- the parts of a coordinate system ------------------------------------------------------------------------------------------

/** The seven parts of a coordinate system: its planes, its axes and its origin. */
export const COORDINATE_SYSTEM_PARTS = ["xy", "xz", "yz", "x", "y", "z", "origin"] as const;
export type CoordinateSystemPart = (typeof COORDINATE_SYSTEM_PARTS)[number];

/** The id of a part as a construction pick: the step's id and the part ("f3:xy"). Step ids have no colon. */
export const coordinateSystemPartId = (step: string, part: CoordinateSystemPart): string => `${step}:${part}`;

/**
 * What the document stores for a pick of a part of a coordinate system (GeomRef `coordinateSystem`), or null when the pick is something else. The
 * reserved ids of the origin ("origin:x", viewport/construction.ts) have the same form and name no step, so they are none.
 */
export function coordinateSystemPartOfRef(ref: EntityRef | null): { kind: "coordinateSystem"; step: string; part: CoordinateSystemPart } | null {
  if (ref?.kind !== "construction") return null;
  const at = ref.stepId.indexOf(":");
  if (at <= 0) return null;
  const step = ref.stepId.slice(0, at);
  const part = COORDINATE_SYSTEM_PARTS.find((p) => p === ref.stepId.slice(at + 1));
  return part === undefined || step === "origin" ? null : { kind: "coordinateSystem", step, part };
}

/** A coordinate system in the view: where its origin is and its three unit axes. */
export interface CoordinateSystemAxes {
  origin: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
}

/** How far an axis of a coordinate system runs, in sides of its planes (the proportion of the chosen look: planes 24, axes 46), so its end lies free of the planes. */
export const COORDINATE_SYSTEM_AXIS_REACH = 46 / 24;

/**
 * The seven parts of a coordinate system as items to draw and pick: each plane is the square of side `size` (mm) between its two positive axes, each
 * axis runs from the origin COORDINATE_SYSTEM_AXIS_REACH times as far. `name` is the permanent tag of the system, carried by the origin.
 */
export function coordinateSystemItems(stepId: string, axes: CoordinateSystemAxes, size: number, name?: string): ConstructionPickable[] {
  const { origin, x, y, z } = axes;
  const half = size / 2;
  const plane = (part: "xy" | "xz" | "yz", u: Vec3, v: Vec3): ConstructionPlaneItem => ({
    type: "plane",
    stepId: coordinateSystemPartId(stepId, part),
    frame: { origin: add(origin, scale(add(u, v), half)), xAxis: u, yAxis: v },
    halfWidth: half,
    halfHeight: half,
  });
  const axis = (part: "x" | "y" | "z", direction: Vec3): ConstructionAxisItem => ({ type: "axis", stepId: coordinateSystemPartId(stepId, part), from: origin, to: add(origin, scale(direction, size * COORDINATE_SYSTEM_AXIS_REACH)) });
  const point: ConstructionPointItem = { type: "point", stepId: coordinateSystemPartId(stepId, "origin"), point: origin, ...(name !== undefined ? { label: name } : {}) };
  return [plane("xy", x, y), plane("xz", x, z), plane("yz", y, z), axis("x", x), axis("y", y), axis("z", z), point];
}

// --- picking -------------------------------------------------------------------------------------------------------------------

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

/**
 * The nearest construction point, axis and plane under the pointer (each null when none). A plane of a coordinate system is a candidate of its own
 * (`systemPlane`): it is drawn only while the system is touched or a command asks for planes, and where it is drawn it wins over the face it lies on.
 */
export interface ConstructionCandidates {
  point: PickCandidate | null;
  axis: PickCandidate | null;
  plane: PickCandidate | null;
  systemPlane: PickCandidate | null;
}

/** Depth of a plane's hit in front of the camera, or null when the ray misses the rectangle (or runs parallel to the plane). */
export function planeHit(item: ConstructionPlaneItem, ray: Ray, basis: CameraBasis): { point: Vec3; depth: number } | null {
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

/** The segments of a curve's polylines as the segment buffers picking works on. */
export function curveBuffers(curve: ConstructionCurveItem): SegmentBuffers {
  const positions: number[] = [];
  for (const line of curve.polylines) for (let i = 0; i + 1 < line.length; i += 1) positions.push(...line[i]!, ...line[i + 1]!);
  const segmentCount = positions.length / 6;
  return { positions: Float32Array.from(positions), distanceStart: new Float32Array(segmentCount), distanceEnd: new Float32Array(segmentCount), owners: new Uint32Array(segmentCount), segmentCount };
}

const candidate = (stepId: string, point: Vec3, depth: number, distancePx: number): PickCandidate => ({ ref: { kind: "construction", stepId }, point, depth, distancePx });

/** Every construction item under the pointer, each kind nearest first: the points and axes by their distance on the screen, the planes by their depth. */
export function constructionHits(items: readonly ConstructionPickable[], ctx: ConstructionPickContext): { point: PickCandidate[]; axis: PickCandidate[]; plane: PickCandidate[]; systemPlane: PickCandidate[] } {
  const basis = ctx.basis ?? cameraBasis(ctx.view);
  const out = { point: [] as PickCandidate[], axis: [] as PickCandidate[], plane: [] as PickCandidate[], systemPlane: [] as PickCandidate[] };
  const points = items.filter((i): i is ConstructionPointItem => i.type === "point");
  for (const p of points) {
    const hit = nearestPoint(ctx.view, ctx.lens, xyzFrom(p.point), ctx.x, ctx.y, CONSTRUCTION_POINT_PICK_PX, basis);
    if (hit) out.point.push(candidate(p.stepId, hit.point, hit.depth, hit.distancePx));
  }
  const axes = items.filter((i): i is ConstructionAxisItem => i.type === "axis");
  for (const a of axes) {
    const hit = nearestSegment(ctx.view, ctx.lens, axisBuffers(a), ctx.x, ctx.y, CONSTRUCTION_AXIS_PICK_PX, basis);
    if (hit) out.axis.push(candidate(a.stepId, hit.point, hit.depth, hit.distancePx));
  }
  // A 3D curve is a line on the screen like an axis: it competes with the axes by its distance from the pointer.
  for (const c of items) {
    if (c.type !== "curve") continue;
    const hit = nearestSegment(ctx.view, ctx.lens, curveBuffers(c), ctx.x, ctx.y, CONSTRUCTION_AXIS_PICK_PX, basis);
    if (hit) out.axis.push(candidate(c.stepId, hit.point, hit.depth, hit.distancePx));
  }
  for (const p of items) {
    if (p.type !== "plane") continue;
    const hit = planeHit(p, ctx.ray, basis);
    if (!hit) continue;
    (coordinateSystemPartOfRef({ kind: "construction", stepId: p.stepId }) ? out.systemPlane : out.plane).push(candidate(p.stepId, hit.point, hit.depth, 0));
  }
  out.point.sort((a, b) => a.distancePx - b.distancePx);
  out.axis.sort((a, b) => a.distancePx - b.distancePx);
  out.plane.sort((a, b) => a.depth - b.depth);
  out.systemPlane.sort((a, b) => a.depth - b.depth);
  return out;
}

/** The one point, axis and plane a click would take: the nearest of each kind. */
export function constructionCandidates(items: readonly ConstructionPickable[], ctx: ConstructionPickContext): ConstructionCandidates {
  const hits = constructionHits(items, ctx);
  return { point: hits.point[0] ?? null, axis: hits.axis[0] ?? null, plane: hits.plane[0] ?? null, systemPlane: hits.systemPlane[0] ?? null };
}
