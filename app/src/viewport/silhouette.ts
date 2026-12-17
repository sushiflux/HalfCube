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
import { xyzLike, type XyzArray } from "./render-origin.ts";

export interface SilhouetteCandidates {
  /** x0 y0 z0 x1 y1 z1 per candidate edge, mm; of the kind of the body's positions (float64 far from the origin, render-origin.ts). */
  positions: XyzArray;
  /** Unit normal of the triangle on one side of each edge and of the one on the other side, xyz per edge. */
  normalsA: Float32Array;
  normalsB: Float32Array;
  /**
   * The height of the two triangles beside each candidate over it (their mean), mm, and the radius of curvature of the surface across
   * it: that height divided by the angle between the triangles (the surface turns by that angle over that height); large for a nearly
   * flat surface. Both are 0 where the surface is hollow across the edge (hollowAcross): no outline can be seen there, so nothing may
   * pull its line towards the eye. See outlineRibbonDepth.
   */
  heights: Float32Array;
  radii: Float32Array;
  /**
   * How far the surface runs on from each candidate, square to it, before it ends at a sharp edge (the longer one of its two sides), mm;
   * NO_REACH_LIMIT when that is far or not looked for (edgeReach). The surface cannot come closer to the eye than that.
   */
  reaches: Float32Array;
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
/** The reach of a candidate whose surface runs on (SilhouetteCandidates.reaches), mm. */
export const NO_REACH_LIMIT = 1e6;
/** The reach is looked for only where the surface is so flat that its height over the curvature formula could be wrong: a radius of this many triangle heights. */
const REACH_FLATNESS = 16;
/** After this many triangles the surface counts as running on. */
const REACH_STEPS = 12;
/** Two triangles that meet at a larger angle than this (its cosine) meet at a sharp edge; the display meshes turn by at most 20 degrees from one triangle to the next. */
const SHARP_COS = Math.cos(Math.PI / 6);
export const NO_CANDIDATES: SilhouetteCandidates = {
  positions: new Float32Array(0),
  normalsA: new Float32Array(0),
  normalsB: new Float32Array(0),
  heights: new Float32Array(0),
  radii: new Float32Array(0),
  reaches: new Float32Array(0),
  ends: new Uint32Array(0),
  vertexCount: 0,
  count: 0,
};

/** Two triangles whose normals agree this closely lie in one plane: their common edge is never a silhouette. */
const COPLANAR_DOT = 1 - 1e-9;

/** The smallest power of two that is at least n (and at least 16). */
function tableSize(n: number): number {
  let size = 16;
  while (size < n) size *= 2;
  return size;
}

/** Mixes a whole number (any size up to 2^53, also negative) into a 32-bit hash. */
function mix(h: number, v: number): number {
  h = Math.imul(h ^ (v | 0), 0x85ebca6b);
  h = Math.imul(h ^ ((v / 4294967296) | 0), 0xc2b2ae35);
  return h ^ (h >>> 15);
}

/**
 * Vertices that sit at the same place (a seam doubles them) share one id: their coordinates are rounded to a grid far below any feature of
 * the body and equal grid points are found in a hash table of numbers (no strings: this is the hot loop for a mesh of a million corners).
 * Ids are given in the order of the vertices. `find` answers for any point whether a vertex sits at its grid point.
 */
class Weld {
  readonly ids: Uint32Array;
  count = 0;
  private readonly grid: Float64Array;
  private readonly slots: Int32Array;
  private readonly mask: number;
  private readonly step: number;

  constructor(positions: XyzArray, step: number) {
    this.step = step;
    const n = positions.length / 3;
    this.ids = new Uint32Array(n);
    this.grid = new Float64Array(n * 3);
    const size = tableSize(n * 2);
    this.slots = new Int32Array(size).fill(-1);
    this.mask = size - 1;
    for (let i = 0; i < n; i++) this.ids[i] = this.at(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!, true);
  }

  /** The id of the vertex at this point's grid point; -1 when there is none (with `insert` a new id is given instead). */
  at(x: number, y: number, z: number, insert = false): number {
    const gx = Math.round(x / this.step), gy = Math.round(y / this.step), gz = Math.round(z / this.step);
    const { grid, slots, mask } = this;
    let slot = mix(mix(mix(0x9e3779b9, gx), gy), gz) & mask;
    for (;;) {
      const id = slots[slot]!;
      if (id < 0) break;
      if (grid[id * 3] === gx && grid[id * 3 + 1] === gy && grid[id * 3 + 2] === gz) return id;
      slot = (slot + 1) & mask;
    }
    if (!insert) return -1;
    const id = this.count++;
    grid[id * 3] = gx;
    grid[id * 3 + 1] = gy;
    grid[id * 3 + 2] = gz;
    slots[slot] = id;
    return id;
  }
}

/**
 * The welded vertices on a B-rep edge polyline, and the B-rep segments as pairs of welded ids (both directions, key a * w + b), to keep
 * silhouettes off the B-rep edges. A polyline point where no mesh vertex is cannot be the end of a mesh edge, so it is left out.
 */
function brepOnWeld(edges: NonNullable<BodyData["edges"]>, weld: Weld): { points: Uint8Array; segments: Set<number> } {
  const points = new Uint8Array(weld.count);
  const segments = new Set<number>();
  const w = weld.count;
  const p = edges.positions;
  for (let e = 0; e < edges.ids.length; e++) {
    const from = edges.offsets[e]!, to = edges.offsets[e + 1]!;
    let previous = -1;
    for (let v = from; v < to; v++) {
      const id = weld.at(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!);
      if (id >= 0) {
        points[id] = 1;
        if (previous >= 0) {
          segments.add(previous * w + id);
          segments.add(id * w + previous);
        }
      }
      previous = id;
    }
  }
  return { points, segments };
}

/**
 * Whether the surface is hollow across the edge between two triangles: a valley between the triangles, or a ridge between them on a surface
 * whose own normals turn towards each other there (the triangles of a hollow free-form face do not all follow it). The outline of a solid can
 * only be seen where the surface bulges towards the outside; where it is hollow, the solid itself lies in front of it. Without this the
 * outline of the inner wall of a shell came through the outer one: nearly coplanar triangles report a radius of metres, and the line was
 * pulled towards the eye by what so flat a surface would gain. `a` is a corner of the edge, `c` and `d` are the corners opposite to it in
 * the first and the second triangle (indices into the positions), `n` the unit normals of the triangles with the first one at `tn`.
 */
function hollowAcross(positions: XyzArray, vertexNormals: Float32Array | undefined, n: Float64Array, tn: number, a: number, c: number, d: number): boolean {
  const over = (positions[d * 3]! - positions[a * 3]!) * n[tn]! + (positions[d * 3 + 1]! - positions[a * 3 + 1]!) * n[tn + 1]! + (positions[d * 3 + 2]! - positions[a * 3 + 2]!) * n[tn + 2]!;
  if (over > 0) return true;
  if (!vertexNormals) return false;
  let turn = 0;
  for (let k = 0; k < 3; k++) turn += (vertexNormals[d * 3 + k]! - vertexNormals[c * 3 + k]!) * (positions[d * 3 + k]! - positions[c * 3 + k]!);
  return turn < 0;
}

/**
 * The candidate edges of a body. A mesh edge counts when exactly two triangles of the same face share it (after welding seams) and
 * they are not coplanar; edges between two faces, open edges, edges of three or more triangles and mesh edges that lie on a B-rep edge
 * polyline are left out, so a silhouette is never drawn twice where a B-rep edge already is. About half a microsecond per triangle; the
 * viewport hands large bodies to a worker (silhouette-jobs.ts) so the window does not wait for it.
 */
export function silhouetteCandidates(body: Pick<BodyData, "positions" | "indices" | "faceIds" | "edges" | "mesh"> & Partial<Pick<BodyData, "normals">>): SilhouetteCandidates {
  if (body.mesh === true && body.indices.length / 3 > MAX_OUTLINED_MESH_TRIANGLES) return NO_CANDIDATES;
  const { positions, indices, faceIds } = body;
  const triangles = indices.length / 3;
  const size = positions.length > 0 ? length(boundsSize(boundsOfPositions(positions))) : 0;
  const step = Math.max(size * 1e-7, 1e-9);
  const weld = new Weld(positions, step);
  const wid = weld.ids;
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
  // Mesh edges by their welded end points, in a hash table of numbers: the first triangle (with the corner the edge starts at, t * 3 + k),
  // then the second one; a third makes the edge unusable. `order` keeps the edges in the order they were first met.
  const MANY = -1, NONE = -2;
  const w = weld.count;
  const capacity = tableSize(triangles * 3);
  const mask = capacity - 1;
  const keys = new Float64Array(capacity).fill(-1);
  const first = new Int32Array(capacity);
  const second = new Int32Array(capacity);
  const order = new Int32Array(Math.min(capacity, triangles * 3));
  let edgeCount = 0;
  for (let t = 0; t < triangles; t++) {
    if (!valid[t]) continue;
    for (let k = 0; k < 3; k++) {
      const wa = wid[indices[t * 3 + k]!]!, wb = wid[indices[t * 3 + ((k + 1) % 3)]!]!;
      if (wa === wb) continue;
      const key = wa < wb ? wa * w + wb : wb * w + wa;
      let slot = mix(0x27d4eb2f, key) & mask;
      while (keys[slot] !== -1 && keys[slot] !== key) slot = (slot + 1) & mask;
      if (keys[slot] === -1) {
        keys[slot] = key;
        first[slot] = t * 3 + k;
        second[slot] = NONE;
        order[edgeCount++] = slot;
      } else second[slot] = second[slot] === NONE ? t : MANY;
    }
  }
  // The side (t * 3 + k) on the other side of every side; -1 at a sharp edge, an open side or one of three and more triangles: the surface ends there.
  const across = new Int32Array(triangles * 3).fill(-1);
  for (let e = 0; e < edgeCount; e++) {
    const slot = order[e]!, at = first[slot]!, tb = second[slot]!;
    if (tb < 0) continue;
    const ta = Math.floor(at / 3);
    if (normals[ta * 3]! * normals[tb * 3]! + normals[ta * 3 + 1]! * normals[tb * 3 + 1]! + normals[ta * 3 + 2]! * normals[tb * 3 + 2]! < SHARP_COS) continue;
    const wa = wid[indices[at]!]!, wb = wid[indices[ta * 3 + ((at + 1) % 3)]!]!;
    let side = 0;
    while (side < 2) {
      const wp = wid[indices[tb * 3 + side]!]!, wq = wid[indices[tb * 3 + ((side + 1) % 3)]!]!;
      if ((wp === wa && wq === wb) || (wp === wb && wq === wa)) break;
      side++;
    }
    across[at] = tb * 3 + side;
    across[tb * 3 + side] = at;
  }
  // The triangles from which an end of the surface can be met within REACH_STEPS at all: the fewest triangles to one, spread from the ends inwards.
  const toEnd = new Uint8Array(triangles).fill(REACH_STEPS + 1);
  let front: number[] = [];
  for (let t = 0; t < triangles; t++) if (across[t * 3]! < 0 || across[t * 3 + 1]! < 0 || across[t * 3 + 2]! < 0) { toEnd[t] = 1; front.push(t); }
  for (let n = 2; n <= REACH_STEPS && front.length > 0; n++) {
    const next: number[] = [];
    for (const t of front) {
      for (let k = 0; k < 3; k++) {
        const o = across[t * 3 + k]! < 0 ? -1 : Math.floor(across[t * 3 + k]! / 3);
        if (o >= 0 && toEnd[o]! > n) { toEnd[o] = n; next.push(o); }
      }
    }
    front = next;
  }
  /**
   * The way over the surface from the middle of side k of triangle t, straight away from that side, to the next end of the surface (faces that run
   * into each other smoothly are one surface here); NO_REACH_LIMIT when there is none within REACH_STEPS triangles.
   */
  const edgeReach = (t: number, k: number): number => {
    if (toEnd[t]! > REACH_STEPS) return NO_REACH_LIMIT;
    const a = indices[t * 3 + k]! * 3, b = indices[t * 3 + ((k + 1) % 3)]! * 3;
    let px = (positions[a]! + positions[b]!) / 2, py = (positions[a + 1]! + positions[b + 1]!) / 2, pz = (positions[a + 2]! + positions[b + 2]!) / 2;
    const ex = positions[b]! - positions[a]!, ey = positions[b + 1]! - positions[a + 1]!, ez = positions[b + 2]! - positions[a + 2]!;
    let nx = normals[t * 3]!, ny = normals[t * 3 + 1]!, nz = normals[t * 3 + 2]!;
    // Into the triangle: its corners run anticlockwise around the normal.
    let dx = ny * ez - nz * ey, dy = nz * ex - nx * ez, dz = nx * ey - ny * ex;
    let way = 0, from = k;
    for (let left = REACH_STEPS; left >= toEnd[t]!; left--) {
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l < 1e-30) return NO_REACH_LIMIT;
      dx /= l; dy /= l; dz /= l;
      let side = -1, s = Infinity;
      for (let j = 0; j < 3; j++) {
        if (j === from) continue;
        const p = indices[t * 3 + j]! * 3, q = indices[t * 3 + ((j + 1) % 3)]! * 3;
        const sx = positions[q]! - positions[p]!, sy = positions[q + 1]! - positions[p + 1]!, sz = positions[q + 2]! - positions[p + 2]!;
        const ix = ny * sz - nz * sy, iy = nz * sx - nx * sz, iz = nx * sy - ny * sx;
        const towards = -(ix * dx + iy * dy + iz * dz);
        if (towards <= 0) continue;
        const d = Math.max(0, (ix * (px - positions[p]!) + iy * (py - positions[p + 1]!) + iz * (pz - positions[p + 2]!)) / towards);
        if (d < s) { s = d; side = j; }
      }
      if (side < 0) return NO_REACH_LIMIT;
      way += s;
      px += dx * s; py += dy * s; pz += dz * s;
      const beyond = across[t * 3 + side]!;
      if (beyond < 0) return way;
      const next = Math.floor(beyond / 3);
      const mx = normals[next * 3]!, my = normals[next * 3 + 1]!, mz = normals[next * 3 + 2]!;
      const off = dx * mx + dy * my + dz * mz;
      dx -= off * mx; dy -= off * my; dz -= off * mz;
      nx = mx; ny = my; nz = mz;
      from = beyond % 3;
      t = next;
    }
    return NO_REACH_LIMIT;
  };
  const brep = body.edges && body.edges.ids.length > 0 ? brepOnWeld(body.edges, weld) : null;
  // The candidates as slots of the table, then written out.
  const chosen = new Int32Array(edgeCount);
  let count = 0;
  for (let e = 0; e < edgeCount; e++) {
    const slot = order[e]!;
    const tb = second[slot]!;
    if (tb < 0) continue;
    const at = first[slot]!;
    const ta = Math.floor(at / 3), k = at % 3;
    if (faceIds[ta] !== faceIds[tb]) continue;
    const d = normals[ta * 3]! * normals[tb * 3]! + normals[ta * 3 + 1]! * normals[tb * 3 + 1]! + normals[ta * 3 + 2]! * normals[tb * 3 + 2]!;
    if (d >= COPLANAR_DOT) continue;
    if (brep) {
      const wa = wid[indices[ta * 3 + k]!]!, wb = wid[indices[ta * 3 + ((k + 1) % 3)]!]!;
      if (brep.points[wa] && brep.points[wb] && brep.segments.has(wa * w + wb)) continue;
    }
    chosen[count++] = slot;
  }
  const p = xyzLike(positions, count * 6), na = new Float32Array(count * 3), nb = new Float32Array(count * 3), ends = new Uint32Array(count * 2);
  const radii = new Float32Array(count), heights = new Float32Array(count), reaches = new Float32Array(count).fill(NO_REACH_LIMIT);
  for (let i = 0; i < count; i++) {
    const slot = chosen[i]!;
    const at = first[slot]!;
    const ta = Math.floor(at / 3), k = at % 3, tb = second[slot]!;
    const a = indices[ta * 3 + k]!, b = indices[ta * 3 + ((k + 1) % 3)]!;
    ends[i * 2] = wid[a]!;
    ends[i * 2 + 1] = wid[b]!;
    const edgeLength = Math.hypot(positions[b * 3]! - positions[a * 3]!, positions[b * 3 + 1]! - positions[a * 3 + 1]!, positions[b * 3 + 2]! - positions[a * 3 + 2]!);
    const dot = normals[ta * 3]! * normals[tb * 3]! + normals[ta * 3 + 1]! * normals[tb * 3 + 1]! + normals[ta * 3 + 2]! * normals[tb * 3 + 2]!;
    const height = (area2[ta]! + area2[tb]!) / 2 / Math.max(edgeLength, 1e-30);
    // The corner of the second triangle that is not on the edge; the side opposite to it is the edge.
    let free = 0;
    while (free < 2 && (wid[indices[tb * 3 + free]!] === wid[a] || wid[indices[tb * 3 + free]!] === wid[b])) free++;
    if (!hollowAcross(positions, body.normals, normals, ta * 3, a, indices[ta * 3 + ((k + 2) % 3)]!, indices[tb * 3 + free]!)) {
      heights[i] = height;
      radii[i] = Math.min(MAX_OUTLINE_RADIUS, height / Math.max(Math.acos(Math.max(-1, Math.min(1, dot))), 1e-6));
      if (radii[i]! > REACH_FLATNESS * height) {
        const one = edgeReach(ta, k);
        if (one < NO_REACH_LIMIT) reaches[i] = Math.min(NO_REACH_LIMIT, Math.max(one, edgeReach(tb, (free + 1) % 3)));
      }
    }
    for (let c = 0; c < 3; c++) {
      p[i * 6 + c] = positions[a * 3 + c]!;
      p[i * 6 + 3 + c] = positions[b * 3 + c]!;
      na[i * 3 + c] = normals[ta * 3 + c]!;
      nb[i * 3 + c] = normals[tb * 3 + c]!;
    }
  }
  return { positions: p, normalsA: na, normalsB: nb, heights, radii, reaches, ends, vertexCount: w, count };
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
export function silhouetteDashPhase(positions: XyzArray): { distanceStart: Float32Array; distanceEnd: Float32Array } {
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
  /** How far the surface runs on from the candidate (SilhouetteCandidates.reaches), mm; absent: without end. */
  reach?: number;
}

/**
 * The view-space z of a corner of the ribbon an outline is drawn with (the GPU does the same in three-lines.ts, silhouetteClip). The
 * ribbon is flat and as wide as the line, but the surface it outlines comes towards the eye on its inner side: with the ribbon at the
 * depth of the outline, the body's own faces beside it would hide the inner half of the line (the line would be drawn only 0.5 to 0.8
 * of its width from some directions). The corner takes the depth of the plane of the triangle that faces the eye, which holds the
 * outline: nearer on the inner side, farther on the outer side. A plane is linear in screen space, so the corners are enough. The shift
 * is limited (depth.ts, OUTLINE_PULL_FACET) so that the ribbon does not come through bodies that cover the outline. Where the triangle is
 * seen so nearly edge-on that its plane goes beyond that limit, it ends within a fraction of the line and the surface has made most of its way
 * towards the eye there already: a ribbon that rises evenly to the limit would lie behind it in between, so the whole width takes the limit.
 * A surface that ends at a sharp edge gains no more than the way to that edge along the view (the narrow rim of a wall, seen edge-on, is
 * nearly flat: by its curvature alone its outline would be pulled through whatever covers it).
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
  // The reach is measured square to the segment; along the view it is longer by how much the view runs along the segment.
  const line: Vec3 = [lineX, lineY, c.end[2] - c.start[2]];
  const alongShare = dot(line, c.ray) / Math.max(Math.hypot(lineX, lineY, line[2]), 1e-9);
  const reach = (c.reach ?? NO_REACH_LIMIT) / Math.sqrt(Math.max(1 - alongShare * alongShare, 1e-6));
  const pull = Math.min(Math.sqrt(2 * c.radius * across) + OUTLINE_PULL_FACET * c.height, reach, distance * OUTLINE_PULL_SHARE);
  const shift = hitZ - c.limb[2];
  return c.limb[2] + (Math.abs(shift) > pull ? pull : Math.max(shift, -distance * OUTLINE_PUSH_SHARE));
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
  /** Whether the point in pointA (the start of the edge being walked) is in front of the camera. */
  private fromSeen = false;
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

  /**
   * The length of candidate i for the current update, walked from its first point (`forward`) or from its last: in mm, or on the screen.
   * On the screen the point it is walked from was projected as the end of the edge before it in the chain (pointA, `fromKnown`), so a
   * chain projects each of its points once; the edges of a chain meet in the same welded vertex.
   */
  private lengthOf(i: number, forward: boolean, fromKnown: boolean): number {
    const project = this.project;
    if (project === null) return this.length[i]!;
    const { c, pointA, pointB } = this;
    const from = forward ? i * 6 : i * 6 + 3, to = forward ? i * 6 + 3 : i * 6;
    if (!fromKnown) this.fromSeen = project(c.positions[from]!, c.positions[from + 1]!, c.positions[from + 2]!, pointA);
    const toSeen = project(c.positions[to]!, c.positions[to + 1]!, c.positions[to + 2]!, pointB);
    const dx = pointB[0]! - pointA[0]!, dy = pointB[1]! - pointA[1]!;
    const length = this.fromSeen && toSeen ? Math.sqrt(dx * dx + dy * dy) : 0;
    // The end of this edge is where the next one starts.
    pointA[0] = pointB[0]!;
    pointA[1] = pointB[1]!;
    this.fromSeen = toSeen;
    return length;
  }

  /** Follows the chain that starts with edge `first` at its end `from`, giving each edge the length of the chain before it. */
  private walk(first: number, from: number): void {
    const { c, degree, firstEdge, secondEdge, visited, distanceStart, distanceEnd } = this;
    let edge = first, at = from, run = 0, fromKnown = false;
    for (;;) {
      visited[edge] = 1;
      const a = c.ends[edge * 2]!, b = c.ends[edge * 2 + 1]!;
      const forward = a === at;
      const next = forward ? b : a;
      const length = this.lengthOf(edge, forward, fromKnown);
      fromKnown = true;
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
