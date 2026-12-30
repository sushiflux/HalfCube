// The angle between two straight lines of a view: where they cross, the four fields around that place and what each of them spans. In view coordinates: u to the
// right, v up, counter-clockwise as the eye sees it. Pure functions.
import type { ViewPoint } from "./viewspace.ts";

/** An angle shown with fewer than this many degrees of difference from the one accepted still counts as the same. */
export const CHANGED_FROM_DEG = 0.005;

/** Below this angle two lines run the same way: they cross nowhere near the part. */
const PARALLEL_SINE = Math.sin((0.01 * Math.PI) / 180);

const FULL = 2 * Math.PI;

/** A straight line as a view shows it: a place on it, its direction, and for an edge the two places it runs between. A flat face seen edge-on has no ends. */
export interface LineInView {
  readonly through: ViewPoint;
  readonly along: ViewPoint;
  readonly ends?: readonly [ViewPoint, ViewPoint];
}

/**
 * One of the two lines as seen from the crossing: its direction, of length 1, and how far the edge itself reaches along it (negative: behind the crossing).
 * The direction of an edge points from the crossing to the middle of the edge, so that it does not turn with the way the edge happens to be stored; that of a face
 * is the normal turned by a quarter counter-clockwise.
 */
export interface AngleLeg {
  readonly du: number;
  readonly dv: number;
  readonly reach?: readonly [number, number];
}

export interface AngleLines {
  /** Where the two lines cross. */
  readonly u: number;
  readonly v: number;
  readonly legs: readonly [AngleLeg, AngleLeg];
}

/** The two lines seen from where they cross; null when they run the same way. */
export function crossingOf(a: LineInView, b: LineInView): AngleLines | null {
  const unit = (d: ViewPoint): ViewPoint => {
    const l = Math.hypot(d.u, d.v);
    return { u: d.u / l, v: d.v / l };
  };
  const da = unit(a.along), db = unit(b.along);
  const cross = da.u * db.v - da.v * db.u;
  if (!(Math.abs(cross) > PARALLEL_SINE)) return null;
  const t = ((b.through.u - a.through.u) * db.v - (b.through.v - a.through.v) * db.u) / cross;
  const u = a.through.u + da.u * t, v = a.through.v + da.v * t;
  const leg = (line: LineInView, d: ViewPoint): AngleLeg => {
    if (!line.ends) return { du: d.u, dv: d.v };
    const [p, q] = line.ends.map((e) => (e.u - u) * d.u + (e.v - v) * d.v) as [number, number];
    // Where the crossing is the middle of the edge there is no side to point to; the edge's own direction stays.
    const turn = (p + q) / 2 < -1e-6 ? -1 : 1;
    return { du: d.u * turn, dv: d.v * turn, reach: [Math.min(p * turn, q * turn), Math.max(p * turn, q * turn)] };
  };
  return { u, v, legs: [leg(a, da), leg(b, db)] };
}

const turned = (angle: number): number => ((angle % FULL) + FULL) % FULL;

/** The four directions that bound the fields, counter-clockwise, the first field being the one between the directions of the two lines. */
function bounds({ legs: [a, b] }: AngleLines): readonly number[] {
  const one = Math.atan2(a.dv, a.du), two = Math.atan2(b.dv, b.du);
  const [first, second] = a.du * b.dv - a.dv * b.du > 0 ? [one, two] : [two, one];
  return [first, second, first + Math.PI, second + Math.PI];
}

/** A field (0 to 3) as the directions it lies between, in radians, `to` above `from` by less than half a turn. */
export function fieldOf(lines: AngleLines, sector: number): { readonly from: number; readonly to: number } {
  const all = bounds(lines);
  const from = turned(all[sector & 3]!);
  return { from, to: from + turned(all[(sector + 1) & 3]! - from) };
}

export function degreesOf(lines: AngleLines, sector: number): number {
  const { from, to } = fieldOf(lines, sector);
  return ((to - from) * 180) / Math.PI;
}

/** The field a place of the view lies in. At the crossing itself the first one. */
export function sectorAt(lines: AngleLines, at: ViewPoint): number {
  const du = at.u - lines.u, dv = at.v - lines.v;
  if (du === 0 && dv === 0) return 0;
  const way = Math.atan2(dv, du);
  for (let sector = 0; sector < 4; sector++) {
    const { from, to } = fieldOf(lines, sector);
    if (turned(way - from) <= to - from) return sector;
  }
  return 0;
}
