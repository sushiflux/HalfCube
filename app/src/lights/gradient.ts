// The still colour gradient of a light group: which light comes after which along the row, and which colour each gets. Pure geometry and colour, without a document.
//
// The row. It goes always to the next nearest light, starting at an end. The ends come from the shortest net that joins all lights (a minimum spanning tree): the
// longest way through it leads from one end of the row to the other, round a corner or a U too. Of these two ends and the light at the first place, the start with the
// shortest way through all lights counts, the earlier place among equals (so two rows start on the same side as one). Lights that close a ring (the way back to the start is no
// longer than a step between neighbours) start at a fixed place, and the gradient runs round: its last colour goes back into its first.
//
// The same lights give the same row every time: they are put in the order of their places first (x, then y, then z), and lights at one place in the order of their
// keys. Every choice between two that are equally good takes the earlier one, so nothing depends on the order of a list.
import { linearColor } from "../render/light.ts";
import { colorOfLinear } from "../materials/glow.ts";
import type { LightGradient } from "../document/types.ts";
import type { Vec3 } from "../viewport/math.ts";

export interface RowPoint {
  /** What identifies the light; decides between two at the same place. */
  readonly key: string;
  /** In mm. */
  readonly at: Vec3;
}

export interface Row {
  /** The indices of the points, from the start of the row to its end. */
  readonly order: readonly number[];
  /** The lights close a ring. */
  readonly closed: boolean;
}

/** Places nearer to each other than this (mm) are the same: far below anything that is built, far above the noise of 32-bit coordinates. */
const SAME = 1e-2;
/** Beyond this many lights the row runs along the longest side of what they take up: the walk from light to light grows with their square. */
export const MAX_WALKED = 3000;
/** A ring takes at least this many lights, and its closing step is at most this many times a usual step. */
const MIN_RING = 6, RING_GAP = 1.5;

const apart = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const byKey = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });
const step = (v: number): number => Math.round(v / SAME);
const byPlace = (a: RowPoint, b: RowPoint): number => step(a.at[0]) - step(b.at[0]) || step(a.at[1]) - step(b.at[1]) || step(a.at[2]) - step(b.at[2]) || byKey(a.key, b.key);

/** The row of the points; `walked` false: along the longest side, however few they are. */
export function rowOf(points: readonly RowPoint[], walked = true): Row {
  const sorted = points.map((_, i) => i).sort((a, b) => byPlace(points[a]!, points[b]!));
  const at = sorted.map((i) => points[i]!.at), count = at.length;
  if (count < 3) return { order: sorted, closed: false };
  if (!walked || count > MAX_WALKED) return { order: alongLongestSide(at).map((i) => sorted[i]!), closed: false };
  let way = [...new Set([0, ...ends(at)])].sort((a, b) => a - b).map((start) => walk(at, start)).reduce((best, next) => (lengthOf(at, next) < lengthOf(at, best) - SAME ? next : best));
  let closed = closes(at, way);
  if (closed && way[0] !== 0) {
    // A ring has no end: it starts at the first place.
    way = walk(at, 0);
    closed = closes(at, way);
  }
  return { order: way.map((i) => sorted[i]!), closed };
}

function alongLongestSide(at: readonly Vec3[]): number[] {
  const extent = [0, 1, 2].map((axis) => {
    let low = Infinity, high = -Infinity;
    for (const p of at) {
      low = Math.min(low, p[axis]!);
      high = Math.max(high, p[axis]!);
    }
    return high - low;
  });
  const axis = extent.indexOf(Math.max(...extent));
  return at.map((_, i) => i).sort((a, b) => step(at[a]![axis]!) - step(at[b]![axis]!) || a - b);
}

const lengthOf = (at: readonly Vec3[], order: readonly number[]): number => order.reduce((sum, i, k) => (k === 0 ? 0 : sum + apart(at[i]!, at[order[k - 1]!]!)), 0);

/** The two ends of the longest way through the shortest net that joins all places. */
function ends(at: readonly Vec3[]): [number, number] {
  const count = at.length, near = new Float64Array(count).fill(Infinity), from = new Int32Array(count), joined = new Uint8Array(count);
  const net: [number, number][][] = at.map(() => []);
  near[0] = 0;
  for (let taken = 0; taken < count; taken++) {
    let next = -1;
    for (let i = 0; i < count; i++) if (!joined[i] && (next < 0 || near[i]! < near[next]! - SAME)) next = i;
    joined[next] = 1;
    if (taken > 0) {
      const length = apart(at[next]!, at[from[next]!]!);
      net[next]!.push([from[next]!, length]);
      net[from[next]!]!.push([next, length]);
    }
    for (let i = 0; i < count; i++) {
      if (joined[i]) continue;
      const d = apart(at[next]!, at[i]!);
      if (d < near[i]! - SAME) {
        near[i] = d;
        from[i] = next;
      }
    }
  }
  const farthest = (start: number): number => {
    const way = new Float64Array(count).fill(-1), open = [start];
    way[start] = 0;
    for (let i = 0; i < open.length; i++) for (const [to, length] of net[open[i]!]!) {
      if (way[to]! >= 0) continue;
      way[to] = way[open[i]!]! + length;
      open.push(to);
    }
    let best = 0;
    for (let i = 1; i < count; i++) if (way[i]! > way[best]! + SAME) best = i;
    return best;
  };
  const one = farthest(0);
  return [one, farthest(one)];
}

function walk(at: readonly Vec3[], start: number): number[] {
  const order = [start], taken = new Uint8Array(at.length);
  taken[start] = 1;
  while (order.length < at.length) {
    const here = at[order.at(-1)!]!;
    let best = -1, least = Infinity;
    for (let i = 0; i < at.length; i++) {
      if (taken[i]) continue;
      const d = apart(here, at[i]!);
      if (d < least - SAME) [best, least] = [i, d];
    }
    taken[best] = 1;
    order.push(best);
  }
  return order;
}

function closes(at: readonly Vec3[], order: readonly number[]): boolean {
  if (order.length < MIN_RING) return false;
  const steps = order.slice(1).map((i, k) => apart(at[i]!, at[order[k]!]!)).sort((a, b) => a - b);
  return apart(at[order[0]!]!, at[order.at(-1)!]!) <= RING_GAP * steps[Math.floor(steps.length / 2)]! + SAME;
}

/** The colour between two, mixed as light adds up (in linear light), so that the middle does not turn dark and muddy. */
export function mixColors(a: string, b: string, share: number): string {
  const x = linearColor(a), y = linearColor(b);
  return colorOfLinear(x.r + (y.r - x.r) * share, x.g + (y.g - x.g) * share, x.b + (y.b - x.b) * share);
}

/** The colour of the gradient at `t`: 0 is the first colour, 1 the last, the others evenly between. */
export function colorAt(colors: readonly string[], t: number): string {
  const last = colors.length - 1, at = Math.min(1, Math.max(0, t)) * last, i = Math.min(last - 1, Math.floor(at)), share = at - i;
  if (last < 1 || share === 0) return colors[Math.max(0, i)]!.toLowerCase();
  return share === 1 ? colors[i + 1]!.toLowerCase() : mixColors(colors[i]!, colors[i + 1]!, share);
}

/** The colour of every step of a row of `count` lights. A ring runs round: after the last colour comes the first again. */
export function gradientColors({ colors, reversed }: LightGradient, count: number, closed: boolean): string[] {
  const stops = closed ? [...colors, colors[0]!] : colors, spaces = closed ? count : count - 1;
  return Array.from({ length: count }, (_, i) => {
    const t = spaces > 0 ? i / spaces : 0;
    // A ring keeps its start and runs the other way round.
    return colorAt(stops, reversed ? (closed ? (1 - t) % 1 : 1 - t) : t);
  });
}
