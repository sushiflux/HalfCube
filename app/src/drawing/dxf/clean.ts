// What a cutting machine needs of the lines of a view: ends that meet are one point, nothing of no length, no line twice, and of the tangent edges only those the
// contour of the part consists of. Pure functions.
import type { FlatPoint } from "../curves.ts";
import { Grid } from "./grid.ts";
import { conicParameter, conicPoint, conicPoints, distance, FLATTEN_MM, fromSegment, JOIN_MM, positive, TURN, type Conic, type Free, type Segment, type Shape } from "./shapes.ts";

/** The layers, the one that wins where two lines lie on each other first. */
export const LAYERS = ["VISIBLE", "TANGENT", "HIDDEN"] as const;
export type Layer = 0 | 1 | 2;

/** A free curve that stays this close to what is written already is that line over again. */
const COVER_MM = 0.02;

/** Ends of pieces of a circle or ellipse with their points; a segment with its two points; a free curve with its points, the ends among them shared. */
export type Item =
  | { readonly layer: Layer; readonly shape: Conic; readonly ends?: readonly [FlatPoint, FlatPoint] }
  | { readonly layer: Layer; readonly shape: Segment | Free; readonly ends?: undefined };

export interface Shaped {
  readonly shape: Shape;
  readonly layer: Layer;
  /** A visible edge where two faces run into each other: it is written only where the contour needs it, unless all of them are asked for. */
  readonly tangent: boolean;
}

/** Gives every place one point: the first one that was asked for within JOIN_MM of it. */
class Points {
  private readonly cells = new Map<string, FlatPoint[]>();

  take(p: FlatPoint): FlatPoint {
    const x = Math.floor(p.x / JOIN_MM);
    const y = Math.floor(p.y / JOIN_MM);
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++) {
        const found = this.cells.get(`${i} ${j}`)?.find((q) => distance(p, q) <= JOIN_MM);
        if (found) return found;
      }
    const key = `${x} ${y}`;
    const list = this.cells.get(key);
    if (list) list.push(p);
    else this.cells.set(key, [p]);
    return p;
  }
}

/** The shapes with shared points at their ends; what has no length is gone. Circle arcs come first: their ends follow from their centre, lines can move to them. */
function join(shaped: readonly Shaped[]): { item: Item; tangent: boolean }[] {
  const points = new Points();
  const rank = (s: Shaped): number => (s.shape.kind === "conic" ? (s.shape.a === s.shape.b ? 0 : 1) : s.shape.kind === "segment" ? 2 : 3);
  const out: { item: Item; tangent: boolean }[] = [];
  for (const s of shaped.toSorted((p, q) => rank(p) - rank(q) || p.layer - q.layer)) {
    const { shape, layer, tangent } = s;
    const push = (item: Item) => out.push({ item, tangent });
    if (shape.kind === "segment") {
      const a = points.take(shape.a);
      const b = points.take(shape.b);
      if (a !== b) push({ layer, shape: { kind: "segment", a, b } });
    } else if (shape.kind === "conic") {
      if (shape.sweep === TURN) push({ layer, shape });
      else {
        const start = points.take(conicPoint(shape, shape.from));
        const end = points.take(conicPoint(shape, shape.from + shape.sweep));
        if (start !== end) push({ layer, shape, ends: [start, end] });
        // Both ends are one point: hardly anything, or all but a whole turn.
        else if (shape.sweep > Math.PI) push({ layer, shape: { ...shape, from: 0, sweep: TURN } });
      }
    } else {
      const list = [...shape.points];
      list[0] = points.take(list[0]!);
      list[list.length - 1] = points.take(list[list.length - 1]!);
      // Only neighbours that are one point: a curve may well pass through the place where it ends.
      const kept = [list[0]];
      for (let i = 1; i < list.length - 1; i++) if (distance(list[i]!, kept[kept.length - 1]!) > 1e-6) kept.push(list[i]!);
      const end = list[list.length - 1]!;
      while (kept.length > 1 && distance(kept[kept.length - 1]!, end) <= 1e-6) kept.pop();
      kept.push(end);
      let length = 0;
      for (let i = 1; i < kept.length; i++) length += distance(kept[i - 1]!, kept[i]!);
      if (length > 2 * JOIN_MM) push({ layer, shape: { kind: "free", points: kept } });
    }
  }
  return out;
}

/** The points along an item, within `tolerance`. */
export function pointsOf(item: Item, tolerance: number): readonly FlatPoint[] {
  const { shape } = item;
  if (shape.kind === "segment") return [shape.a, shape.b];
  if (shape.kind === "free") return shape.points;
  const points = conicPoints(shape, tolerance);
  if (item.ends) {
    points[0] = item.ends[0];
    points[points.length - 1] = item.ends[1];
  }
  return points;
}

const endsOf = (item: Item): readonly [FlatPoint, FlatPoint] | undefined => {
  const { shape } = item;
  if (shape.kind === "segment") return [shape.a, shape.b];
  if (shape.kind === "conic") return item.ends;
  const first = shape.points[0]!;
  const last = shape.points[shape.points.length - 1]!;
  return first === last ? undefined : [first, last];
};

export function extentOf(points: Iterable<FlatPoint>): { low: FlatPoint; high: FlatPoint } {
  let lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
  for (const p of points) {
    lx = Math.min(lx, p.x);
    ly = Math.min(ly, p.y);
    hx = Math.max(hx, p.x);
    hy = Math.max(hy, p.y);
  }
  return { low: { x: lx, y: ly }, high: { x: hx, y: hy } };
}

/** The items as pieces in a grid, each piece knowing the place of its item in the list. */
function gridOf(items: readonly Item[], tolerance: number, reach: number): Grid {
  const lines = items.map((item) => pointsOf(item, tolerance));
  const { low, high } = extentOf(lines.flat());
  const grid = new Grid(Math.max(high.x - low.x, high.y - low.y) || 1, lines.reduce((n, l) => n + l.length, 0));
  lines.forEach((line, of) => {
    for (let i = 1; i < line.length; i++) grid.add({ a: line[i - 1]!, b: line[i]!, of }, reach);
  });
  return grid;
}

/** The ends where the lines of `items` stop: only one of them ends there, and no other passes through. */
export function openEnds(items: readonly Item[]): FlatPoint[] {
  const count = new Map<FlatPoint, { n: number; of: number }>();
  items.forEach((item, of) => {
    for (const p of endsOf(item) ?? []) {
      const at = count.get(p);
      if (at) at.n++;
      else count.set(p, { n: 1, of });
    }
  });
  const single = [...count].filter(([, at]) => at.n === 1);
  if (single.length === 0) return [];
  const grid = gridOf(items, FLATTEN_MM, FLATTEN_MM + JOIN_MM);
  return single.filter(([p, at]) => !grid.covers(p, FLATTEN_MM + JOIN_MM, at.of)).map(([p]) => p);
}

/** The point half way along a line of points. */
function middle(line: readonly FlatPoint[]): FlatPoint {
  const lengths = line.slice(1).map((p, i) => distance(line[i]!, p));
  let rest = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    const length = lengths[i]!;
    if (rest <= length && length > 0) {
      const a = line[i]!;
      const b = line[i + 1]!;
      return { x: a.x + ((b.x - a.x) * rest) / length, y: a.y + ((b.y - a.y) * rest) / length };
    }
    rest -= length;
  }
  return line[0]!;
}

/**
 * The tangent edges the contour consists of, so that a part with rounded edges does not come out with holes in its outline: those beyond which the view shows
 * nothing in some direction, and chains of them that join two ends where the other lines stop.
 */
function contour(sure: readonly Item[], tangents: readonly Item[]): Set<Item> {
  const used = new Set<Item>();
  if (tangents.length === 0) return used;
  const all = [...sure, ...tangents];
  const grid = gridOf(all, 0.05, JOIN_MM);
  tangents.forEach((item, i) => {
    const at = middle(pointsOf(item, 0.05));
    const own = sure.length + i;
    if (([["x", 1], ["x", -1], ["y", 1], ["y", -1]] as const).some(([axis, sign]) => !grid.blocked(at, axis, sign, COVER_MM, own))) used.add(item);
  });

  const open = new Set(openEnds([...sure, ...used]));
  if (open.size === 0) return used;
  const from = new Map<FlatPoint, { to: FlatPoint; by: Item }[]>();
  for (const item of tangents) {
    const ends = used.has(item) ? undefined : endsOf(item);
    if (!ends) continue;
    for (const [p, to] of [ends, [ends[1], ends[0]] as const]) {
      const list = from.get(p);
      if (list) list.push({ to, by: item });
      else from.set(p, [{ to, by: item }]);
    }
  }
  // A place from which no other open end was reached leads to none for a later start either, so every line is walked once.
  const dead = new Set<FlatPoint>();
  for (const start of open) {
    const came = new Map<FlatPoint, { back: FlatPoint; by: Item } | null>([[start, null]]);
    const queue = [start];
    let found = false;
    for (let i = 0; i < queue.length && !found; i++)
      for (const { to, by } of from.get(queue[i]!) ?? []) {
        if (came.has(to) || used.has(by) || dead.has(to)) continue;
        came.set(to, { back: queue[i]!, by });
        if (open.has(to)) {
          for (let step = came.get(to); step; step = came.get(step.back)) used.add(step.by);
          open.delete(to);
          open.delete(start);
          found = true;
          break;
        }
        queue.push(to);
      }
    if (!found) for (const p of queue) dead.add(p);
  }
  return used;
}

interface Span {
  readonly from: number;
  readonly to: number;
  readonly layer: Layer;
}

/**
 * Lines that lie along each other, as places on one scale: the scale is cut at every end and each part is taken once, by the line that wins there. `spans`: from and
 * to as places in the list of `count` cuts; `circular`: the scale closes on itself. Parts next to each other are one run again unless a line that wins there or
 * ranks alike ends between them: a hidden line must not cut a visible one in two.
 */
function runs(spans: readonly Span[], count: number, circular: boolean): Span[] {
  const length = circular ? count : count - 1;
  const changes = [0, 1, 2].map(() => new Int32Array(count + 1));
  const ends = Array<number>(count).fill(3);
  for (const { from, to, layer } of spans) {
    const change = changes[layer]!;
    const add = (a: number, b: number) => {
      change[a]! += 1;
      change[b]! -= 1;
    };
    if (circular && to <= from) {
      add(from, count);
      add(0, to);
    } else add(from, to);
    // A whole circle among the spans ends nowhere.
    if (from !== to) for (const at of [from, to]) ends[at] = Math.min(ends[at]!, layer);
  }
  const running = [0, 0, 0];
  const best = Array.from({ length }, (_, i) => {
    for (let l = 0; l < 3; l++) running[l]! += changes[l]![i]!;
    return running.findIndex((n) => n > 0);
  });
  const boundary = (i: number): boolean => {
    const before = best[(i - 1 + length) % length]!;
    return before !== best[i] || ends[i]! <= best[i];
  };
  let first = 0;
  if (circular) {
    while (first < length && !boundary(first)) first++;
    // Covered alike all the way round: from and to are the same place.
    if (first === length) return best[0]! < 0 ? [] : [{ from: 0, to: 0, layer: best[0] as Layer }];
  }
  const out: Span[] = [];
  let begin = first;
  for (let n = 1; n <= length; n++) {
    const i = circular ? (first + n) % length : first + n;
    if (n < length && !boundary(i)) continue;
    const layer = best[begin]!;
    if (layer >= 0) out.push({ from: begin, to: i, layer: layer as Layer });
    begin = i;
  }
  return out;
}

type SegmentItem = Item & { readonly shape: Segment };
type ConicItem = Item & { readonly shape: Conic };

function segmentsOnce(items: readonly SegmentItem[]): Item[] {
  // The very same line twice first, so that many of them cost nothing below.
  const ids = new Map<FlatPoint, number>();
  const id = (p: FlatPoint): number => ids.get(p) ?? ids.set(p, ids.size).get(p)!;
  const byEnds = new Map<string, SegmentItem>();
  for (const item of items) {
    const [a, b] = [id(item.shape.a), id(item.shape.b)];
    const key = a < b ? `${a} ${b}` : `${b} ${a}`;
    const before = byEnds.get(key);
    if (!before || item.layer < before.layer) byEnds.set(key, item);
  }
  const list = [...byEnds.values()];
  if (list.length < 2) return list;

  const length = list.map((i) => distance(i.shape.a, i.shape.b));
  const group = list.map((_, i) => i);
  const rootOf = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i]!]!;
    return i;
  };
  const grid = gridOf(list, JOIN_MM, JOIN_MM);
  list.forEach(({ shape }, i) => {
    const seen = new Set<number>([i]);
    for (const { of } of grid.near(shape.a, shape.b)) {
      if (seen.has(of)) continue;
      seen.add(of);
      // Each pair once, seen from the longer of the two: its direction is the better known one.
      if (length[of]! > length[i]! || (length[of] === length[i] && of > i) || rootOf(of) === rootOf(i)) continue;
      const other = list[of]!.shape;
      const dx = (shape.b.x - shape.a.x) / length[i]!;
      const dy = (shape.b.y - shape.a.y) / length[i]!;
      const across = (p: FlatPoint) => Math.abs((p.x - shape.a.x) * dy - (p.y - shape.a.y) * dx);
      const along = (p: FlatPoint) => (p.x - shape.a.x) * dx + (p.y - shape.a.y) * dy;
      if (across(other.a) > JOIN_MM || across(other.b) > JOIN_MM) continue;
      if (Math.min(length[i]!, Math.max(along(other.a), along(other.b))) - Math.max(0, Math.min(along(other.a), along(other.b))) <= JOIN_MM) continue;
      group[rootOf(of)] = rootOf(i);
    }
  });

  const groups = new Map<number, number[]>();
  list.forEach((_, i) => {
    const root = rootOf(i);
    const members = groups.get(root);
    if (members) members.push(i);
    else groups.set(root, [i]);
  });
  const out: Item[] = [];
  for (const members of groups.values()) {
    if (members.length === 1) {
      out.push(list[members[0]!]!);
      continue;
    }
    const longest = list[members.reduce((a, b) => (length[b]! > length[a]! ? b : a))]!.shape;
    const at = (p: FlatPoint) => (p.x - longest.a.x) * (longest.b.x - longest.a.x) + (p.y - longest.a.y) * (longest.b.y - longest.a.y);
    const cuts = [...new Set(members.flatMap((i) => [list[i]!.shape.a, list[i]!.shape.b]))].sort((p, q) => at(p) - at(q));
    const place = new Map(cuts.map((p, i) => [p, i]));
    const spans = members.map((i) => {
      const [a, b] = [place.get(list[i]!.shape.a)!, place.get(list[i]!.shape.b)!];
      return { from: Math.min(a, b), to: Math.max(a, b), layer: list[i]!.layer };
    });
    for (const { from, to, layer } of runs(spans, cuts.length, false)) out.push({ layer, shape: { kind: "segment", a: cuts[from]!, b: cuts[to]! } });
  }
  return out;
}

/** The pieces of one circle or one ellipse, each part of it once. */
function oneConic(members: readonly ConicItem[]): Item[] {
  const whole = members.filter((m) => m.shape.sweep === TURN).reduce<ConicItem | undefined>((best, m) => (!best || m.layer < best.layer ? m : best), undefined);
  // A whole one covers every piece that does not win over it.
  const arcs = members.filter((m) => m.ends && (!whole || m.layer < whole.layer));
  if (arcs.length === 0) return whole ? [whole] : [];
  if (arcs.length === 1 && !whole) return [arcs[0]!];
  const { shape } = arcs[0]!;
  const near = JOIN_MM / shape.a;
  const ends = arcs
    .flatMap((m, arc) => m.ends!.map((p, end) => ({ t: positive(conicParameter(shape, p)), p, arc, end })))
    .sort((a, b) => a.t - b.t);
  const cuts: { t: number; p: FlatPoint }[] = [];
  const places = arcs.map(() => [0, 0]);
  for (const e of ends) {
    const last = cuts[cuts.length - 1];
    if (!last || e.t - last.t > near) cuts.push({ t: e.t, p: e.p });
    places[e.arc]![e.end] = cuts.length - 1;
  }
  // The last cut and the first one can be the same place, seen from the two sides of the angle zero.
  if (cuts.length > 1 && cuts[0]!.t + TURN - cuts[cuts.length - 1]!.t <= near) {
    cuts.pop();
    for (const place of places) for (const end of [0, 1] as const) if (place[end] === cuts.length) place[end] = 0;
  }
  // A tiny arc whose ends fell on one cut would otherwise count as a whole turn.
  const spans = arcs.flatMap((m, i) => (places[i]![0] === places[i]![1] && m.shape.sweep < Math.PI ? [] : [{ from: places[i]![0]!, to: places[i]![1]!, layer: m.layer }]));
  if (whole) spans.push({ from: 0, to: 0, layer: whole.layer });
  return runs(spans, cuts.length, true).map(({ from, to, layer }): Item => {
    // A run from a cut to itself goes all the way round.
    if (from === to) return { layer, shape: { ...shape, from: 0, sweep: TURN } };
    const [start, stop] = [cuts[from]!, cuts[to]!];
    return { layer, shape: { ...shape, from: start.t, sweep: positive(stop.t - start.t) || TURN }, ends: [start.p, stop.p] };
  });
}

function conicsOnce(items: readonly ConicItem[]): Item[] {
  const centres = new Points();
  const groups = new Map<FlatPoint, ConicItem[][]>();
  for (const item of items) {
    const centre = centres.take(item.shape.center);
    let here = groups.get(centre);
    if (!here) groups.set(centre, (here = []));
    const { a, b, mx, my } = item.shape;
    const group = here.find(([first]) => {
      const s = first!.shape;
      return Math.abs(s.a - a) <= JOIN_MM && Math.abs(s.b - b) <= JOIN_MM && (a === b || Math.abs(s.mx * my - s.my * mx) * a <= JOIN_MM);
    });
    if (group) group.push(item);
    else here.push([item]);
  }
  return [...groups.values()].flat().flatMap(oneConic);
}

/** Free curves that only repeat what is written already are left out. A layer is looked at after those that win over it. */
function freesOnce(solid: readonly Item[], frees: readonly Item[]): Item[] {
  if (frees.length === 0) return [];
  const all = [...solid, ...frees];
  const grid = gridOf(all, 0.002, COVER_MM);
  const order = frees.map((_, i) => i).sort((a, b) => frees[a]!.layer - frees[b]!.layer || a - b);
  const kept = new Set<number>();
  for (const i of order) {
    const item = frees[i]!;
    // The distance from a straight line is largest at its ends: where one written piece is near both, it is near all of the stretch between them.
    const written = (p: FlatPoint, r: FlatPoint): boolean => {
      for (const { a, b, of } of grid.near(p)) {
        const other = all[of]!;
        const counts = of < solid.length ? other.layer <= item.layer : kept.has(of - solid.length);
        if (counts && fromSegment(p, a, b) <= COVER_MM && fromSegment(r, a, b) <= COVER_MM) return true;
      }
      // Not one piece alone: the two halves, down to stretches no longer than the reach.
      if (distance(p, r) <= COVER_MM) return false;
      const half = { x: (p.x + r.x) / 2, y: (p.y + r.y) / 2 };
      return written(p, half) && written(half, r);
    };
    const line = pointsOf(item, FLATTEN_MM);
    const repeated = line.every((p, k) => k === 0 || written(line[k - 1]!, p));
    if (!repeated) kept.add(i);
  }
  return frees.filter((_, i) => kept.has(i));
}

export interface Cleaned {
  readonly items: readonly Item[];
  /** Tangent edges that are not written. */
  readonly tangentLeftOut: number;
}

export function clean(shaped: readonly Shaped[], everyTangent: boolean): Cleaned {
  const joined = join(shaped);
  const sure = joined.filter((j) => !j.tangent).map((j) => j.item);
  const tangents = joined.filter((j) => j.tangent).map((j) => j.item);
  const needed = contour(sure.filter((i) => i.layer === 0), tangents);
  let tangentLeftOut = 0;
  const items = [...sure];
  for (const item of tangents) {
    if (needed.has(item)) items.push({ ...item, layer: 0 });
    else if (everyTangent) items.push(item);
    else tangentLeftOut++;
  }
  const solid = [
    ...conicsOnce(items.filter((i): i is ConicItem => i.shape.kind === "conic")),
    ...segmentsOnce(items.filter((i): i is SegmentItem => i.shape.kind === "segment")),
  ];
  const frees = freesOnce(solid, items.filter((i) => i.shape.kind === "free"));
  return { items: [...solid, ...frees].sort((a, b) => a.layer - b.layer), tangentLeftOut };
}
