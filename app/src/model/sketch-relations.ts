// Copies of sketch elements for mirroring and patterns: the transformations, the copies of points and curves (same kind, same role,
// laid where the transformation puts them), the instances of a pattern and which sources can be copied at all. Pure functions on the
// draft of the editor (the shape modules mirror.ts and pattern.ts call them; the tools use the same maths for their rubber bands).
//
// A copy is an ordinary element. The engine ties its points to the source points by the equations of the mirror (the symmetric
// constraint with curves) or of the pattern; the copies are laid at the exact target position here, so the solver starts at its goal
// and a copy never jumps. Nothing here solves anything.
//
// Which points are shared: two source curves that share a point have copies that share the copy of that point. A source point that
// lies on the mirror line is its own image: the copy uses the same point (the engine then adds "point on the axis").
import { curveElements, type CurveElement } from "../document/sketch-elements.ts";
import { SKETCH_ORIGIN, type SketchData, type SketchPattern, type SketchSpline, type SketchText } from "../document/types.ts";
import { curveGeometry, nearestParameter, parameterRange, pointAt } from "./curve-pieces.ts";
import { Invalid, type ShapeDraft } from "./sketch-shape.ts";
import { UnionFind } from "./union-find.ts";

export type P = readonly [number, number];

/** A point of the plane is on a line (or equal to a point) when it is closer than this, mm. */
export const ON_AXIS_MM = 1e-6;

/** Two places count as one when they are closer than this, mm (a curve that lies on its own mirror image, see ownMirrorImage). */
export const SAME_PLACE_MM = 1e-6;

/**
 * A circular pattern spreads its copies over the whole circle when its angle differs from a full turn by less than this, in radians. The
 * engine decides it the same way (it compares the angle in radians against 1e-9), so the copies the application lays are where the
 * engine keeps them.
 */
export const FULL_TURN_TOLERANCE_RAD = 1e-9;

/** What turns a source into its copy. */
export type Transform =
  /** The mirror image about the line through a and b. */
  | { kind: "mirror"; a: P; b: P }
  | { kind: "translate"; dx: number; dy: number }
  /** Turned counter-clockwise about center by angle (radians). */
  | { kind: "rotate"; center: P; angle: number };

export function applyTransform(t: Transform, p: P): P {
  if (t.kind === "translate") return [p[0] + t.dx, p[1] + t.dy];
  if (t.kind === "rotate") {
    const c = Math.cos(t.angle);
    const s = Math.sin(t.angle);
    const x = p[0] - t.center[0];
    const y = p[1] - t.center[1];
    return [t.center[0] + c * x - s * y, t.center[1] + s * x + c * y];
  }
  const dx = t.b[0] - t.a[0];
  const dy = t.b[1] - t.a[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const along = (p[0] - t.a[0]) * ux + (p[1] - t.a[1]) * uy;
  // The foot of the perpendicular, then the point on the other side of it.
  const fx = t.a[0] + along * ux;
  const fy = t.a[1] + along * uy;
  return [2 * fx - p[0], 2 * fy - p[1]];
}

/** How far a point is from the mirror line (mm). */
export function distanceToAxis(a: P, b: P, p: P): number {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sources

/** The lists a source is looked up in. */
type Searchable = Pick<SketchData, "points" | "lines" | "circles"> & Partial<Pick<SketchData, "arcs" | "ellipses" | "ellipseArcs" | "splines" | "conics" | "texts" | "patterns">>;

/** The curve with this id, or null when the id is no curve of the sketch (a point, a constraint, projected geometry ...). */
export function curveOf(s: Searchable, id: string): CurveElement | null {
  return curveElements({ lines: s.lines, circles: s.circles, arcs: s.arcs, ellipses: s.ellipses, ellipseArcs: s.ellipseArcs, splines: s.splines, conics: s.conics, texts: s.texts }).find((c) => c.id === id) ?? null;
}

/** The ids of everything that is a copy in some instance of a pattern (a copy is no source of another pattern). */
export function copyIds(s: Searchable): Set<string> {
  return new Set((s.patterns ?? []).flatMap((p) => p.instances.flatMap((i) => i.copies)));
}

/**
 * The elements of `ids` that can be copied, in the given order: points and curves of the sketch itself. Everything else (constraints,
 * dimensions, patterns, projected geometry, the origin) is left out, and a point that is an end point of another listed curve is left out
 * too (the curve brings it). Duplicates are dropped. Used by the tools on the selection; the shapes check the same rules strictly.
 */
export function copyableSources(s: Searchable, ids: readonly string[]): string[] {
  const known = (id: string): boolean => s.points.some((p) => p.id === id) || curveOf(s, id) !== null;
  const wanted = [...new Set(ids)].filter(known);
  const brought = new Set(wanted.flatMap((id) => curveOf(s, id)?.points ?? []));
  return wanted.filter((id) => !brought.has(id));
}

/** Every point id the sources are made of or hang on (a point source itself, the points of a curve source). */
export function sourcePoints(s: Searchable, sources: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const id of sources) {
    const c = curveOf(s, id);
    if (c) for (const p of c.points) out.add(p);
    else out.add(id);
  }
  return out;
}

/**
 * Checks the sources of a mirror or pattern and returns them in their normal form (see copyableSources). Throws Invalid with the reason:
 * an unknown id, an id twice, something that is no point or curve, a copy of a pattern. `mirror`: the check is the mirror's; a copy of a pattern
 * is then refused with other advice (the other copies of the pattern are not mirrored with it) and a code the interface words itself.
 */
export function checkedSources(s: Searchable, ids: readonly string[], what: string, opts: { mirror?: boolean } = {}): string[] {
  if (ids.length === 0) throw new Invalid(`${what} needs at least one point or curve to copy.`, "copyNothing");
  if (new Set(ids).size !== ids.length) throw new Invalid(`${what} lists an element twice.`, "copyTwice");
  const copies = copyIds(s);
  for (const id of ids) {
    const isPoint = s.points.some((p) => p.id === id);
    if (!isPoint && curveOf(s, id) === null) throw new Invalid(`"${id}" is no point or curve of the sketch, so ${what.toLowerCase()} cannot copy it.`);
    if (copies.has(id)) {
      if (opts.mirror) throw new Invalid(`"${id}" is a copy of a pattern and cannot be mirrored; mirror the source and make a pattern of its own on the other side.`, "mirrorPatternCopy");
      throw new Invalid(`"${id}" is a copy of a pattern and cannot be copied again; copy its sources instead.`, "patternPatternCopy");
    }
  }
  return copyableSources(s, ids);
}

// ---------------------------------------------------------------------------------------------------------------------
// Copies

/**
 * True when the curve lies on its own mirror image, so that a mirrored copy would lie exactly on it (a line across the mirror line, an arc
 * or a conic that is symmetric about it, a circle centred on it, an ellipse whose major axis is parallel or perpendicular to it, a
 * symmetric spline). Decided by place, within SAME_PLACE_MM, and with the order of the points
 * either way (the image of a curve runs the other way round): a line is its own image when its end points swap, an arc when its start and
 * end swap, a spline when its poles and knots read the same backwards. Mirroring changes no dependency for such a curve: it gets no copy.
 */
export function ownMirrorImage(s: SketchData, curve: CurveElement, t: Transform & { kind: "mirror" }, posOf: (id: string) => P): boolean {
  const same = (a: P, b: P): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) < SAME_PLACE_MM;
  const image = (id: string): P => applyTransform(t, posOf(id));
  /** The point lies where the image of `other` is. */
  const swaps = (id: string, other: string): boolean => same(image(id), posOf(other));
  const stays = (id: string): boolean => swaps(id, id);
  switch (curve.list) {
    case "lines": {
      const l = s.lines.find((x) => x.id === curve.id)!;
      return (stays(l.p1) && stays(l.p2)) || (swaps(l.p1, l.p2) && swaps(l.p2, l.p1));
    }
    case "circles": {
      return stays(s.circles.find((x) => x.id === curve.id)!.center);
    }
    case "arcs": {
      const a = s.arcs!.find((x) => x.id === curve.id)!;
      return stays(a.center) && swaps(a.start, a.end) && swaps(a.end, a.start);
    }
    case "ellipses": {
      const e = s.ellipses!.find((x) => x.id === curve.id)!;
      if (!stays(e.center)) return false;
      // The major end stays (axis along the mirror line) or goes to the opposite end (axis across it).
      const c = posOf(e.center);
      const m = posOf(e.majorEnd);
      return stays(e.majorEnd) || same(image(e.majorEnd), [2 * c[0] - m[0], 2 * c[1] - m[1]]);
    }
    case "ellipseArcs": {
      const e = s.ellipseArcs!.find((x) => x.id === curve.id)!;
      // The whole ellipse must lie on its own image (as for an ellipse) and the arc must run from the image of its end to the image of its start.
      if (!stays(e.center)) return false;
      const c = posOf(e.center);
      const m = posOf(e.majorEnd);
      const ellipseSame = stays(e.majorEnd) || same(image(e.majorEnd), [2 * c[0] - m[0], 2 * c[1] - m[1]]);
      return ellipseSame && swaps(e.start, e.end) && swaps(e.end, e.start);
    }
    case "splines": {
      const n = s.splines!.find((x) => x.id === curve.id)!;
      if (n.poles.every(stays)) return true;
      const last = n.poles.length - 1;
      if (n.periodic) {
        // It may start anywhere on its round: its poles lie on their own images in some turned order, and then the curve itself is compared.
        const geom = curveGeometry(s, n.id);
        if (!geom || !n.poles.every((p) => n.poles.some((q) => swaps(p, q)))) return false;
        const { lo, hi } = parameterRange(geom);
        const samples = 8 * n.poles.length;
        return Array.from({ length: samples }, (_, i) => applyTransform(t, [...pointAt(geom, lo + ((hi - lo) * i) / samples)])).every((p) => nearestParameter(geom, p).distance < SAME_PLACE_MM);
      }
      if (!n.poles.every((p, i) => swaps(p, n.poles[last - i]!))) return false;
      // The knots must read the same backwards, or the reversed curve is another one.
      const total = n.knots[0]! + n.knots[n.knots.length - 1]!;
      const tolerance = SAME_PLACE_MM * Math.max(1, Math.abs(total));
      return n.mults.every((m, i) => m === n.mults[n.mults.length - 1 - i]) && n.knots.every((k, i) => Math.abs(k + n.knots[n.knots.length - 1 - i]! - total) <= tolerance);
    }
    case "conics": {
      const o = s.conics!.find((x) => x.id === curve.id)!;
      return stays(o.apex) && ((stays(o.start) && stays(o.end)) || (swaps(o.start, o.end) && swaps(o.end, o.start)));
    }
    case "texts":
      return false;
  }
}

/**
 * The groups of curves that are copies of each other: a source, its mirror images (the symmetric constraint of two curves and a line) and
 * its pattern copies, over mirrors of mirrors and patterns of mirrored copies. Only groups of two or more are listed, each in the order of
 * the curves in the sketch. The engine ties the elements of a group together, so what has to be the same in all of them (a line type, the
 * structure of a spline) is changed in all of them (sketch-linetype.ts, sketch-shapes/spline.ts).
 */
export function copyGroups(s: SketchData): string[][] {
  const curves = curveElements(s).map((c) => c.id);
  const known = new Set(curves);
  const groups = new UnionFind();
  for (const c of s.constraints) {
    if (c.kind === "symmetric" && c.refs.length === 3 && known.has(c.refs[0]!) && known.has(c.refs[1]!)) groups.union(c.refs[0]!, c.refs[1]!);
  }
  for (const p of s.patterns ?? []) {
    for (const instance of p.instances) {
      instance.copies.forEach((copy, k) => {
        const source = p.sources[k];
        if (source !== undefined && known.has(source) && known.has(copy)) groups.union(source, copy);
      });
    }
  }
  const byRoot = new Map<string, string[]>();
  for (const id of curves) {
    const root = groups.find(id);
    byRoot.set(root, [...(byRoot.get(root) ?? []), id]);
  }
  return [...byRoot.values()].filter((group) => group.length > 1);
}

export interface CopyOptions {
  /** A mirror: arcs and ellipses are put together the other way round (the mirror image runs the other way round), text is refused. */
  mirror: boolean;
}

/**
 * The copies of `sources` laid by `t`, as new elements of the draft; the result lists the copy of every source in the order of the sources
 * (null where nothing was made: only for a mirror, when a source is its own mirror image). Two sources that share a point have copies that
 * share the copied point. The kind and the role (construction, centre line) are those of the source.
 */
export function copySources(draft: ShapeDraft, sources: readonly string[], t: Transform, opts: CopyOptions): (string | null)[] {
  const sketch = draft.sketch;
  const mirror = opts.mirror && t.kind === "mirror";
  const copyPoint = new Map<string, string>();
  const posOf = (id: string): P => {
    const p = draft.position(id);
    return [p.x, p.y];
  };
  const onAxis = (id: string): boolean => t.kind === "mirror" && distanceToAxis(t.a, t.b, posOf(id)) < ON_AXIS_MM;
  /** The point that stands for `id` in a copy: its image (new, laid at the target), or itself for a point on the mirror line. */
  const pc = (id: string): string => {
    const known = copyPoint.get(id);
    if (known !== undefined) return known;
    let made: string;
    if (mirror && onAxis(id)) made = id;
    else {
      const at = applyTransform(t, posOf(id));
      made = draft.newPoint(at[0], at[1]);
    }
    copyPoint.set(id, made);
    return made;
  };

  return sources.map((id): string | null => {
    const curve = curveOf(sketch, id);
    if (!curve) {
      const image = pc(id);
      return image === id ? null : image;
    }
    // A curve that lies on its own mirror image gets no copy: it would lie exactly on the source.
    if (mirror && t.kind === "mirror" && ownMirrorImage(sketch, curve, t, posOf)) return null;
    const opt = { construction: curve.construction };
    switch (curve.list) {
      case "lines": {
        const l = sketch.lines.find((x) => x.id === id)!;
        if (mirror && pc(l.p1) === l.p1 && pc(l.p2) === l.p2) return null;
        return draft.line(pc(l.p1), pc(l.p2), { ...opt, ...(l.role ? { role: l.role } : {}) });
      }
      case "circles": {
        const c = sketch.circles.find((x) => x.id === id)!;
        if (mirror && pc(c.center) === c.center) return null;
        return draft.circle(pc(c.center), c.radius, opt);
      }
      case "arcs": {
        const a = sketch.arcs!.find((x) => x.id === id)!;
        // A mirror image runs the other way round: it starts at the image of the end (C.start with S.end).
        return draft.arc(pc(a.center), pc(mirror ? a.end : a.start), pc(mirror ? a.start : a.end), opt);
      }
      case "ellipses": {
        const e = sketch.ellipses!.find((x) => x.id === id)!;
        if (mirror && pc(e.center) === e.center && pc(e.majorEnd) === e.majorEnd) return null;
        const center = pc(e.center);
        const majorEnd = pc(e.majorEnd);
        if (!mirror) return draft.ellipse(center, majorEnd, pc(e.minorEnd), opt);
        // The image of the minor end lies a quarter turn clockwise of the image of the major end; the end that is a quarter turn
        // counter-clockwise is the other end of the minor axis, the point reflected through the centre.
        const c = applyTransform(t, posOf(e.center));
        const m = applyTransform(t, posOf(e.minorEnd));
        return draft.ellipse(center, majorEnd, draft.newPoint(2 * c[0] - m[0], 2 * c[1] - m[1]), opt);
      }
      case "ellipseArcs": {
        const e = sketch.ellipseArcs!.find((x) => x.id === id)!;
        const center = pc(e.center);
        const majorEnd = pc(e.majorEnd);
        if (!mirror) return draft.ellipseArc(center, majorEnd, pc(e.minorEnd), pc(e.start), pc(e.end), opt);
        // Like an ellipse, and the arc runs the other way round: it starts at the image of the end. A whole ellipse that lies on its own
        // image (axis along the mirror line) keeps its minor end instead of getting a second point in the same place.
        const sameEllipse = center === e.center && majorEnd === e.majorEnd;
        const c = applyTransform(t, posOf(e.center));
        const m = applyTransform(t, posOf(e.minorEnd));
        const minorEnd = sameEllipse ? e.minorEnd : draft.newPoint(2 * c[0] - m[0], 2 * c[1] - m[1]);
        return draft.ellipseArc(center, majorEnd, minorEnd, pc(e.end), pc(e.start), opt);
      }
      case "splines": {
        const n = sketch.splines!.find((x) => x.id === id)!;
        const spec: Omit<SketchSpline, "id" | "construction"> = {
          degree: n.degree,
          poles: n.poles.map(pc),
          knots: [...n.knots],
          mults: [...n.mults],
          ...(n.periodic ? { periodic: n.periodic } : {}),
          ...(n.fit ? { fit: n.fit.map((f) => ({ point: pc(f.point), knot: f.knot })) } : {}),
          ...(n.startTangent ? { startTangent: n.startTangent } : {}),
          ...(n.endTangent ? { endTangent: n.endTangent } : {}),
        };
        return draft.spline(spec, opt);
      }
      case "conics": {
        const o = sketch.conics!.find((x) => x.id === id)!;
        return draft.conic(pc(o.start), pc(o.apex), pc(o.end), { ...o.rho }, opt);
      }
      case "texts": {
        if (mirror) throw new Invalid("Text cannot be mirrored (its letters would read backwards).", "mirrorText");
        const x = sketch.texts!.find((q) => q.id === id)!;
        const spec: Omit<SketchText, "id" | "construction"> = {
          text: x.text,
          font: x.font,
          weight: x.weight,
          height: { ...x.height },
          anchor: pc(x.anchor),
          direction: pc(x.direction),
          advance: x.advance,
          contours: x.contours.map((c) => ({ path: [...c.path] })),
        };
        return draft.text(spec, opt);
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Pattern instances

export interface RectangularLayout {
  count1: number;
  count2: number;
  /** Direction and spacing of both directions: degrees and mm. */
  direction1: number;
  spacing1: number;
  direction2: number;
  spacing2: number;
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * The instances of a rectangular pattern, with their transformations, in the order i (direction 1) outer, j (direction 2) inner; [0, 0] is
 * the sources and is no instance.
 */
export function rectangularInstances(l: RectangularLayout): { index: number[]; transform: Transform }[] {
  const out: { index: number[]; transform: Transform }[] = [];
  for (let i = 0; i < l.count1; i++) {
    for (let j = 0; j < l.count2; j++) {
      if (i === 0 && j === 0) continue;
      const dx = i * l.spacing1 * Math.cos(rad(l.direction1)) + j * l.spacing2 * Math.cos(rad(l.direction2));
      const dy = i * l.spacing1 * Math.sin(rad(l.direction1)) + j * l.spacing2 * Math.sin(rad(l.direction2));
      out.push({ index: [i, j], transform: { kind: "translate", dx, dy } });
    }
  }
  return out;
}

/** The angle between neighbouring copies of a circular pattern (degrees): the total angle over the count when it is a full circle, else over count - 1. */
export function circularStep(count: number, angleDeg: number): number {
  // Compared in radians against FULL_TURN_TOLERANCE_RAD, with the engine's own conversion (degrees times pi, over 180), so that an angle
  // on the border is a full turn here exactly when it is one there.
  return Math.abs(rad(angleDeg) - 2 * Math.PI) < FULL_TURN_TOLERANCE_RAD ? 360 / count : angleDeg / (count - 1);
}

/** The instances of a circular pattern (index [i], i from 1) with their rotations about `center`. */
export function circularInstances(count: number, angleDeg: number, center: P): { index: number[]; transform: Transform }[] {
  const step = circularStep(count, angleDeg);
  const out: { index: number[]; transform: Transform }[] = [];
  for (let i = 1; i < count; i++) out.push({ index: [i], transform: { kind: "rotate", center, angle: rad(i * step) } });
  return out;
}

/** The points of a pattern that must not move with it: nothing may be both a source point and the centre of a circular pattern. */
export function centreIsSourcePoint(s: Searchable, sources: readonly string[], center: string): boolean {
  return sourcePoints(s, sources).has(center);
}

// ---------------------------------------------------------------------------------------------------------------------
// Laying the copies of a pattern again

/**
 * The sketch with every copy of every pattern at its image of the source: a copy point is put where the pattern's current numbers (count,
 * spacing, direction, angle, the centre) turn or move its source point. The points a document keeps are only where the last edit left them;
 * a formula that follows a parameter changes the numbers of a pattern without touching them, so spacing 20 can stand next to copies that
 * still lie 30 apart. Sent like that, the solver would start at the old places, find the sources and the copies equally wrong and move
 * all of them (the source the user drew included); laid again first, it starts at the goal and only the copies move. Copies already at their
 * image (within SAME_PLACE_MM) are left alone, so a solved sketch, a drag in progress or a fresh pattern comes back as the same object.
 * Suppressed instances have no copies and a pattern that lacks a number it needs is left as it is (the engine says what is wrong).
 */
export function layPatternCopies(sketch: SketchData): SketchData {
  if (!sketch.patterns?.length) return sketch;
  const at = new Map(sketch.points.map((p) => [p.id, p] as const));
  const moved = new Map<string, P>();
  // Where a point is now: laid by an earlier pattern, else where the sketch has it; the origin is the origin.
  const place = (id: string): P | null => {
    const laidAt = moved.get(id);
    if (laidAt) return laidAt;
    if (id === SKETCH_ORIGIN) return [0, 0];
    const p = at.get(id);
    return p ? [p.x, p.y] : null;
  };
  // One lookup of the curves for every pair of the sketch (a lookup by list would be walked once per copy).
  const curves = new Map(curveElements(sketch).map((c) => [c.id, c] as const));
  for (const pattern of inLayingOrder(sketch.patterns, curves)) {
    const transforms = patternTransforms(pattern, place);
    if (!transforms) continue;
    for (const instance of pattern.instances) {
      const transform = transforms.get(instance.index.join(","));
      if (!transform || instance.suppressed || instance.copies.length !== pattern.sources.length) continue;
      instance.copies.forEach((copy, k) => {
        for (const [from, to] of pointPairs(curves, pattern.sources[k]!, copy) ?? []) {
          const source = place(from);
          const here = place(to);
          if (!source || !here) continue;
          const goal = applyTransform(transform, source);
          if (Math.hypot(goal[0] - here[0], goal[1] - here[1]) > SAME_PLACE_MM) moved.set(to, goal);
        }
      });
    }
  }
  if (moved.size === 0) return sketch;
  return { ...sketch, points: sketch.points.map((p) => (moved.has(p.id) ? { ...p, x: moved.get(p.id)![0], y: moved.get(p.id)![1] } : p)) };
}

/**
 * The patterns in the order they have to be laid: a pattern whose centre or source points are copies of another pattern (a circular pattern
 * about a point that another pattern made, a pattern of curves that share a point with the copies of another) comes after that pattern.
 * Patterns that wait on each other (which no editor makes) and the rest keep the order of the sketch.
 */
function inLayingOrder(patterns: readonly SketchPattern[], curves: ReadonlyMap<string, CurveElement>): SketchPattern[] {
  const pointsOf = (id: string): readonly string[] => curves.get(id)?.points ?? [id];
  const made = new Map<SketchPattern, Set<string>>(patterns.map((p) => [p, new Set(p.instances.flatMap((i) => i.copies).flatMap(pointsOf))]));
  const needs = (p: SketchPattern): Set<string> => new Set([...(p.center === undefined ? [] : [p.center]), ...p.sources.flatMap(pointsOf)]);
  const waitsFor = new Map<SketchPattern, SketchPattern[]>(
    patterns.map((p) => {
      const wanted = needs(p);
      return [p, patterns.filter((other) => other !== p && [...wanted].some((id) => made.get(other)!.has(id)))];
    }),
  );
  const ordered: SketchPattern[] = [];
  const done = new Set<SketchPattern>();
  while (ordered.length < patterns.length) {
    const ready = patterns.find((p) => !done.has(p) && waitsFor.get(p)!.every((q) => done.has(q))) ?? patterns.find((p) => !done.has(p))!;
    done.add(ready);
    ordered.push(ready);
  }
  return ordered;
}

/** The transformation of every instance of the pattern, by the instance's index ("1,0"), or null when the pattern lacks a number it needs. */
function patternTransforms(p: SketchPattern, place: (id: string) => P | null): Map<string, Transform> | null {
  let instances: { index: number[]; transform: Transform }[];
  if (p.kind === "rectangular") {
    if (!p.spacing1) return null;
    const count2 = p.count2 ?? 1;
    instances = rectangularInstances({
      count1: p.count1,
      count2,
      direction1: p.direction1?.value ?? 0,
      spacing1: p.spacing1.value,
      direction2: p.direction2?.value ?? 0,
      spacing2: p.spacing2?.value ?? 0,
    });
  } else {
    const centre = p.center === undefined ? null : place(p.center);
    if (!centre || !(p.count1 >= 2)) return null;
    instances = circularInstances(p.count1, p.angle?.value ?? 360, centre);
  }
  return new Map(instances.map((i) => [i.index.join(","), i.transform] as const));
}

/**
 * The points of a source and of its copy that correspond (by role, as the engine pairs them), or null when they do not match up: a source
 * point and its copy point, or the points of two curves of the same kind and the same structure.
 */
function pointPairs(curves: ReadonlyMap<string, CurveElement>, source: string, copy: string): [string, string][] | null {
  const a = curves.get(source);
  const b = curves.get(copy);
  if (!a && !b) return [[source, copy]];
  if (!a || !b || a.list !== b.list || a.points.length !== b.points.length) return null;
  return a.points.map((id, k) => [id, b.points[k]!]);
}
