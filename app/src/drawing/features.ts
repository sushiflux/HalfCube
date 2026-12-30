// What of a part can be dimensioned, sorted by the view that shows it: openings (the same one seen from both sides once), the references at the ends of the body, steps,
// depths, rounded corners and pins, all from the facts of the engine. Pure functions.
import type { DrawingAnchor, DrawingBodyRef, Vec3 } from "../document/types.ts";
import type { DrawingFactEdge, DrawingFactsResult, DrawingOpening, DrawingRound, DrawingShape } from "../engine/generated/protocol.ts";
import { roundNoise } from "./text.ts";
import type { SheetWords } from "./types.ts";
import { axisInView, basisOf, type Axis, type ViewKind } from "./viewspace.ts";

/** Below this two coordinates of the model are the same, in mm. */
export const NEAR = 1e-3;

export const AXES: readonly Axis[] = ["x", "y", "z"];

export const otherAxes = (axis: Axis): [Axis, Axis] => AXES.filter((a) => a !== axis) as [Axis, Axis];

/** An anchor together with its shape, as the engine will answer for it. */
export interface Ref {
  readonly anchor: DrawingAnchor;
  readonly shape: DrawingShape;
}

export interface ViewAxes {
  readonly h: { readonly axis: Axis; readonly sign: number };
  readonly v: { readonly axis: Axis; readonly sign: number };
  /** Towards the eye. */
  readonly d: { readonly axis: Axis; readonly sign: number };
}

export function viewAxes(kind: ViewKind): ViewAxes {
  const basis = basisOf(kind);
  const found: Record<string, { axis: Axis; sign: number }> = {};
  for (const axis of AXES) {
    const at = axisInView(basis, axis);
    if (at) found[at.dir] = { axis, sign: at.sign };
  }
  return { h: found.u!, v: found.v!, d: found.w! };
}

/** The view that shows what runs along an axis as it is, when it can be seen from either side. */
export const viewAlong = (axis: Axis): ViewKind => (axis === "z" ? "top" : axis === "y" ? "front" : "left");

/** The view that looks at a face whose outward side is the low or the high end of an axis. */
export const viewLooking = (axis: Axis, side: "low" | "high"): ViewKind =>
  axis === "z" ? (side === "high" ? "top" : "bottom") : axis === "y" ? (side === "low" ? "front" : "back") : side === "low" ? "left" : "right";

const span = (e: DrawingFactEdge, axis: Axis): [number, number] => {
  const s = e.shape;
  if (s.kind === "line") return [Math.min(s.start[axis], s.end[axis]), Math.max(s.start[axis], s.end[axis])];
  if (s.kind === "circle") return [s.center[axis], s.center[axis]];
  return [NaN, NaN];
};

/** A straight edge that runs along this axis alone. */
export const runsAlong = (e: DrawingFactEdge, axis: Axis): boolean =>
  e.shape.kind === "line" && otherAxes(axis).every((a) => Math.abs(span(e, a)[1] - span(e, a)[0]) < NEAR) && span(e, axis)[1] - span(e, axis)[0] > NEAR;

export const edgeRef = (at: DrawingBodyRef, e: DrawingFactEdge): Ref => ({ anchor: { kind: "edge", at, edge: e.edge }, shape: e.shape });

export function planeRef(at: DrawingBodyRef, face: string, axis: Axis, value: number): Ref {
  const point: Vec3 = { x: 0, y: 0, z: 0, [axis]: value };
  const normal: Vec3 = { x: 0, y: 0, z: 0, [axis]: 1 };
  return { anchor: { kind: "face", at, face }, shape: { kind: "plane", at: point, normal } };
}

export const extentRef = (axis: Axis, end: "low" | "high", low: number, high: number): Ref => ({ anchor: { kind: "extent", axis, end }, shape: { kind: "range", low, high } });

/** The edge or face at one end of the body in this view: a straight edge across the measured direction nearest the eye, else the flat face, else the end itself. */
export function endRef(facts: DrawingFactsResult | undefined, at: DrawingBodyRef | undefined, view: ViewKind, axis: Axis, end: "low" | "high", low: Vec3, high: Vec3): Ref {
  const value = end === "low" ? low[axis] : high[axis];
  const level = at && facts?.levels.find((l) => l.axis === axis && Math.abs(l.at - value) < NEAR);
  if (at && level) {
    const axes = viewAxes(view);
    const across = AXES.find((a) => a !== axis && a !== axes.d.axis)!;
    let best: DrawingFactEdge | undefined;
    let depth = -Infinity;
    for (const e of level.edges) {
      if (!runsAlong(e, across)) continue;
      const d = axes.d.sign * span(e, axes.d.axis)[0];
      if (d > depth + NEAR) [best, depth] = [e, d];
    }
    if (best) return edgeRef(at, best);
    if (level.faces[0]) return planeRef(at, level.faces[0], axis, level.at);
  }
  return extentRef(axis, end, low[axis], high[axis]);
}

// ------------------------------------------------------------------------------------------------ openings

export interface Opening {
  readonly axis: Axis;
  readonly form: DrawingOpening["form"];
  readonly min: Vec3;
  readonly max: Vec3;
  readonly radius: number | undefined;
  /** From its face straight down to where it ends, in mm. Absent: it goes through, or how deep it is cannot be said (`through` tells which). */
  readonly depth: number | undefined;
  readonly through: boolean;
  /** The view that looks at it. Absent: none does, it lies inside the part. */
  readonly view: ViewKind | undefined;
  /** Where the face of `source` lies along the axis. */
  readonly at: number;
  readonly source: DrawingOpening;
  /** Every edge of this opening, of both sides of a through one. */
  readonly edges: readonly string[];
}

/** How one side of an opening ends: at a floor, at the opening on the other side, out of the part, or in a way no number describes. */
type Ending = { readonly floor: number } | { readonly exit: DrawingOpening } | "open" | "unclear";

// The facts of one body may hold thousands of openings, faces and edges, and a sheet is made again with every movement of the mouse: what is looked for is found
// through these lists, not by going through everything for each opening.

const cell = (value: number): number => Math.round(value / NEAR);

function listed<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** A straight edge of a flat face across `axis`, along `run`, at `fixed` in the third axis. */
const lineKey = (axis: Axis, run: Axis, fixed: number): string => `${axis} ${run} ${cell(fixed)}`;

/** The same outline seen along the same axis. */
const outlineKey = (o: DrawingOpening): string => `${o.axis} ${o.form} ${cell(o.radius ?? 0)} ${otherAxes(o.axis).map((a) => `${cell(o.min[a])} ${cell(o.max[a])}`).join(" ")}`;

const roundKey = (axis: Axis, radius: number, centre: (a: Axis) => number): string => `${axis} ${cell(radius)} ${otherAxes(axis).map((a) => cell(centre(a))).join(" ")}`;

const middleOf = (o: { readonly min: Vec3; readonly max: Vec3 }, a: Axis): number => (o.min[a] + o.max[a]) / 2;

interface Span {
  readonly from: number;
  readonly to: number;
}

interface Lookup {
  readonly outlines: ReadonlyMap<string, readonly DrawingOpening[]>;
  /** By axis, the way the face looks and where it lies. */
  readonly faces: ReadonlyMap<string, readonly DrawingOpening[]>;
  readonly holes: ReadonlyMap<string, readonly DrawingRound[]>;
  /** Where flat faces lie, by axis. */
  readonly flat: ReadonlySet<string>;
  /** By line: the levels that have an edge there, each with the stretches. */
  readonly lines: ReadonlyMap<string, ReadonlyMap<number, readonly Span[]>>;
}

function lookupOf(facts: DrawingFactsResult): Lookup {
  const outlines = new Map<string, DrawingOpening[]>(), faces = new Map<string, DrawingOpening[]>(), holes = new Map<string, DrawingRound[]>();
  const flat = new Set<string>();
  const lines = new Map<string, Map<number, Span[]>>();
  for (const o of facts.openings) {
    listed(outlines, outlineKey(o), o);
    listed(faces, `${o.axis} ${o.looks} ${cell(o.min[o.axis])}`, o);
  }
  for (const r of facts.rounds) if (r.inside) listed(holes, roundKey(r.axis, r.radius, (a) => r.center[a]), r);
  for (const level of facts.levels) {
    if (level.faces.length) flat.add(`${level.axis} ${cell(level.at)}`);
    for (const e of level.edges) {
      for (const run of otherAxes(level.axis)) {
        if (!runsAlong(e, run)) continue;
        const fixed = AXES.find((a) => a !== run && a !== level.axis)!;
        const key = lineKey(level.axis, run, span(e, fixed)[0]);
        const [from, to] = span(e, run);
        listed(lines.get(key) ?? lines.set(key, new Map()).get(key)!, level.at, { from, to });
      }
    }
  }
  return { outlines, faces, holes, flat, lines };
}

/** Where the round hole behind a circle ends: the other end of its cylinder. */
function boreEnd(lookup: Lookup, o: DrawingOpening): number | undefined {
  const a = o.axis;
  for (const round of lookup.holes.get(roundKey(a, o.radius ?? 0, (x) => middleOf(o, x))) ?? []) {
    const ends = [round.center[a], round.center[a] + round.length];
    if (Math.abs(ends[0]! - o.min[a]) < NEAR) return ends[1];
    if (Math.abs(ends[1]! - o.min[a]) < NEAR) return ends[0];
  }
  return undefined;
}

/** The nearest level behind an outline where straight edges lie along its sides, as those of its floor do. */
function floorOf(facts: DrawingFactsResult, lookup: Lookup, o: DrawingOpening, behind: (value: number) => number, exits: ReadonlySet<number>): number | undefined {
  const a = o.axis;
  const [p, q] = otherAxes(a);
  // A slot has straight sides only along its length.
  const [long, short] = o.max[p] - o.min[p] >= o.max[q] - o.min[q] ? [p, q] : [q, p];
  const sides: (readonly [run: Axis, fixed: number])[] =
    o.form === "rectangle" ? [[q, o.min[p]], [q, o.max[p]], [p, o.min[q]], [p, o.max[q]]] : [[long, o.min[short]], [long, o.max[short]]];
  const found = sides.map(([run, fixed]) => ({ run, levels: lookup.lines.get(lineKey(a, run, fixed)) }));
  let nearest: number | undefined;
  for (const at of found[0]!.levels?.keys() ?? []) {
    const down = behind(at);
    if (down <= NEAR || at - facts.min[a] < NEAR || facts.max[a] - at < NEAR || (nearest !== undefined && down >= behind(nearest)) || exits.has(cell(at))) continue;
    if (found.every(({ run, levels }) => levels?.get(at)?.some((s) => s.from > o.min[run] - NEAR && s.to < o.max[run] + NEAR))) nearest = at;
  }
  return nearest;
}

/**
 * Where one side of an opening ends. The depth the facts give is that of the middle alone, to whatever lies there first: a drill's tip, a pin, or nothing where a
 * further hole goes on. So the floor is looked for where the walls end, and "nothing behind the middle" alone does not make an opening go through.
 */
function endingOf(facts: DrawingFactsResult, lookup: Lookup, o: DrawingOpening): Ending {
  const a = o.axis;
  const inward = o.looks === "high" ? -1 : 1;
  const behind = (value: number): number => inward * (value - o.min[a]);
  const flatAt = (at: number): boolean => lookup.flat.has(`${a} ${cell(at)}`);
  const partners = (lookup.outlines.get(outlineKey(o)) ?? [])
    .filter((p) => p.looks !== o.looks && behind(p.min[a]) > NEAR)
    .sort((p, q) => behind(p.min[a]) - behind(q.min[a]));
  const atDepth = (): Ending => (o.depth !== undefined && o.depth > NEAR && flatAt(o.min[a] + inward * o.depth) ? { floor: o.depth } : "unclear");
  const without = (): Ending => (partners[0] ? { exit: partners[0] } : "open");

  if (o.form === "circle") {
    // Material right behind the middle of a round one: something stands in it, and the depth of its wall alone would have it taken away.
    if (o.depth !== undefined && o.depth < NEAR) return "unclear";
    const far = boreEnd(lookup, o);
    if (far === undefined) return o.depth === undefined ? without() : atDepth();
    const exit = partners.find((p) => Math.abs(p.min[a] - far) < NEAR);
    if (exit) return { exit };
    const length = behind(far);
    // A counterbore: nothing is behind the middle, and yet a floor with a further opening in it ends this one.
    const further = () => (lookup.faces.get(`${a} ${o.looks} ${cell(far)}`) ?? []).some((p) => p !== o && otherAxes(a).every((x) => p.min[x] > o.min[x] - NEAR && p.max[x] < o.max[x] + NEAR));
    if (flatAt(far) && (o.depth !== undefined || further())) return { floor: length };
    if (o.depth === undefined) return "open";
    // The tip of a drill lies behind the round part, and the round part is what a drawing states.
    return o.depth - length <= 1.2 * (o.radius ?? 0) + NEAR ? { floor: length } : "unclear";
  }

  if (o.form === "rectangle" || o.form === "slot") {
    const floor = floorOf(facts, lookup, o, behind, new Set(partners.map((p) => cell(p.min[a]))));
    if (floor !== undefined && (!partners[0] || behind(floor) < behind(partners[0].min[a]) - NEAR)) return { floor: behind(floor) };
  }
  return o.depth === undefined || partners[0] ? without() : atDepth();
}

/**
 * Each opening once, with how it ends and from where it is seen. The two sides of a through one are one opening; so is a hole through one wall of a hollow part, which
 * is seen from the outside only and is as deep as the wall. Blind ones from opposite sides stay two.
 */
export function openingsOf(facts: DrawingFactsResult): readonly Opening[] {
  let found = openingsByFacts.get(facts);
  if (!found) openingsByFacts.set(facts, (found = readOpenings(facts)));
  return found;
}

/** A sheet is planned at several scales from the same facts: they are read once. */
const openingsByFacts = new WeakMap<DrawingFactsResult, readonly Opening[]>();

function readOpenings(facts: DrawingFactsResult): Opening[] {
  const lookup = lookupOf(facts);
  const out: Opening[] = [];
  const done = new Set<DrawingOpening>();
  const through = new Map<string, number>();
  const make = (source: DrawingOpening, edges: readonly string[], depth: number | undefined, isThrough: boolean, view: ViewKind | undefined): Opening => ({
    axis: source.axis,
    form: source.form,
    min: source.min,
    max: source.max,
    radius: source.radius,
    depth,
    through: isThrough,
    view,
    at: source.min[source.axis],
    source,
    edges,
  });
  const addThrough = (sides: readonly DrawingOpening[]): void => {
    const first = sides[0]!;
    const eye = viewAxes(viewAlong(first.axis)).d.sign > 0 ? "high" : "low";
    const source = sides.find((s) => s.looks === eye) ?? first;
    const edges = sides.flatMap((s) => s.edges.map((e) => e.edge));
    const key = `${first.axis} ${first.form} ${otherAxes(first.axis).map((a) => `${Math.round(first.min[a] / NEAR)} ${Math.round(first.max[a] / NEAR)}`).join(" ")}`;
    const at = through.get(key);
    // Several walls drilled in one line are one opening through all of them.
    if (at !== undefined) out[at] = make(out[at]!.source.looks === eye ? out[at]!.source : source, [...out[at]!.edges, ...edges], undefined, true, viewAlong(first.axis));
    else through.set(key, out.push(make(source, edges, undefined, true, viewAlong(first.axis))) - 1);
  };

  for (const o of facts.openings) {
    if (done.has(o)) continue;
    done.add(o);
    const ending = endingOf(facts, lookup, o);
    const edges = o.edges.map((e) => e.edge);
    if (ending === "open") addThrough([o]);
    else if (ending === "unclear") out.push(make(o, edges, undefined, false, viewLooking(o.axis, o.looks)));
    else if ("floor" in ending) out.push(make(o, edges, ending.floor, false, viewLooking(o.axis, o.looks)));
    else {
      const other = ending.exit;
      done.add(other);
      const both = [...edges, ...other.edges.map((e) => e.edge)];
      // Nothing behind one side means that the eye on the other side has a free way to it.
      if (o.depth === undefined && other.depth === undefined) addThrough([o, other]);
      else {
        const seen = o.depth === undefined ? other : other.depth === undefined ? o : undefined;
        out.push(make(seen ?? o, both, Math.abs(o.min[o.axis] - other.min[o.axis]), false, seen && viewLooking(seen.axis, seen.looks)));
      }
    }
  }
  return out.sort((p, q) => {
    for (const a of AXES) {
      const d = p.min[a] + p.max[a] - q.min[a] - q.max[a];
      if (Math.abs(d) > NEAR) return d;
    }
    return (p.radius ?? 0) - (q.radius ?? 0);
  });
}

/** The words that say how deep an opening goes; without them nothing about it can be said. */
export type DepthWords = Pick<SheetWords, "deep" | "through" | "depthOpen">;

/** "through", "5 deep", or that the depth is open; undefined when there is no word for it. */
export const depthPhrase = (o: Pick<Opening, "through" | "depth">, words: DepthWords, number: (mm: number) => string): string | undefined =>
  o.through ? words.through : o.depth !== undefined ? words.deep?.(number(roundNoise(o.depth))) : words.depthOpen;

/**
 * What stands behind a diameter: "⌀8 through", "⌀8 × 5 deep". Where every opening of the part goes through, one note on the sheet says so and nothing is added.
 * Undefined: something has to be said and there is no word for it. Never a comma between the two numbers: with a decimal comma "⌀8, 5" reads as 8,5.
 */
export function depthSuffix(o: Pick<Opening, "through" | "depth">, words: DepthWords, number: (mm: number) => string, allThrough: boolean): string | undefined {
  if (allThrough) return "";
  const phrase = depthPhrase(o, words, number);
  return phrase === undefined ? undefined : o.through ? ` ${phrase}` : o.depth !== undefined ? ` × ${phrase}` : `, ${phrase}`;
}

const circles = (o: Opening): DrawingFactEdge[] => o.source.edges.filter((e) => e.shape.kind === "circle");

export interface FeaturePoint extends Ref {
  readonly value: number;
}

/**
 * The places of an opening along an axis of its view: the centre of a hole; the two sides of a rectangle; of a slot the centres of its ends along its length and its
 * straight sides across. Empty: it cannot be dimensioned there.
 */
export function placesOf(o: Opening, at: DrawingBodyRef, axis: Axis): FeaturePoint[] {
  const across = otherAxes(o.axis).find((a) => a !== axis)!;
  if (o.form === "circle") {
    const e = circles(o)[0];
    return e ? [{ ...edgeRef(at, e), value: (o.min[axis] + o.max[axis]) / 2 }] : [];
  }
  if (o.form === "slot" && o.max[axis] - o.min[axis] > o.max[across] - o.min[across] + NEAR) {
    const ends = circles(o).map((e): FeaturePoint => ({ ...edgeRef(at, e), value: e.shape.kind === "circle" ? e.shape.center[axis] : NaN }));
    ends.sort((p, q) => p.value - q.value);
    const first = ends[0], last = ends[ends.length - 1];
    return first && last && last.value - first.value > NEAR ? [first, last] : [];
  }
  if (o.form === "other") return [];
  const side = (value: number): FeaturePoint | undefined => {
    const e = o.source.edges.find((x) => runsAlong(x, across) && Math.abs(span(x, axis)[0] - value) < NEAR);
    return e && { ...edgeRef(at, e), value };
  };
  const low = side(o.min[axis]), high = side(o.max[axis]);
  return low && high ? [low, high] : [];
}

/** The round corners of a rectangular opening, the one to the upper right in its view first. */
export function cornerArcs(o: Opening): { edge: DrawingFactEdge; inward: readonly [number, number] }[] {
  if (o.form !== "rectangle" || !o.radius) return [];
  const axes = viewAxes(o.view ?? viewAlong(o.axis));
  const middle = (e: DrawingFactEdge): [number, number] => {
    const s = e.shape;
    if (s.kind !== "circle") return [0, 0];
    return [axes.h.sign * (s.center[axes.h.axis] - (o.min[axes.h.axis] + o.max[axes.h.axis]) / 2), axes.v.sign * (s.center[axes.v.axis] - (o.min[axes.v.axis] + o.max[axes.v.axis]) / 2)];
  };
  return circles(o)
    .map((edge) => {
      const [u, v] = middle(edge);
      return { edge, towardsUpperRight: u + v, inward: [u > 0 ? -1 : 1, v > 0 ? -1 : 1] as const };
    })
    .sort((a, b) => b.towardsUpperRight - a.towardsUpperRight)
    .map(({ edge, inward }) => ({ edge, inward }));
}

// ------------------------------------------------------------------------------------------------ steps, depths, pins

export interface Step {
  readonly axis: Axis;
  readonly at: number;
  readonly view: ViewKind;
  readonly ref: Ref;
}

/** The openings by the places of their walls and floors along each axis; those of another outline than the usual ones may have walls anywhere inside their box. */
interface Walls {
  readonly at: ReadonlyMap<string, readonly Opening[]>;
  readonly anywhere: readonly Opening[];
}

const floorPlace = (o: Opening): number | undefined => (o.depth === undefined ? undefined : o.at + (o.source.looks === "high" ? -o.depth : o.depth));

function wallsOf(openings: readonly Opening[]): Walls {
  const at = new Map<string, Opening[]>();
  const anywhere: Opening[] = [];
  for (const o of openings) {
    if (o.form === "circle") continue;
    const bottom = floorPlace(o);
    if (bottom !== undefined) listed(at, `${o.axis} ${cell(bottom)}`, o);
    if (o.form === "other") anywhere.push(o);
    else for (const a of otherAxes(o.axis)) for (const value of new Set([cell(o.min[a]), cell(o.max[a])])) listed(at, `${a} ${value}`, o);
  }
  return { at, anywhere };
}

/** Whether a straight edge of a level across `axis` belongs to a wall or the floor of an opening. */
function ofAnOpening(facts: DrawingFactsResult, walls: Walls, axis: Axis, at: number, e: DrawingFactEdge): boolean {
  const inside = (a: Axis, low: number, high: number): boolean => {
    const [from, to] = span(e, a);
    return from > low - NEAR && to < high + NEAR;
  };
  const belongs = (o: Opening): boolean => {
    const bottom = floorPlace(o);
    if (o.axis === axis) return bottom !== undefined && Math.abs(at - bottom) < NEAR && otherAxes(axis).every((a) => inside(a, o.min[a], o.max[a]));
    const along = otherAxes(o.axis).find((a) => a !== axis)!;
    // An L-shaped or other outline has walls inside its box too.
    const wall = o.form === "other" ? at > o.min[axis] - NEAR && at < o.max[axis] + NEAR : Math.abs(at - o.min[axis]) < NEAR || Math.abs(at - o.max[axis]) < NEAR;
    const [low, high] = bottom === undefined ? [facts.min[o.axis], facts.max[o.axis]] : [Math.min(o.at, bottom), Math.max(o.at, bottom)];
    return wall && inside(along, o.min[along], o.max[along]) && inside(o.axis, low, high);
  };
  return (walls.at.get(`${axis} ${cell(at)}`) ?? []).some(belongs) || walls.anywhere.some(belongs);
}

/**
 * Flat faces between the two ends of an axis that are more than walls or floors of openings. Each is dimensioned in the view that shows it as part of the profile:
 * the face runs through the whole body towards the eye there. A step in line with the wall of an opening stays a step; when the same value already stands in that view,
 * it is not written twice.
 */
export function stepsOf(facts: DrawingFactsResult, at: DrawingBodyRef, openings: readonly Opening[], kinds: readonly ViewKind[]): Step[] {
  const out: Step[] = [];
  const walls = wallsOf(openings);
  for (const level of facts.levels) {
    const m = level.axis;
    if (level.at - facts.min[m] < NEAR || facts.max[m] - level.at < NEAR) continue;
    if (!level.edges.some((e) => e.shape.kind === "line" && !ofAnOpening(facts, walls, m, level.at, e))) continue;
    const [o1, o2] = otherAxes(m);
    const through = (a: Axis): boolean => {
      let low = Infinity, high = -Infinity;
      for (const e of level.edges) {
        const [p, q] = span(e, a);
        low = Math.min(low, p);
        high = Math.max(high, q);
      }
      return Math.abs(high - low - (facts.max[a] - facts.min[a])) < NEAR;
    };
    const first = through(o1), second = through(o2);
    const depth = first && !second ? o1 : second && !first ? o2 : m === "y" ? "x" : "y";
    const shows = (k: ViewKind): boolean => {
      const axes = viewAxes(k);
      return axes.h.axis === m || axes.v.axis === m;
    };
    const view = kinds.find((k) => viewAxes(k).d.axis === depth && shows(k)) ?? kinds.find(shows);
    if (!view) continue;
    const ref = endRefAt(at, view, m, level.at, level.edges, level.faces[0]);
    if (ref) out.push({ axis: m, at: level.at, view, ref });
  }
  return out.sort((p, q) => AXES.indexOf(p.axis) - AXES.indexOf(q.axis) || p.at - q.at);
}

function endRefAt(at: DrawingBodyRef, view: ViewKind, axis: Axis, value: number, edges: readonly DrawingFactEdge[], face: string | undefined): Ref | undefined {
  const axes = viewAxes(view);
  const across = AXES.find((a) => a !== axis && a !== axes.d.axis)!;
  for (const along of [across, axes.d.axis]) {
    let best: DrawingFactEdge | undefined;
    let depth = -Infinity;
    for (const e of edges) {
      if (!runsAlong(e, along)) continue;
      const d = axes.d.sign * span(e, axes.d.axis)[1];
      if (d > depth + NEAR) [best, depth] = [e, d];
    }
    if (best) return edgeRef(at, best);
  }
  return face === undefined ? undefined : planeRef(at, face, axis, value);
}

/** The view a round pin is dimensioned in: the one on the side of its free end. */
export function pinView(facts: DrawingFactsResult, pin: DrawingRound): ViewKind {
  const a = pin.axis;
  const eye = viewAxes(viewAlong(a)).d.sign > 0 ? "high" : "low";
  const low = pin.center[a], high = low + pin.length;
  const turned = turnedAxis(facts) === a;
  const covered = turned
    ? facts.rounds.some((r) => !r.inside && r.axis === a && r.radius > pin.radius - NEAR && (eye === "high" ? r.center[a] > high - NEAR : r.center[a] + r.length < low + NEAR))
    : eye === "high"
      ? low - facts.min[a] < NEAR && facts.max[a] - high > NEAR
      : facts.max[a] - high < NEAR && low - facts.min[a] > NEAR;
  return covered ? viewLooking(a, eye === "high" ? "low" : "high") : viewAlong(a);
}

/** The axis a turned part turns about: a round pin as large as the body across, and nothing on it that only another view would show. Null: no turned part. */
export function turnedAxis(facts: DrawingFactsResult): Axis | null {
  for (const a of AXES) {
    const [p, q] = otherAxes(a);
    const size = facts.max[p] - facts.min[p];
    if (Math.abs(size - (facts.max[q] - facts.min[q])) > 0.01) continue;
    const pin = facts.rounds.some((r) => !r.inside && r.axis === a && Math.abs(2 * r.radius - size) < 0.01);
    if (pin && facts.openings.every((o) => o.form === "circle" && o.axis === a) && facts.rounds.every((r) => r.axis === a)) return a;
  }
  return null;
}

const VIEW_ORDER: readonly ViewKind[] = ["top", "front", "left", "bottom", "right", "back"];

/** The front and beside it the view from above and from the left; a turned part gets two. */
function usualViews(facts: DrawingFactsResult | undefined): ViewKind[] {
  const axis = facts && turnedAxis(facts);
  return !axis ? ["top", "front", "left"] : axis === "z" ? ["top", "front"] : ["front", "left"];
}

/** The views a new sheet needs beyond the usual ones: an opening or a pin that only another side shows gets the view from that side. */
export function extraViews(facts: DrawingFactsResult | undefined): ViewKind[] {
  if (!facts) return [];
  const needed = new Set<ViewKind>([
    ...openingsOf(facts).flatMap((o) => (o.view ? [o.view] : [])),
    ...facts.rounds.filter((r) => !r.inside).map((r) => pinView(facts, r)),
  ]);
  const usual = usualViews(facts);
  return VIEW_ORDER.filter((k) => needed.has(k) && !usual.includes(k));
}

/** The views of a new sheet, the usual ones first. */
export const sheetViewKinds = (facts: DrawingFactsResult | undefined): ViewKind[] => [...usualViews(facts), ...extraViews(facts)];
