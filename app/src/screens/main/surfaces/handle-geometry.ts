// The box that is drawn on a part to size and turn its pattern: which side of the body it lies on, which piece of the pattern it frames, and what a drag means. All of it
// in the coordinates of the body, in mm. Pure and testable; SurfaceHandle.tsx draws it.
import { tileAt } from "../../../materials/box-projection.ts";
import type { Vec3 } from "../../../viewport/math.ts";

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export interface SideSpot {
  /** Out of the body. */
  readonly normal: Vec3;
  /** Area seen from straight ahead. */
  readonly area: number;
  /** A place on the surface near the middle of the side. */
  readonly point: Vec3;
  /** The corners of the triangles of the side, nine numbers each. */
  readonly triangles: readonly number[];
}

interface Mesh {
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
  readonly triangleFace: ArrayLike<number>;
}

/** The up to six sides of a body (or of some of its faces) the pattern is laid on from. */
export function sidesOf({ positions, indices, triangleFace }: Mesh, faces: ReadonlySet<number> | null): SideSpot[] {
  const sums = Array.from({ length: 6 }, () => ({ area: 0, sum: [0, 0, 0] as [number, number, number], corners: [] as number[] }));
  const triangles: { side: number; middle: Vec3 }[] = [];
  for (let t = 0; t * 3 < indices.length; t++) {
    if (faces && !faces.has(triangleFace[t]!)) continue;
    const [a, b, c] = [0, 1, 2].map((k) => {
      const i = indices[t * 3 + k]! * 3;
      return [positions[i]!, positions[i + 1]!, positions[i + 2]!] as const;
    }) as [Vec3, Vec3, Vec3];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const axis = [0, 1, 2].reduce((best, i) => (Math.abs(n[i]!) > Math.abs(n[best]!) ? i : best), 2);
    const area = Math.abs(n[axis]!) / 2, side = axis * 2 + (n[axis]! < 0 ? 1 : 0);
    if (area === 0) continue;
    const middle: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    const into = sums[side]!;
    into.area += area;
    into.corners.push(...a, ...b, ...c);
    for (const i of [0, 1, 2] as const) into.sum[i] += middle[i] * area;
    triangles.push({ side, middle });
  }
  return sums.flatMap(({ area, sum, corners }, side) => {
    if (area === 0) return [];
    const mid: Vec3 = [sum[0] / area, sum[1] / area, sum[2] / area];
    const far = (p: Vec3): number => (p[0] - mid[0]) ** 2 + (p[1] - mid[1]) ** 2 + (p[2] - mid[2]) ** 2;
    let near: Vec3 | null = null;
    for (const t of triangles) if (t.side === side && (near === null || far(t.middle) < far(near))) near = t.middle;
    const normal: [number, number, number] = [0, 0, 0];
    normal[side >> 1] = side % 2 === 0 ? 1 : -1;
    // On a flat side the middle itself lies in the plane of the nearest triangle.
    const point = [...near!] as [number, number, number], axis = side >> 1;
    if (Math.abs(near![axis]! - mid[axis]!) < 1e-6) for (const i of [0, 1, 2] as const) point[i] = mid[i];
    return [{ normal, area, point, triangles: corners }];
  });
}

/** The side that shows best to an eye in this direction (unit vector, from the part to the eye). The side that was shown stays until another is clearly better. */
export function facingSide(sides: readonly SideSpot[], toEye: Vec3, before: Vec3 | null): SideSpot | null {
  const seen = (s: SideSpot): number => s.area * Math.max(0, dot(s.normal, toEye));
  const best = sides.reduce<SideSpot | null>((b, s) => (seen(s) > (b ? seen(b) : 0) ? s : b), null);
  const old = before && sides.find((s) => dot(s.normal, before) > 0.99);
  return best && old && dot(old.normal, toEye) > 0.17 && seen(old) > seen(best) * 0.6 ? old : best;
}

const CELLS = 48;
interface Cells {
  /** Lower corner and cells per mm, for the two axes across the side. */
  readonly low: readonly [number, number];
  readonly per: readonly [number, number];
  readonly at: readonly (readonly number[])[];
}
const cellOf = (value: number, low: number, per: number): number => Math.min(CELLS - 1, Math.max(0, Math.floor((value - low) * per)));
const indexed = new WeakMap<readonly number[], Cells>();
/** Which triangles lie where, so that a fine curved body is asked as fast as a box. */
function cellsOf(t: readonly number[], i: number, j: number): Cells {
  const known = indexed.get(t);
  if (known) return known;
  const low: [number, number] = [Infinity, Infinity], high: [number, number] = [-Infinity, -Infinity];
  for (let k = 0; k < t.length; k += 3) {
    low[0] = Math.min(low[0], t[k + i]!);
    low[1] = Math.min(low[1], t[k + j]!);
    high[0] = Math.max(high[0], t[k + i]!);
    high[1] = Math.max(high[1], t[k + j]!);
  }
  const per = [CELLS / (high[0] - low[0] || 1), CELLS / (high[1] - low[1] || 1)] as const, at: number[][] = Array.from({ length: CELLS * CELLS }, () => []);
  for (let k = 0; k < t.length; k += 9) {
    const xs = [t[k + i]!, t[k + 3 + i]!, t[k + 6 + i]!], ys = [t[k + j]!, t[k + 3 + j]!, t[k + 6 + j]!];
    const x1 = cellOf(Math.max(...xs), low[0], per[0]), y1 = cellOf(Math.max(...ys), low[1], per[1]);
    for (let y = cellOf(Math.min(...ys), low[1], per[1]); y <= y1; y++) for (let x = cellOf(Math.min(...xs), low[0], per[0]); x <= x1; x++) at[y * CELLS + x]!.push(k);
  }
  const made = { low, per, at };
  indexed.set(t, made);
  return made;
}

/** Whether the side has surface at a place seen from straight ahead, not deeper or higher than `within` mm from the place. */
export function covers({ normal, triangles: t }: Pick<SideSpot, "normal" | "triangles">, p: Vec3, within: number): boolean {
  const axis = normal.findIndex((n) => n !== 0), i = (axis + 1) % 3, j = (axis + 2) % 3, x = p[i]!, y = p[j]!;
  const { low, per, at } = cellsOf(t, i, j);
  for (const k of at[cellOf(y, low[1], per[1]) * CELLS + cellOf(x, low[0], per[0])]!) {
    const ax = t[k + i]! - x, ay = t[k + j]! - y, bx = t[k + 3 + i]! - x, by = t[k + 3 + j]! - y, cx = t[k + 6 + i]! - x, cy = t[k + 6 + j]! - y;
    const u = bx * cy - by * cx, v = cx * ay - cy * ax, w = ax * by - ay * bx, whole = u + v + w;
    if (whole === 0 || Math.min(u / whole, v / whole, w / whole) < -1e-9) continue;
    const depth = (u * t[k + axis]! + v * t[k + 3 + axis]! + w * t[k + 6 + axis]!) / whole;
    if (Math.abs(depth - p[axis]!) <= within) return true;
  }
  return false;
}

/** How far a curved side may bend away under a box that still counts as lying on it: a share of the box. */
const BEND = 0.5;
const bendOf = (b: HandleBox): number => Math.max(b.width, b.height) * BEND;

const cornersOn = (side: SideSpot, b: HandleBox): number => [[0, 0], [b.width, 0], [b.width, b.height], [0, b.height]].filter(([u, v]) => covers(side, pointIn(b, u!, v!), bendOf(b))).length;
/** All four corners lie on the part. */
export const liesOn = (side: SideSpot, b: HandleBox): boolean => cornersOn(side, b) === 4;

/** The box of so many repeats that lies best on the part: the one around the middle of the side or one of its neighbours, always on the lines of the pattern. */
export function boxOn(side: SideSpot, lay: Lay, repeats: number): HandleBox {
  const own = boxAt(lay, side.point, side.normal, repeats), off = (b: HandleBox): number => Math.hypot(...pointIn(b, b.width / 2, b.height / 2).map((n, i) => n - side.point[i]!));
  let best = own, corners = cornersOn(side, own);
  for (const du of [-1, 0, 1]) {
    for (const dv of [-1, 0, 1]) {
      const b = { ...own, origin: pointIn(own, du * own.width, dv * own.height) }, on = cornersOn(side, b);
      if (on > corners || (on === corners && off(b) < off(best) - 1e-6)) [best, corners] = [b, on];
    }
  }
  return best;
}

export interface Stretch {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly on: boolean;
}
const STEPS = 32;

/** The outline of the box in stretches that lie on the part and stretches beside it. */
export function outline(side: SideSpot, b: HandleBox): Stretch[] {
  const corners = [[0, 0], [b.width, 0], [b.width, b.height], [0, b.height]] as const, within = bendOf(b);
  return corners.flatMap(([u0, v0], c) => {
    const [u1, v1] = corners[(c + 1) % 4]!, at = (s: number): Vec3 => pointIn(b, u0 + ((u1 - u0) * s) / STEPS, v0 + ((v1 - v0) * s) / STEPS);
    const out: { from: Vec3; to: Vec3; on: boolean }[] = [];
    for (let s = 0; s < STEPS; s++) {
      const on = covers(side, at(s + 0.5), within), last = out.at(-1);
      if (last?.on === on) last.to = at(s + 1);
      else out.push({ from: at(s), to: at(s + 1), on });
    }
    return out;
  });
}

/**
 * The part of the pattern the box frames: half as much, again and again, until the box lies on the part. It stays on lines of the pattern, and never gets smaller
 * than `minPx` on the screen; a part smaller than that is framed with some of the box beside it.
 */
export function repeatsOn(side: SideSpot, lay: Lay, start: number, pxPerMm: number, minPx: number): number {
  let n = start;
  while (!liesOn(side, boxOn(side, lay, n)) && (n / 2) * Math.min(lay.tileWidth, lay.tileHeight) * pxPerMm >= minPx) n /= 2;
  return n;
}

/** How many repeats the box frames so that it is easy to grab: a power of two, below one for a pattern larger than the view has room for. */
export function repeatsFor(tilePx: number, { min, max }: { min: number; max: number }): number {
  if (!(tilePx > 0)) return 1;
  let n = 1;
  while (n * tilePx < min && n < 4096) n *= 2;
  while (n * tilePx > max && n > 1 / 4096) n /= 2;
  return n;
}

export interface HandleBox {
  /** Lower left corner. */
  readonly origin: Vec3;
  readonly across: Vec3;
  readonly up: Vec3;
  readonly width: number;
  readonly height: number;
}
export interface Lay {
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly rotation: number;
}

export const pointIn = (b: Pick<HandleBox, "origin" | "across" | "up">, u: number, v: number): Vec3 => [
  b.origin[0] + b.across[0] * u + b.up[0] * v,
  b.origin[1] + b.across[1] * u + b.up[1] * v,
  b.origin[2] + b.across[2] * u + b.up[2] * v,
];

/** The box of so many repeats around a place, on the lines of the real pattern. */
export function boxAt(lay: Lay, point: Vec3, normal: Vec3, repeats: number): HandleBox {
  const { across, up } = tileAt(lay, point, normal);
  const width = lay.tileWidth * repeats, height = lay.tileHeight * repeats;
  // The pattern begins at the origin of the body.
  const u = dot(point, across), v = dot(point, up);
  const origin = pointIn({ origin: point, across, up }, Math.floor(u / width + 1e-9) * width - u, Math.floor(v / height + 1e-9) * height - v);
  return { origin, across, up, width, height };
}

/** The size for a pointer at (u, v) from the lower left corner when the opposite corner is held: along the diagonal, never below a hundredth. */
export function sizeFromCorner(box: Pick<HandleBox, "width" | "height">, repeats: number, u: number, v: number): number {
  const { width: w, height: h } = box;
  // The corner that is dragged is the lower right one; the upper left one stays.
  const scale = (u * w + (h - v) * h) / (w * w + h * h);
  return (Math.max(0.01, scale) * w) / repeats;
}

/** The angle a turn around the middle went, held at the quarter and eighth turns. */
export function turnFrom(start: number, from: readonly [number, number], to: readonly [number, number]): number {
  const by = ((Math.atan2(to[1], to[0]) - Math.atan2(from[1], from[0])) * 180) / Math.PI;
  const free = Math.round(start + by), held = Math.round(free / 45) * 45;
  return Math.abs(free - held) <= 3 ? held : free;
}
