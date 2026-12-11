// Silhouettes of curved faces: the view-dependent outline of a body where a curved face turns away from the eye (the side of a
// cylinder, the rim of a sphere, a fillet). They are not B-rep edges and the engine does not deliver them: they are found from the
// triangle mesh. Built once per body, the candidates are the mesh edges inside one face (never on a face boundary, which is a B-rep
// edge and drawn as one) whose two triangles are not coplanar. An edge is on the silhouette when one of its triangles faces the
// eye and the other faces away. The viewport makes that test on the GPU for every candidate in every frame (three-lines.ts), so
// orbiting uploads nothing; silhouetteEdges below is the same test on the CPU, for the tests. The GPU also tilts the ribbon the line is
// drawn with to follow the surface (outlineRibbonDepth, the same arithmetic for the tests). Pure functions, no three.js.
import { cameraBasis, isOrthographic, type ViewState } from "./camera.ts";
import { OUTLINE_PULL_FACET, OUTLINE_PULL_SHARE, OUTLINE_PUSH_SHARE } from "./depth.ts";
import { boundsOfPositions, boundsSize, length, type Vec3 } from "./math.ts";
import type { BodyData } from "./types.ts";

export interface SilhouetteCandidates {
  /** x0 y0 z0 x1 y1 z1 per candidate edge, mm. */
  positions: Float32Array;
  /** Unit normal of the triangle on one side of each edge and of the one on the other side, xyz per edge. */
  normalsA: Float32Array;
  normalsB: Float32Array;
  /**
   * The height of the two triangles beside each candidate over it (their mean), mm, and the radius of curvature of the surface across
   * it: that height divided by the angle between the triangles (the surface turns by that angle over that height); large for a nearly
   * flat surface. See outlineRibbonDepth.
   */
  heights: Float32Array;
  radii: Float32Array;
  /**
   * The welded vertex of each end of each candidate (two per candidate, in the order of `positions`): candidates that meet at a
   * point of the mesh share the number, whichever face's copy of the vertex they were cut from. Used to chain an outline together.
   */
  ends: Uint32Array;
  /** How many different welded vertices the candidates touch (the numbers in `ends` are below it). */
  vertexCount: number;
  count: number;
}

/** Where the eye is, for the silhouette test: a point in perspective, a viewing direction in orthographic. */
export type SilhouetteViewer = { kind: "perspective"; eye: Vec3 } | { kind: "orthographic"; forward: Vec3 };

export function viewerOf(view: ViewState): SilhouetteViewer {
  const basis = cameraBasis(view);
  return isOrthographic(view) ? { kind: "orthographic", forward: basis.forward } : { kind: "perspective", eye: basis.eye };
}

/** The largest radius of curvature a candidate reports, mm (a nearly flat surface has none to speak of). */
const MAX_OUTLINE_RADIUS = 1e6;

/**
 * A mesh from a file with more triangles has no outline: finding the candidates would hold up the window (about 50 ms for 60 000 triangles, 600 ms for 400 000) and nearly every side of
 * its triangles would be one.
 */
export const MAX_OUTLINED_MESH_TRIANGLES = 60_000;
const NO_CANDIDATES: SilhouetteCandidates = {
  positions: new Float32Array(0),
  normalsA: new Float32Array(0),
  normalsB: new Float32Array(0),
  heights: new Float32Array(0),
  radii: new Float32Array(0),
  ends: new Uint32Array(0),
  vertexCount: 0,
  count: 0,
};

/** Two triangles whose normals agree this closely lie in one plane: their common edge is never a silhouette. */
const COPLANAR_DOT = 1 - 1e-9;

/** Welds vertices that sit at the same place (a seam doubles them) by rounding to a grid far below any feature of the body. */
function weldIds(positions: Float32Array, step: number): { ids: Uint32Array; keys: string[] } {
  const n = positions.length / 3;
  const byKey = new Map<string, number>();
  const keys: string[] = [];
  const ids = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(positions[i * 3]! / step)},${Math.round(positions[i * 3 + 1]! / step)},${Math.round(positions[i * 3 + 2]! / step)}`;
    let id = byKey.get(k);
    if (id === undefined) {
      id = keys.length;
      byKey.set(k, id);
      keys.push(k);
    }
    ids[i] = id;
  }
  return { ids, keys };
}

/** Grid keys of the end points of every B-rep edge segment (both directions), to keep silhouettes off the B-rep edges. */
function brepSegmentKeys(edges: NonNullable<BodyData["edges"]>, step: number): { points: Set<string>; segments: Set<string> } {
  const k = (i: number) => `${Math.round(edges.positions[i * 3]! / step)},${Math.round(edges.positions[i * 3 + 1]! / step)},${Math.round(edges.positions[i * 3 + 2]! / step)}`;
  const points = new Set<string>();
  const segments = new Set<string>();
  for (let e = 0; e < edges.ids.length; e++) {
    const from = edges.offsets[e]!, to = edges.offsets[e + 1]!;
    for (let v = from; v < to; v++) points.add(k(v));
    for (let v = from; v + 1 < to; v++) {
      const a = k(v), b = k(v + 1);
      segments.add(`${a}|${b}`);
      segments.add(`${b}|${a}`);
    }
  }
  return { points, segments };
}

/**
 * The candidate edges of a body. A mesh edge counts when exactly two triangles of the same face share it (after welding seams) and
 * they are not coplanar; edges between two faces, open edges, edges of three or more triangles and mesh edges that lie on a B-rep edge
 * polyline are left out, so a silhouette is never drawn twice where a B-rep edge already is.
 */
export function silhouetteCandidates(body: Pick<BodyData, "positions" | "indices" | "faceIds" | "edges" | "mesh">): SilhouetteCandidates {
  if (body.mesh === true && body.indices.length / 3 > MAX_OUTLINED_MESH_TRIANGLES) return NO_CANDIDATES;
  const { positions, indices, faceIds } = body;
  const triangles = indices.length / 3;
  const size = positions.length > 0 ? length(boundsSize(boundsOfPositions(positions))) : 0;
  const step = Math.max(size * 1e-7, 1e-9);
  const weld = weldIds(positions, step);
  // Unit normal of every triangle from its corners (the drawn plane, not the smooth vertex normals), in double precision: rounded to
  // float32 two normals of one plane would differ by about 1e-7 and pass for a bend.
  const normals = new Float64Array(triangles * 3);
  // Twice the area of every triangle: with the length of an edge, the triangle's height over it.
  const area2 = new Float64Array(triangles);
  const valid = new Uint8Array(triangles);
  for (let t = 0; t < triangles; t++) {
    const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3;
    const ux = positions[b]! - positions[a]!, uy = positions[b + 1]! - positions[a + 1]!, uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!, vy = positions[c + 1]! - positions[a + 1]!, vz = positions[c + 2]! - positions[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-30) continue;
    area2[t] = l;
    normals[t * 3] = nx / l;
    normals[t * 3 + 1] = ny / l;
    normals[t * 3 + 2] = nz / l;
    valid[t] = 1;
  }
  // Mesh edges by their welded end points: the first triangle (with the corner the edge starts at, t * 3 + k), then the second one;
  // a third makes the edge unusable.
  const MANY = -1;
  const first = new Map<number, number>();
  const second = new Map<number, number>();
  const w = weld.keys.length;
  for (let t = 0; t < triangles; t++) {
    if (!valid[t]) continue;
    for (let k = 0; k < 3; k++) {
      const va = indices[t * 3 + k]!, vb = indices[t * 3 + ((k + 1) % 3)]!;
      const wa = weld.ids[va]!, wb = weld.ids[vb]!;
      if (wa === wb) continue;
      const key = wa < wb ? wa * w + wb : wb * w + wa;
      if (!first.has(key)) first.set(key, t * 3 + k);
      else second.set(key, second.has(key) ? MANY : t);
    }
  }
  const brep = body.edges && body.edges.ids.length > 0 ? brepSegmentKeys(body.edges, step) : null;
  const onBrep = brep ? Uint8Array.from(weld.keys, (k) => (brep.points.has(k) ? 1 : 0)) : null;
  const out: { a: number; b: number; ta: number; tb: number; wa: number; wb: number }[] = [];
  for (const [key, at] of first) {
    const tb = second.get(key);
    if (tb === undefined || tb === MANY) continue;
    const ta = Math.floor(at / 3), k = at % 3;
    if (faceIds[ta] !== faceIds[tb]) continue;
    const d = normals[ta * 3]! * normals[tb * 3]! + normals[ta * 3 + 1]! * normals[tb * 3 + 1]! + normals[ta * 3 + 2]! * normals[tb * 3 + 2]!;
    if (d >= COPLANAR_DOT) continue;
    const va = indices[ta * 3 + k]!, vb = indices[ta * 3 + ((k + 1) % 3)]!;
    const wa = weld.ids[va]!, wb = weld.ids[vb]!;
    if (onBrep && onBrep[wa] && onBrep[wb] && brep!.segments.has(`${weld.keys[wa]}|${weld.keys[wb]}`)) continue;
    out.push({ a: va, b: vb, ta, tb, wa, wb });
  }
  const count = out.length;
  const p = new Float32Array(count * 6), na = new Float32Array(count * 3), nb = new Float32Array(count * 3), ends = new Uint32Array(count * 2);
  const radii = new Float32Array(count), heights = new Float32Array(count);
  out.forEach((e, i) => {
    ends[i * 2] = e.wa;
    ends[i * 2 + 1] = e.wb;
    const edgeLength = Math.hypot(positions[e.b * 3]! - positions[e.a * 3]!, positions[e.b * 3 + 1]! - positions[e.a * 3 + 1]!, positions[e.b * 3 + 2]! - positions[e.a * 3 + 2]!);
    const dot = normals[e.ta * 3]! * normals[e.tb * 3]! + normals[e.ta * 3 + 1]! * normals[e.tb * 3 + 1]! + normals[e.ta * 3 + 2]! * normals[e.tb * 3 + 2]!;
    const height = (area2[e.ta]! + area2[e.tb]!) / 2 / Math.max(edgeLength, 1e-30);
    heights[i] = height;
    radii[i] = Math.min(MAX_OUTLINE_RADIUS, height / Math.max(Math.acos(Math.max(-1, Math.min(1, dot))), 1e-6));
    for (let c = 0; c < 3; c++) {
      p[i * 6 + c] = positions[e.a * 3 + c]!;
      p[i * 6 + 3 + c] = positions[e.b * 3 + c]!;
      na[i * 3 + c] = normals[e.ta * 3 + c]!;
      nb[i * 3 + c] = normals[e.tb * 3 + c]!;
    }
  });
  return { positions: p, normalsA: na, normalsB: nb, heights, radii, ends, vertexCount: weld.keys.length, count };
}

/**
 * Whether candidate i is on the silhouette for this viewer: one of its triangles faces the eye (or is seen exactly edge-on) and the
 * other faces away. The GPU makes the same test (three-lines.ts), measured from the edge's first point, which lies in both triangles' planes.
 */
export function isSilhouetteEdge(c: SilhouetteCandidates, i: number, viewer: SilhouetteViewer): boolean {
  let vx: number, vy: number, vz: number;
  if (viewer.kind === "perspective") {
    vx = viewer.eye[0] - c.positions[i * 6]!;
    vy = viewer.eye[1] - c.positions[i * 6 + 1]!;
    vz = viewer.eye[2] - c.positions[i * 6 + 2]!;
  } else {
    vx = -viewer.forward[0];
    vy = -viewer.forward[1];
    vz = -viewer.forward[2];
  }
  const sa = c.normalsA[i * 3]! * vx + c.normalsA[i * 3 + 1]! * vy + c.normalsA[i * 3 + 2]! * vz;
  const sb = c.normalsB[i * 3]! * vx + c.normalsB[i * 3 + 1]! * vy + c.normalsB[i * 3 + 2]! * vz;
  return sa >= 0 !== sb >= 0;
}

/**
 * Dash phase of the candidates (mm), for drawing the outline dashed behind a face. The candidates are loose segments; a phase that
 * restarted at every one would make tiny segments all dash. The phase is therefore the coordinate along the axis the segment runs
 * along most, measured from the box's lowest corner: neighbouring segments of an outline share their end point and so their phase,
 * and the pattern runs on along the outline (stretched by at most 1.73 where the outline runs diagonally to the axes).
 */
export function silhouetteDashPhase(positions: Float32Array): { distanceStart: Float32Array; distanceEnd: Float32Array } {
  const n = positions.length / 6;
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < positions.length; i++) min[i % 3] = Math.min(min[i % 3]!, positions[i]!);
  const distanceStart = new Float32Array(n), distanceEnd = new Float32Array(n);
  for (let s = 0; s < n; s++) {
    let axis = 0, best = -1;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(positions[s * 6 + 3 + c]! - positions[s * 6 + c]!);
      if (d > best) { best = d; axis = c; }
    }
    distanceStart[s] = positions[s * 6 + axis]! - min[axis]!;
    distanceEnd[s] = positions[s * 6 + 3 + axis]! - min[axis]!;
  }
  return { distanceStart, distanceEnd };
}

/** What outlineRibbonDepth needs about one corner of an outline ribbon, in view space (the eye is the origin in perspective, the view looks along -z). */
export interface RibbonCorner {
  /** The end point of the segment this corner belongs to, and the segment's two end points. */
  limb: Vec3;
  start: Vec3;
  end: Vec3;
  /** Unit normal of the triangle beside the segment that faces the eye. */
  front: Vec3;
  /** A point on the ray through the corner's pixel, and that ray's unit direction (running away from the eye). */
  rayPoint: Vec3;
  ray: Vec3;
  /** The candidate's radius of curvature and triangle height (SilhouetteCandidates.radii and .heights), mm. */
  radius: number;
  height: number;
}

/**
 * The view-space z of a corner of the ribbon an outline is drawn with (the GPU does the same in three-lines.ts, silhouetteClip). The
 * ribbon is flat and as wide as the line, but the surface it outlines comes towards the eye on its inner side: with the ribbon at the
 * depth of the outline, the body's own faces beside it would hide the inner half of the line (the line would be drawn only 0.5 to 0.8
 * of its width from some directions). The corner takes the depth of the plane of the triangle that faces the eye, which holds the
 * outline: nearer on the inner side, farther on the outer side. A plane is linear in screen space, so the corners are enough. The shift
 * is limited (depth.ts, OUTLINE_PULL_FACET) so that the ribbon does not come through bodies that cover the outline.
 */
export function outlineRibbonDepth(c: RibbonCorner): number {
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const slope = Math.min(dot(c.front, c.ray), -1e-6);
  const along = dot(c.front, [c.limb[0] - c.rayPoint[0], c.limb[1] - c.rayPoint[1], c.limb[2] - c.rayPoint[2]]) / slope;
  const hitZ = c.rayPoint[2] + c.ray[2] * along;
  const distance = -c.limb[2];
  // How far the corner is from the segment across the view (not along it), at the segment's depth: the surface gains sqrt(2 r x) over it.
  const t = (c.limb[2] - c.rayPoint[2]) / c.ray[2];
  const awayX = c.rayPoint[0] + c.ray[0] * t - c.limb[0], awayY = c.rayPoint[1] + c.ray[1] * t - c.limb[1];
  const lineX = c.end[0] - c.start[0], lineY = c.end[1] - c.start[1], lineLength = Math.hypot(lineX, lineY);
  const across = lineLength > 1e-9 ? Math.abs(awayX * lineY - awayY * lineX) / lineLength : Math.hypot(awayX, awayY);
  const pull = Math.min(Math.sqrt(2 * c.radius * across) + OUTLINE_PULL_FACET * c.height, distance * OUTLINE_PULL_SHARE);
  return Math.min(Math.max(hitZ, c.limb[2] - distance * OUTLINE_PUSH_SHARE), c.limb[2] + pull);
}

/** The candidates on the silhouette for this viewer (their indices). */
export function silhouetteEdges(c: SilhouetteCandidates, viewer: SilhouetteViewer): number[] {
  const out: number[] = [];
  for (let i = 0; i < c.count; i++) if (isSilhouetteEdge(c, i, viewer)) out.push(i);
  return out;
}

/**
 * Candidates up to this many get a dash phase that follows the outline for the current view (SilhouetteDashPhases); a body with more keeps
 * the static phase of silhouetteDashPhase. The test and the chaining cost about a hundred nanoseconds per candidate and the new phases are
 * uploaded after every camera change, so a body of this size spends well under a millisecond per frame; the heaviest bodies (hundreds of
 * thousands of triangles) would spend several, and they are not what hidden-line views are used for.
 */
export const MAX_CHAINED_CANDIDATES = 40_000;

/** Where a point of the body is on the screen, in pixels: writes x and y into `out` and returns true, or returns false when it has no place there. */
export type ScreenProjector = (x: number, y: number, z: number, out: Float64Array) => boolean;

/**
 * The dash phase of the outline for the view it is seen from: a dash pattern has to run on from one segment of an outline to the next,
 * and which candidates form the outline depends on the camera. For one viewer the candidates that are on the outline are chained at the
 * welded vertices they share (a vertex with exactly two outline edges continues the chain; one with any other number ends it), and the
 * phase of every edge is the length of the chain up to it: in mm along the body, or, when the caller hands in a projection, in pixels on
 * the screen, so that a stretch of outline that runs away from the eye (a torus seen from the side, where its outline turns along the view
 * direction) still gets dashes of the same length on the screen. The arrays are reused by every update; the phase of a candidate that is
 * not on the outline is left as it was (nothing draws it). The phase is only for the dashes, not for deciding what is on the outline.
 */
export class SilhouetteDashPhases {
  /** Phase at the first and at the last point of each candidate, mm or pixels (the arrays a LineLayer takes as LayerGeometry.distanceStart/End). */
  readonly distanceStart: Float32Array;
  readonly distanceEnd: Float32Array;
  private readonly length: Float32Array;
  private readonly pointA = new Float64Array(2);
  private readonly pointB = new Float64Array(2);
  private project: ScreenProjector | null = null;
  private readonly onOutline: Uint8Array;
  private readonly visited: Uint8Array;
  private readonly degree: Uint8Array;
  private readonly firstEdge: Int32Array;
  private readonly secondEdge: Int32Array;
  private readonly touched: Uint32Array;

  private readonly c: SilhouetteCandidates;

  constructor(c: SilhouetteCandidates) {
    this.c = c;
    this.distanceStart = new Float32Array(c.count);
    this.distanceEnd = new Float32Array(c.count);
    this.length = new Float32Array(c.count);
    for (let i = 0; i < c.count; i++) {
      this.length[i] = Math.hypot(c.positions[i * 6 + 3]! - c.positions[i * 6]!, c.positions[i * 6 + 4]! - c.positions[i * 6 + 1]!, c.positions[i * 6 + 5]! - c.positions[i * 6 + 2]!);
    }
    this.onOutline = new Uint8Array(c.count);
    this.visited = new Uint8Array(c.count);
    this.degree = new Uint8Array(c.vertexCount);
    this.firstEdge = new Int32Array(c.vertexCount);
    this.secondEdge = new Int32Array(c.vertexCount);
    this.touched = new Uint32Array(c.count * 2);
  }

  /** Works out the phases of the outline seen by this viewer, in mm, or in pixels when `project` says where points are on the screen. */
  update(viewer: SilhouetteViewer, project?: ScreenProjector): void {
    const { c, degree, firstEdge, secondEdge, touched, onOutline, visited } = this;
    this.project = project ?? null;
    let touchedCount = 0;
    for (let i = 0; i < c.count; i++) {
      const on = isSilhouetteEdge(c, i, viewer);
      onOutline[i] = on ? 1 : 0;
      visited[i] = 0;
      if (!on) continue;
      for (let e = 0; e < 2; e++) {
        const v = c.ends[i * 2 + e]!;
        if (degree[v] === 0) touched[touchedCount++] = v;
        if (degree[v]! < 3) degree[v] = degree[v]! + 1;
        if (degree[v] === 1) firstEdge[v] = i;
        else if (degree[v] === 2) secondEdge[v] = i;
      }
    }
    // Chains that end somewhere first (at a vertex that is not on exactly two outline edges), then the closed loops that are left.
    for (let i = 0; i < c.count; i++) {
      if (!onOutline[i] || visited[i]) continue;
      for (let e = 0; e < 2 && !visited[i]; e++) {
        const v = c.ends[i * 2 + e]!;
        if (degree[v] !== 2) this.walk(i, v);
      }
    }
    for (let i = 0; i < c.count; i++) if (onOutline[i] && !visited[i]) this.walk(i, c.ends[i * 2]!);
    for (let k = 0; k < touchedCount; k++) degree[touched[k]!] = 0;
  }

  /** The length of candidate i for the current update: its length in mm, or on the screen. */
  private lengthOf(i: number): number {
    const project = this.project;
    if (project === null) return this.length[i]!;
    const { c, pointA, pointB } = this;
    if (!project(c.positions[i * 6]!, c.positions[i * 6 + 1]!, c.positions[i * 6 + 2]!, pointA)) return 0;
    if (!project(c.positions[i * 6 + 3]!, c.positions[i * 6 + 4]!, c.positions[i * 6 + 5]!, pointB)) return 0;
    return Math.hypot(pointB[0]! - pointA[0]!, pointB[1]! - pointA[1]!);
  }

  /** Follows the chain that starts with edge `first` at its end `from`, giving each edge the length of the chain before it. */
  private walk(first: number, from: number): void {
    const { c, degree, firstEdge, secondEdge, visited, distanceStart, distanceEnd } = this;
    let edge = first, at = from, run = 0;
    for (;;) {
      visited[edge] = 1;
      const a = c.ends[edge * 2]!, b = c.ends[edge * 2 + 1]!;
      const forward = a === at;
      const next = forward ? b : a;
      const length = this.lengthOf(edge);
      if (forward) {
        distanceStart[edge] = run;
        distanceEnd[edge] = run + length;
      } else {
        distanceEnd[edge] = run;
        distanceStart[edge] = run + length;
      }
      run += length;
      if (degree[next] !== 2) return;
      const onward = firstEdge[next] === edge ? secondEdge[next]! : firstEdge[next]!;
      if (visited[onward]) return;
      edge = onward;
      at = next;
    }
  }
}
