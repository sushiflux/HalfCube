// The cut of a section on the display mesh, in plain arithmetic (no three.js, tested in Node): which side of the plane is hidden, the outline the plane cuts
// out of a body, and what is left of a body for picking. The GPU hides the same side with a clipping plane (three-section.ts); "what lies in the frame" works on
// the meshes made here and "what is under the pointer" on the same plane and outline (pick-solid.ts), so what is hidden can be neither hovered nor selected.
//
// A point within the tolerance of the plane counts as hidden. So a body that only touches the plane from the hidden side leaves nothing, and a body that
// touches it from the shown side is closed there by the outline of the material just behind the plane.
import type { SegmentBuffers } from "./geometry.ts";
import { add, boundsCenter, cross, dot, isEmptyBounds, normalize, scale, sub, type Bounds, type Vec3 } from "./math.ts";
import { fillOutline } from "./section-cap.ts";
import { xyzFrom, xyzLike, type XyzArray } from "./render-origin.ts";
import type { AnalysisSection, BodyData, Triangle } from "./types.ts";

/** A plane of a section: the side the unit normal points to is hidden. */
export interface CutPlane {
  readonly point: Vec3;
  readonly normal: Vec3;
}

/** Whether a section cuts a body: one it names, or one the document does not have yet where it takes those in. */
export const sectionCuts = (section: Pick<AnalysisSection, "bodies" | "leaves">, bodyId: string): boolean =>
  section.bodies.includes(bodyId) || (section.leaves !== undefined && !section.leaves.includes(bodyId));

/** The two directions in the plane that the outline is written in: unit vectors with u x v = normal. v points up as far as the plane allows, so the hatching keeps its direction. */
export function planeAxes(normal: Vec3): { u: Vec3; v: Vec3 } {
  const flat = Math.hypot(normal[0], normal[1]) < 1e-6;
  const u: Vec3 = flat ? [1, 0, 0] : normalize([-normal[1], normal[0], 0]);
  return { u, v: normalize(cross(normal, u)) };
}

/** How far from the plane a point of a mesh still lies on it (mm): the coordinates are single precision, so it grows with their size. */
export function cutTolerance(bounds: Bounds): number {
  if (isEmptyBounds(bounds)) return 1e-6;
  let largest = 0;
  for (let k = 0; k < 3; k++) largest = Math.max(largest, Math.abs(bounds.min[k]!), Math.abs(bounds.max[k]!));
  return 1e-6 + largest * 4e-7;
}

/** Where a box lies: all of it on the shown side, all of it on the hidden side, or on both. */
export function sideOfBounds(bounds: Bounds, plane: CutPlane, tolerance: number): "shown" | "hidden" | "cut" {
  if (isEmptyBounds(bounds)) return "shown";
  let lo = 0, hi = 0;
  for (let k = 0; k < 3; k++) {
    const a = (bounds.min[k]! - plane.point[k]!) * plane.normal[k]!, b = (bounds.max[k]! - plane.point[k]!) * plane.normal[k]!;
    lo += Math.min(a, b);
    hi += Math.max(a, b);
  }
  return hi < -tolerance ? "shown" : lo >= -tolerance ? "hidden" : "cut";
}

/** The outline the plane cuts out of a body and the area inside it, in the plane's own directions from `anchor`. */
export interface Outline {
  /** A point of the plane near the body (world mm). */
  readonly anchor: Vec3;
  readonly u: Vec3;
  readonly v: Vec3;
  /** u0 v0 u1 v1 per piece, the material on its left seen from the hidden side. Pieces that meet have exactly the same end. */
  readonly pieces: Float64Array;
  /** u v of three corners per triangle (fillOutline); empty for an outline without an area. */
  readonly fill: Float64Array;
  /**
   * True when the plane only lies on a face of the body and goes through no material: no point of the body is on the hidden side beyond the tolerance. The closed
   * cut is the face itself then, and it is not hatched; as soon as the plane goes into the body it is.
   */
  readonly onFace: boolean;
}

/** The distance of every vertex from the plane, positive on the hidden side; 0 for a vertex within the tolerance. */
function heightsOf(positions: XyzArray, plane: CutPlane, tolerance: number): Float64Array {
  const [nx, ny, nz] = plane.normal;
  const offset = dot(plane.point, plane.normal);
  const heights = new Float64Array(positions.length / 3);
  for (let i = 0, p = 0; i < heights.length; i++, p += 3) {
    const h = positions[p]! * nx + positions[p + 1]! * ny + positions[p + 2]! * nz - offset;
    heights[i] = h > tolerance || h < -tolerance ? h : 0;
  }
  return heights;
}

/** The pieces of the outline alone: from every triangle with corners on both sides one piece. Grows its buffer as needed. */
function outlinePieces(positions: XyzArray, indices: Uint32Array, heights: Float64Array, anchor: Vec3, u: Vec3, v: Vec3): Float64Array {
  let out = new Float64Array(1024);
  let n = 0;
  const [ax, ay, az] = anchor;
  const point = new Float64Array(2);
  /** Where the edge from a shown vertex to a hidden one meets the plane. Always computed from the shown end, so both triangles of the edge get the same numbers. */
  const meet = (shown: number, hidden: number) => {
    const hs = heights[shown]!, hh = heights[hidden]!;
    const s = shown * 3, h = hidden * 3;
    const t = hs / (hs - hh);
    const x = positions[s]! + (positions[h]! - positions[s]!) * t - ax, y = positions[s + 1]! + (positions[h + 1]! - positions[s + 1]!) * t - ay, z = positions[s + 2]! + (positions[h + 2]! - positions[s + 2]!) * t - az;
    point[0] = x * u[0] + y * u[1] + z * u[2];
    point[1] = x * v[0] + y * v[1] + z * v[2];
  };
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t]!, i1 = indices[t + 1]!, i2 = indices[t + 2]!;
    const s0 = heights[i0]! < 0, s1 = heights[i1]! < 0, s2 = heights[i2]! < 0;
    if (s0 === s1 && s1 === s2) continue;
    if (n + 4 > out.length) {
      const bigger = new Float64Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    // The triangle runs counter-clockwise seen from outside: with the material on its left the piece runs from where the triangle goes to the shown side to
    // where it goes to the hidden side.
    if (s0 && !s1) meet(i0, i1);
    else if (s1 && !s2) meet(i1, i2);
    else meet(i2, i0);
    const endU = point[0]!, endV = point[1]!;
    if (!s0 && s1) meet(i1, i0);
    else if (!s1 && s2) meet(i2, i1);
    else meet(i0, i2);
    const startU = point[0]!, startV = point[1]!;
    if (startU === endU && startV === endV) continue;
    out[n++] = startU;
    out[n++] = startV;
    out[n++] = endU;
    out[n++] = endV;
  }
  return out.slice(0, n);
}

/**
 * The outline of a body and its fill; null when the plane does not cut the body. `withFill` false leaves the fill out (a cut that is not closed). `axes`: the
 * directions it is written in, for a placed body, whose plane is given in its own coordinates but whose hatching has to run like that of the others.
 */
export function outlineOf(body: Pick<BodyData, "positions" | "indices">, bounds: Bounds, plane: CutPlane, withFill: boolean, axes = planeAxes(plane.normal)): Outline | null {
  const tolerance = cutTolerance(bounds);
  if (sideOfBounds(bounds, plane, tolerance) !== "cut") return null;
  const { u, v } = axes;
  const middle = boundsCenter(bounds);
  const anchor = sub(middle, scale(plane.normal, dot(sub(middle, plane.point), plane.normal)));
  const heights = heightsOf(body.positions, plane, tolerance);
  const pieces = outlinePieces(body.positions, body.indices, heights, anchor, u, v);
  return pieces.length === 0 ? null : { anchor, u, v, pieces, fill: withFill ? fillOutline(pieces) : new Float64Array(0), onFace: heights.every((h) => h <= 0) };
}

/** The outline as segments in the world, x0 y0 z0 x1 y1 z1 each, and the way along each from its start (mm, the phase of a dashed line). */
export function outlineSegments(outline: Outline): { positions: XyzArray; distanceStart: Float32Array; distanceEnd: Float32Array } {
  const { anchor, u, v, pieces } = outline;
  const n = pieces.length / 4;
  const positions = new Float64Array(n * 6);
  const distanceStart = new Float32Array(n), distanceEnd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = pieces[i * 4]!, b = pieces[i * 4 + 1]!, c = pieces[i * 4 + 2]!, d = pieces[i * 4 + 3]!;
    for (let k = 0; k < 3; k++) {
      positions[i * 6 + k] = anchor[k]! + u[k]! * a + v[k]! * b;
      positions[i * 6 + 3 + k] = anchor[k]! + u[k]! * c + v[k]! * d;
    }
    // The pieces are loose; a phase taken from the place keeps the pattern going from one piece to the next (as for the outline of a curved face).
    const along = Math.abs(c - a) >= Math.abs(d - b) ? 0 : 1;
    distanceStart[i] = pieces[i * 4 + along]!;
    distanceEnd[i] = pieces[i * 4 + 2 + along]!;
  }
  // Far from the origin the segments stay 64-bit (render-origin.ts XyzArray).
  return { positions: xyzFrom(positions), distanceStart, distanceEnd };
}

/** The face number of the triangles that close a cut: they belong to the body but to none of its faces. */
export const CAP_FACE = -1;

/** The triangles of a body a section leaves, as the region selection sees them. */
export interface CutBody {
  /** World mm, float64 far from the origin like the body's own (render-origin.ts XyzArray). */
  readonly positions: XyzArray;
  readonly indices: Uint32Array;
  /** The engine's face of each triangle; CAP_FACE for a triangle of the closed cut. */
  readonly faceIds: Int32Array;
}

/** What is left of the triangles of a body: the ones on the shown side, cut at the plane, and the closed cut (`fill` of the outline). */
export function cutBody(body: Pick<BodyData, "positions" | "indices" | "faceIds">, bounds: Bounds, plane: CutPlane, outline: Outline | null): CutBody {
  const tolerance = cutTolerance(bounds);
  const heights = heightsOf(body.positions, plane, tolerance);
  const positions: number[] = [], indices: number[] = [], faceIds: number[] = [];
  const kept = new Int32Array(heights.length).fill(-1);
  const keep = (i: number): number => {
    if (kept[i]! < 0) {
      kept[i] = positions.length / 3;
      positions.push(body.positions[i * 3]!, body.positions[i * 3 + 1]!, body.positions[i * 3 + 2]!);
    }
    return kept[i]!;
  };
  const meet = (shown: number, hidden: number): number => {
    const t = heights[shown]! / (heights[shown]! - heights[hidden]!);
    const at = positions.length / 3;
    for (let k = 0; k < 3; k++) positions.push(body.positions[shown * 3 + k]! + (body.positions[hidden * 3 + k]! - body.positions[shown * 3 + k]!) * t);
    return at;
  };
  for (let t = 0; t < body.indices.length / 3; t++) {
    const corners = [body.indices[t * 3]!, body.indices[t * 3 + 1]!, body.indices[t * 3 + 2]!];
    const part: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = corners[k]!, b = corners[(k + 1) % 3]!;
      const aShown = heights[a]! < 0, bShown = heights[b]! < 0;
      if (aShown) part.push(keep(a));
      if (aShown !== bShown) part.push(aShown ? meet(a, b) : meet(b, a));
    }
    for (let k = 2; k < part.length; k++) {
      indices.push(part[0]!, part[k - 1]!, part[k]!);
      faceIds.push(body.faceIds[t]!);
    }
  }
  const fill = outline?.fill;
  if (outline && fill) {
    for (let i = 0; i < fill.length; i += 2) {
      indices.push(positions.length / 3);
      const p = add(outline.anchor, add(scale(outline.u, fill[i]!), scale(outline.v, fill[i + 1]!)));
      positions.push(p[0], p[1], p[2]);
    }
    for (let i = 0; i < fill.length / 6; i++) faceIds.push(CAP_FACE);
  }
  return { positions: xyzFrom(positions), indices: Uint32Array.from(indices), faceIds: Int32Array.from(faceIds) };
}

const heightOf = (p: ArrayLike<number>, at: number, plane: CutPlane): number =>
  (p[at]! - plane.point[0]) * plane.normal[0] + (p[at + 1]! - plane.point[1]) * plane.normal[1] + (p[at + 2]! - plane.point[2]) * plane.normal[2];

/** The shown parts of line segments; each keeps its owner. */
export function cutSegments(buffers: SegmentBuffers, plane: CutPlane, tolerance: number): SegmentBuffers {
  const n = buffers.segmentCount;
  const positions = xyzLike(buffers.positions, n * 6), owners = new Uint32Array(n), distanceStart = new Float32Array(n), distanceEnd = new Float32Array(n);
  let m = 0;
  for (let s = 0; s < n; s++) {
    const a = s * 6, b = a + 3;
    const ha = heightOf(buffers.positions, a, plane), hb = heightOf(buffers.positions, b, plane);
    const aShown = ha < -tolerance, bShown = hb < -tolerance;
    if (!aShown && !bShown) continue;
    // Where the segment meets the plane, as a share of the way from a to b.
    const t = Math.min(1, Math.max(0, ha / (ha - hb)));
    const from = aShown ? 0 : t, to = bShown ? 1 : t;
    for (let k = 0; k < 3; k++) {
      const p = buffers.positions[a + k]!, d = buffers.positions[b + k]! - p;
      positions[m * 6 + k] = p + d * from;
      positions[m * 6 + 3 + k] = p + d * to;
    }
    const ds = buffers.distanceStart[s]!, dd = buffers.distanceEnd[s]! - ds;
    distanceStart[m] = ds + dd * from;
    distanceEnd[m] = ds + dd * to;
    owners[m] = buffers.owners[s]!;
    m++;
  }
  return { ...buffers, positions: positions.slice(0, m * 6), owners: owners.slice(0, m), distanceStart: distanceStart.slice(0, m), distanceEnd: distanceEnd.slice(0, m), segmentCount: m };
}

/** The points at their own numbers; a hidden one has no place (NaN), so nothing finds it. */
export function cutPoints(points: XyzArray, plane: CutPlane, tolerance: number): XyzArray {
  const out = points.slice();
  for (let i = 0; i + 2 < out.length; i += 3) if (heightOf(points, i, plane) >= -tolerance) out.fill(Number.NaN, i, i + 3);
  return out;
}

/** Whether a point is on the hidden side (or on the plane). */
export const pointHidden = (p: Vec3, plane: CutPlane, tolerance: number): boolean => heightOf(p, 0, plane) >= -tolerance;

/** The middle of what the plane leaves of a triangle, and the area of it; null when nothing is left. */
export function restOfTriangle(corners: Triangle, plane: CutPlane, tolerance: number): { middle: Vec3; area: number } | null {
  const heights = corners.map((c) => heightOf(c, 0, plane) + tolerance);
  const rest: Vec3[] = [];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 3]!, ha = heights[i]!, hb = heights[(i + 1) % 3]!;
    if (ha < 0) rest.push(a);
    if (ha < 0 !== hb < 0) rest.push(add(a, scale(sub(b, a), ha / (ha - hb))));
  });
  let middle: Vec3 = [0, 0, 0], area = 0;
  for (let i = 2; i < rest.length; i++) {
    const a = rest[0]!, b = rest[i - 1]!, c = rest[i]!;
    const part = Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
    middle = add(middle, scale(add(a, add(b, c)), part / 3));
    area += part;
  }
  return area > 0 ? { middle: scale(middle, 1 / area), area } : null;
}
