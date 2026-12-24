// Region selection on a scene: which faces, bodies, components, edges and sketch lines does a frame, a lasso or a brush stroke select?
// Pure (no three.js, no DOM). It projects the scene to the screen, decides what is visible with a software depth buffer (depth-raster.ts)
// unless "Durch auswählen" is on, hands the visible screen parts of each candidate to the geometry of region-select.ts, and turns the
// parts that are selected into the refs of the enabled filter kinds. The rules of inside and touching are there.
//
// A candidate is judged by its VISIBLE parts only: a face that a body in front covers half of is selected by a frame that holds the
// visible half, and a body is selected by a frame that holds everything of it that can be seen. With "Durch auswählen" everything counts.
import { cameraBasis, type CameraBasis, isOrthographic, tanHalfFov, type Lens, type ViewState } from "./camera.ts";
import type { SegmentBuffers } from "./geometry.ts";
import { DepthRaster } from "./depth-raster.ts";
import type { Vec3 } from "./math.ts";
import { basisIn, type At } from "./placed-frame.ts";
import { isSelected, type Bounds2, type Region } from "./region-select.ts";
import { CAP_FACE } from "./section-clip.ts";
import { wantsSurfaces, type SelectFilter } from "./select-model.ts";
import type { EntityRef } from "./types.ts";
import type { XyzArray } from "./render-origin.ts";

/** A body as the selection sees it: its mesh, the triangles of each face and its edges. */
export interface SceneBody {
  id: string;
  /** The component it belongs to, or null. */
  component: string | null;
  /** Where the coordinates of its arrays lie in the world; absent: they are those of the world. */
  at?: At;
  /** Millimetres (float64 far from the origin, render-origin.ts XyzArray). */
  positions: XyzArray;
  indices: Uint32Array;
  /** The triangles (indices into the triangle list) of each engine face id. CAP_FACE: the closed cut of a section, which belongs to the body and hides what is behind it, but is no face. */
  faces: ReadonlyMap<number, Uint32Array>;
  edges: SegmentBuffers | null;
}

/** A finished sketch: its segments, the owner of a segment is the entity id. */
export interface SceneSketch {
  id: string;
  buffers: readonly SegmentBuffers[];
}

export interface SelectScene {
  view: ViewState;
  lens: Lens;
  bodies: readonly SceneBody[];
  sketches: readonly SceneSketch[];
  /** A wireframe style: nothing hides a line (edges and sketch lines count even behind a body). */
  linesSeeThrough: boolean;
}

export interface RegionQuery {
  region: Region;
  filter: SelectFilter;
  /** "Durch auswählen": hidden parts count too. */
  through: boolean;
}

const NEAR_DEPTH = 1e-3;
/** A line is cut into pieces of about this many CSS px when its visible parts are looked for. */
const LINE_STEP_PX = 4;
const MAX_LINE_PIECES = 64;
/** A visible run of a line shorter than this (CSS px) is a sliver where the line leaves a silhouette, not a visible part (a short line counts whole). */
const MIN_VISIBLE_RUN_PX = 6;

/** What the camera needs to put a world point on the screen, kept together so projecting a mesh is a tight loop. */
class Projector {
  readonly eye: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly tanY: number;
  readonly aspect: number;
  readonly ortho: boolean;
  readonly distance: number;
  readonly width: number;
  readonly height: number;

  constructor(view: ViewState, lens: Lens, basis: CameraBasis = cameraBasis(view)) {
    this.eye = basis.eye;
    this.right = basis.right;
    this.up = basis.up;
    this.forward = basis.forward;
    this.tanY = tanHalfFov(lens);
    this.aspect = lens.width / Math.max(1, lens.height);
    this.ortho = isOrthographic(view);
    this.distance = view.distance;
    this.width = lens.width;
    this.height = lens.height;
  }

  /** Writes x, y, depth of a world point into `out` and returns true, or returns false for a point on or behind the camera plane. */
  project(x: number, y: number, z: number, out: Float64Array): boolean {
    const rx = x - this.eye[0], ry = y - this.eye[1], rz = z - this.eye[2];
    const depth = rx * this.forward[0] + ry * this.forward[1] + rz * this.forward[2];
    if (depth <= NEAR_DEPTH) return false;
    const half = this.ortho ? this.distance * this.tanY : depth * this.tanY;
    const ndcX = (rx * this.right[0] + ry * this.right[1] + rz * this.right[2]) / (half * this.aspect);
    const ndcY = (rx * this.up[0] + ry * this.up[1] + rz * this.up[2]) / half;
    out[0] = ((ndcX + 1) / 2) * this.width;
    out[1] = ((1 - ndcY) / 2) * this.height;
    out[2] = depth;
    return true;
  }
}

interface ProjectedMesh {
  x: Float32Array;
  y: Float32Array;
  d: Float32Array;
  /** 1 where the vertex is in front of the camera. */
  ok: Uint8Array;
}

function projectMesh(p: Projector, positions: XyzArray): ProjectedMesh {
  const n = positions.length / 3;
  const m: ProjectedMesh = { x: new Float32Array(n), y: new Float32Array(n), d: new Float32Array(n), ok: new Uint8Array(n) };
  const out = new Float64Array(3);
  for (let i = 0; i < n; i++) {
    if (!p.project(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!, out)) continue;
    m.x[i] = out[0]!;
    m.y[i] = out[1]!;
    m.d[i] = out[2]!;
    m.ok[i] = 1;
  }
  return m;
}

/** The box a region reaches (a brush stroke grown by its radius). Anything outside it can neither be inside nor touched. */
export function regionBounds(region: Region): Bounds2 {
  return region.kind === "rect" ? { minX: region.minX, minY: region.minY, maxX: region.maxX, maxY: region.maxY } : region.bounds;
}

/** True for the regions that select what they touch (a right-to-left frame, a counter-clockwise lasso, any brush stroke). */
export function regionTouches(region: Region): boolean {
  return region.kind === "paint" || region.mode === "touching";
}

function overlaps(a: Bounds2, b: Bounds2): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

// --- visibility of a triangle ------------------------------------------------------------------------------------------

/** The sample points of a triangle: its middle, its corners and edge middles pulled in a little, and a grid when it is big on the screen. */
function triangleSamples(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): [number, number, number][] {
  // Each sample is its three barycentric weights.
  const out: [number, number, number][] = [[1 / 3, 1 / 3, 1 / 3]];
  const k = 0.12;
  const corner = 1 - 2 * k;
  out.push([corner, k, k], [k, corner, k], [k, k, corner]);
  out.push([0.45, 0.45, 0.1], [0.1, 0.45, 0.45], [0.45, 0.1, 0.45]);
  const area = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
  if (area > 400) {
    const n = Math.min(10, Math.ceil(Math.sqrt(area / 100)));
    for (let i = 1; i < n; i++) {
      for (let j = 1; i + j < n; j++) out.push([i / n, j / n, (n - i - j) / n]);
    }
  }
  return out;
}

/** A triangle counts as seen when this many of its samples are not hidden (one lone sample at a silhouette is a sliver, not a face). */
const SAMPLES_TO_BE_SEEN = 2;
/** A partly covered triangle is cut into four down to this edge length (CSS px) and at most this many times. */
const PART_PX = 10;
const MAX_SPLITS = 5;
/** The depth tolerance of a surface sample as a share of the one of a line. */
const SURFACE_EPSILON_SHARE = 0.1;

/** True when enough samples of the triangle are not hidden by what is drawn in front of it. */
function triangleVisible(raster: DepthRaster, m: ProjectedMesh, i0: number, i1: number, i2: number, epsilon: number, ortho: boolean): boolean {
  const ax = m.x[i0]!, ay = m.y[i0]!, bx = m.x[i1]!, by = m.y[i1]!, cx = m.x[i2]!, cy = m.y[i2]!;
  const qa = ortho ? m.d[i0]! : 1 / m.d[i0]!, qb = ortho ? m.d[i1]! : 1 / m.d[i1]!, qc = ortho ? m.d[i2]! : 1 / m.d[i2]!;
  let seen = 0;
  for (const [u, v, w] of triangleSamples(ax, ay, bx, by, cx, cy)) {
    const q = u * qa + v * qb + w * qc;
    const d = ortho ? q : 1 / q;
    if (!raster.occluded(u * ax + v * bx + w * cx, u * ay + v * by + w * cy, d, epsilon) && ++seen >= SAMPLES_TO_BE_SEEN) return true;
  }
  return false;
}

// --- the evaluation -------------------------------------------------------------------------------------------------------

/** The refs the region selects, in the order components, bodies, faces, edges, sketch lines. */
export function selectInScene(scene: SelectScene, query: RegionQuery): EntityRef[] {
  const { region, filter, through } = query;
  const rb = regionBounds(region);
  const touching = regionTouches(region);
  const basis = cameraBasis(scene.view);
  const projector = new Projector(scene.view, scene.lens, basis);
  // A placed body is looked at in its own coordinates: there is nothing to move, and everything on the screen comes out the same.
  const projectors = scene.bodies.map((b) => (b.at ? new Projector(scene.view, scene.lens, basisIn(b.at, basis)) : projector));
  const epsilon = Math.max(scene.view.distance * 2e-3, 1e-4);
  const needSurfaces = wantsSurfaces(filter);
  // A face lying on another face of a body in front is hidden by it, so surfaces are tested with a much smaller tolerance than the lines on them.
  const surfaceEpsilon = epsilon * SURFACE_EPSILON_SHARE;
  const needRaster = !through && (needSurfaces || ((filter.edge || filter.sketch) && !scene.linesSeeThrough));

  const meshes = needSurfaces || needRaster ? scene.bodies.map((b, bi) => projectMesh(projectors[bi]!, b.positions)) : [];
  let raster: DepthRaster | null = null;
  if (needRaster) {
    raster = new DepthRaster(scene.lens.width, scene.lens.height, projector.ortho);
    scene.bodies.forEach((b, bi) => {
      const m = meshes[bi]!;
      for (let t = 0; t < b.indices.length / 3; t++) {
        const i0 = b.indices[t * 3]!, i1 = b.indices[t * 3 + 1]!, i2 = b.indices[t * 3 + 2]!;
        if (!m.ok[i0] || !m.ok[i1] || !m.ok[i2]) continue;
        raster!.drawTriangle(m.x[i0]!, m.y[i0]!, m.d[i0]!, m.x[i1]!, m.y[i1]!, m.d[i1]!, m.x[i2]!, m.y[i2]!, m.d[i2]!);
      }
    });
  }

  const components: EntityRef[] = [];
  const bodies: EntityRef[] = [];
  const faces: EntityRef[] = [];
  const edges: EntityRef[] = [];
  const sketches: EntityRef[] = [];

  if (needSurfaces) {
    // Per component: the bodies' states, for the rule "everything visible of it is selected" (inside) or "something of it is" (touching).
    const componentState = new Map<string, { visible: number; selected: number; visibleUnselected: number }>();
    scene.bodies.forEach((b, bi) => {
      const m = meshes[bi]!;
      let visibleFaces = 0, selectedFaces = 0, visibleUnselected = 0;
      for (const [faceId, tris] of b.faces) {
        const box = trianglesBox(m, b.indices, tris);
        if (!box) continue;
        let visible = false;
        let selected = false;
        if (overlaps(box, rb)) {
          const parts = visibleTriangles(m, b.indices, tris, raster, surfaceEpsilon, projector.ortho);
          visible = parts.length > 0;
          selected = visible && isSelected({ id: 0, triangles: parts }, region);
        } else if (!touching && (filter.body || filter.component)) {
          // Outside the frame, but if any of it can be seen, the body is not entirely inside.
          visible = anyTriangleVisible(m, b.indices, tris, raster, surfaceEpsilon, projector.ortho);
        }
        if (visible) visibleFaces++;
        if (selected) {
          selectedFaces++;
          if (filter.face && faceId !== CAP_FACE) faces.push({ kind: "face", bodyId: b.id, faceId });
        } else if (visible) visibleUnselected++;
      }
      const bodyOn = touching ? selectedFaces > 0 : visibleFaces > 0 && visibleUnselected === 0;
      if (bodyOn && filter.body) bodies.push({ kind: "body", bodyId: b.id });
      if (b.component !== null) {
        const st = componentState.get(b.component) ?? { visible: 0, selected: 0, visibleUnselected: 0 };
        if (visibleFaces > 0) st.visible++;
        if (bodyOn) st.selected++;
        else if (visibleFaces > 0) st.visibleUnselected++;
        componentState.set(b.component, st);
      }
    });
    if (filter.component) {
      for (const [componentId, st] of componentState) {
        const on = touching ? st.selected > 0 : st.visible > 0 && st.visibleUnselected === 0;
        if (on) components.push({ kind: "component", componentId });
      }
    }
  }

  const linesHidden = !through && !scene.linesSeeThrough;
  if (filter.edge) {
    for (const [bi, b] of scene.bodies.entries()) {
      if (!b.edges) continue;
      for (const owner of ownersInRegion(projectors[bi]!, b.edges, rb)) {
        const parts = visibleSegments(projectors[bi]!, b.edges, owner, linesHidden ? raster : null, epsilon);
        if (parts.length > 0 && isSelected({ id: 0, segments: parts }, region)) edges.push({ kind: "edge", bodyId: b.id, edgeId: owner });
      }
    }
  }
  if (filter.sketch) {
    for (const s of scene.sketches) {
      const seen = new Set<number>();
      for (const buffers of s.buffers) {
        for (const owner of ownersInRegion(projector, buffers, rb)) {
          if (seen.has(owner)) continue;
          const parts = visibleSegments(projector, buffers, owner, linesHidden ? raster : null, epsilon);
          if (parts.length > 0 && isSelected({ id: 0, segments: parts }, region)) {
            seen.add(owner);
            sketches.push({ kind: "sketch", sketchId: s.id, entityId: owner });
          }
        }
      }
    }
  }
  return [...components, ...bodies, ...faces, ...edges, ...sketches];
}

function trianglesBox(m: ProjectedMesh, indices: Uint32Array, tris: Uint32Array): Bounds2 | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let k = 0; k < tris.length; k++) {
    const t = tris[k]!;
    for (let c = 0; c < 3; c++) {
      const v = indices[t * 3 + c]!;
      if (!m.ok[v]) continue;
      const x = m.x[v]!, y = m.y[v]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

/**
 * The screen triangles of a face that can be seen (all of them without a depth buffer), x0 y0 x1 y1 x2 y2 per triangle. A triangle that is
 * partly covered is cut into four again and again, down to about ten pixels, so the part that remains is where the face really shows
 * (a thin frame over the covered half of a big face must not select it).
 */
function visibleTriangles(m: ProjectedMesh, indices: Uint32Array, tris: Uint32Array, raster: DepthRaster | null, epsilon: number, ortho: boolean): number[] {
  const out: number[] = [];
  for (let k = 0; k < tris.length; k++) {
    const t = tris[k]!;
    const i0 = indices[t * 3]!, i1 = indices[t * 3 + 1]!, i2 = indices[t * 3 + 2]!;
    if (!m.ok[i0] || !m.ok[i1] || !m.ok[i2]) continue;
    if (!raster) {
      out.push(m.x[i0]!, m.y[i0]!, m.x[i1]!, m.y[i1]!, m.x[i2]!, m.y[i2]!);
      continue;
    }
    const q = (i: number) => (ortho ? m.d[i]! : 1 / m.d[i]!);
    emitVisible(raster, out, m.x[i0]!, m.y[i0]!, q(i0), m.x[i1]!, m.y[i1]!, q(i1), m.x[i2]!, m.y[i2]!, q(i2), epsilon, ortho, 0);
  }
  return out;
}

/** Counts the samples of a triangle (corners as screen position and q = depth or 1 / depth) that are not hidden. */
function seenSamples(raster: DepthRaster, ax: number, ay: number, qa: number, bx: number, by: number, qb: number, cx: number, cy: number, qc: number, epsilon: number, ortho: boolean): { seen: number; total: number } {
  let seen = 0;
  const samples = triangleSamples(ax, ay, bx, by, cx, cy);
  for (const [u, v, w] of samples) {
    const q = u * qa + v * qb + w * qc;
    if (!raster.occluded(u * ax + v * bx + w * cx, u * ay + v * by + w * cy, ortho ? q : 1 / q, epsilon)) seen++;
  }
  return { seen, total: samples.length };
}

function emitVisible(
  raster: DepthRaster, out: number[], ax: number, ay: number, qa: number, bx: number, by: number, qb: number, cx: number, cy: number, qc: number,
  epsilon: number, ortho: boolean, level: number,
): void {
  const { seen, total } = seenSamples(raster, ax, ay, qa, bx, by, qb, cx, cy, qc, epsilon, ortho);
  if (seen === 0) return;
  if (seen === total) {
    out.push(ax, ay, bx, by, cx, cy);
    return;
  }
  const size = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy));
  if (level >= MAX_SPLITS || size <= PART_PX) {
    // A leaf that is mostly seen stays whole; a sliver at a silhouette (a lone sample) goes.
    if (seen >= SAMPLES_TO_BE_SEEN && seen * 2 >= total) out.push(ax, ay, bx, by, cx, cy);
    return;
  }
  const mx = (ax + bx) / 2, my = (ay + by) / 2, mq = (qa + qb) / 2;
  const nx = (bx + cx) / 2, ny = (by + cy) / 2, nq = (qb + qc) / 2;
  const ox = (cx + ax) / 2, oy = (cy + ay) / 2, oq = (qc + qa) / 2;
  emitVisible(raster, out, ax, ay, qa, mx, my, mq, ox, oy, oq, epsilon, ortho, level + 1);
  emitVisible(raster, out, mx, my, mq, bx, by, qb, nx, ny, nq, epsilon, ortho, level + 1);
  emitVisible(raster, out, ox, oy, oq, nx, ny, nq, cx, cy, qc, epsilon, ortho, level + 1);
  emitVisible(raster, out, mx, my, mq, nx, ny, nq, ox, oy, oq, epsilon, ortho, level + 1);
}

function anyTriangleVisible(m: ProjectedMesh, indices: Uint32Array, tris: Uint32Array, raster: DepthRaster | null, epsilon: number, ortho: boolean): boolean {
  for (let k = 0; k < tris.length; k++) {
    const t = tris[k]!;
    const i0 = indices[t * 3]!, i1 = indices[t * 3 + 1]!, i2 = indices[t * 3 + 2]!;
    if (!m.ok[i0] || !m.ok[i1] || !m.ok[i2]) continue;
    if (!raster || triangleVisible(raster, m, i0, i1, i2, epsilon, ortho)) return true;
  }
  return false;
}

// --- lines ------------------------------------------------------------------------------------------------------------------

/** The owners of a buffer whose projected box overlaps the region's box. */
function ownersInRegion(p: Projector, buffers: SegmentBuffers, rb: Bounds2): number[] {
  const boxes = new Map<number, Bounds2>();
  const a = new Float64Array(3), b = new Float64Array(3);
  const pos = buffers.positions;
  for (let s = 0; s < buffers.segmentCount; s++) {
    const ends = clipSegment(p, pos, s, a, b);
    if (!ends) continue;
    const owner = buffers.owners[s]!;
    const box = boxes.get(owner);
    const minX = Math.min(a[0]!, b[0]!), maxX = Math.max(a[0]!, b[0]!), minY = Math.min(a[1]!, b[1]!), maxY = Math.max(a[1]!, b[1]!);
    if (box) {
      box.minX = Math.min(box.minX, minX);
      box.maxX = Math.max(box.maxX, maxX);
      box.minY = Math.min(box.minY, minY);
      box.maxY = Math.max(box.maxY, maxY);
    } else {
      boxes.set(owner, { minX, minY, maxX, maxY });
    }
  }
  const out: number[] = [];
  for (const [owner, box] of boxes) if (overlaps(box, rb)) out.push(owner);
  return out;
}

/** Projects segment `s` of a position array with the part behind the camera cut away: writes both ends (x, y, depth), and the cut ends in the world into `world`; false when nothing of it is in front. */
function clipSegment(p: Projector, pos: XyzArray, s: number, outA: Float64Array, outB: Float64Array, world?: Float64Array): boolean {
  let ax = pos[s * 6]!, ay = pos[s * 6 + 1]!, az = pos[s * 6 + 2]!;
  let bx = pos[s * 6 + 3]!, by = pos[s * 6 + 4]!, bz = pos[s * 6 + 5]!;
  const f = p.forward, e = p.eye;
  const za = (ax - e[0]) * f[0] + (ay - e[1]) * f[1] + (az - e[2]) * f[2];
  const zb = (bx - e[0]) * f[0] + (by - e[1]) * f[1] + (bz - e[2]) * f[2];
  if (za <= NEAR_DEPTH * 2 && zb <= NEAR_DEPTH * 2) return false;
  if (za <= NEAR_DEPTH * 2) {
    const t = (NEAR_DEPTH * 2 - za) / (zb - za);
    ax += (bx - ax) * t; ay += (by - ay) * t; az += (bz - az) * t;
  } else if (zb <= NEAR_DEPTH * 2) {
    const t = (NEAR_DEPTH * 2 - zb) / (za - zb);
    bx += (ax - bx) * t; by += (ay - by) * t; bz += (az - bz) * t;
  }
  if (!p.project(ax, ay, az, outA) || !p.project(bx, by, bz, outB)) return false;
  if (world) {
    world[0] = ax; world[1] = ay; world[2] = az; world[3] = bx; world[4] = by; world[5] = bz;
  }
  return true;
}

/**
 * The parts of an owner's segments that can be seen, x0 y0 x1 y1 per part. Without a depth buffer (`raster` null: "Durch auswählen", a
 * wireframe) every segment is one part. A segment is cut into short pieces, the pieces whose middle is not hidden are joined again.
 */
function visibleSegments(p: Projector, buffers: SegmentBuffers, owner: number, raster: DepthRaster | null, epsilon: number): number[] {
  const out: number[] = [];
  const a = new Float64Array(3), b = new Float64Array(3), world = new Float64Array(6), q = new Float64Array(3), r = new Float64Array(3);
  const pos = buffers.positions;
  for (let s = 0; s < buffers.segmentCount; s++) {
    if (buffers.owners[s] !== owner) continue;
    if (!clipSegment(p, pos, s, a, b, world)) continue;
    if (!raster) {
      out.push(a[0]!, a[1]!, b[0]!, b[1]!);
      continue;
    }
    const length = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
    const n = Math.max(1, Math.min(MAX_LINE_PIECES, Math.ceil(length / LINE_STEP_PX)));
    let from = -1;
    const at = (t: number, into: Float64Array) => p.project(world[0]! + (world[3]! - world[0]!) * t, world[1]! + (world[4]! - world[1]!) * t, world[2]! + (world[5]! - world[2]!) * t, into);
    const close = (t: number) => {
      if (from < 0) return;
      if (at(from, q) && at(t, r) && (Math.hypot(r[0]! - q[0]!, r[1]! - q[1]!) >= Math.min(MIN_VISIBLE_RUN_PX, length * 0.9))) out.push(q[0]!, q[1]!, r[0]!, r[1]!);
      from = -1;
    };
    for (let k = 0; k < n; k++) {
      const mid = (k + 0.5) / n;
      const visible = at(mid, q) && !raster.occluded(q[0]!, q[1]!, q[2]!, epsilon);
      if (visible) {
        if (from < 0) from = k / n;
      } else {
        close(k / n);
      }
    }
    close(1);
  }
  return out;
}

