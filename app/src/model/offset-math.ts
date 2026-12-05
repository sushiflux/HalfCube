// The geometry of the offset tool (sketch-modify/offset.ts, screens/sketch/modify/offset.ts): which curves belong to the chain that is offset,
// which side the copy goes to, and where the copies lie. Pure functions over the plain lists of a sketch (the document's SketchData or the
// editor's SketchView), no engine and no editor, so every rule is tested on its own.
//
// What is worked out here is the START position of the copies, exactly: the engine keeps the copies at the distance afterwards with the offset
// dimension (ordinary equations, no direction of solving), and it needs the copies to start where they belong (a smooth joint exactly smooth).
//   - The chain: the clicked curve and every curve that meets it at an end point (the same point, or two points joined by a coincident constraint),
//     of the same line type, up to a point where more than one other curve meets. A circle, an ellipse and a closed spline have no ends and are a
//     chain of their own.
//   - The side: a point that lies on the side the copy goes to. It is judged on the clicked curve (left of its own direction is +1; for a circle,
//     an arc or an ellipse that is the inside, since they run counter-clockwise) and carried along the chain by the direction the chain is walked.
//   - Lines, arcs and circles: offset exactly. At a smooth joint the copies share the point that lies the distance away along the normal; at a
//     corner they share the point where the two offset curves (extended) meet, so an outer corner stays sharp (a miter) and an inner corner is cut.
//     A copy that would turn inside out (its direction reversed, its radius used up) is refused as "too large": nothing is silently dropped.
//   - Ellipses, elliptical arcs, splines and conics cannot be kept at a distance by the solver. A chain that holds one is offset without a link:
//     its lines, arcs and circles exactly, those curves as the approximation the engine works out (sketch.curveOps, offsetApprox); the plan only
//     says which curves need it.
import { copyIds } from "./sketch-relations.ts";
import { Invalid } from "./sketch-shape.ts";
import { evaluateSpline } from "./spline-math.ts";
import type { ProjectedGeometry } from "../document/types.ts";

export type Pt = readonly [number, number];

/** A piece (a line, an arc, the radius of a circle) at most this long (mm) is gone: the offset that leaves it is too large. */
export const MIN_PIECE_MM = 1e-6;
/** Two directions with a cross product (of unit vectors) below this run on without a kink; the engine judges its smooth joints the same way. */
const SMOOTH_SIN = 1e-7;
const MIN_SWEEP_RAD = 1e-9;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------------------------------------------------
// What is read of a sketch

/** The lists of a sketch this file reads. SketchData and SketchView both fit. */
export interface OffsetGeometry {
  points: readonly { id: string; x: number; y: number }[];
  lines: readonly { id: string; p1: string; p2: string; construction: boolean }[];
  circles: readonly { id: string; center: string; radius: number; construction: boolean }[];
  arcs?: readonly { id: string; center: string; start: string; end: string; construction: boolean }[];
  ellipses?: readonly { id: string; center: string; majorEnd: string; minorEnd: string; construction: boolean }[];
  ellipseArcs?: readonly { id: string; center: string; majorEnd: string; minorEnd: string; start: string; end: string; construction: boolean }[];
  splines?: readonly { id: string; degree: number; poles: readonly string[]; knots: readonly number[]; mults: readonly number[]; periodic?: true; construction: boolean }[];
  conics?: readonly { id: string; start: string; apex: string; end: string; rho: { value: number }; construction: boolean }[];
  texts?: readonly { id: string }[];
  patterns?: readonly { instances: readonly { copies: readonly string[] }[] }[];
  /** Only coincident constraints are read. */
  constraints?: readonly { kind: string; refs: readonly string[] }[];
  /** The edges of the face a sketch lies on (fixed geometry); lines and circles may be offset, an arc may not (nothing can refer to it). */
  projected?: ProjectedGeometry | undefined;
}

export type LinkKind = "line" | "circle" | "arc" | "ellipse" | "ellipseArc" | "spline" | "conic";

/** Lines, circles and arcs are offset exactly and kept at the distance by the offset dimension; every other curve is only approximated. */
export const isElementary = (kind: LinkKind): boolean => kind === "line" || kind === "circle" || kind === "arc";

/** One curve of a chain. */
export interface Link {
  id: string;
  kind: LinkKind;
  /** A fixed edge of the face the sketch lies on. */
  projected: boolean;
  construction: boolean;
  /** Walked against the direction of the curve itself (a line from p2 to p1, an arc clockwise). */
  reversed: boolean;
}

/** The curves that are offset together, in the order they are walked from one end to the other (a closed chain ends where it starts). */
export interface Chain {
  links: Link[];
  closed: boolean;
  /** The index of the clicked curve. It is walked in its own direction. */
  start: number;
}

interface CurveRec {
  id: string;
  kind: LinkKind;
  projected: boolean;
  construction: boolean;
  /** The end points in the curve's own direction (first, last); null for a curve without ends. */
  ends: readonly [string, string] | null;
}

interface Index {
  geo: OffsetGeometry;
  point: Map<string, Pt>;
  curves: Map<string, CurveRec>;
  canon(id: string): string;
}

function buildIndex(geo: OffsetGeometry): Index {
  const point = new Map<string, Pt>([["@origin", [0, 0]]]);
  for (const p of geo.points) point.set(p.id, [p.x, p.y]);
  for (const p of geo.projected?.points ?? []) point.set(p.id, [p.x, p.y]);
  const curves = new Map<string, CurveRec>();
  const put = (id: string, kind: LinkKind, projected: boolean, construction: boolean, ends: readonly [string, string] | null): void => {
    curves.set(id, { id, kind, projected, construction, ends });
  };
  for (const l of geo.lines) put(l.id, "line", false, l.construction, [l.p1, l.p2]);
  for (const c of geo.circles) put(c.id, "circle", false, c.construction, null);
  for (const a of geo.arcs ?? []) put(a.id, "arc", false, a.construction, [a.start, a.end]);
  for (const e of geo.ellipses ?? []) put(e.id, "ellipse", false, e.construction, null);
  for (const e of geo.ellipseArcs ?? []) put(e.id, "ellipseArc", false, e.construction, [e.start, e.end]);
  for (const s of geo.splines ?? []) put(s.id, "spline", false, s.construction, s.periodic ? null : [s.poles[0]!, s.poles[s.poles.length - 1]!]);
  for (const o of geo.conics ?? []) put(o.id, "conic", false, o.construction, [o.start, o.end]);
  for (const l of geo.projected?.lines ?? []) put(l.id, "line", true, false, [l.p1, l.p2]);
  for (const c of geo.projected?.circles ?? []) put(c.id, "circle", true, false, null);
  for (const a of geo.projected?.arcs ?? []) put(a.id, "arc", true, false, [a.start, a.end]);
  // Points that are joined by a coincident constraint are one place for the chain.
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.has(root) && parent.get(root) !== root) root = parent.get(root)!;
    return root;
  };
  for (const c of geo.constraints ?? []) {
    if (c.kind !== "coincident" || c.refs.length !== 2) continue;
    const a = find(c.refs[0]!);
    const b = find(c.refs[1]!);
    if (a !== b) parent.set(a, b);
  }
  return { geo, point, curves, canon: find };
}

function pos(ix: Index, id: string): Pt {
  const p = ix.point.get(id);
  if (!p) throw new Invalid(`The sketch has no point "${id}".`);
  return p;
}

// ---------------------------------------------------------------------------------------------------------------------
// Small vector helpers

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];
const len = (a: Pt): number => Math.hypot(a[0], a[1]);
const unit = (a: Pt): Pt => {
  const l = len(a);
  return l > 0 ? [a[0] / l, a[1] / l] : [1, 0];
};
/** The direction turned a quarter counter-clockwise: the left of a direction. */
const left = (a: Pt): Pt => [-a[1], a[0]];
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wrapPi = (a: number): number => {
  const r = ((a % TAU) + TAU) % TAU;
  return r > Math.PI ? r - TAU : r;
};
const ccw = (from: number, to: number): number => ((to - from) % TAU + TAU) % TAU;

// ---------------------------------------------------------------------------------------------------------------------
// The chain

/**
 * The chain a click on `id` offsets: that curve alone (`chain` false), or with every curve joined to it at an end point. Throws Invalid when the
 * curve cannot be offset: unknown (no code), a text (modifyText), a copy of a pattern anywhere in the chain (modifyPatternCopy), a projected arc
 * (projectedArc: nothing can refer to it, so the offset dimension could not hold it).
 */
export function findChain(geo: OffsetGeometry, id: string, chain: boolean): Chain {
  if ((geo.texts ?? []).some((t) => t.id === id)) throw new Invalid("A text cannot be offset.", "modifyText");
  const ix = buildIndex(geo);
  const first = ix.curves.get(id);
  if (!first) throw new Invalid(`The sketch has no curve "${id}" that can be offset.`);
  const link = (rec: CurveRec, reversed: boolean): Link => ({ id: rec.id, kind: rec.kind, projected: rec.projected, construction: rec.construction, reversed });
  const links: Link[] = [link(first, false)];
  let closed = false;
  let start = 0;
  if (chain && first.ends) {
    // Which curve ends meet at a place, and only curves of the same line type take part (a construction line does not pull a drawn one along).
    const atPlace = new Map<string, { id: string; end: 0 | 1 }[]>();
    for (const rec of ix.curves.values()) {
      if (!rec.ends || rec.construction !== first.construction) continue;
      for (const end of [0, 1] as const) {
        const key = ix.canon(rec.ends[end]);
        const list = atPlace.get(key);
        if (list) list.push({ id: rec.id, end });
        else atPlace.set(key, [{ id: rec.id, end }]);
      }
    }
    const seen = new Set([first.id]);
    /** The one other curve that meets `rec` at its end `end`; none, or several (a branch), end the chain there. */
    const neighbour = (rec: CurveRec, end: 0 | 1): { id: string; end: 0 | 1 } | null => {
      const others = (atPlace.get(ix.canon(rec.ends![end])) ?? []).filter((x) => x.id !== rec.id);
      return others.length === 1 ? others[0]! : null;
    };
    let cur = first;
    let exit: 0 | 1 = 1;
    for (;;) {
      const next = neighbour(cur, exit);
      if (!next) break;
      if (next.id === first.id) {
        closed = next.end === 0;
        break;
      }
      if (seen.has(next.id)) break;
      seen.add(next.id);
      const rec = ix.curves.get(next.id)!;
      // Met at its own end: walked backwards, and it is left through its start.
      const reversed = next.end === 1;
      links.push(link(rec, reversed));
      cur = rec;
      exit = reversed ? 0 : 1;
    }
    if (!closed) {
      cur = first;
      let entry: 0 | 1 = 0;
      for (;;) {
        const prev = neighbour(cur, entry);
        if (!prev || seen.has(prev.id)) break;
        seen.add(prev.id);
        const rec = ix.curves.get(prev.id)!;
        // Walked on into `cur`, so it is left through the end that meets it: met at its own end, it runs forwards.
        const reversed = prev.end === 0;
        links.unshift(link(rec, reversed));
        start += 1;
        cur = rec;
        entry = reversed ? 1 : 0;
      }
    }
  }
  const copies = copyIds({ points: geo.points as never, lines: geo.lines as never, circles: geo.circles as never, patterns: geo.patterns as never });
  for (const l of links) {
    if (copies.has(l.id)) throw new Invalid(`"${l.id}" is a copy of a pattern and cannot be offset; offset its source.`, "modifyPatternCopy");
    if (l.projected && l.kind === "arc") throw new Invalid(`"${l.id}" is a projected arc; nothing can refer to it, so it cannot be offset.`, "projectedArc");
  }
  return { links, closed, start };
}

// ---------------------------------------------------------------------------------------------------------------------
// The side

/**
 * Which side of the clicked curve the point `at` lies on, as the direction of the offset: +1 the left of the curve's own direction (for a circle,
 * an arc, an ellipse: the inside, since they run counter-clockwise), -1 the right. A point on the curve counts as left. This is the `side` of
 * planOffset, since the clicked curve is walked in its own direction.
 */
export function sideTowards(geo: OffsetGeometry, chain: Chain, at: Pt): 1 | -1 {
  const ix = buildIndex(geo);
  const rec = ix.curves.get(chain.links[chain.start]!.id)!;
  return ownSideOf(ix, rec, at);
}

function ownSideOf(ix: Index, rec: CurveRec, at: Pt): 1 | -1 {
  const g = ix.geo;
  switch (rec.kind) {
    case "line":
    case "circle":
    case "arc": {
      const e = elemOf(ix, rec);
      if (e.kind === "line") return cross(e.u, sub(at, e.a)) < 0 ? -1 : 1;
      return dist(at, e.c) > e.r + 1e-9 ? -1 : 1;
    }
    case "ellipse":
    case "ellipseArc": {
      const e = (g.ellipses ?? []).find((x) => x.id === rec.id) ?? (g.ellipseArcs ?? []).find((x) => x.id === rec.id)!;
      const c = pos(ix, e.center);
      const a = sub(pos(ix, e.majorEnd), c);
      const b = sub(pos(ix, e.minorEnd), c);
      const w = sub(at, c);
      const x = dot(w, a) / dot(a, a);
      const y = dot(w, b) / dot(b, b);
      return x * x + y * y > 1 + 1e-12 ? -1 : 1;
    }
    case "conic": {
      const o = (g.conics ?? []).find((x) => x.id === rec.id)!;
      const s = pos(ix, o.start);
      const m = pos(ix, o.apex);
      const e = pos(ix, o.end);
      const w = o.rho.value / (1 - o.rho.value);
      const samples: Pt[] = [];
      for (let i = 0; i <= 64; i += 1) {
        const t = i / 64;
        const b0 = (1 - t) * (1 - t);
        const b1 = 2 * w * t * (1 - t);
        const b2 = t * t;
        const k = b0 + b1 + b2;
        samples.push([(b0 * s[0] + b1 * m[0] + b2 * e[0]) / k, (b0 * s[1] + b1 * m[1] + b2 * e[1]) / k]);
      }
      return sideOfPolyline(samples, false, at);
    }
    case "spline": {
      const n = (g.splines ?? []).find((x) => x.id === rec.id)!;
      const poles = n.poles.map((id) => pos(ix, id));
      if (n.periodic) return sideOfPolyline(poles, true, at);
      const data = { degree: n.degree, poles: poles.map((p) => ({ x: p[0], y: p[1] })), knots: n.knots, mults: n.mults };
      const lo = n.knots[0]!;
      const hi = n.knots[n.knots.length - 1]!;
      const samples: Pt[] = [];
      for (let i = 0; i <= 128; i += 1) {
        const p = evaluateSpline(data, lo + ((hi - lo) * i) / 128, 0)[0]!;
        samples.push([p.x, p.y]);
      }
      return sideOfPolyline(samples, false, at);
    }
  }
}

/** The side of a polyline (in its own direction) a point lies on, judged at the nearest segment. */
function sideOfPolyline(points: readonly Pt[], closed: boolean, at: Pt): 1 | -1 {
  let best = Infinity;
  let side: 1 | -1 = 1;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const d = sub(b, a);
    const l2 = dot(d, d);
    if (!(l2 > 0)) continue;
    const t = Math.max(0, Math.min(1, dot(sub(at, a), d) / l2));
    const near = dist(at, add(a, mul(d, t)));
    if (near < best) {
      best = near;
      side = cross(d, sub(at, a)) < 0 ? -1 : 1;
    }
  }
  return side;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lines, arcs and circles

type Elem =
  | { kind: "line"; a: Pt; b: Pt; u: Pt }
  | { kind: "arc"; c: Pt; r: number; s: Pt; e: Pt; a0: number; a1: number; sweep: number }
  | { kind: "circle"; c: Pt; r: number };

/** The centre of an arc or circle: the id of its point, or null for a projected one (the copy then gets a point of its own there). */
function centreIdOf(ix: Index, rec: CurveRec): string | null {
  if (rec.projected) return null;
  return rec.kind === "circle" ? ix.geo.circles.find((c) => c.id === rec.id)!.center : ix.geo.arcs!.find((a) => a.id === rec.id)!.center;
}

function elemOf(ix: Index, rec: CurveRec): Elem {
  const g = ix.geo;
  if (rec.kind === "line") {
    const l = rec.projected ? g.projected!.lines.find((x) => x.id === rec.id)! : g.lines.find((x) => x.id === rec.id)!;
    const a = pos(ix, l.p1);
    const b = pos(ix, l.p2);
    return { kind: "line", a, b, u: unit(sub(b, a)) };
  }
  if (rec.kind === "circle") {
    const c = rec.projected ? g.projected!.circles.find((x) => x.id === rec.id)! : g.circles.find((x) => x.id === rec.id)!;
    return { kind: "circle", c: pos(ix, c.center), r: "radius" in c ? c.radius : 0 };
  }
  const a = rec.projected ? g.projected!.arcs.find((x) => x.id === rec.id)! : g.arcs!.find((x) => x.id === rec.id)!;
  const c = pos(ix, a.center);
  const s = pos(ix, a.start);
  const e = pos(ix, a.end);
  const a0 = Math.atan2(s[1] - c[1], s[0] - c[0]);
  const a1 = Math.atan2(e[1] - c[1], e[0] - c[0]);
  const sweep = ccw(a0, a1);
  return { kind: "arc", c, r: dist(s, c), s, e, a0, a1, sweep: sweep < MIN_SWEEP_RAD ? TAU : sweep };
}

/** The direction the chain runs in at an end of a link (`own` 0: the start of the curve, 1: its end). */
function walkTangent(e: Elem, own: 0 | 1, reversed: boolean): Pt {
  let t: Pt;
  if (e.kind === "line") t = e.u;
  else if (e.kind === "arc") t = left(unit(sub(own === 0 ? e.s : e.e, e.c)));
  else throw new Error("A circle has no ends.");
  return reversed ? mul(t, -1) : t;
}

function endOf(e: Elem, own: 0 | 1): Pt {
  if (e.kind === "line") return own === 0 ? e.a : e.b;
  if (e.kind === "arc") return own === 0 ? e.s : e.e;
  throw new Error("A circle has no ends.");
}

/** The offset of an elementary curve by `delta` (positive: to the left of its own direction) as the curve it lies on. */
type Off = { kind: "line"; p: Pt; u: Pt } | { kind: "circle"; c: Pt; r: number };

function offsetCurve(e: Elem, delta: number): Off {
  if (e.kind === "line") return { kind: "line", p: add(e.a, mul(left(e.u), delta)), u: e.u };
  return { kind: "circle", c: e.c, r: e.r - delta };
}

function meet(a: Off, b: Off): Pt[] {
  if (a.kind === "line" && b.kind === "line") {
    const k = cross(a.u, b.u);
    if (Math.abs(k) < 1e-12) return [];
    const t = cross(sub(b.p, a.p), b.u) / k;
    return [add(a.p, mul(a.u, t))];
  }
  if (a.kind === "line" && b.kind === "circle") return lineCircle(a, b);
  if (a.kind === "circle" && b.kind === "line") return lineCircle(b, a);
  const x = a as { kind: "circle"; c: Pt; r: number };
  const y = b as { kind: "circle"; c: Pt; r: number };
  const d = dist(x.c, y.c);
  if (d < 1e-12) return [];
  const along = (x.r * x.r - y.r * y.r + d * d) / (2 * d);
  const h2 = x.r * x.r - along * along;
  if (h2 < -1e-12) return [];
  const h = Math.sqrt(Math.max(0, h2));
  const dir = unit(sub(y.c, x.c));
  const mid = add(x.c, mul(dir, along));
  return h === 0 ? [mid] : [add(mid, mul(left(dir), h)), add(mid, mul(left(dir), -h))];
}

function lineCircle(l: { p: Pt; u: Pt }, c: { c: Pt; r: number }): Pt[] {
  const w = sub(l.p, c.c);
  const b = dot(l.u, w);
  const disc = b * b - (dot(w, w) - c.r * c.r);
  if (disc < -1e-12) return [];
  const root = Math.sqrt(Math.max(0, disc));
  const at = (t: number): Pt => add(l.p, mul(l.u, t));
  return root === 0 ? [at(-b)] : [at(-b - root), at(-b + root)];
}

// ---------------------------------------------------------------------------------------------------------------------
// The plan

/** A point of a copy. Copies that share a joint have the same key, and the tool makes one point of it. */
export interface PointRef {
  key: string;
  at: Pt;
}

/** Where the centre of an arc or circle copy is: the point of its source (shared), or a new point at a place (a projected source). */
export type CentreRef = { id: string } | { at: Pt };

export interface LineCopy {
  kind: "line";
  source: string;
  construction: boolean;
  /** The copy of the source's first and second end point. */
  a: PointRef;
  b: PointRef;
}
export interface ArcCopy {
  kind: "arc";
  source: string;
  construction: boolean;
  centre: CentreRef;
  centreAt: Pt;
  radius: number;
  /** The copy of the source's start and end point. */
  start: PointRef;
  end: PointRef;
}
export interface CircleCopy {
  kind: "circle";
  source: string;
  construction: boolean;
  centre: CentreRef;
  centreAt: Pt;
  radius: number;
}
export type CopyPlan = LineCopy | ArcCopy | CircleCopy;

export interface OffsetPlan {
  /** The copies of the lines, arcs and circles of the chain, the clicked curve first (it is the pair the dimension shows its number at). */
  copies: CopyPlan[];
  /** Every curve of the chain is a line, arc or circle: the copies are kept at the distance by an offset dimension. */
  linked: boolean;
  /** The curves of the chain the engine has to approximate (not linked), with the signed distance sketch.curveOps takes: positive is left of the curve's own direction. */
  approx: { curve: string; distance: number; construction: boolean }[];
}

/**
 * Where the copies of the chain lie, `distance` (mm, greater than 0) away on `side` (+1 the left of the way the chain is walked, -1 the right; see
 * sideTowards). Throws Invalid("offsetTooLarge") when a copy would turn inside out or vanish, or when two neighbours have no place to meet.
 */
export function planOffset(geo: OffsetGeometry, chain: Chain, distance: number, side: 1 | -1): OffsetPlan {
  if (!(distance > 0) || !Number.isFinite(distance)) throw new Invalid("An offset needs a distance greater than 0.", "dimensionNotPositive");
  const ix = buildIndex(geo);
  const links = chain.links;
  const n = links.length;
  const tooLarge = (what: string): never => {
    throw new Invalid(`The offset of ${distance} mm is too large: ${what}.`, "offsetTooLarge");
  };
  // The signed offset of each link: positive is the left of its own direction. Walked backwards, the left of the walk is its right.
  const delta = links.map((l) => side * (l.reversed ? -1 : 1) * distance);
  const recs = links.map((l) => ix.curves.get(l.id)!);
  const elems: (Elem | null)[] = links.map((l, i) => (isElementary(l.kind) ? elemOf(ix, recs[i]!) : null));
  elems.forEach((e, i) => {
    if (e && e.kind !== "line" && !(e.r - delta[i]! > MIN_PIECE_MM)) tooLarge(`the radius of ${links[i]!.id} is used up`);
  });
  const joints = chain.closed ? n : n - 1;
  const entryKey = (i: number): string => (i > 0 ? `joint${i - 1}` : chain.closed ? `joint${n - 1}` : "open-in");
  const exitKey = (i: number): string => (i < n - 1 ? `joint${i}` : chain.closed ? `joint${n - 1}` : "open-out");

  /** The point where the copies of link k and the next one meet, or null when one of them is not offset exactly. */
  const jointAt = (k: number): Pt | null => {
    const i = k;
    const j = (k + 1) % n;
    const a = elems[i];
    const b = elems[j];
    if (!a || !b || a.kind === "circle" || b.kind === "circle") return null;
    const ownExit: 0 | 1 = links[i]!.reversed ? 0 : 1;
    const ownEntry: 0 | 1 = links[j]!.reversed ? 1 : 0;
    const p = endOf(a, ownExit);
    const ta = walkTangent(a, ownExit, links[i]!.reversed);
    const tb = walkTangent(b, ownEntry, links[j]!.reversed);
    const k2 = cross(ta, tb);
    if (Math.abs(k2) <= SMOOTH_SIN) {
      if (dot(ta, tb) < 0) tooLarge(`${links[i]!.id} and ${links[j]!.id} fold back on each other`);
      return add(p, mul(left(ta), side * distance));
    }
    const near = mul(add(add(p, mul(left(ta), side * distance)), add(p, mul(left(tb), side * distance))), 0.5);
    const hits = meet(offsetCurve(a, delta[i]!), offsetCurve(b, delta[j]!));
    if (hits.length === 0) tooLarge(`the copies of ${links[i]!.id} and ${links[j]!.id} do not meet`);
    return hits.reduce((best, h) => (dist(h, near) < dist(best, near) ? h : best));
  };
  const joint: (Pt | null)[] = [];
  for (let k = 0; k < joints; k += 1) joint.push(jointAt(k));

  /** The copy of an end of a link where no joint decides it: moved along the normal there (the engine keeps an open end on the normal of its source). */
  const plain = (e: Elem, i: number, own: 0 | 1): Pt => {
    const q = endOf(e, own);
    if (e.kind === "line") return add(q, mul(left(e.u), delta[i]!));
    const r2 = e.r - delta[i]!;
    return add(e.c, mul(sub(q, e.c), r2 / e.r));
  };
  /** A point of a copy at the traversal entry (`entry` true) or exit of link i. */
  const endPoint = (e: Elem, i: number, entry: boolean): PointRef => {
    const own: 0 | 1 = entry !== links[i]!.reversed ? 0 : 1;
    const k = entry ? (i > 0 ? i - 1 : chain.closed ? n - 1 : -1) : i < n - 1 || chain.closed ? i : -1;
    const shared = k >= 0 ? joint[k] : null;
    if (shared) return { key: entry ? entryKey(i) : exitKey(i), at: shared };
    // Open end, or a neighbour that is only approximated (its end is its own and is not shared).
    return { key: `${entry ? "in" : "out"}${i}`, at: plain(e, i, own) };
  };

  const byIndex = new Map<number, CopyPlan>();
  elems.forEach((e, i) => {
    if (!e) return;
    const link = links[i]!;
    const rec = recs[i]!;
    const r2 = e.kind === "line" ? 0 : e.r - delta[i]!;
    if (e.kind === "circle") {
      const id = centreIdOf(ix, rec);
      byIndex.set(i, { kind: "circle", source: link.id, construction: link.construction, centre: id ? { id } : { at: e.c }, centreAt: e.c, radius: r2 });
      return;
    }
    const entry = endPoint(e, i, true);
    const exit = endPoint(e, i, false);
    const first = link.reversed ? exit : entry;
    const last = link.reversed ? entry : exit;
    if (e.kind === "line") {
      if (!(dot(sub(last.at, first.at), e.u) > MIN_PIECE_MM)) tooLarge(`${link.id} would turn inside out or vanish`);
      byIndex.set(i, { kind: "line", source: link.id, construction: link.construction, a: first, b: last });
      return;
    }
    // An arc keeps its direction: the angle of its end points around the centre moved by the same turn at both ends or by less than it is long.
    const a0 = Math.atan2(first.at[1] - e.c[1], first.at[0] - e.c[0]);
    const a1 = Math.atan2(last.at[1] - e.c[1], last.at[0] - e.c[0]);
    const sweep = e.sweep + wrapPi(a1 - e.a1) - wrapPi(a0 - e.a0);
    if (!(sweep > MIN_SWEEP_RAD && sweep < TAU - MIN_SWEEP_RAD) || !(r2 * sweep > MIN_PIECE_MM)) tooLarge(`${link.id} would turn inside out or vanish`);
    const id = centreIdOf(ix, rec);
    byIndex.set(i, { kind: "arc", source: link.id, construction: link.construction, centre: id ? { id } : { at: e.c }, centreAt: e.c, radius: r2, start: first, end: last });
  });

  // The clicked curve first, then the rest in the order they are walked, so the dimension shows its number at the clicked pair.
  const order = [chain.start, ...links.map((_, i) => i).filter((i) => i !== chain.start)];
  const approx = links.flatMap((l, i) => (isElementary(l.kind) ? [] : [{ curve: l.id, distance: delta[i]!, construction: l.construction }]));
  return { copies: order.flatMap((i) => (byIndex.has(i) ? [byIndex.get(i)!] : [])), linked: approx.length === 0, approx };
}

/**
 * The measuring segment of the field at the clicked place of a curve: from the foot of `at` on the curve to the place its copy passes at the
 * distance, or null for a curve that is not a line, arc or circle (the tool then places the field by the side the pointer is on).
 */
export function offsetGauge(geo: OffsetGeometry, link: Link, at: Pt, delta: number): { from: Pt; to: Pt } | null {
  if (!isElementary(link.kind)) return null;
  const ix = buildIndex(geo);
  const e = elemOf(ix, ix.curves.get(link.id)!);
  if (e.kind === "line") {
    const from = add(e.a, mul(e.u, Math.max(0, Math.min(len(sub(e.b, e.a)), dot(sub(at, e.a), e.u)))));
    return { from, to: add(from, mul(left(e.u), delta)) };
  }
  const dir = unit(sub(at, e.c));
  return { from: add(e.c, mul(dir, e.r)), to: add(e.c, mul(dir, e.r - delta)) };
}
