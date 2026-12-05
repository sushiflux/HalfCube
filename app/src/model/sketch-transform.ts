// What moving, turning, copying and scaling a selection of a sketch have in common (the modules move, copy and scale in sketch-modify/ and
// their tools): which elements the selection means, the motion of the plane they go through, and the question whether the rest of the sketch
// lets them go there.
//
// The question is answered here, before anything is solved, by measuring every constraint and dimension that touches the selection on the geometry
// as it would be after the motion. The editor solves a modification only after the module has finished and then commits what the solver made of it,
// so a module cannot look at the solved result; and nothing may be taken away silently. A constraint that the motion leaves true (a horizontal
// line moved along itself, a distance to a point that turns with it) stays; one that it would break holds the selection back, and the refusal
// names it. Constraints and dimensions are never switched off and put back to make a motion fit; whatever binds the selection is listed and left alone.
//
// "Binds" is meant as the solver would find it: it starts at the goal and moves nothing when every equation holds there. An equation that does not
// hold would make it pull the selection back (or push the rest of the sketch aside), so the selection would not arrive where the user put it.
// A constraint or dimension this file cannot measure (a tangency of splines, a symmetry of curves, anything on projected geometry) counts as
// held when everything it names moves as one piece with the selection, and as binding otherwise. The solver stays the last judge: the editor refuses
// what it cannot solve, and move and scale check after solving that the selection arrived where it was put (missedArrival, ModifyModule.verify).
//
// The copies of a pattern whose source moves follow it by the pattern's equations: they are laid at the image of their moved sources first
// (placesAfter), so a constraint on a copy (a copy tangent to a fixed line) holds the selection back like one on the selection itself.
import { dimensionName } from "../document/parameter-names.ts";
import { curveElements } from "../document/sketch-elements.ts";
import {
  isDimension,
  isProjectedId,
  SKETCH_AXIS_U,
  SKETCH_AXIS_V,
  SKETCH_ORIGIN,
  type Dimension,
  type GeometricConstraint,
  type SketchData,
  type SketchPattern,
} from "../document/types.ts";
import { checkedSources, copyableSources, copyIds, layPatternCopies, sourcePoints, type P } from "./sketch-relations.ts";
import { Invalid } from "./sketch-shape.ts";

export type { P };

// ---------------------------------------------------------------------------------------------------------------------
// The motion

/**
 * A similarity of the plane: scaled by `factor` and turned by `angle` (radians, counter-clockwise) about `center`, then shifted. Moving and copying
 * use factor 1, scaling uses angle 0 and no shift. Turning about a point and shifting by a vector is how the tools ask for a move: the point
 * they were given goes to the point plus the shift.
 */
export interface Motion {
  center: P;
  angle: number;
  factor: number;
  shift: P;
}

export function moveBy(m: Motion, p: P): P {
  const c = Math.cos(m.angle);
  const s = Math.sin(m.angle);
  const x = (p[0] - m.center[0]) * m.factor;
  const y = (p[1] - m.center[1]) * m.factor;
  return [m.center[0] + c * x - s * y + m.shift[0], m.center[1] + s * x + c * y + m.shift[1]];
}

/** The motion leaves every point where it is (within a nanometre). */
export function isStill(m: Motion): boolean {
  return Math.abs(m.angle) < 1e-12 && Math.abs(m.factor - 1) < 1e-12 && Math.abs(m.shift[0]) < 1e-9 && Math.abs(m.shift[1]) < 1e-9;
}

/** The motion of a move: turned by `angleDeg` about `pivot`, then shifted by (dx, dy). */
export function moveMotion(pivot: P, angleDeg: number, dx: number, dy: number): Motion {
  return { center: pivot, angle: (angleDeg * Math.PI) / 180, factor: 1, shift: [dx, dy] };
}

// ---------------------------------------------------------------------------------------------------------------------
// What the selection means

export type Use = "move" | "copy" | "scale";

/** The selection in its normal form. */
export interface Chosen {
  /** The points and curves that go, in the order given; no end point of another listed curve (the curve brings it). */
  sources: string[];
  /** Every point of the sources: the points the motion moves. */
  points: Set<string>;
  /** The curves among the sources (a circle or a text keeps its own size, so it counts only when it is here). */
  curves: Set<string>;
  /** The patterns whose every source is among the sources: they go as a whole. */
  patterns: SketchPattern[];
  /** The copies of every pattern that stand for a source that goes: the pattern's equations lay them again, they are no part of the change. */
  followers: Set<string>;
  /** Projected geometry that was named (only a copy can take it, as ordinary geometry). */
  projected: string[];
}

/**
 * Reads a selection (points, curves, patterns, projected geometry). A pattern stands for its sources and its centre; a copy of a pattern whose
 * source goes with it is no part of the change (it follows); any other copy of a pattern cannot be moved or scaled (the source decides), but it can be
 * copied as an ordinary element. Throws Invalid with a code for what cannot be changed: projected geometry, a copy of a pattern, nothing at all,
 * an element twice.
 */
export function chooseElements(sketch: SketchData, ids: readonly string[], use: Use): Chosen {
  if (ids.length === 0) throw new Invalid("Nothing is chosen to change.", "copyNothing");
  if (new Set(ids).size !== ids.length) throw new Invalid("An element is chosen twice.", "copyTwice");
  const projected = ids.filter(isProjectedId);
  if (projected.length > 0 && use !== "copy") throw new Invalid("Projected geometry is fixed and cannot be changed.", "modifyProjected");
  const patterns = new Map((sketch.patterns ?? []).map((p) => [p.id, p] as const));
  const named: string[] = [];
  for (const id of ids) {
    if (isProjectedId(id)) continue;
    const pattern = patterns.get(id);
    // A pattern is its sources and its centre (the points it turns about).
    if (pattern) named.push(...pattern.sources, ...(pattern.center !== undefined ? [pattern.center] : []));
    else named.push(id);
  }
  const copies = copyIds(sketch);
  const unique = (list: readonly string[]): string[] => [...new Set(list)];
  const ownCopies = unique(named.filter((id) => copies.has(id)));
  const plain = unique(named.filter((id) => !copies.has(id)));
  const checked = plain.length > 0 ? checkedSources(sketch, plain, "A change") : [];

  const brought = new Set<string>([...checked, ...sourcePoints(sketch, checked)]);
  const all = sketch.patterns ?? [];
  const followers = new Set(all.flatMap((p) => p.instances.flatMap((i) => i.copies.filter((_, k) => brought.has(p.sources[k] ?? "")))));
  const loose = ownCopies.filter((id) => !followers.has(id));
  if (loose.length > 0 && use !== "copy") throw new Invalid("A copy of a pattern cannot be changed; change its source, the copies follow.", "modifyPatternCopy");
  // A copy of a pattern whose source is not copied with it becomes an ordinary element in the copy.
  const sources = use === "copy" ? copyableSources(sketch, [...checked, ...loose]) : checked;
  if (sources.length === 0 && projected.length === 0) throw new Invalid("Nothing is chosen to change.", "copyNothing");
  const whole = all.filter((p) => p.sources.length > 0 && p.sources.every((s) => brought.has(s)));
  const points = sourcePoints(sketch, sources);
  const pointIds = new Set(sketch.points.map((p) => p.id));
  const curves = new Set(sources.filter((id) => !pointIds.has(id)));
  return { sources, points, curves, patterns: whole, followers, projected };
}

/**
 * Moves the points of the selection. The draft's lists are copies, so an element is replaced by a moved one (the document's own points stay as they
 * are) and the order of the list stays.
 */
export function movePoints(sketch: SketchData, chosen: Chosen, motion: Motion): void {
  sketch.points.forEach((p, i) => {
    if (!chosen.points.has(p.id)) return;
    const [x, y] = moveBy(motion, [p.x, p.y]);
    sketch.points[i] = { ...p, x, y };
  });
}

/** Puts points at the given places (the same replacement as movePoints). */
export function place(sketch: SketchData, at: ReadonlyMap<string, P>): void {
  sketch.points.forEach((p, i) => {
    const to = at.get(p.id);
    if (to) sketch.points[i] = { ...p, x: to[0], y: to[1] };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The geometry after the motion

type Ref =
  | { t: "point"; at: P }
  | { t: "line"; a: P; b: P }
  | { t: "circle"; c: P; r: number }
  | { t: "arc"; c: P; s: P; e: P }
  | { t: "ellipse"; c: P; maj: P; min: P }
  | { t: "axis"; dir: P }
  | { t: "other" };

const OTHER: Ref = { t: "other" };
const TAU = 2 * Math.PI;

/** What residuals are compared with, mm. An angle counts as the length it spans at ANGLE_REACH_MM. */
export const BIND_TOLERANCE_MM = 1e-6;
const ANGLE_REACH_MM = 100;

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const dist = (a: P, b: P): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (a: P, b: P): number => a[0] * b[1] - a[1] * b[0];
const dot = (a: P, b: P): number => a[0] * b[0] + a[1] * b[1];
const norm = (a: P): number => Math.hypot(a[0], a[1]);
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function lineDistance(p: P, a: P, b: P): number {
  const d = sub(b, a);
  const l = norm(d);
  return l < 1e-12 ? dist(p, a) : Math.abs(cross(d, sub(p, a))) / l;
}

/** The angle, counter-clockwise from 0 (exclusive) to a full turn, from the ray c-s to the ray c-e. */
function sweepOf(c: P, s: P, e: P): number {
  const d = Math.atan2(e[1] - c[1], e[0] - c[0]) - Math.atan2(s[1] - c[1], s[0] - c[0]);
  const w = ((d % TAU) + TAU) % TAU;
  return w < 1e-12 ? TAU : w;
}

/** The difference of two angles in degrees, as an angle between 0 and 180 degrees, in radians. */
function angleGap(a: number, b: number): number {
  const d = ((((a - b) % 360) + 540) % 360) - 180;
  return (Math.abs(d) * Math.PI) / 180;
}

const rim = (r: Ref): { c: P; r: number } | null => (r.t === "circle" ? { c: r.c, r: r.r } : r.t === "arc" ? { c: r.c, r: dist(r.s, r.c) } : null);

/** How far a point is from the curve (mm), or null for a curve this file does not measure. */
function offCurve(p: P, k: Ref): number | null {
  if (k.t === "line") return lineDistance(p, k.a, k.b);
  const round = rim(k);
  if (round) return Math.abs(dist(p, round.c) - round.r);
  if (k.t === "ellipse") {
    const a = dist(k.maj, k.c);
    const b = dist(k.min, k.c);
    if (a < 1e-12 || b < 1e-12) return null;
    const u = dot(sub(p, k.c), sub(k.maj, k.c)) / a;
    const v = dot(sub(p, k.c), sub(k.min, k.c)) / b;
    return Math.abs(Math.hypot(u / a, v / b) - 1) * Math.min(a, b);
  }
  return null;
}

const centreOf = (r: Ref): P | null => (r.t === "circle" || r.t === "arc" || r.t === "ellipse" ? r.c : null);

/** The direction of a line or an axis. */
const directionOf = (r: Ref): P | null => (r.t === "line" ? sub(r.b, r.a) : r.t === "axis" ? r.dir : null);

/** The angle between two directions as the length it spans, mm: sine (parallel) or cosine (perpendicular) times the reach. */
function turnBetween(x: Ref, y: Ref, perpendicular: boolean): number | null {
  const a = directionOf(x);
  const b = directionOf(y);
  if (!a || !b || norm(a) < 1e-12 || norm(b) < 1e-12) return null;
  const k = (perpendicular ? Math.abs(dot(a, b)) : Math.abs(cross(a, b))) / (norm(a) * norm(b));
  return Math.asin(Math.min(1, k)) * ANGLE_REACH_MM;
}

/** The residual of a constraint without a value on the geometry as it will be (mm), or null when this file cannot measure it. */
function residualOf(c: GeometricConstraint, refs: readonly Ref[]): number | null {
  const [x, y, z] = refs;
  switch (c.kind) {
    case "fix":
      // Decided in checkMotion, which knows where the elements were: a fixed element stays where it is, so a motion that moves it breaks the constraint.
      return 0;
    case "coincident":
      return x?.t === "point" && y?.t === "point" ? dist(x.at, y.at) : null;
    case "pointOnCurve":
      return x?.t === "point" && y ? offCurve(x.at, y) : null;
    case "horizontal":
      return x?.t === "line" ? Math.abs(x.a[1] - x.b[1]) : null;
    case "vertical":
      return x?.t === "line" ? Math.abs(x.a[0] - x.b[0]) : null;
    case "parallel":
      return x && y ? turnBetween(x, y, false) : null;
    case "perpendicular":
      return x && y ? turnBetween(x, y, true) : null;
    case "collinear":
      return x?.t === "line" && y?.t === "line" ? Math.max(lineDistance(y.a, x.a, x.b), lineDistance(y.b, x.a, x.b)) : null;
    case "concentric": {
      const a = x && centreOf(x);
      const b = y && centreOf(y);
      return a && b ? dist(a, b) : null;
    }
    case "equal": {
      if (x?.t === "line" && y?.t === "line") return Math.abs(dist(x.a, x.b) - dist(y.a, y.b));
      const a = x && rim(x);
      const b = y && rim(y);
      if (a && b) return Math.abs(a.r - b.r);
      if (x?.t === "ellipse" && y?.t === "ellipse") return Math.abs(dist(x.maj, x.c) - dist(y.maj, y.c)) + Math.abs(dist(x.min, x.c) - dist(y.min, y.c));
      return null;
    }
    case "midpoint": {
      if (x?.t !== "point" || !y) return null;
      if (y.t === "line") return dist(x.at, mid(y.a, y.b));
      if (y.t === "arc") {
        const r = dist(y.s, y.c);
        const angle = Math.atan2(y.s[1] - y.c[1], y.s[0] - y.c[0]) + sweepOf(y.c, y.s, y.e) / 2;
        return dist(x.at, [y.c[0] + r * Math.cos(angle), y.c[1] + r * Math.sin(angle)]);
      }
      return null;
    }
    case "tangent": {
      const a = x && rim(x);
      const b = y && rim(y);
      if (a && b) {
        const d = dist(a.c, b.c);
        return Math.min(Math.abs(d - (a.r + b.r)), Math.abs(d - Math.abs(a.r - b.r)));
      }
      if (x?.t === "line" && b) return Math.abs(lineDistance(b.c, x.a, x.b) - b.r);
      if (y?.t === "line" && a) return Math.abs(lineDistance(a.c, y.a, y.b) - a.r);
      return null;
    }
    case "symmetric": {
      if (x?.t !== "point" || y?.t !== "point" || !z) return null;
      if (z.t === "point") return dist(mid(x.at, y.at), z.at);
      if (z.t !== "line") return null;
      const d = sub(z.b, z.a);
      const l = norm(d);
      if (l < 1e-12) return null;
      const along = dot(sub(x.at, z.a), d) / l;
      const foot: P = [z.a[0] + (d[0] / l) * along, z.a[1] + (d[1] / l) * along];
      return dist([2 * foot[0] - x.at[0], 2 * foot[1] - x.at[1]], y.at);
    }
    case "polygon": {
      // The corners (the start of every side) on the circle, and every side as long as the first.
      const [circle, ...sides] = refs;
      if (circle?.t !== "circle" || sides.length === 0) return null;
      let worst = 0;
      const first = sides[0]!;
      if (first.t !== "line") return null;
      const length = dist(first.a, first.b);
      for (const side of sides) {
        if (side.t !== "line") return null;
        worst = Math.max(worst, Math.abs(dist(side.a, circle.c) - circle.r), Math.abs(dist(side.a, side.b) - length));
      }
      return worst;
    }
    case "curvature":
      // Not measured here (the curvature of splines and conics at their ends); kept only when the whole of it moves as one.
      return null;
  }
}

/** The value a dimension would have on the geometry as it will be (mm, degrees), or null when this file cannot measure it. */
function measureOf(d: Dimension, refs: readonly Ref[]): number | null {
  const [x, y] = refs;
  switch (d.kind) {
    case "distance": {
      if (refs.length === 1) return x?.t === "line" ? dist(x.a, x.b) : null;
      if (!x || !y) return null;
      if (x.t === "point" && y.t === "point") return dist(x.at, y.at);
      if (x.t === "point" && y.t === "line") return lineDistance(x.at, y.a, y.b);
      if (x.t === "line" && y.t === "point") return lineDistance(y.at, x.a, x.b);
      if (x.t === "line" && y.t === "line") return lineDistance(x.a, y.a, y.b);
      const a = rim(x);
      const b = rim(y);
      if (x.t === "point" && b) return Math.abs(dist(x.at, b.c) - b.r);
      if (y.t === "point" && a) return Math.abs(dist(y.at, a.c) - a.r);
      if (a && y.t === "line") return Math.abs(lineDistance(a.c, y.a, y.b) - a.r);
      if (b && x.t === "line") return Math.abs(lineDistance(b.c, x.a, x.b) - b.r);
      if (a && b) {
        const between = dist(a.c, b.c);
        return between >= a.r + b.r ? between - a.r - b.r : Math.abs(Math.max(a.r, b.r) - Math.min(a.r, b.r) - between);
      }
      return null;
    }
    case "distanceX":
      return x?.t === "point" && y?.t === "point" ? y.at[0] - x.at[0] : null;
    case "distanceY":
      return x?.t === "point" && y?.t === "point" ? y.at[1] - x.at[1] : null;
    case "angle": {
      const a = x && directionOf(x);
      const b = y && directionOf(y);
      if (!a || !b || norm(a) < 1e-12 || norm(b) < 1e-12) return null;
      const flip = (reverse: boolean | undefined): number => (reverse ? -1 : 1);
      const ra: P = [a[0] * flip(d.reverse?.[0]), a[1] * flip(d.reverse?.[0])];
      const rb: P = [b[0] * flip(d.reverse?.[1]), b[1] * flip(d.reverse?.[1])];
      const turned = ((Math.atan2(cross(ra, rb), dot(ra, rb)) % TAU) + TAU) % TAU;
      return (turned * 180) / Math.PI;
    }
    case "diameter":
    case "radius": {
      const r = x && rim(x);
      return r ? (d.kind === "diameter" ? 2 * r.r : r.r) : null;
    }
    case "arcLength":
      return x?.t === "arc" ? dist(x.s, x.c) * sweepOf(x.c, x.s, x.e) : null;
    case "majorRadius":
      return x?.t === "ellipse" ? dist(x.maj, x.c) : null;
    case "minorRadius":
      return x?.t === "ellipse" ? dist(x.min, x.c) : null;
    case "offset": {
      // Pairs of source and copy. The measure is the distance the pairs have, when they all have the same one and every copy is parallel to (or
      // shares the centre of) its source: then a comparison with the value, or with the value times a scaling factor, says whether it holds.
      // Pairs that disagree hold no single distance: Infinity, which no value matches.
      let measured: number | null = null;
      for (let i = 0; i + 1 < refs.length; i += 2) {
        const s = refs[i]!;
        const k = refs[i + 1]!;
        let here: number;
        if (s.t === "line" && k.t === "line") {
          if ((turnBetween(s, k, false) ?? Infinity) > BIND_TOLERANCE_MM) return Infinity;
          here = lineDistance(k.a, s.a, s.b);
        } else {
          const a = rim(s);
          const b = rim(k);
          if (!a || !b) return null;
          if (dist(a.c, b.c) > BIND_TOLERANCE_MM) return Infinity;
          here = Math.abs(b.r - a.r);
        }
        if (measured === null) measured = here;
        else if (Math.abs(here - measured) > toleranceFor(measured)) return Infinity;
      }
      return measured;
    }
  }
}

/** How far a measured value is from the stored one, as a length (mm); an angle counts as the length it spans at ANGLE_REACH_MM. */
const gapOf = (kind: Dimension["kind"], measured: number, value: number): number => (kind === "angle" ? angleGap(measured, value) * ANGLE_REACH_MM : Math.abs(measured - value));
const toleranceFor = (value: number): number => BIND_TOLERANCE_MM + 1e-10 * Math.abs(value);

// ---------------------------------------------------------------------------------------------------------------------
// What holds the selection

/** A constraint or dimension that the motion would break. */
export interface Binding {
  id: string;
  /** What the user sees: the name of a dimension (d3), the id of a constraint (k7). */
  name: string;
  kind: "constraint" | "dimension";
}

export interface Verdicts {
  /** The constraints and driving dimensions that touch the selection and would not hold after the motion, in the order of the sketch. */
  bound: Binding[];
  /** Driving dimensions that follow a scaling: their id and the value they get (the old value times the factor). */
  scaled: Map<string, number>;
  /** The constraints and dimensions that touch the selection and hold (unchanged) on the moved geometry. */
  kept: Set<string>;
}

/** The names of the bindings as one text: "d3, k7". */
export const bindingNames = (bound: readonly Binding[]): string => bound.map((b) => b.name).join(", ");

/**
 * Measures every constraint and driving dimension that touches the selection on the geometry as it will be. A dimension whose value the
 * scaling carries along (the motion has a factor that is not 1 and the measure is the old value times it) is listed in `scaled`. Reference
 * dimensions never bind: the engine only measures them.
 */
export function checkMotion(sketch: SketchData, chosen: Chosen, motion: Motion): Verdicts {
  const world = worldOf(sketch, chosen, motion);
  const out: Verdicts = { bound: [], scaled: new Map(), kept: new Set() };
  // What the motion moves: the selection, and the copies of patterns its sources drag along.
  const touches = (refs: readonly string[]): boolean => refs.some((r) => world.moving.has(r) || chosen.curves.has(r) || chosen.followers.has(r) || world.pointsOf(r).some((p) => world.moving.has(p)));
  const scaling = Math.abs(motion.factor - 1) > 1e-12;
  const sizeChanges = scaling;
  for (const c of sketch.constraints) {
    if (!touches(c.refs)) continue;
    const refs = c.refs.map(world.ref);
    // What cannot be measured counts as held when everything it names goes along as one piece, and as binding otherwise.
    const wholly = c.refs.every(world.movesAsOne);
    if (isDimension(c)) {
      if (!c.driving) continue;
      const measured = measureOf(c, refs);
      if (measured === null) {
        if (!wholly) out.bound.push({ id: c.id, name: dimensionName(c), kind: "dimension" });
        else if (scaling && c.kind !== "angle") out.scaled.set(c.id, c.value.value * motion.factor);
        else out.kept.add(c.id);
        continue;
      }
      if (gapOf(c.kind, measured, c.value.value) <= toleranceFor(c.value.value)) out.kept.add(c.id);
      else if (scaling && c.kind !== "angle" && gapOf(c.kind, measured, c.value.value * motion.factor) <= toleranceFor(c.value.value * motion.factor)) out.scaled.set(c.id, c.value.value * motion.factor);
      else out.bound.push({ id: c.id, name: dimensionName(c), kind: "dimension" });
      continue;
    }
    if (c.kind === "fix") {
      // A fixed element holds the selection back when the motion moves it (a point, a point of a curve, or a circle that is scaled): the constraint is
      // not rewritten to the new place.
      const moved = c.refs.some((r) => [r, ...world.pointsOf(r)].some((id) => world.moves(id)) || (world.sizedBy(r) && sizeChanges && sketch.circles.some((k) => k.id === r)));
      if (moved) out.bound.push({ id: c.id, name: c.id, kind: "constraint" });
      else out.kept.add(c.id);
      continue;
    }
    const residual = residualOf(c, refs);
    if (residual === null ? wholly : residual <= BIND_TOLERANCE_MM) out.kept.add(c.id);
    else out.bound.push({ id: c.id, name: c.id, kind: "constraint" });
  }
  return out;
}

interface World {
  ref: (id: string) => Ref;
  pointsOf: (id: string) => readonly string[];
  /**
   * The element goes along with the selection as one piece: a point the motion carries (a point of the selection, or a copy of a pattern that its
   * source puts exactly where the motion would), or a curve all of whose points do (and whose size follows, when it has one of its own).
   */
  movesAsOne: (id: string) => boolean;
  /** The point ends up somewhere else (more than the tolerance away): a point of the selection, or a copy of a pattern that follows its source. */
  moves: (id: string) => boolean;
  /** Every point that ends up somewhere else: the selection and the copies of patterns that follow it. */
  moving: ReadonlySet<string>;
  /** The circle's (or text's) own size follows the scaling: it is selected, or it is a copy of a pattern whose selected source is scaled. */
  sizedBy: (id: string) => boolean;
}

/**
 * Where every point will be after the motion, before anything is solved: the points of the selection moved, and the copies of every pattern
 * laid at the image of their sources (layPatternCopies, the engine's pattern equations). A copy is no part of the selection, but its source drags
 * it along, so what holds the copy holds the selection as well. A whole pattern that is scaled has its spacings scaled (as scale.ts writes them).
 */
function placesAfter(sketch: SketchData, chosen: Chosen, motion: Motion): Map<string, P> {
  const scaled = Math.abs(motion.factor - 1) > 1e-12 ? new Set(chosen.patterns.map((p) => p.id)) : new Set<string>();
  const after: SketchData = {
    ...sketch,
    points: sketch.points.map((p) => {
      if (!chosen.points.has(p.id)) return p;
      const [x, y] = moveBy(motion, [p.x, p.y]);
      return { ...p, x, y };
    }),
    ...(sketch.patterns
      ? {
          patterns: sketch.patterns.map((p) =>
            p.kind === "rectangular" && scaled.has(p.id)
              ? {
                  ...p,
                  ...(p.spacing1 ? { spacing1: { ...p.spacing1, value: p.spacing1.value * motion.factor } } : {}),
                  ...(p.spacing2 ? { spacing2: { ...p.spacing2, value: p.spacing2.value * motion.factor } } : {}),
                }
              : p,
          ),
        }
      : {}),
  };
  const laid = layPatternCopies(after);
  return new Map(laid.points.map((p) => [p.id, [p.x, p.y] as P] as const));
}

function worldOf(sketch: SketchData, chosen: Chosen, motion: Motion): World {
  const placed = placesAfter(sketch, chosen, motion);
  const original = new Map(sketch.points.map((p) => [p.id, [p.x, p.y] as P] as const));
  const at = new Map<string, P>([[SKETCH_ORIGIN, [0, 0]], ...placed]);
  const moving = new Set<string>();
  for (const [id, was] of original) if (chosen.points.has(id) || dist(was, placed.get(id)!) > BIND_TOLERANCE_MM) moving.add(id);
  /** The point goes where the motion takes it: a point of the selection, or a copy that its source carries along by exactly the motion. */
  const carried = (id: string): boolean => {
    if (chosen.points.has(id)) return true;
    const was = original.get(id);
    return was !== undefined && moving.has(id) && dist(moveBy(motion, was), at.get(id)!) <= BIND_TOLERANCE_MM;
  };
  const sizedBy = (id: string): boolean => chosen.curves.has(id) || chosen.followers.has(id);
  const byId = <T extends { id: string }>(list: readonly T[] | undefined): Map<string, T> => new Map((list ?? []).map((e) => [e.id, e] as const));
  const lines = byId(sketch.lines);
  const circles = byId(sketch.circles);
  const arcs = byId(sketch.arcs);
  const ellipses = byId(sketch.ellipses);
  const ellipseArcs = byId(sketch.ellipseArcs);
  const curves = new Map(curveElements(sketch).map((c) => [c.id, c] as const));
  const points = (...ids: string[]): P[] | null => {
    const found = ids.map((id) => at.get(id));
    return found.every((p): p is P => p !== undefined) ? found : null;
  };
  const ref = (id: string): Ref => {
    if (id === SKETCH_AXIS_U) return { t: "axis", dir: [1, 0] };
    if (id === SKETCH_AXIS_V) return { t: "axis", dir: [0, 1] };
    const point = at.get(id);
    if (point) return { t: "point", at: point };
    const l = lines.get(id);
    if (l) {
      const p = points(l.p1, l.p2);
      return p ? { t: "line", a: p[0]!, b: p[1]! } : OTHER;
    }
    const k = circles.get(id);
    if (k) {
      const p = points(k.center);
      return p ? { t: "circle", c: p[0]!, r: sizedBy(id) ? k.radius * motion.factor : k.radius } : OTHER;
    }
    const a = arcs.get(id);
    if (a) {
      const p = points(a.center, a.start, a.end);
      return p ? { t: "arc", c: p[0]!, s: p[1]!, e: p[2]! } : OTHER;
    }
    const e = ellipses.get(id) ?? ellipseArcs.get(id);
    if (e) {
      const p = points(e.center, e.majorEnd, e.minorEnd);
      return p ? { t: "ellipse", c: p[0]!, maj: p[1]!, min: p[2]! } : OTHER;
    }
    return OTHER;
  };
  const pointsOf = (id: string): readonly string[] => curves.get(id)?.points ?? [];
  const movesAsOne = (id: string): boolean => {
    if (original.has(id)) return carried(id);
    const c = curves.get(id);
    if (!c) return false;
    const sized = c.list === "circles" || c.list === "texts";
    return c.points.every(carried) && (!sized || sizedBy(id));
  };
  const moves = (id: string): boolean => {
    const was = original.get(id);
    return was !== undefined && moving.has(id) && dist(was, at.get(id)!) > BIND_TOLERANCE_MM;
  };
  return { ref, pointsOf, movesAsOne, moves, moving, sizedBy };
}

// ---------------------------------------------------------------------------------------------------------------------
// The check after solving

/**
 * What held the selection back after solving (move and scale, ModifyModule.verify): the points of the selection that the solver did not leave
 * where the module put them (more than BIND_TOLERANCE_MM away), and the constraints and dimensions that tie the selection (and the copies its
 * patterns drag along) to the rest of the sketch, which are what can have pulled it. Empty `off`: the selection arrived. The check before
 * solving (checkMotion) catches what it can measure; this one catches what only the solver finds (a constraint this file cannot measure).
 * `bound` is empty when `off` is not and no constraint touches the selection: the moved points are not named as what held them (arrivalRefusal in move.ts).
 */
export function missedArrival(before: SketchData, asked: SketchData, solved: SketchData, ids: readonly string[], use: Use): { off: string[]; bound: Binding[] } {
  const chosen = chooseElements(before, ids, use);
  const placeIn = (s: SketchData) => new Map(s.points.map((p) => [p.id, [p.x, p.y] as P] as const));
  const wanted = placeIn(asked);
  const got = placeIn(solved);
  const off = [...chosen.points].filter((id) => {
    const a = wanted.get(id);
    const b = got.get(id);
    return a !== undefined && b !== undefined && dist(a, b) > BIND_TOLERANCE_MM;
  });
  if (off.length === 0) return { off, bound: [] };
  // The elements that go with the selection: its points and curves, the copies its patterns lay, and the points of those.
  const curves = new Map(curveElements(before).map((c) => [c.id, c] as const));
  const inside = new Set<string>([...chosen.points, ...chosen.curves, ...chosen.followers]);
  for (const id of chosen.followers) for (const p of curves.get(id)?.points ?? []) inside.add(p);
  const isInside = (r: string): boolean => inside.has(r) || (curves.get(r)?.points.every((p) => inside.has(p)) ?? false);
  const touching = before.constraints.filter((c) => !(isDimension(c) && !c.driving) && c.refs.some((r) => isInside(r) || (curves.get(r)?.points.some((p) => inside.has(p)) ?? false)));
  const outward = touching.filter((c) => !c.refs.every(isInside));
  const named = (outward.length > 0 ? outward : touching).map((c): Binding => (isDimension(c) ? { id: c.id, name: dimensionName(c), kind: "dimension" } : { id: c.id, name: c.id, kind: "constraint" }));
  // Nothing of the sketch ties the selection (the solver moved it for a reason no constraint or dimension names): no names, the caller says so.
  return { off, bound: named };
}
