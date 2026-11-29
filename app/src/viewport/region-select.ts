// Region selection geometry: which candidates does a window frame, a freehand lasso or a paint stroke select?
// Pure 2D functions on screen-space data (CSS pixels, x right, y DOWN); no three.js, no DOM, no rendering.
//
// Rules (Konzept E89, like AutoCAD's window and crossing selection):
//   - Frame dragged left to right (or straight down/up): only candidates fully INSIDE the frame.
//   - Frame dragged right to left: also candidates the frame TOUCHES.
//   - Lasso drawn clockwise on the screen: fully inside only; counter-clockwise: also touching.
//   - Paint stroke: always touching (a part within the brush radius of the stroke).
//
// Preconditions the caller guarantees (this module does not check them):
//   - Every coordinate is finite and already projected to the screen in CSS pixels.
//   - Parts that lie behind the camera (or cross the near plane) are clipped or left out before they are passed in.
//   - Visibility is decided outside: the caller passes only parts that are eligible, e.g. only the visible ones unless
//     "select through" is on. A candidate made of the eligible parts only is judged by those parts only.
//
// Boundary rule: every region is CLOSED. A part that lies exactly on the frame or lasso border counts as inside and as
// touching. All tests on integer-valued pixel coordinates are exact (no epsilon); the only tolerance is 1e-6 px, used
// where the lasso test has to decide whether a computed midpoint lies on the lasso border.

import type { Vec2 } from "./types.ts";

// --- public types ------------------------------------------------------------------------------------------------

/** `inside`: every part of a candidate lies within the region. `touching`: any part intersects or lies within it. */
export type RegionMode = "inside" | "touching";

/** Axis-aligned box in screen pixels. */
export interface Bounds2 {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Something a region can select (a body, a component, a face, an edge, a sketch line ...) described by its screen-space
 * parts. All part arrays are flat: `triangles` x0 y0 x1 y1 x2 y2 per triangle, `segments` x0 y0 x1 y1 per segment (a
 * polyline of n points is n - 1 segments), `points` x y per point. Typed arrays are used as they are, without copying.
 * A candidate without any part is never selected.
 */
export interface RegionCandidate<Id = string> {
  id: Id;
  triangles?: ArrayLike<number>;
  segments?: ArrayLike<number>;
  points?: ArrayLike<number>;
  /** Optional precomputed bounds of all parts (see `candidateBounds`); saves one pass over the data per selection. */
  bounds?: Bounds2;
}

/** A frame from a drag. `minX..maxX` and `minY..maxY` are the corners in pixels. */
export interface RectRegion {
  kind: "rect";
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  mode: RegionMode;
}

/** A closed freehand polygon (the last point connects back to the first). Containment is even-odd. */
export interface PolygonRegion {
  kind: "polygon";
  points: readonly Vec2[];
  mode: RegionMode;
  /** Bounds of the polygon, precomputed by `lassoRegion`. */
  bounds: Bounds2;
  /** Polygon coordinates as flat typed arrays for the hot loops, filled by `lassoRegion`. */
  xs: Float64Array;
  ys: Float64Array;
}

/** A brush stroke: the polyline `points` thickened by `radius` pixels. Always `touching`. */
export interface PaintRegion {
  kind: "paint";
  points: readonly Vec2[];
  radius: number;
  /** Stroke bounds grown by the radius, precomputed by `paintRegion`. */
  bounds: Bounds2;
}

export type Region = RectRegion | PolygonRegion | PaintRegion;

/** Lassos whose absolute signed area is below this many square pixels select nothing. */
export const LASSO_MIN_AREA = 1;

// --- modes -------------------------------------------------------------------------------------------------------

/**
 * Mode of a frame dragged from `start` to `end`: left to right selects `inside`, right to left selects `touching`.
 * Equal x counts as left to right. The vertical direction does not matter.
 */
export function dragMode(start: Vec2, end: Vec2): RegionMode {
  return end[0] >= start[0] ? "inside" : "touching";
}

/**
 * Signed area of a closed path in square pixels, computed with the shoelace formula in client coordinates (y points
 * down). Positive means the path runs CLOCKWISE as the user sees it on the screen, negative counter-clockwise.
 * The path is closed implicitly from the last point to the first. For a self-intersecting path this is the sum of the
 * signed lobes, so lobes of opposite orientation cancel.
 */
export function signedArea(points: readonly Vec2[]): number {
  const n = points.length;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % n]!;
    sum += p[0] * q[1] - q[0] * p[1];
  }
  return sum / 2;
}

/**
 * Mode of a freehand lasso: clockwise on the screen (y down) selects `inside`, counter-clockwise `touching`.
 * Returns null when there is no usable lasso: fewer than three points, or |signed area| below `LASSO_MIN_AREA`
 * (which includes straight scribbles and figure-eights whose lobes cancel).
 */
export function lassoMode(points: readonly Vec2[]): RegionMode | null {
  if (points.length < 3) return null;
  const area = signedArea(points);
  if (!Number.isFinite(area) || Math.abs(area) < LASSO_MIN_AREA) return null;
  return area > 0 ? "inside" : "touching";
}

// --- region constructors -----------------------------------------------------------------------------------------

/**
 * Frame region from the drag start and end. The mode comes from `dragMode`. Returns null when the frame has no area
 * (zero width or height): a click is a pick, not a region.
 */
export function rectRegion(start: Vec2, end: Vec2): RectRegion | null {
  if (!isFinitePoint(start) || !isFinitePoint(end)) return null;
  const minX = Math.min(start[0], end[0]);
  const maxX = Math.max(start[0], end[0]);
  const minY = Math.min(start[1], end[1]);
  const maxY = Math.max(start[1], end[1]);
  if (maxX - minX <= 0 || maxY - minY <= 0) return null;
  return { kind: "rect", minX, minY, maxX, maxY, mode: dragMode(start, end) };
}

/**
 * Lasso region from a freehand path. The mode comes from `lassoMode` (orientation of the total signed area); the
 * containment rule is even-odd, so a self-intersecting path selects the parts covered an odd number of times (a hole
 * inside a loop stays unselected). Returns null for unusable paths (see `lassoMode`) or non-finite points.
 */
export function lassoRegion(points: readonly Vec2[]): PolygonRegion | null {
  if (!points.every(isFinitePoint)) return null;
  const mode = lassoMode(points);
  if (mode === null) return null;
  const n = points.length;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = points[i]![0];
    const y = points[i]![1];
    xs[i] = x;
    ys[i] = y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { kind: "polygon", points, mode, bounds: { minX, minY, maxX, maxY }, xs, ys };
}

/**
 * Paint region: the polyline `points` (one point is a dab) with `radius` pixels, always `touching`. A negative radius
 * counts as 0 (only parts the stroke line itself touches). Returns null for no points, non-finite points or radius.
 */
export function paintRegion(points: readonly Vec2[], radius: number): PaintRegion | null {
  if (points.length === 0 || !Number.isFinite(radius) || !points.every(isFinitePoint)) return null;
  const r = Math.max(0, radius);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  return { kind: "paint", points, radius: r, bounds: { minX: minX - r, minY: minY - r, maxX: maxX + r, maxY: maxY + r } };
}

function isFinitePoint(p: Vec2): boolean {
  return Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

// --- selection ---------------------------------------------------------------------------------------------------

/** Bounds of all parts of a candidate, or null when it has no part. A given `bounds` field is returned as it is. */
export function candidateBounds<Id>(c: RegionCandidate<Id>): Bounds2 | null {
  if (c.bounds) return c.bounds;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const arr of [c.triangles, c.segments, c.points]) {
    if (!arr) continue;
    const n = arr.length - (arr.length % 2);
    for (let i = 0; i < n; i += 2) {
      const x = arr[i]!;
      const y = arr[i + 1]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      any = true;
    }
  }
  return any ? { minX, minY, maxX, maxY } : null;
}

/** The ids of the candidates the region selects, in the order of `candidates`. */
export function selectInRegion<Id>(candidates: readonly RegionCandidate<Id>[], region: Region): Id[] {
  const out: Id[] = [];
  for (const c of candidates) if (isSelected(c, region)) out.push(c.id);
  return out;
}

/** True when the region selects this candidate. */
export function isSelected<Id>(c: RegionCandidate<Id>, region: Region): boolean {
  const b = candidateBounds(c);
  if (!b) return false;
  switch (region.kind) {
    case "rect":
      return region.mode === "inside" ? boundsInside(b, region) : rectTouches(c, b, region);
    case "polygon":
      return region.mode === "inside" ? polygonContains(c, b, region) : polygonTouches(c, b, region);
    case "paint":
      return paintTouches(c, b, region);
  }
}

function boundsInside(b: Bounds2, r: Bounds2): boolean {
  return b.minX >= r.minX && b.maxX <= r.maxX && b.minY >= r.minY && b.maxY <= r.maxY;
}

function boundsOverlap(a: Bounds2, b: Bounds2): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

// --- frame: touching ---------------------------------------------------------------------------------------------

function rectTouches<Id>(c: RegionCandidate<Id>, b: Bounds2, r: RectRegion): boolean {
  if (!boundsOverlap(b, r)) return false;
  const { minX, minY, maxX, maxY } = r;
  const pts = c.points;
  if (pts) {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const x = pts[i]!;
      const y = pts[i + 1]!;
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) return true;
    }
  }
  const segs = c.segments;
  if (segs) {
    for (let i = 0; i + 3 < segs.length; i += 4) {
      if (segmentTouchesRect(segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!, r)) return true;
    }
  }
  const tris = c.triangles;
  if (tris) {
    for (let i = 0; i + 5 < tris.length; i += 6) {
      if (triangleTouchesRect(tris[i]!, tris[i + 1]!, tris[i + 2]!, tris[i + 3]!, tris[i + 4]!, tris[i + 5]!, r)) return true;
    }
  }
  return false;
}

/** Closed segment against a closed rectangle: bounding boxes overlap and the rectangle is not strictly on one side of the line. */
export function segmentTouchesRect(ax: number, ay: number, bx: number, by: number, r: Bounds2): boolean {
  if (Math.max(ax, bx) < r.minX || Math.min(ax, bx) > r.maxX || Math.max(ay, by) < r.minY || Math.min(ay, by) > r.maxY) return false;
  // The line normal is the only extra separating axis; the box axes were the test above.
  const nx = by - ay;
  const ny = -(bx - ax);
  const lo = nx * ((nx > 0 ? r.minX : r.maxX) - ax) + ny * ((ny > 0 ? r.minY : r.maxY) - ay);
  const hi = nx * ((nx > 0 ? r.maxX : r.minX) - ax) + ny * ((ny > 0 ? r.maxY : r.minY) - ay);
  return !(lo > 0 || hi < 0);
}

/**
 * Closed triangle against a closed rectangle (separating axis test): true when they share at least one point, which
 * includes the rectangle lying completely inside a large triangle and a shared border or corner. Degenerate triangles
 * (zero area) behave like their segment or point.
 */
export function triangleTouchesRect(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: Bounds2): boolean {
  if (Math.max(ax, bx, cx) < r.minX || Math.min(ax, bx, cx) > r.maxX) return false;
  if (Math.max(ay, by, cy) < r.minY || Math.min(ay, by, cy) > r.maxY) return false;
  return !edgeSeparates(ax, ay, bx, by, cx, cy, r) && !edgeSeparates(bx, by, cx, cy, ax, ay, r) && !edgeSeparates(cx, cy, ax, ay, bx, by, r);
}

/** True when the line through edge a-b has the whole rectangle strictly on the side away from the third vertex c. */
function edgeSeparates(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: Bounds2): boolean {
  let nx = by - ay;
  let ny = -(bx - ax);
  const side = nx * (cx - ax) + ny * (cy - ay);
  if (side > 0) {
    nx = -nx;
    ny = -ny;
  }
  // n now points away from c. The rectangle corner that is lowest along n decides.
  const lo = nx * ((nx > 0 ? r.minX : r.maxX) - ax) + ny * ((ny > 0 ? r.minY : r.maxY) - ay);
  if (lo > 0) return true;
  if (side === 0) {
    // Collapsed triangle: the line is the whole shape, so the rectangle may also lie strictly on the other side.
    const hi = nx * ((nx > 0 ? r.maxX : r.minX) - ax) + ny * ((ny > 0 ? r.maxY : r.minY) - ay);
    if (hi < 0) return true;
  }
  return false;
}

// --- lasso -------------------------------------------------------------------------------------------------------

/**
 * Point in the closed region of a polygon (even-odd). A point on the border counts as inside. `tol` (pixels) widens
 * the border test to a distance; 0 means exact.
 */
export function pointInPolygon(px: number, py: number, xs: ArrayLike<number>, ys: ArrayLike<number>, tol = 0): boolean {
  const n = xs.length;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = xs[i]!;
    const yi = ys[i]!;
    const xj = xs[j]!;
    const yj = ys[j]!;
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  if (inside) return true;
  // Parity says outside: a point exactly on the border still counts as inside.
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = xs[i]!;
    const yi = ys[i]!;
    const xj = xs[j]!;
    const yj = ys[j]!;
    if (orient(xj, yj, xi, yi, px, py) === 0 && px >= Math.min(xi, xj) && px <= Math.max(xi, xj) && py >= Math.min(yi, yj) && py <= Math.max(yi, yj)) {
      return true;
    }
  }
  if (tol > 0) {
    const t2 = tol * tol;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      if (distSqPointSegment(px, py, xs[j]!, ys[j]!, xs[i]!, ys[i]!) <= t2) return true;
    }
  }
  return false;
}

function polygonContains<Id>(c: RegionCandidate<Id>, b: Bounds2, r: PolygonRegion): boolean {
  if (!boundsInside(b, r.bounds)) return false;
  const { xs, ys } = r;
  const pts = c.points;
  if (pts) {
    for (let i = 0; i + 1 < pts.length; i += 2) if (!pointInPolygon(pts[i]!, pts[i + 1]!, xs, ys)) return false;
  }
  const segs = c.segments;
  if (segs) {
    for (let i = 0; i + 3 < segs.length; i += 4) {
      if (!segmentInPolygon(segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!, xs, ys)) return false;
    }
  }
  const tris = c.triangles;
  if (tris) {
    for (let i = 0; i + 5 < tris.length; i += 6) {
      if (!triangleInPolygon(tris[i]!, tris[i + 1]!, tris[i + 2]!, tris[i + 3]!, tris[i + 4]!, tris[i + 5]!, xs, ys)) return false;
    }
  }
  return true;
}

/**
 * A closed segment lies completely in the closed polygon region: both ends are inside and every piece between two
 * crossings with the polygon border is inside too (so a concave notch between two inside ends is detected).
 */
function segmentInPolygon(ax: number, ay: number, bx: number, by: number, xs: ArrayLike<number>, ys: ArrayLike<number>): boolean {
  if (!pointInPolygon(ax, ay, xs, ys) || !pointInPolygon(bx, by, xs, ys)) return false;
  return segmentBetweenInsidePointsInPolygon(ax, ay, bx, by, xs, ys);
}

/** The part of `segmentInPolygon` after both ends are known to be inside: no border crossing leads out of the region. */
function segmentBetweenInsidePointsInPolygon(
  ax: number, ay: number, bx: number, by: number, xs: ArrayLike<number>, ys: ArrayLike<number>,
): boolean {
  if (ax === bx && ay === by) return true;
  const n = xs.length;
  const dx = bx - ax;
  const dy = by - ay;
  let ts: number[] | null = null;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const cx = xs[j]!;
    const cy = ys[j]!;
    const ex = xs[i]! - cx;
    const ey = ys[i]! - cy;
    if (Math.max(cx, xs[i]!) < Math.min(ax, bx) || Math.min(cx, xs[i]!) > Math.max(ax, bx)) continue;
    if (Math.max(cy, ys[i]!) < Math.min(ay, by) || Math.min(cy, ys[i]!) > Math.max(ay, by)) continue;
    const denom = dx * ey - dy * ex;
    const wx = cx - ax;
    const wy = cy - ay;
    if (denom !== 0) {
      const t = (wx * ey - wy * ex) / denom;
      const u = (wx * dy - wy * dx) / denom;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) (ts ??= []).push(t);
    } else if (wx * dy - wy * dx === 0) {
      // Collinear: the border edge's ends split the segment.
      const len2 = dx * dx + dy * dy;
      for (const [qx, qy] of [[cx, cy], [xs[i]!, ys[i]!]] as const) {
        const t = ((qx - ax) * dx + (qy - ay) * dy) / len2;
        if (t > 0 && t < 1) (ts ??= []).push(t);
      }
    }
  }
  if (!ts) return true;
  ts.sort((p, q) => p - q);
  let prev = 0;
  for (const t of [...ts, 1]) {
    if (t > prev) {
      const m = (prev + t) / 2;
      if (!pointInPolygon(ax + dx * m, ay + dy * m, xs, ys, 1e-6)) return false;
    }
    prev = t;
  }
  return true;
}

function triangleInPolygon(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, xs: ArrayLike<number>, ys: ArrayLike<number>,
): boolean {
  if (!pointInPolygon(ax, ay, xs, ys) || !pointInPolygon(bx, by, xs, ys) || !pointInPolygon(cx, cy, xs, ys)) return false;
  if (
    !segmentBetweenInsidePointsInPolygon(ax, ay, bx, by, xs, ys) || !segmentBetweenInsidePointsInPolygon(bx, by, cx, cy, xs, ys) ||
    !segmentBetweenInsidePointsInPolygon(cx, cy, ax, ay, xs, ys)
  ) {
    return false;
  }
  // The edges are inside; a border vertex strictly inside the triangle would mean a hole (even-odd) in it.
  const minX = Math.min(ax, bx, cx);
  const maxX = Math.max(ax, bx, cx);
  const minY = Math.min(ay, by, cy);
  const maxY = Math.max(ay, by, cy);
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]!;
    const y = ys[i]!;
    if (x > minX && x < maxX && y > minY && y < maxY && pointInTriangleStrict(x, y, ax, ay, bx, by, cx, cy)) return false;
  }
  return true;
}

function polygonTouches<Id>(c: RegionCandidate<Id>, b: Bounds2, r: PolygonRegion): boolean {
  if (!boundsOverlap(b, r.bounds)) return false;
  const { xs, ys } = r;
  const pb = r.bounds;
  const pts = c.points;
  if (pts) {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const x = pts[i]!;
      const y = pts[i + 1]!;
      if (x >= pb.minX && x <= pb.maxX && y >= pb.minY && y <= pb.maxY && pointInPolygon(x, y, xs, ys)) return true;
    }
  }
  const segs = c.segments;
  if (segs) {
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const ax = segs[i]!;
      const ay = segs[i + 1]!;
      const bx = segs[i + 2]!;
      const by = segs[i + 3]!;
      if (Math.max(ax, bx) < pb.minX || Math.min(ax, bx) > pb.maxX || Math.max(ay, by) < pb.minY || Math.min(ay, by) > pb.maxY) continue;
      if (pointInPolygon(ax, ay, xs, ys) || pointInPolygon(bx, by, xs, ys) || segmentCrossesBorder(ax, ay, bx, by, xs, ys)) return true;
    }
  }
  const tris = c.triangles;
  if (tris) {
    for (let i = 0; i + 5 < tris.length; i += 6) {
      const ax = tris[i]!;
      const ay = tris[i + 1]!;
      const bx = tris[i + 2]!;
      const by = tris[i + 3]!;
      const cx = tris[i + 4]!;
      const cy = tris[i + 5]!;
      if (Math.max(ax, bx, cx) < pb.minX || Math.min(ax, bx, cx) > pb.maxX) continue;
      if (Math.max(ay, by, cy) < pb.minY || Math.min(ay, by, cy) > pb.maxY) continue;
      if (triangleTouchesPolygon(ax, ay, bx, by, cx, cy, xs, ys)) return true;
    }
  }
  return false;
}

function triangleTouchesPolygon(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, xs: ArrayLike<number>, ys: ArrayLike<number>,
): boolean {
  if (pointInPolygon(ax, ay, xs, ys) || pointInPolygon(bx, by, xs, ys) || pointInPolygon(cx, cy, xs, ys)) return true;
  if (segmentCrossesBorder(ax, ay, bx, by, xs, ys) || segmentCrossesBorder(bx, by, cx, cy, xs, ys) || segmentCrossesBorder(cx, cy, ax, ay, xs, ys)) {
    return true;
  }
  // No triangle vertex in the region and no border crossing: the region can only lie inside the triangle.
  if (orient(ax, ay, bx, by, cx, cy) === 0) return false;
  for (let i = 0; i < xs.length; i++) {
    if (pointInTriangleClosed(xs[i]!, ys[i]!, ax, ay, bx, by, cx, cy)) return true;
  }
  return false;
}

/** True when the closed segment meets any edge of the closed polygon border. */
function segmentCrossesBorder(ax: number, ay: number, bx: number, by: number, xs: ArrayLike<number>, ys: ArrayLike<number>): boolean {
  const n = xs.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    if (segmentsIntersect(ax, ay, bx, by, xs[j]!, ys[j]!, xs[i]!, ys[i]!)) return true;
  }
  return false;
}

// --- paint -------------------------------------------------------------------------------------------------------

function paintTouches<Id>(c: RegionCandidate<Id>, b: Bounds2, r: PaintRegion): boolean {
  if (!boundsOverlap(b, r.bounds)) return false;
  const r2 = r.radius * r.radius;
  const stroke = r.points;
  const n = stroke.length;
  const rad = r.radius;
  // Calls `test` for every stroke piece (a lone point is a zero-length piece) whose grown box meets [x0..x1] x [y0..y1].
  const anyPiece = (x0: number, y0: number, x1: number, y1: number, test: (px: number, py: number, qx: number, qy: number) => boolean): boolean => {
    if (n === 1) {
      const p = stroke[0]!;
      return p[0] + rad >= x0 && p[0] - rad <= x1 && p[1] + rad >= y0 && p[1] - rad <= y1 && test(p[0], p[1], p[0], p[1]);
    }
    for (let k = 0; k + 1 < n; k++) {
      const p = stroke[k]!;
      const q = stroke[k + 1]!;
      if (Math.max(p[0], q[0]) + rad < x0 || Math.min(p[0], q[0]) - rad > x1) continue;
      if (Math.max(p[1], q[1]) + rad < y0 || Math.min(p[1], q[1]) - rad > y1) continue;
      if (test(p[0], p[1], q[0], q[1])) return true;
    }
    return false;
  };
  const pts = c.points;
  if (pts) {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const x = pts[i]!;
      const y = pts[i + 1]!;
      if (anyPiece(x, y, x, y, (px, py, qx, qy) => distSqPointSegment(x, y, px, py, qx, qy) <= r2)) return true;
    }
  }
  const segs = c.segments;
  if (segs) {
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const ax = segs[i]!;
      const ay = segs[i + 1]!;
      const bx = segs[i + 2]!;
      const by = segs[i + 3]!;
      if (anyPiece(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), (px, py, qx, qy) => distSqSegmentSegment(ax, ay, bx, by, px, py, qx, qy) <= r2)) {
        return true;
      }
    }
  }
  const tris = c.triangles;
  if (tris) {
    for (let i = 0; i + 5 < tris.length; i += 6) {
      const ax = tris[i]!;
      const ay = tris[i + 1]!;
      const bx = tris[i + 2]!;
      const by = tris[i + 3]!;
      const cx = tris[i + 4]!;
      const cy = tris[i + 5]!;
      const hit = anyPiece(
        Math.min(ax, bx, cx), Math.min(ay, by, cy), Math.max(ax, bx, cx), Math.max(ay, by, cy),
        (px, py, qx, qy) => distSqTriangleSegment(ax, ay, bx, by, cx, cy, px, py, qx, qy) <= r2,
      );
      if (hit) return true;
    }
  }
  return false;
}

// --- primitives --------------------------------------------------------------------------------------------------

/** Twice the signed area of triangle a, b, c: positive when c lies to the left of a->b in a y-up frame (exact on integers). */
function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function inBox(px: number, py: number, ax: number, ay: number, bx: number, by: number): boolean {
  return px >= Math.min(ax, bx) && px <= Math.max(ax, bx) && py >= Math.min(ay, by) && py <= Math.max(ay, by);
}

/** Closed segments a-b and c-d share at least one point (touching ends and collinear overlap count). */
export function segmentsIntersect(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number,
): boolean {
  if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx)) return false;
  if (Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) return false;
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  if (o1 === 0 && inBox(cx, cy, ax, ay, bx, by)) return true;
  if (o2 === 0 && inBox(dx, dy, ax, ay, bx, by)) return true;
  if (o3 === 0 && inBox(ax, ay, cx, cy, dx, dy)) return true;
  if (o4 === 0 && inBox(bx, by, cx, cy, dx, dy)) return true;
  return false;
}

/** Point strictly inside the triangle (not on its border); always false for a collapsed triangle. */
function pointInTriangleStrict(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const d1 = orient(ax, ay, bx, by, px, py);
  const d2 = orient(bx, by, cx, cy, px, py);
  const d3 = orient(cx, cy, ax, ay, px, py);
  return (d1 > 0 && d2 > 0 && d3 > 0) || (d1 < 0 && d2 < 0 && d3 < 0);
}

/** Point inside the triangle or on its border. The caller excludes collapsed triangles. */
function pointInTriangleClosed(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const d1 = orient(ax, ay, bx, by, px, py);
  const d2 = orient(bx, by, cx, cy, px, py);
  const d3 = orient(cx, cy, ax, ay, px, py);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/** Squared distance from a point to a segment (a zero-length segment is a point). */
export function distSqPointSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - (ax + dx * t);
  const ey = py - (ay + dy * t);
  return ex * ex + ey * ey;
}

function distSqSegmentSegment(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number,
): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    distSqPointSegment(ax, ay, cx, cy, dx, dy),
    distSqPointSegment(bx, by, cx, cy, dx, dy),
    distSqPointSegment(cx, cy, ax, ay, bx, by),
    distSqPointSegment(dx, dy, ax, ay, bx, by),
  );
}

/** Squared distance between the filled triangle and a segment p-q: 0 when they meet. */
function distSqTriangleSegment(
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number, px: number, py: number, qx: number, qy: number,
): number {
  if (segmentsIntersect(ax, ay, bx, by, px, py, qx, qy) || segmentsIntersect(bx, by, cx, cy, px, py, qx, qy) || segmentsIntersect(cx, cy, ax, ay, px, py, qx, qy)) {
    return 0;
  }
  // No border contact: either the segment lies inside the triangle or the closest points are at ends.
  if (orient(ax, ay, bx, by, cx, cy) !== 0 && pointInTriangleClosed(px, py, ax, ay, bx, by, cx, cy)) return 0;
  return Math.min(
    distSqPointSegment(px, py, ax, ay, bx, by), distSqPointSegment(px, py, bx, by, cx, cy), distSqPointSegment(px, py, cx, cy, ax, ay),
    distSqPointSegment(qx, qy, ax, ay, bx, by), distSqPointSegment(qx, qy, bx, by, cx, cy), distSqPointSegment(qx, qy, cx, cy, ax, ay),
    distSqPointSegment(ax, ay, px, py, qx, qy), distSqPointSegment(bx, by, px, py, qx, qy), distSqPointSegment(cx, cy, px, py, qx, qy),
  );
}
