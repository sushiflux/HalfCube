// Geometry preparation for the viewport: sketch entities to polylines, polylines to line segments with dash distances,
// the face-to-triangle index, the grid lattice. Pure functions on plain numbers and typed arrays (no three.js).
import { cameraBasis, isOrthographic, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { boundsCorners, boundsOfPositions, dot, emptyBounds, isEmptyBounds, sub, unionBounds, type Bounds, type Vec3 } from "./math.ts";
import type { LineKind } from "./style.ts";
import type { BodyData, BodyEdges, PlaneFrame, PlaneId, SketchData, SketchGeometry, Vec2 } from "./types.ts";
import { xyzFor, xyzLike, type XyzArray } from "./render-origin.ts";

// --- planes -----------------------------------------------------------------------------------------------------

/** The origin planes as frames. Normals: XY +Z, XZ -Y (towards the viewer of the front view), YZ +X. */
export function originPlaneFrame(id: PlaneId): PlaneFrame {
  switch (id) {
    case "xy": return { origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0] };
    case "xz": return { origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 0, 1] };
    case "yz": return { origin: [0, 0, 0], xAxis: [0, 1, 0], yAxis: [0, 0, 1] };
  }
}

export function planeNormal(frame: PlaneFrame): Vec3 {
  const a = frame.xAxis, b = frame.yAxis;
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function planeToWorld(frame: PlaneFrame, p: Vec2): Vec3 {
  const { origin, xAxis, yAxis } = frame;
  return [origin[0] + xAxis[0] * p[0] + yAxis[0] * p[1], origin[1] + xAxis[1] * p[0] + yAxis[1] * p[1], origin[2] + xAxis[2] * p[0] + yAxis[2] * p[1]];
}

// --- sketch entities to polylines -------------------------------------------------------------------------------

/** Largest angle between two neighbouring points of an arc, radians (about 2.8 degrees, so a circle has 128 segments). */
const MAX_ARC_STEP = (2 * Math.PI) / 128;

/** How far a drawn arc may be off the true one on the screen: the chord error (sagitta) of one segment, CSS pixels. */
export const ARC_TOLERANCE_PX = 0.25;
/** Bounds of the subdivision of a full turn: tiny circles keep a round outline, huge zooms do not build millions of points. */
export const MIN_ARC_STEPS_PER_TURN = 16;
export const MAX_ARC_STEPS_PER_TURN = 4096;

/**
 * Number of segments for an arc of `radiusPx` screen pixels over `sweep` radians so that no segment is more than `tolerancePx` off
 * the arc: one segment of angle a has the chord error r (1 - cos(a / 2)), so a = 2 acos(1 - tol / r).
 */
export function arcSteps(radiusPx: number, sweep: number, tolerancePx = ARC_TOLERANCE_PX): number {
  const turns = Math.abs(sweep) / (Math.PI * 2);
  const min = Math.max(2, Math.ceil(MIN_ARC_STEPS_PER_TURN * turns));
  const max = Math.max(min, Math.ceil(MAX_ARC_STEPS_PER_TURN * turns));
  if (!(radiusPx > tolerancePx)) return min;
  const step = 2 * Math.acos(1 - tolerancePx / radiusPx);
  return Math.min(max, Math.max(min, Math.ceil(Math.abs(sweep) / step)));
}

/** The largest chord error (CSS px) of an arc of `radiusPx` pixels split into `steps` equal segments over `sweep` radians. */
export function arcChordErrorPx(radiusPx: number, sweep: number, steps: number): number {
  return radiusPx * (1 - Math.cos(Math.abs(sweep) / steps / 2));
}

/**
 * Arcs are tessellated for a pixel scale that is a power of two (level L: 2^L px per mm), never below the scale they are seen at,
 * so they stay within ARC_TOLERANCE_PX. The level changes when the zoom passes it (finer at once) or drops more than two levels below it
 * (a zoom out by a factor of four or more): orbiting and small zoom steps do not re-tessellate, and nothing flips back and forth at a boundary.
 */
export function arcLevelFor(pxPerMm: number): number {
  return Math.ceil(Math.log2(Math.max(pxPerMm, 1e-9)));
}

export function nextArcLevel(current: number | null, pxPerMm: number): number {
  const need = arcLevelFor(pxPerMm);
  if (current === null || need > current || need < current - 2) return need;
  return current;
}

export const arcScaleOfLevel = (level: number): number => 2 ** level;

/**
 * Points along a counter-clockwise arc from `start` to `end`, both ends included. With `pxPerMm` (the pixel scale the arc is seen at,
 * see arcScaleOfLevel) the subdivision follows the screen-space error (arcSteps); without it a circle has 128 segments.
 */
export function tessellateArc(center: Vec2, radius: number, start: number, end: number, pxPerMm?: number): Vec2[] {
  let sweep = end - start;
  // A counter-clockwise arc always has a positive sweep up to a full turn.
  if (sweep <= 0) sweep += Math.PI * 2 * Math.ceil((-sweep + 1e-12) / (Math.PI * 2));
  if (sweep > Math.PI * 2) sweep = Math.PI * 2;
  const steps = pxPerMm === undefined ? Math.max(2, Math.ceil(sweep / MAX_ARC_STEP)) : arcSteps(Math.abs(radius) * pxPerMm, sweep);
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = start + (sweep * i) / steps;
    out.push([center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)]);
  }
  return out;
}

/**
 * The largest pixel scale (CSS px per mm) at which a part of the box `bounds` is seen: in perspective the scale at its corner nearest to the
 * eye (but never nearer than a twentieth of the view distance, the near plane), in orthographic the same everywhere. What arcs inside the
 * box are tessellated for.
 */
export function largestPixelScale(view: ViewState, lens: Lens, bounds: Bounds): number {
  if (isOrthographic(view) || isEmptyBounds(bounds)) return pixelsPerWorldAt(view, lens, view.distance);
  const basis = cameraBasis(view);
  let nearest = Infinity;
  for (const c of boundsCorners(bounds)) nearest = Math.min(nearest, dot(sub(c, basis.eye), basis.forward));
  return pixelsPerWorldAt(view, lens, Math.max(nearest, view.distance * 0.05));
}

/** One entity as a 2D polyline (a closed shape repeats its first point at the end); arcs follow `pxPerMm` (see tessellateArc). */
export function entityPolyline(g: SketchGeometry, pxPerMm?: number): Vec2[] {
  switch (g.type) {
    case "line": return [g.a, g.b];
    case "circle": return tessellateArc(g.center, g.radius, 0, Math.PI * 2, pxPerMm);
    case "arc": return tessellateArc(g.center, g.radius, g.start, g.end, pxPerMm);
    case "polyline": return g.closed && g.points.length > 2 ? [...g.points, g.points[0]!] : [...g.points];
  }
}

// --- polylines to line segments ---------------------------------------------------------------------------------

/** Line segments for the line renderer. Six floats per segment; dash distances restart at every polyline. */
export interface SegmentBuffers {
  /** x0 y0 z0 x1 y1 z1 per segment, world mm: float64 when a point lies far from the origin (render-origin.ts XyzArray). */
  positions: XyzArray;
  /** Length along its polyline at the start and at the end of each segment, mm: the dash phase. */
  distanceStart: Float32Array;
  distanceEnd: Float32Array;
  /** The owner (an entity id or an edge id) of each segment. */
  owners: Uint32Array;
  segmentCount: number;
}

export interface Polyline {
  owner: number;
  /** xyz triples. */
  points: readonly Vec3[];
}

export function buildSegments(polylines: readonly Polyline[]): SegmentBuffers {
  let count = 0;
  let reach = 0;
  for (const p of polylines) {
    count += Math.max(0, p.points.length - 1);
    for (const q of p.points) reach = Math.max(reach, Math.abs(q[0]), Math.abs(q[1]), Math.abs(q[2]));
  }
  const positions = xyzFor(count * 6, reach);
  const distanceStart = new Float32Array(count);
  const distanceEnd = new Float32Array(count);
  const owners = new Uint32Array(count);
  let s = 0;
  for (const poly of polylines) {
    let dist = 0;
    for (let i = 0; i + 1 < poly.points.length; i++) {
      const a = poly.points[i]!, b = poly.points[i + 1]!;
      positions.set(a, s * 6);
      positions.set(b, s * 6 + 3);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      distanceStart[s] = dist;
      distanceEnd[s] = dist + len;
      owners[s] = poly.owner;
      dist += len;
      s++;
    }
  }
  return { positions, distanceStart, distanceEnd, owners, segmentCount: count };
}

/** True when a sketch has curves whose subdivision depends on the zoom. */
export const sketchHasArcs = (sketch: SketchData): boolean => sketch.entities.some((e) => e.geometry.type === "circle" || e.geometry.type === "arc");

/**
 * The box around the circles and arcs of a sketch (each as its full circle), in world coordinates; empty without any. The zoom level of
 * their tessellation is taken from this box, not from the whole sketch, so a long line reaching towards the eye does not refine them.
 */
export function sketchArcBounds(sketch: SketchData): Bounds {
  let b = emptyBounds();
  for (const e of sketch.entities) {
    const g = e.geometry;
    if (g.type !== "circle" && g.type !== "arc") continue;
    const r = Math.abs(g.radius);
    for (const du of [-r, r]) for (const dv of [-r, r]) b = unionBounds(b, boundsOfPositions(planeToWorld(sketch.plane, [g.center[0] + du, g.center[1] + dv])));
  }
  return b;
}

/** The segments of a sketch, one group per line kind (every kind is drawn with its own colour, weight and dashes); arcs follow `pxPerMm`. */
export function sketchSegments(sketch: SketchData, pxPerMm?: number): Map<LineKind, SegmentBuffers> {
  const byKind = new Map<LineKind, Polyline[]>();
  for (const e of sketch.entities) {
    const points = entityPolyline(e.geometry, pxPerMm).map((p) => planeToWorld(sketch.plane, p));
    const list = byKind.get(e.kind) ?? [];
    list.push({ owner: e.id, points });
    byKind.set(e.kind, list);
  }
  const out = new Map<LineKind, SegmentBuffers>();
  for (const [kind, polylines] of byKind) out.set(kind, buildSegments(polylines));
  return out;
}

/** The edge polylines of a body as segments; the owner of a segment is its edge id. */
export function bodyEdgeSegments(edges: BodyEdges): SegmentBuffers {
  const polylines: Polyline[] = [];
  for (let i = 0; i < edges.ids.length; i++) {
    const from = edges.offsets[i]!, to = edges.offsets[i + 1]!;
    const points: Vec3[] = [];
    for (let v = from; v < to; v++) points.push([edges.positions[v * 3]!, edges.positions[v * 3 + 1]!, edges.positions[v * 3 + 2]!]);
    polylines.push({ owner: edges.ids[i]!, points });
  }
  return buildSegments(polylines);
}

/** Positions of the segments of one owner only (an edge or a sketch entity), for its highlight. */
export function segmentsOfOwner(buffers: SegmentBuffers, owner: number): XyzArray {
  const picked: number[] = [];
  for (let s = 0; s < buffers.segmentCount; s++) {
    if (buffers.owners[s] !== owner) continue;
    for (let k = 0; k < 6; k++) picked.push(buffers.positions[s * 6 + k]!);
  }
  const out = xyzLike(buffers.positions, picked.length);
  out.set(picked);
  return out;
}

export function segmentBounds(buffers: SegmentBuffers): Bounds {
  return buffers.segmentCount === 0 ? emptyBounds() : boundsOfPositions(buffers.positions);
}

// --- bodies -----------------------------------------------------------------------------------------------------

/** Triangle numbers of every face, built once per body from the per-triangle face ids (counting sort). */
export function buildFaceIndex(faceIds: ArrayLike<number>): Map<number, Uint32Array> {
  const counts = new Map<number, number>();
  for (let t = 0; t < faceIds.length; t++) counts.set(faceIds[t]!, (counts.get(faceIds[t]!) ?? 0) + 1);
  const lists = new Map<number, Uint32Array>();
  const fill = new Map<number, number>();
  for (const [id, n] of counts) {
    lists.set(id, new Uint32Array(n));
    fill.set(id, 0);
  }
  for (let t = 0; t < faceIds.length; t++) {
    const id = faceIds[t]!;
    const at = fill.get(id)!;
    lists.get(id)![at] = t;
    fill.set(id, at + 1);
  }
  return lists;
}

/** A non-indexed copy of the given triangles (positions and normals), for drawing a highlight over a face. */
export function copyTriangles(body: Pick<BodyData, "positions" | "normals" | "indices">, triangles: Uint32Array): { positions: XyzArray; normals: Float32Array } {
  // The copy keeps the precision of the body: float64 model coordinates stay float64 (render-origin.ts).
  const positions = xyzLike(body.positions, triangles.length * 9);
  const normals = new Float32Array(triangles.length * 9);
  for (let i = 0; i < triangles.length; i++) {
    for (let k = 0; k < 3; k++) {
      const v = body.indices[triangles[i]! * 3 + k]!;
      for (let c = 0; c < 3; c++) {
        positions[i * 9 + k * 3 + c] = body.positions[v * 3 + c]!;
        normals[i * 9 + k * 3 + c] = body.normals[v * 3 + c]!;
      }
    }
  }
  return { positions, normals };
}

/** Bounds of the listed triangles. */
export function trianglesBounds(body: Pick<BodyData, "positions" | "indices">, triangles: Uint32Array): Bounds {
  let b = emptyBounds();
  for (let i = 0; i < triangles.length; i++) {
    for (let k = 0; k < 3; k++) {
      const v = body.indices[triangles[i]! * 3 + k]!;
      b = unionBounds(b, { min: [body.positions[v * 3]!, body.positions[v * 3 + 1]!, body.positions[v * 3 + 2]!], max: [body.positions[v * 3]!, body.positions[v * 3 + 1]!, body.positions[v * 3 + 2]!] });
    }
  }
  return b;
}

export function bodyBounds(body: Pick<BodyData, "positions">): Bounds {
  return body.positions.length === 0 ? emptyBounds() : boundsOfPositions(body.positions);
}

/** Checks the sizes of a body's arrays; returns a message for the first problem or null. */
const sameNumbers = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Whether two bodies are drawn from the same buffers: the very same arrays for the triangles (the bodies of a part at two places have them), and the same edges. */
export function sameBodyMesh(a: BodyData, b: BodyData): boolean {
  if (a.positions !== b.positions || a.normals !== b.normals || a.indices !== b.indices || a.faceIds !== b.faceIds || a.mesh !== b.mesh) return false;
  if (!a.edges || !b.edges) return a.edges === b.edges;
  // The points come with the mesh; which of them belong to which edge is put together anew for every record.
  return a.edges.positions === b.edges.positions && sameNumbers(a.edges.offsets, b.edges.offsets) && sameNumbers(a.edges.ids, b.edges.ids);
}

/**
 * Whether two records of a body are drawn with the same buffers (sameBodyMesh; a body that did not change comes with the arrays it had) and the same colour. What
 * else a record says (its opacity, its component, its corners, where it is placed) can change without anything being made again.
 */
export const sameBodyShape = (a: BodyData, b: BodyData): boolean => a.id === b.id && a.color === b.color && sameBodyMesh(a, b);

/** For every body of a new list the one of the old list that can stay as it is drawn, or null. No old one is named twice. */
export function keptBodies<T extends { readonly data: BodyData }>(old: readonly T[], next: readonly BodyData[]): (T | null)[] {
  const free = new Map(old.map((b) => [b.data.id, b]));
  return next.map((data) => {
    const known = free.get(data.id);
    if (!known || !sameBodyShape(known.data, data)) return null;
    free.delete(data.id);
    return known;
  });
}

export function validateBody(b: BodyData): string | null {
  if (b.positions.length % 3 !== 0) return `Body ${b.id}: positions has ${b.positions.length} values, not a multiple of 3.`;
  if (b.normals.length !== b.positions.length) return `Body ${b.id}: normals has ${b.normals.length} values, positions ${b.positions.length}.`;
  if (b.indices.length % 3 !== 0) return `Body ${b.id}: indices has ${b.indices.length} values, not a multiple of 3.`;
  if (b.faceIds.length !== b.indices.length / 3) return `Body ${b.id}: faceIds has ${b.faceIds.length} entries for ${b.indices.length / 3} triangles.`;
  const vertexCount = b.positions.length / 3;
  for (let i = 0; i < b.indices.length; i++) if (b.indices[i]! >= vertexCount) return `Body ${b.id}: index ${i} points at vertex ${b.indices[i]}, but there are only ${vertexCount}.`;
  if (b.vertices && b.vertices.length % 3 !== 0) return `Body ${b.id}: vertices has ${b.vertices.length} values, not a multiple of 3.`;
  if (b.edges) {
    const e = b.edges;
    if (e.offsets.length !== e.ids.length + 1) return `Body ${b.id}: edges.offsets has ${e.offsets.length} entries for ${e.ids.length} edges (needs one more than ids).`;
    if (e.positions.length % 3 !== 0) return `Body ${b.id}: edges.positions has ${e.positions.length} values, not a multiple of 3.`;
    if ((e.offsets[e.offsets.length - 1] ?? 0) * 3 > e.positions.length) return `Body ${b.id}: edges.offsets reaches past the end of edges.positions.`;
  }
  return null;
}
