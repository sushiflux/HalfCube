// Picking math: rays against planes and triangle meshes, closeness of lines on the screen, and the rule that chooses one
// thing out of everything under the pointer. Pure functions (no three.js, no DOM), tested in Node.
//
// Picking uses pixel tolerances for lines, which is fine; it never aligns a point to the grid.
import { cameraBasis, isOrthographic, worldToScreen, type CameraBasis, type Lens, type Ray, type ViewState } from "./camera.ts";
import type { SegmentBuffers } from "./geometry.ts";
import { add, dot, scale, sub, type Bounds, type Vec3 } from "./math.ts";
import type { EntityRef } from "./types.ts";
import type { XyzArray } from "./render-origin.ts";

// --- rays -------------------------------------------------------------------------------------------------------

export interface RayHit {
  /** Distance along the ray (the ray direction has unit length). */
  t: number;
  point: Vec3;
}

export function rayPlane(ray: Ray, planeOrigin: Vec3, planeNormal: Vec3): RayHit | null {
  const denom = dot(ray.dir, planeNormal);
  if (Math.abs(denom) < 1e-12) return null;
  const t = dot(sub(planeOrigin, ray.origin), planeNormal) / denom;
  if (t <= 0) return null;
  return { t, point: add(ray.origin, scale(ray.dir, t)) };
}

/** Slab test of a ray against a box (also true when the ray starts inside). */
export function rayHitsBounds(ray: Ray, b: Bounds): boolean {
  let tMin = 0;
  let tMax = Infinity;
  for (let k = 0; k < 3; k++) {
    const o = ray.origin[k]!, d = ray.dir[k]!;
    if (Math.abs(d) < 1e-15) {
      if (o < b.min[k]! || o > b.max[k]!) return false;
      continue;
    }
    let t0 = (b.min[k]! - o) / d;
    let t1 = (b.max[k]! - o) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tMin = Math.max(tMin, t0);
    tMax = Math.min(tMax, t1);
    if (tMin > tMax) return false;
  }
  return true;
}

/** Moeller-Trumbore, two-sided. Returns the distance along the ray or null. */
export function rayTriangle(ray: Ray, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): number | null {
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const [dx, dy, dz] = ray.dir;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-14) return null;
  const inv = 1 / det;
  const tx = ray.origin[0] - ax, ty = ray.origin[1] - ay, tz = ray.origin[2] - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 0 ? t : null;
}

export interface MeshHit {
  triangle: number;
  t: number;
}

/** The part of a ray that counts: the distances along it from `from` on and before `to`. */
export interface RayRange {
  readonly from: number;
  readonly to: number;
}

export const WHOLE_RAY: RayRange = { from: 0, to: Infinity };

/** The nearest triangle of an indexed mesh the ray meets. Linear in the triangle count; callers test the box first, and a large mesh has a tree (mesh-tree.ts). */
export function rayMesh(ray: Ray, positions: XyzArray, indices: Uint32Array, range: RayRange = WHOLE_RAY): MeshHit | null {
  let best: MeshHit | null = null;
  const triangles = indices.length / 3;
  for (let t = 0; t < triangles; t++) {
    const i0 = indices[t * 3]! * 3, i1 = indices[t * 3 + 1]! * 3, i2 = indices[t * 3 + 2]! * 3;
    const hit = rayTriangle(ray, positions[i0]!, positions[i0 + 1]!, positions[i0 + 2]!, positions[i1]!, positions[i1 + 1]!, positions[i1 + 2]!, positions[i2]!, positions[i2 + 1]!, positions[i2 + 2]!);
    if (hit !== null && hit >= range.from && hit < range.to && (best === null || hit < best.t)) best = { triangle: t, t: hit };
  }
  return best;
}

/** Every triangle of an indexed mesh the ray meets, nearest first (the hits of "Durch auswählen"). Linear in the triangle count. */
export function rayMeshAll(ray: Ray, positions: XyzArray, indices: Uint32Array, range: RayRange = WHOLE_RAY): MeshHit[] {
  const hits: MeshHit[] = [];
  const triangles = indices.length / 3;
  for (let t = 0; t < triangles; t++) {
    const i0 = indices[t * 3]! * 3, i1 = indices[t * 3 + 1]! * 3, i2 = indices[t * 3 + 2]! * 3;
    const hit = rayTriangle(ray, positions[i0]!, positions[i0 + 1]!, positions[i0 + 2]!, positions[i1]!, positions[i1 + 1]!, positions[i1 + 2]!, positions[i2]!, positions[i2 + 1]!, positions[i2 + 2]!);
    if (hit !== null && hit >= range.from && hit < range.to) hits.push({ triangle: t, t: hit });
  }
  return hits.sort((a, b) => a.t - b.t);
}

// --- lines on the screen ----------------------------------------------------------------------------------------

export interface SegmentHit {
  segment: number;
  owner: number;
  /** Pixels between the pointer and the line. */
  distancePx: number;
  /** The nearest point of the line to the pointer, in the world. */
  point: Vec3;
  /** Depth of that point in front of the camera, mm. */
  depth: number;
}

/** Distance from point (px, py) to the segment (x0, y0)-(x1, y1) and the position s (0..1) of the nearest point on it. */
export function pointSegmentDistance2D(px: number, py: number, x0: number, y0: number, x1: number, y1: number): { distance: number; s: number } {
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const s = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / len2));
  return { distance: Math.hypot(px - (x0 + dx * s), py - (y0 + dy * s)), s };
}

const NEAR_DEPTH = 1e-3;

/** Lines closer together than this on the screen (CSS px) lie behind each other: the pointer cannot tell them apart. */
const SAME_PLACE_PX = 0.01;

/**
 * Which of two things the pointer is on, as a sort order: the nearer one on the screen; of two at the same place the one in front. In a standard view of
 * the orthographic projection every edge of a box covers the edge behind it exactly, so without the depth the hidden one could win.
 */
export function byPointer(a: { distancePx: number; depth: number }, b: { distancePx: number; depth: number }): number {
  const apart = a.distancePx - b.distancePx;
  return Math.abs(apart) > SAME_PLACE_PX ? apart : a.depth - b.depth;
}

/** The segment of a buffer closest to the pointer, if one is within `tolerancePx`. Segments behind the camera are cut at its plane. */
export function nearestSegment(view: ViewState, lens: Lens, buffers: SegmentBuffers, px: number, py: number, tolerancePx: number, basis: CameraBasis = cameraBasis(view)): SegmentHit | null {
  let best: SegmentHit | null = null;
  const p = buffers.positions;
  const ortho = isOrthographic(view);
  for (let s = 0; s < buffers.segmentCount; s++) {
    let a: Vec3 = [p[s * 6]!, p[s * 6 + 1]!, p[s * 6 + 2]!];
    let b: Vec3 = [p[s * 6 + 3]!, p[s * 6 + 4]!, p[s * 6 + 5]!];
    const za = dot(sub(a, basis.eye), basis.forward), zb = dot(sub(b, basis.eye), basis.forward);
    if (za < NEAR_DEPTH && zb < NEAR_DEPTH) continue;
    // Cut the part behind the camera away.
    if (za < NEAR_DEPTH) a = add(a, scale(sub(b, a), (NEAR_DEPTH - za) / (zb - za)));
    else if (zb < NEAR_DEPTH) b = add(b, scale(sub(a, b), (NEAR_DEPTH - zb) / (za - zb)));
    const sa = worldToScreen(view, lens, a, basis), sb = worldToScreen(view, lens, b, basis);
    if (!sa || !sb) continue;
    const { distance, s: along } = pointSegmentDistance2D(px, py, sa.x, sa.y, sb.x, sb.y);
    if (distance > tolerancePx) continue;
    if (best !== null && distance > best.distancePx + SAME_PLACE_PX) continue;
    // Position on the screen segment -> position on the 3D segment (perspective-correct; linear in orthographic).
    const t = ortho ? along : along * sa.depth / (sb.depth * (1 - along) + along * sa.depth);
    const point = add(a, scale(sub(b, a), t));
    const hit = { segment: s, owner: buffers.owners[s]!, distancePx: distance, point, depth: sa.depth + (sb.depth - sa.depth) * t };
    if (best === null || byPointer(hit, best) < 0) best = hit;
  }
  return best;
}

/**
 * Every owner (edge or sketch entity) of a buffer that has a segment within `tolerancePx` of the pointer: the nearest segment of each,
 * nearest on the screen first (byPointer). Same projection and clipping as nearestSegment; used for the hit stack of "Durch auswählen".
 */
export function nearOwners(view: ViewState, lens: Lens, buffers: SegmentBuffers, px: number, py: number, tolerancePx: number, basis: CameraBasis = cameraBasis(view)): SegmentHit[] {
  const best = new Map<number, SegmentHit>();
  const p = buffers.positions;
  const ortho = isOrthographic(view);
  for (let s = 0; s < buffers.segmentCount; s++) {
    let a: Vec3 = [p[s * 6]!, p[s * 6 + 1]!, p[s * 6 + 2]!];
    let b: Vec3 = [p[s * 6 + 3]!, p[s * 6 + 4]!, p[s * 6 + 5]!];
    const za = dot(sub(a, basis.eye), basis.forward), zb = dot(sub(b, basis.eye), basis.forward);
    if (za < NEAR_DEPTH && zb < NEAR_DEPTH) continue;
    if (za < NEAR_DEPTH) a = add(a, scale(sub(b, a), (NEAR_DEPTH - za) / (zb - za)));
    else if (zb < NEAR_DEPTH) b = add(b, scale(sub(a, b), (NEAR_DEPTH - zb) / (za - zb)));
    const sa = worldToScreen(view, lens, a, basis), sb = worldToScreen(view, lens, b, basis);
    if (!sa || !sb) continue;
    const { distance, s: along } = pointSegmentDistance2D(px, py, sa.x, sa.y, sb.x, sb.y);
    if (distance > tolerancePx) continue;
    const owner = buffers.owners[s]!;
    const known = best.get(owner);
    if (known && distance > known.distancePx + SAME_PLACE_PX) continue;
    const t = ortho ? along : along * sa.depth / (sb.depth * (1 - along) + along * sa.depth);
    const hit = { segment: s, owner, distancePx: distance, point: add(a, scale(sub(b, a), t)), depth: sa.depth + (sb.depth - sa.depth) * t };
    if (!known || byPointer(hit, known) < 0) best.set(owner, hit);
  }
  return [...best.values()].sort(byPointer);
}

// --- points on the screen ---------------------------------------------------------------------------------------

/**
 * How far from a corner (CSS px) the pointer still picks it. Fixed in pixels, never derived from the zoom (the rule of the snap distances,
 * US8411107B2). A little more than an edge's, so a corner wins where edges meet.
 */
export const VERTEX_PICK_PX = 8;

export interface PointHit {
  /** Index of the point in the buffer (three numbers each). */
  index: number;
  /** Pixels between the pointer and the point. */
  distancePx: number;
  point: Vec3;
  /** Depth of the point in front of the camera, mm. */
  depth: number;
  /** Where the point is on the screen (CSS px inside the canvas): its own line of sight starts there. */
  screen: { x: number; y: number };
}

/** Every point of an xyz buffer within `tolerancePx` of the pointer, nearest on the screen first. Points on or behind the camera plane are skipped. */
export function nearPoints(view: ViewState, lens: Lens, points: XyzArray, px: number, py: number, tolerancePx: number, basis: CameraBasis = cameraBasis(view)): PointHit[] {
  const hits: PointHit[] = [];
  for (let i = 0; i + 2 < points.length; i += 3) {
    const point: Vec3 = [points[i]!, points[i + 1]!, points[i + 2]!];
    if (dot(sub(point, basis.eye), basis.forward) < NEAR_DEPTH) continue;
    const s = worldToScreen(view, lens, point, basis);
    if (!s) continue;
    const distancePx = Math.hypot(px - s.x, py - s.y);
    if (distancePx <= tolerancePx) hits.push({ index: i / 3, distancePx, point, depth: s.depth, screen: { x: s.x, y: s.y } });
  }
  return hits.sort((a, b) => a.distancePx - b.distancePx || a.depth - b.depth);
}

/** The point of an xyz buffer closest to the pointer on the screen, if one is within `tolerancePx`. */
export function nearestPoint(view: ViewState, lens: Lens, points: XyzArray, px: number, py: number, tolerancePx: number, basis: CameraBasis = cameraBasis(view)): PointHit | null {
  return nearPoints(view, lens, points, px, py, tolerancePx, basis)[0] ?? null;
}

// --- choosing one thing -----------------------------------------------------------------------------------------

export interface PickCandidate {
  ref: EntityRef;
  point: Vec3;
  depth: number;
  distancePx: number;
}

export interface PickCandidates {
  /** A corner of a body within the pixel distance of the pointer. */
  vertex?: PickCandidate | null;
  /** The construction point, axis and plane under the pointer (setConstructionPickables). */
  constructionPoint?: PickCandidate | null;
  constructionAxis?: PickCandidate | null;
  constructionPlane?: PickCandidate | null;
  /** A plane of a coordinate system that is drawn now (viewport/coordinate-system-view.ts): it lies on what it marks, so it wins over the face under it. */
  systemPlane?: PickCandidate | null;
  /** A point of a finished sketch within the pixel distance of the pointer (sketch-point.ts); only offered while a host asks for points. */
  sketchPoint?: PickCandidate | null;
  sketch: PickCandidate | null;
  edge: PickCandidate | null;
  /** A pickable profile (a flat fill of the extrude command), if any is under the pointer. */
  profile?: PickCandidate | null;
  face: PickCandidate | null;
  plane: PickCandidate | null;
}

/**
 * Which one of everything under the pointer is picked. Corners of bodies, construction points and sketch points win over everything; then lines (sketch
 * entities, construction axes, then body edges) win over surfaces,
 * as long as nothing solid is in front of them; then a profile (a flat fill: it wins over the face it may lie on and over the
 * origin planes, but not over a solid in front of it); then a face, then the plane (a plane is picked only where nothing else is under the pointer).
 * `epsilon` is the depth tolerance in mm: an edge lies on its face and must not count as hidden by it. `solidDepth` is the
 * depth of the nearest solid under the pointer (also when faces themselves may not be picked, they still hide lines).
 */
export function choosePick(c: PickCandidates, epsilon: number, solidDepth: number = c.face ? c.face.depth : Infinity): PickCandidate | null {
  const visible = (x: PickCandidate | null | undefined): x is PickCandidate => x !== null && x !== undefined && x.depth <= solidDepth + epsilon;
  // A corner (or a construction point) is the most exact thing under the pointer: it wins over the lines that meet in it. A corner is
  // hidden by what is in front of it on ITS line of sight, not the pointer's (the caller has tested that; the pointer may be eight pixels away).
  if (c.vertex) return c.vertex;
  if (visible(c.constructionPoint)) return c.constructionPoint;
  // A sketch point is as exact as a corner: it wins over the sketch lines that meet in it.
  if (visible(c.sketchPoint)) return c.sketchPoint;
  if (visible(c.sketch)) return c.sketch;
  if (visible(c.constructionAxis)) return c.constructionAxis;
  if (visible(c.edge)) return c.edge;
  if (visible(c.profile)) return c.profile;
  // A drawn plane of a coordinate system is not a loose marker: a sketch on it differs from one on the face it lies on (its own origin and axes).
  if (visible(c.systemPlane)) return c.systemPlane;
  // A plane (an origin plane or a construction plane) is a small marker: a face under the pointer wins even where the plane lies in front of it.
  if (c.face) return c.face;
  const cp = c.constructionPlane ?? null;
  return cp && c.plane ? (cp.depth < c.plane.depth ? cp : c.plane) : (cp ?? c.plane);
}
