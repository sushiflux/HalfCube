// The rules of what happens to the rest of a sketch when a curve is trimmed, extended, broken or rounded. Pure
// functions on the draft of a modification (model/sketch-modify.ts): the tool modules of trim, extend, break (2t) and fillet, chamfer (2f) say
// which pieces of a curve stay, and splitCurve does the rest the same way for all of them.
//
// Words: the KEPT piece keeps the curve's id (a circle or an ellipse becomes another kind, an arc or an ellipse arc, with a new id, and every
// reference to it is rewritten to the new id); every other piece is a NEW piece with a new id. A cut end is a new point, or an existing point
// the tool names (where a point of the boundary curve lies already).
//
// Kinds: a line stays a line, an arc an arc, an ellipse arc an ellipse arc, a spline a spline (a fit point spline again
// one with its fit points at its knots, the cut ends "free"; a closed spline becomes open), a conic a conic (a new apex and rho; refused when
// rho is a formula). Text and projected geometry are never changed; a copy of a pattern is never changed (change the source, the copies follow).
//
// What happens to the constraints and dimensions on the curve is decided per kind in ruleOf, one case per kind (the switch is exhaustive, so a
// new kind does not compile before it has its rule): position and shape (horizontal, parallel, radius, concentric, a point on the curve ...)
// stay with the kept piece; extent (a line's length, an arc's length, equal lengths, a midpoint) falls; a tangency at a joint follows the piece
// that has the joint, or falls with the joint. The points the curve no longer uses go, and with them what refers to them (coincident, distances).
// Nothing falls silently: SplitResult.dropped lists what went, and the modification hands it to the user as a note (the tool's status line).
// A dimension that formulas use and that would fall is refused (here with the code modifyFormulaInUse when the tool passes the uses, and in any
// case by the editor, as for deleting it).
//
// Copies change with their source: a mirror image (the symmetric constraint of two curves and a line) is cut the same way (mirroring is an
// involution, so either side may be the one clicked), and every place of a pattern whose source is cut; the new pieces become new mirror pairs
// and new sources of the pattern with copies at every place. The copies' cut points are images of the source's and get no constraint of their
// own (the mirror and the pattern tie them).
//
// Nothing here is automatic: these functions run only when a tool calls them for an explicit click (patent rule of trim, extend and break).
// Nothing stores a relative position of a fillet; the corner point is an ordinary point with two "point on curve" constraints.
import { curveElements, curvePoints, patternRefs, type CurveList, type CurveTypes } from "../document/sketch-elements.ts";
import { documentGraph, dimensionSlotId } from "../document/expression-bindings.ts";
import { dimensionName } from "../document/parameter-names.ts";
import {
  isDimension,
  isProjectedId,
  SKETCH_AXIS_U,
  SKETCH_AXIS_V,
  type HalfCubeDocument,
  type SketchArc,
  type SketchConic,
  type SketchConstraint,
  type SketchData,
  type SketchEllipseArc,
  type SketchLine,
  type SketchPattern,
  type SketchSpline,
} from "../document/types.ts";
import type { ProjectedGeometry } from "../engine/generated/protocol.ts";
import { sketchFeature } from "./doc-edit.ts";
import { curveGeometry, curvePiece, nearestParameter, parameterRange, pointAt, wrapParameter, type CurveGeom, type Pt } from "./curve-pieces.ts";
import { MAX_PATTERN_COPIED_VALUES, patternRoom } from "./pattern-values.ts";
import { JoinedPoints } from "./sketch-joints.ts";
import { applyTransform, circularInstances, distanceToAxis, ON_AXIS_MM, rectangularInstances, type Transform } from "./sketch-relations.ts";
import { MalformedInput, type DroppedItem, type ModifyDraft } from "./sketch-modify.ts";
import { Invalid } from "./sketch-shape.ts";

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------------------------------------------------
// Input and result

/** One end of a piece that stays: an end of the curve as it is, or a cut at a parameter (the protocol's CurveCut.t). */
export type PieceEnd =
  /** The curve's start (a line's p1, an arc's or ellipse arc's start, an open spline's first pole, a conic's start). */
  | { readonly at: "start" }
  /** The curve's end (p2, end, last pole). */
  | { readonly at: "end" }
  | {
      readonly at: "cut";
      /** The parameter on the curve (CurveCut.t; beyond the curve's ends for the extension of a line, an arc or an ellipse arc). */
      readonly t: number;
      /** An existing point that lies there and becomes the end (a point of the boundary curve); absent: a new point at the curve's point at t. */
      readonly point?: string;
      /**
       * The curve that bounds the piece there (CurveCut.with): a new end point gets "point on curve" to it. Absent where nothing should hold
       * the end (a projected arc, which no constraint can name; a fillet, whose arc holds the end by tangency).
       */
      readonly boundary?: string;
    };

/** A piece of the curve that stays, from one end to the other along the curve (counter-clockwise on a circle or an ellipse, across the seam if it must). */
export interface CurvePieceSpec {
  readonly from: PieceEnd;
  readonly to: PieceEnd;
}

/** How the formulas of the document use the dimensions of the sketch (formulaUses): the dimension's id to its name, slot and users. */
export type FormulaUses = ReadonlyMap<string, { readonly name: string; readonly slot: string; readonly users: readonly string[] }>;

export interface SplitInput {
  /** The curve that is cut (an own curve of the sketch). */
  readonly curve: string;
  /** The pieces that stay, in the order along the curve, at least one. */
  readonly pieces: readonly CurvePieceSpec[];
  /** The piece that keeps the curve's id. Absent: the one that holds the curve's start, else the first. */
  readonly keep?: number;
  /** Points that stay even when no curve uses them any more (the corner point of a fillet or chamfer, see cornerPointRule). */
  readonly keepPoints?: readonly string[];
  /**
   * The uses of the sketch's dimensions by formulas (formulaUses): a dimension that would fall while a formula outside the change uses it is refused
   * with modifyFormulaInUse. Absent: the draft's (ModifyDraft.formulaUses), which the editor reads from the document; only a test gives its own.
   */
  readonly formulaUses?: FormulaUses;
  /**
   * The projected geometry of a sketch on a body face (a mirror line or a boundary may be one of its lines; a projected arc takes no constraint).
   * Absent: the draft's (ModifyDraft.projected).
   */
  readonly projected?: ProjectedGeometry | null;
}

export interface SplitResult {
  /** The id the curve has now: the kept piece (new for a circle or an ellipse). */
  readonly kept: string;
  /** The ids of the curve's pieces, in the order of SplitInput.pieces. */
  readonly pieces: readonly string[];
  /** For every piece of the curve: the point ids at its two ends. */
  readonly ends: readonly (readonly [from: string, to: string])[];
  /** The same for every curve that changed with it (mirror images, pattern copies), by its original id. */
  readonly copies: ReadonlyMap<string, readonly string[]>;
  /**
   * The constraints and dimensions of the sketch that the cut took away (droppedBy): what the rules drop (a length, a midpoint, a tangency whose
   * joint is gone) and what went with a point no curve uses any more. Never silent: the modification hands the list to the user (ModifyNote).
   */
  readonly dropped: readonly DroppedItem[];
}

/**
 * The constraints and dimensions of `before` that are not in `after` any more, as the user knew them. A coincidence whose every point is gone
 * is left out: it only joined two ends of what went, and nothing the user still sees loses a connection by it.
 */
export function droppedBy(before: SketchData, after: SketchData): DroppedItem[] {
  const kept = new Set(after.constraints.map((c) => c.id));
  const present = new Set([...after.points.map((p) => p.id), ...curveElements(after).map((c) => c.id)]);
  const out: DroppedItem[] = [];
  for (const c of before.constraints) {
    if (kept.has(c.id)) continue;
    if (isDimension(c)) {
      out.push({ id: c.id, what: "dimension", kind: c.kind, name: dimensionName(c) });
      continue;
    }
    if (c.kind === "coincident" && c.refs.every((r) => !present.has(r))) continue;
    out.push({ id: c.id, what: "constraint", kind: c.kind, refs: [...c.refs] });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Whether a curve may be changed at all

/**
 * Why the curve cannot be cut, as the Invalid the modification would throw, or null when it can: projected geometry is fixed, a text is never
 * cut, a copy of a pattern follows its source, a conic whose rho is a formula would change its fullness. For the tool's hover, so it can say
 * so before the click; splitCurve checks the same (and the same for every mirror image and copy that would change with the curve).
 */
export function modifyRefusal(s: SketchData, id: string): Invalid | null {
  if (isProjectedId(id)) return new Invalid(`"${id}" is projected geometry of the face; it is fixed and cannot be changed.`, "modifyProjected");
  if (s.texts?.some((t) => t.id === id)) return new Invalid(`"${id}" is a text; a text is never trimmed, extended or broken.`, "modifyText");
  if ((s.patterns ?? []).some((p) => p.instances.some((i) => i.copies.includes(id)))) {
    return new Invalid(`"${id}" is a copy of a pattern; change its source, the copies follow.`, "modifyPatternCopy");
  }
  const conic = s.conics?.find((o) => o.id === id);
  if (conic?.rho.expression !== undefined) return new Invalid(`The fullness of conic "${id}" is a formula and would change when it is cut.`, "conicRhoFormula");
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The curves that change together

/** A curve that changes: the clicked one, or a mirror image or pattern copy of one that changes. */
interface Member {
  readonly id: string;
  readonly list: CurveList;
  readonly geom: CurveGeom;
  /** The position of a point of the clicked curve's plane on this member (the composed mirrors and pattern moves). */
  readonly pos: (p: Pt) => Pt;
  /** This member runs the other way round than the clicked curve (a mirror image of an arc, a circle, an ellipse or an ellipse arc). */
  readonly reversed: boolean;
  /** How it hangs on the member it was reached from; null for the clicked curve. */
  readonly edge: MirrorEdge | PatternEdge | null;
  /** Point ids of the clicked curve to this member's point ids (made when first asked). */
  readonly ids: Map<string, string>;
}
interface MirrorEdge {
  kind: "mirror";
  parent: Member;
  axis: string;
  transform: Transform;
  /** The parent is the first reference of the symmetric constraint (the source). */
  parentFirst: boolean;
  /** Points of the parent side to their mirror images (by role, from the other pairs of this mirror line). */
  pairs: ReadonlyMap<string, string>;
}
interface PatternEdge {
  kind: "pattern";
  parent: Member;
  pattern: string;
  instance: number;
  slot: number;
  transform: Transform;
  /** Source points to their copies at this place. */
  pairs: ReadonlyMap<string, string>;
}

/** The kinds whose mirror image runs the other way round (copySources builds them from the image of the end). */
const MIRROR_REVERSES: ReadonlySet<CurveGeom["kind"]> = new Set(["circle", "arc", "ellipse", "ellipseArc"]);

function listOf(s: SketchData, id: string): CurveList | null {
  return curveElements(s).find((c) => c.id === id)?.list ?? null;
}

const elementOf = <L extends CurveList>(s: SketchData, list: L, id: string): CurveTypes[L] => (s[list] as unknown as readonly CurveTypes[L][]).find((e) => e.id === id)!;

/** The two points of a mirror line: a line of the sketch, a projected line or one of the axes. Null when the id is none of these. */
function axisPoints(s: SketchData, projected: ProjectedGeometry | null | undefined, axis: string): [Pt, Pt] | null {
  if (axis === SKETCH_AXIS_U) return [[0, 0], [1, 0]];
  if (axis === SKETCH_AXIS_V) return [[0, 0], [0, 1]];
  const g = curveGeometry({ ...s, projected: projected ?? null }, axis);
  return g?.kind === "line" ? [g.p1, g.p2] : null;
}

/** The end points (start, end) of an open curve by role, the centre too, for pairing a curve with its mirror image or pattern copy. */
function rolePoints(s: SketchData, id: string): Record<string, string> | null {
  const list = listOf(s, id);
  if (!list) return null;
  switch (list) {
    case "lines": {
      const l = elementOf(s, "lines", id);
      return { start: l.p1, end: l.p2 };
    }
    case "circles":
      return { center: elementOf(s, "circles", id).center };
    case "arcs": {
      const a = elementOf(s, "arcs", id);
      return { center: a.center, start: a.start, end: a.end };
    }
    case "ellipses": {
      const e = elementOf(s, "ellipses", id);
      return { center: e.center, majorEnd: e.majorEnd };
    }
    case "ellipseArcs": {
      const e = elementOf(s, "ellipseArcs", id);
      return { center: e.center, majorEnd: e.majorEnd, start: e.start, end: e.end };
    }
    case "splines": {
      const n = elementOf(s, "splines", id);
      return n.periodic ? {} : { start: n.poles[0]!, end: n.poles[n.poles.length - 1]! };
    }
    case "conics": {
      const o = elementOf(s, "conics", id);
      return { start: o.start, end: o.end };
    }
    case "texts":
      return null;
  }
}

/** Point pairs of every curve pair a mirror line ties (and the symmetric constraints of two points about it), both ways. */
function mirrorPairs(s: SketchData, axis: string): Map<string, string> {
  const out = new Map<string, string>();
  const add = (a: string, b: string): void => {
    if (!out.has(a)) out.set(a, b);
    if (!out.has(b)) out.set(b, a);
  };
  for (const c of s.constraints) {
    if (c.kind !== "symmetric" || c.refs.length !== 3 || c.refs[2] !== axis) continue;
    const [a, b] = [c.refs[0]!, c.refs[1]!];
    const ra = rolePoints(s, a);
    const rb = rolePoints(s, b);
    if (!ra || !rb) {
      if (s.points.some((p) => p.id === a) && s.points.some((p) => p.id === b)) add(a, b);
      continue;
    }
    // The image of an arc (and of an ellipse arc) starts at the image of the source's end.
    const swap = listOf(s, a) === "arcs" || listOf(s, a) === "ellipseArcs";
    for (const [role, id] of Object.entries(ra)) {
      const other = swap && role === "start" ? rb.end : swap && role === "end" ? rb.start : rb[role];
      if (other !== undefined) add(id, other);
    }
  }
  return out;
}

/** The transformation of every instance of a pattern by its index ("1,0"), from the pattern's numbers (as layPatternCopies lays them). */
function instanceTransforms(s: SketchData, p: SketchPattern): Map<string, Transform> | null {
  let instances: { index: number[]; transform: Transform }[];
  if (p.kind === "rectangular") {
    if (!p.spacing1) return null;
    instances = rectangularInstances({
      count1: p.count1,
      count2: p.count2 ?? 1,
      direction1: p.direction1?.value ?? 0,
      spacing1: p.spacing1.value,
      direction2: p.direction2?.value ?? 0,
      spacing2: p.spacing2?.value ?? 0,
    });
  } else {
    const centre = p.center === undefined ? null : p.center === "@origin" ? ([0, 0] as const) : s.points.find((q) => q.id === p.center);
    if (!centre || !(p.count1 >= 2)) return null;
    instances = circularInstances(p.count1, p.angle?.value ?? 360, Array.isArray(centre) ? (centre as Pt) : [(centre as { x: number }).x, (centre as { y: number }).y]);
  }
  return new Map(instances.map((i) => [i.index.join(","), i.transform] as const));
}

/** Source points of a pattern to their copies at one place (by role, as the engine pairs them; point sources too). */
function patternPairs(s: SketchData, p: SketchPattern, instance: number): Map<string, string> {
  const out = new Map<string, string>();
  const copies = p.instances[instance]!.copies;
  p.sources.forEach((source, k) => {
    const copy = copies[k];
    if (copy === undefined) return;
    const a = curveElements(s).find((c) => c.id === source);
    const b = curveElements(s).find((c) => c.id === copy);
    if (!a && !b) out.set(source, copy);
    else if (a && b && a.points.length === b.points.length) a.points.forEach((id, i) => out.set(id, b.points[i]!));
  });
  return out;
}

/**
 * The clicked curve and every curve that has to change with it: its mirror images (both ways) and the copies of every pattern it is a source of,
 * over mirrors of copies and copies of mirrors. Refuses when one of them may not change (modifyRefusal).
 */
function membersOf(s: SketchData, root: string, projected: ProjectedGeometry | null | undefined): Member[] {
  const geometryOf = (id: string): CurveGeom => {
    const g = curveGeometry(s, id);
    if (!g) throw new Error(`The curve "${id}" has no geometry in the sketch.`);
    return g;
  };
  const rootList = listOf(s, root);
  if (!rootList) throw new MalformedInput(`The sketch has no curve "${root}".`);
  const first: Member = { id: root, list: rootList, geom: geometryOf(root), pos: (p) => p, reversed: false, edge: null, ids: new Map() };
  const members: Member[] = [first];
  const seen = new Set([root]);
  for (let i = 0; i < members.length; i += 1) {
    const m = members[i]!;
    // A copy reached from its own pattern source changes with it; every other member (the clicked curve, a mirror image) must be changeable.
    const refusal = m.edge?.kind === "pattern" ? null : modifyRefusal(s, m.id);
    if (refusal) throw refusal;
    for (const c of s.constraints) {
      if (c.kind !== "symmetric" || c.refs.length !== 3) continue;
      const at = c.refs.indexOf(m.id);
      if (at !== 0 && at !== 1) continue;
      const other = c.refs[1 - at]!;
      const list = listOf(s, other);
      if (!list || seen.has(other)) continue;
      const line = axisPoints(s, projected, c.refs[2]!);
      if (!line) throw new Error(`The mirror line "${c.refs[2]}" of "${c.id}" is no line of the sketch.`);
      const transform: Transform = { kind: "mirror", a: line[0], b: line[1] };
      seen.add(other);
      const geom = geometryOf(other);
      members.push({
        id: other,
        list,
        geom,
        pos: (p) => applyTransform(transform, m.pos(p)),
        reversed: m.reversed !== MIRROR_REVERSES.has(geom.kind),
        edge: { kind: "mirror", parent: m, axis: c.refs[2]!, transform, parentFirst: at === 0, pairs: mirrorPairs(s, c.refs[2]!) },
        ids: new Map(),
      });
    }
    for (const p of s.patterns ?? []) {
      const slot = p.sources.indexOf(m.id);
      if (slot < 0) continue;
      const transforms = instanceTransforms(s, p);
      if (!transforms) throw new Error(`The pattern "${p.id}" lacks a number it needs.`);
      p.instances.forEach((instance, k) => {
        const copy = instance.copies[slot];
        if (instance.suppressed || copy === undefined || seen.has(copy)) return;
        const transform = transforms.get(instance.index.join(","));
        const list = listOf(s, copy);
        if (!transform || !list) return;
        seen.add(copy);
        members.push({
          id: copy,
          list,
          geom: geometryOf(copy),
          pos: (q) => applyTransform(transform, m.pos(q)),
          reversed: m.reversed,
          edge: { kind: "pattern", parent: m, pattern: p.id, instance: k, slot, transform, pairs: patternPairs(s, p, k) },
          ids: new Map(),
        });
      });
    }
  }
  return members;
}

// ---------------------------------------------------------------------------------------------------------------------
// Pieces of one member

interface End {
  t: number;
  /** The point id at this end (resolved before the elements are made). */
  id: string;
  /** This end is the curve's own start or end. */
  original: "start" | "end" | null;
}
interface Piece {
  from: End;
  to: End;
  /** The element id of the piece (the kept one has the member's id, or a new one when the kind changes). */
  id: string;
}

/** The ids of the start and the end of an open curve, by role (undefined for a closed curve). */
function originalEnds(s: SketchData, m: Member): { start?: string; end?: string } {
  const r = rolePoints(s, m.id) ?? {};
  return { ...(r.start !== undefined ? { start: r.start } : {}), ...(r.end !== undefined ? { end: r.end } : {}) };
}

/** The point ids a curve uses besides its start and end (centre, axis ends, poles, apex): a cut never ends on one of them. */
function innerPoints(s: SketchData, m: Member): Set<string> {
  const ends = originalEnds(s, m);
  const all = (curvePoints[m.list] as (c: CurveTypes[CurveList]) => readonly string[])(elementOf(s, m.list, m.id));
  return new Set(all.filter((id) => id !== ends.start && id !== ends.end));
}

/** Two parameters of one curve are the same cut when they are this close (relative to the parameter range). */
const SAME_CUT = 1e-12;

/** The parameter on a copy for the root's parameter t at the image point q (exact: same t where the copy keeps the root's parametrisation). */
function memberParameter(root: Member, m: Member, t: number, q: Pt): number {
  if (m === root) return t;
  const g = m.geom;
  const range = parameterRange(root.geom);
  // Lines, splines and conics: a mirror image and a pattern copy keep the order of their points and their knots, so the parameter is the same.
  if (g.kind === "line" || g.kind === "spline" || g.kind === "conic") return t;
  // Circles, arcs, ellipses and ellipse arcs: the angle of the image point, on the side the root's parameter is on (an extension stays one).
  const beforeStart = t < range.lo;
  const afterEnd = !range.closed && t > range.hi;
  let u: number;
  if (g.kind === "arc") u = ((Math.atan2(q[1] - g.center[1], q[0] - g.center[0]) - g.startAngle) % TAU + TAU) % TAU;
  else if (g.kind === "circle") u = ((Math.atan2(q[1] - g.center[1], q[0] - g.center[0]) % TAU) + TAU) % TAU;
  else {
    const n = nearestParameter(g.kind === "ellipseArc" ? { kind: "ellipse", center: g.center, major: g.major, minor: g.minor } : g, q);
    u = n.t;
    if (g.kind === "ellipseArc" && u < g.t0) u += TAU;
  }
  // An extension before the start of the root is one before the start of the copy, unless the copy runs the other way round.
  const startSide = (beforeStart && !m.reversed) || (afterEnd && m.reversed);
  if (startSide && (g.kind === "arc" || g.kind === "ellipseArc")) u -= TAU;
  return u;
}

// ---------------------------------------------------------------------------------------------------------------------
// The rules for constraints and dimensions

type Decision = "keep" | "drop" | { readonly to: string };

interface MemberState {
  readonly member: Member;
  /** The id of the kept piece (the member's id, or the new id of its arc or ellipse arc). */
  readonly kept: string;
  readonly pieces: readonly Piece[];
  readonly ends: { start?: string; end?: string };
}

/**
 * The rule for one reference of a constraint or dimension that names a member curve. `at` is the position of the reference; the
 * other references are read from `c`. Exhaustive over every kind: a kind without a rule does not compile.
 */
function ruleOf(c: SketchConstraint, at: number, st: MemberState, ctx: RuleContext): Decision {
  const kind = c.kind;
  switch (kind) {
    // Position and shape: they hold on the infinite line, the whole circle or ellipse, so they stay with the kept piece (a line piece that is
    // broken off is tied to the kept one by collinear, an arc piece by its shared centre and equal).
    case "horizontal":
    case "vertical":
    case "parallel":
    case "perpendicular":
    case "concentric":
    case "collinear":
    case "angle":
    case "radius":
    case "diameter":
    case "majorRadius":
    case "minorRadius":
    case "fix":
      return "keep";
    // Points only: a point that goes takes it with it (the removal does that).
    case "coincident":
    case "distanceX":
    case "distanceY":
      return "keep";
    // Equal: of two lines it is their length (extent, falls); of circles, arcs and ellipses their radii (shape, stays).
    case "equal":
      return st.member.geom.kind === "line" ? "drop" : "keep";
    // Extent: the length of the line, the length of the arc, the middle of the curve.
    case "arcLength":
    case "midpoint":
      return "drop";
    case "distance":
      // One reference: the line's length (extent). Two: a perpendicular distance from the infinite line or from the rim of the whole circle (position).
      return c.refs.length === 1 ? "drop" : "keep";
    case "pointOnCurve":
      return pointOnCurveRule(c, st, ctx);
    case "tangent":
      return tangentRule(c, at, st, ctx);
    // Curvature continuity holds at a joint like a tangency there: it follows the piece that has the joint, or falls with the joint.
    case "curvature":
      return tangentRule(c, at, st, ctx);
    // A polygon is its sides' equal lengths on its circle: a cut side changes its extent, a cut circle becomes an arc. The whole polygon falls
    // (never half of it) and is listed in SplitResult.dropped.
    case "polygon":
      return "drop";
    case "symmetric":
      // As the mirror line (third reference): the infinite line, it stays. As a curve of a mirror pair: the image changes with it (membersOf)
      // and the pair of kept pieces stays; the new pieces get their own pair.
      return "keep";
    case "offset":
      // The offset ties a copy to its source by parallel lines or concentric circles at a distance; the copy of an open chain also ends on the
      // source's normal at its ends. The dimension stays as it is: if the cut leaves a chain end where it cannot hold, the solver refuses the
      // change and names the offset (nothing is removed without saying so).
      return "keep";
    default: {
      const never: never = kind;
      throw new Error(`No rule for the constraint kind "${String(never)}".`);
    }
  }
}

interface RuleContext {
  readonly before: SketchData;
  readonly joined: (a: string, b: string) => boolean;
  readonly states: ReadonlyMap<string, MemberState>;
}

/** The piece whose parameter interval holds t (closed curves wrap), or null. */
function pieceHolding(st: MemberState, t: number): Piece | null {
  const range = parameterRange(st.member.geom);
  const period = range.hi - range.lo;
  const eps = 1e-9 * Math.max(1, period);
  for (const p of st.pieces) {
    const a = p.from.t;
    let b = p.to.t;
    if (range.closed && b <= a) b += period;
    for (const u of range.closed ? [t, t + period, t - period] : [t]) if (u >= a - eps && u <= b + eps) return p;
  }
  return null;
}

/**
 * A point on the curve: implied (and so dropped) when the point became an end of a piece. A line, arc or ellipse arc stands for its infinite
 * line, whole circle or ellipse, so the constraint stays with the kept piece. A spline or a conic holds the point only within its range, so the
 * constraint goes to the piece the point lies on, and falls when the point lies on what is gone.
 */
function pointOnCurveRule(c: SketchConstraint, st: MemberState, ctx: RuleContext): Decision {
  const point = c.refs[0]!;
  if (st.pieces.some((p) => p.from.id === point || p.to.id === point)) return "drop";
  const kind = st.member.geom.kind;
  if (kind !== "spline" && kind !== "conic") return "keep";
  const at = ctx.before.points.find((p) => p.id === point);
  if (!at) return "keep";
  const t = nearestParameter(st.member.geom, [at.x, at.y]).t;
  const holder = pieceHolding(st, t);
  if (!holder) return "drop";
  return holder.id === st.kept ? "keep" : { to: holder.id };
}

/**
 * A tangency at a joint (the curves end at one point, or at points joined by coincident) follows the piece that still has that end; it falls
 * when the end is gone. A tangency that is no joint (a line touching a circle) is position and stays with the kept piece.
 */
function tangentRule(c: SketchConstraint, at: number, st: MemberState, ctx: RuleContext): Decision {
  const other = c.refs[1 - at];
  if (other === undefined) return "keep";
  const otherRoles = rolePoints(ctx.before, other) ?? {};
  const otherEnds = [otherRoles.start, otherRoles.end].filter((x): x is string => x !== undefined);
  const joints = (["start", "end"] as const).filter((e) => {
    const id = st.ends[e];
    return id !== undefined && otherEnds.some((o) => ctx.joined(id, o));
  });
  if (joints.length === 0) return "keep";
  for (const e of joints) {
    const holder = st.pieces.find((p) => p.from.original === e || p.to.original === e);
    if (holder) return holder.id === st.kept ? "keep" : { to: holder.id };
  }
  return "drop";
}

// ---------------------------------------------------------------------------------------------------------------------
// splitCurve

/**
 * Cuts the curve into the pieces that stay (trim, extend, break; the trimming of the neighbours of a fillet or chamfer), with everything the
 * rules of curve-rewrite.ts say about the rest of the sketch, on the draft of one modification. Throws Invalid with the code of the refusal (a projected
 * curve, a text, a pattern copy, a conic whose rho is a formula, two ends at one place, a pattern that has no room for the new pieces, a
 * dimension that formulas use); a malformed input (an unknown id, ends of a closed curve, pieces out of order) is a mistake of the calling
 * tool and throws Error.
 */
export function splitCurve(draft: ModifyDraft, input: SplitInput): SplitResult {
  const s0 = draft.sketch;
  const before: SketchData = snapshot(s0);
  const rootRefusal = modifyRefusal(before, input.curve);
  if (rootRefusal) throw rootRefusal;
  if (input.pieces.length === 0) throw new MalformedInput("A cut curve needs at least one piece that stays.");
  // The tool hands the face edges over; a command or a script cannot, so the draft's are taken (as the offset module does).
  const projected = input.projected !== undefined ? input.projected : draft.projected;
  const members = membersOf(before, input.curve, projected);
  const root = members[0]!;
  const rootRange = parameterRange(root.geom);
  const keepIndex = input.keep ?? Math.max(0, input.pieces.findIndex((p) => p.from.at === "start" || p.to.at === "start"));
  if (keepIndex < 0 || keepIndex >= input.pieces.length) throw new MalformedInput(`There is no piece ${keepIndex} to keep.`);
  const rootEnds = originalEnds(before, root);
  const rootInner = innerPoints(before, root);
  const fixed = before.constraints.some((c) => c.kind === "fix" && c.refs[0] === root.id);

  // ---- The ends of the root's pieces: parameters and point ids (one point per cut, shared by the pieces that meet there).
  const cutPoints: { t: number; id: string; boundary?: string; given?: string }[] = [];
  const endOf = (e: PieceEnd): End => {
    if (e.at === "start" || e.at === "end") {
      const id = rootEnds[e.at];
      if (id === undefined || rootRange.closed) throw new MalformedInput(`The curve "${root.id}" has no ${e.at}.`);
      return { t: e.at === "start" ? rootRange.lo : rootRange.hi, id, original: e.at };
    }
    if (!Number.isFinite(e.t)) throw new MalformedInput("A cut needs a finite parameter.");
    const t = rootRange.closed ? wrapParameter(root.geom, e.t) : e.t;
    const scale = Math.max(1, rootRange.hi - rootRange.lo);
    const known = cutPoints.find((c) => Math.abs(c.t - t) <= SAME_CUT * scale || (rootRange.closed && Math.abs(Math.abs(c.t - t) - (rootRange.hi - rootRange.lo)) <= SAME_CUT * scale));
    if (known) return { t, id: known.id, original: null };
    let id: string;
    let given: string | undefined;
    if (e.point !== undefined && !rootInner.has(e.point)) id = e.point;
    else {
      const q = pointAt(root.geom, t);
      id = draft.newPoint(q[0], q[1]);
      given = e.point;
    }
    cutPoints.push({ t, id, ...(e.boundary !== undefined ? { boundary: e.boundary } : {}), ...(given !== undefined ? { given } : {}) });
    return { t, id, original: null };
  };
  const rootPieces = input.pieces.map((p) => ({ from: endOf(p.from), to: endOf(p.to) }));
  checkPieces(root, rootPieces);

  // ---- Every member: its pieces as elements of the draft.
  const kindChange = new Map<string, string>();
  const states = new Map<string, MemberState>();
  for (const m of members) {
    const ends = originalEnds(before, m);
    const pieces: { from: End; to: End }[] = rootPieces.map((rp) => {
      const map = (e: End): End => {
        if (m === root) return e;
        if (e.original) {
          const original = m.reversed ? (e.original === "start" ? "end" : "start") : e.original;
          const r = parameterRange(m.geom);
          return { t: original === "start" ? r.lo : r.hi, id: ends[original]!, original };
        }
        const rootPos = pointAt(root.geom, e.t);
        const q = m.pos(rootPos);
        return { t: memberParameter(root, m, e.t, q), id: memberPoint(draft, m, e.id, rootPos), original: null };
      };
      const [from, to] = [map(rp.from), map(rp.to)];
      return m.reversed ? { from: to, to: from } : { from, to };
    });
    const ids = buildPieces(draft, before, m, pieces, keepIndex);
    if (ids[keepIndex] !== m.id) kindChange.set(m.id, ids[keepIndex]!);
    states.set(m.id, { member: m, kept: ids[keepIndex]!, pieces: pieces.map((p, i) => ({ ...p, id: ids[i]! })), ends });
  }

  // ---- A circle that became an arc, an ellipse that became an ellipse arc: every reference follows the kept piece.
  if (kindChange.size > 0) draft.rewriteRefs(kindChange);
  const byKept = new Map([...states.values()].map((st) => [st.kept, st] as const));

  // ---- The patterns: the new pieces of a source are new sources, with the copies' new pieces at every place.
  const touchedPatterns = new Set<string>();
  for (const st of states.values()) {
    const edge = st.member.edge;
    if (edge?.kind !== "pattern") continue;
    touchedPatterns.add(edge.pattern);
  }
  for (const pid of touchedPatterns) {
    const p = draft.sketch.patterns!.find((x) => x.id === pid)!;
    const sources = [...p.sources];
    const extra: string[][] = p.instances.map(() => []);
    const added: string[] = [];
    for (const sourceId of p.sources) {
      const st = byKept.get(sourceId);
      if (!st) continue;
      const fresh = st.pieces.filter((x) => x.id !== st.kept);
      for (const piece of fresh) {
        added.push(piece.id);
        const index = st.pieces.indexOf(piece);
        p.instances.forEach((instance, k) => {
          if (instance.suppressed || instance.copies.length === 0) return;
          const copy = [...states.values()].find((c) => c.member.edge?.kind === "pattern" && c.member.edge.pattern === pid && c.member.edge.instance === k && c.member.edge.parent === st.member);
          if (!copy) throw new Error(`The copy of "${sourceId}" at place ${k} of "${pid}" did not change with it.`);
          extra[k]!.push(copy.pieces[index]!.id);
        });
      }
    }
    if (added.length === 0) continue;
    draft.replace({ ...p, sources: [...sources, ...added], instances: p.instances.map((i, k) => (i.suppressed || i.copies.length === 0 ? i : { ...i, copies: [...i.copies, ...extra[k]!] })) });
  }

  // ---- Constraints and dimensions on the members (the rules), after the references of a changed kind were rewritten.
  const chains = new JoinedPoints(before);
  const ctx: RuleContext = { before, joined: (a, b) => chains.same(a, b), states: byKept };
  const dropped: string[] = [];
  for (const c of [...draft.sketch.constraints]) {
    let drop = false;
    const refs = [...c.refs];
    for (let at = 0; at < c.refs.length && !drop; at += 1) {
      const st = byKept.get(c.refs[at]!);
      if (!st) continue;
      const d = ruleOf(c, at, st, ctx);
      if (d === "drop") drop = true;
      else if (d !== "keep") refs[at] = d.to;
    }
    if (drop) dropped.push(c.id);
    else if (refs.some((r, i) => r !== c.refs[i])) draft.replace({ ...c, refs });
  }

  // ---- What ties the new pieces: to each other (the clicked curve), as mirror pairs (images), and the cut points to their boundaries.
  const rootState = states.get(root.id)!;
  if (fixed) {
    for (const p of rootState.pieces) if (p.id !== rootState.kept) draft.constraint("fix", [p.id]);
  } else {
    tieRootPieces(draft, rootState);
    const memberIds = new Set([...members.map((m) => m.id), ...byKept.keys()]);
    for (const cut of cutPoints) {
      if (cut.given !== undefined) draft.constraint("coincident", [cut.id, cut.given]);
      const b = cut.boundary;
      if (b === undefined || memberIds.has(b) || !holdsReference(draft.sketch, projected, b)) continue;
      const bPoints = rolePoints(draft.sketch, b);
      const own = bPoints ? Object.values(bPoints) : [];
      const already = draft.sketch.constraints.some((c) => (c.kind === "pointOnCurve" && c.refs[0] === cut.id && c.refs[1] === b) || own.includes(cut.id));
      if (!already) draft.constraint("pointOnCurve", [cut.id, b]);
    }
  }
  for (const st of states.values()) {
    const edge = st.member.edge;
    if (edge?.kind !== "mirror") continue;
    const parent = states.get(edge.parent.id)!;
    st.pieces.forEach((piece, i) => {
      if (i === keepIndex) return;
      const source = parent.pieces[i]!.id;
      draft.constraint("symmetric", edge.parentFirst ? [source, piece.id, edge.axis] : [piece.id, source, edge.axis]);
    });
  }

  // ---- What goes: dropped constraints, the circles and ellipses that became arcs, and the points no curve or pattern uses any more.
  const keepPoints = new Set(input.keepPoints ?? []);
  const used = new Set<string>();
  for (const curve of curveElements(draft.sketch)) for (const id of curve.points) if (!kindChange.has(curve.id)) used.add(id);
  for (const p of draft.sketch.patterns ?? []) for (const id of patternRefs(p)) used.add(id);
  const orphans = new Set<string>();
  for (const m of members) for (const id of (curvePoints[m.list] as (c: CurveTypes[CurveList]) => readonly string[])(elementOf(before, m.list, m.id))) if (!used.has(id) && !keepPoints.has(id)) orphans.add(id);
  const goes = [...dropped, ...kindChange.keys(), ...orphans];
  if (goes.length > 0) draft.remove(goes);

  // ---- Refusals that need the result: a pattern without room for its new values, a dimension that formulas use.
  for (const pid of new Set([...touchedPatterns, ...patternsOf(draft.sketch, [...byKept.keys()])])) checkPatternRoom(draft.sketch, pid);
  checkFormulaUses(before, draft.sketch, input.formulaUses ?? draft.formulaUses);

  const copies = new Map<string, string[]>();
  for (const st of states.values()) if (st.member !== root) copies.set(st.member.id, st.pieces.map((p) => p.id));
  return { kept: rootState.kept, pieces: rootState.pieces.map((p) => p.id), ends: rootState.pieces.map((p) => [p.from.id, p.to.id] as const), copies, dropped: droppedBy(before, draft.sketch) };
}

/** A shallow copy of every list: the draft pushes into its lists, and the rules read the sketch as it was. */
function snapshot(s: SketchData): SketchData {
  const out: Record<string, unknown> = { ...s };
  for (const [k, v] of Object.entries(s)) if (Array.isArray(v)) out[k] = [...(v as unknown[])];
  return out as unknown as SketchData;
}

/** The pieces in order along the curve, each of positive length, none over another; two ends at one place are refused (pointsSame). */
function checkPieces(root: Member, pieces: readonly { from: End; to: End }[]): void {
  const range = parameterRange(root.geom);
  const period = range.hi - range.lo;
  let covered = 0;
  for (const p of pieces) {
    if (p.from.id === p.to.id) throw new Invalid("A piece of the curve would start and end at the same point.", "pointsSame");
    let length = p.to.t - p.from.t;
    if (range.closed && length <= 0) length += period;
    if (!(length > SAME_CUT * Math.max(1, period))) throw new Invalid("Two cuts of the curve lie at the same place, so the piece between them has no length.", "pointsSame");
    covered += length;
  }
  if (range.closed && covered > period * (1 + 1e-12)) throw new MalformedInput("The pieces of a closed curve overlap.");
  if (!range.closed) {
    for (let i = 1; i < pieces.length; i += 1) if (pieces[i]!.from.t < pieces[i - 1]!.to.t - SAME_CUT * Math.max(1, period)) throw new MalformedInput("The pieces of a curve must follow each other along it.");
  }
}

/** The point of a copy that stands for the clicked curve's point `rootId` at `rootPos`: the image the mirror or pattern already has, else a new one. */
function memberPoint(draft: ModifyDraft, m: Member, rootId: string, rootPos: Pt): string {
  const known = m.ids.get(rootId);
  if (known !== undefined) return known;
  const edge = m.edge!;
  const parentId = edge.parent.edge === null ? rootId : memberPoint(draft, edge.parent, rootId, rootPos);
  const parentPos = edge.parent.pos(rootPos);
  let id: string | undefined;
  if (edge.kind === "mirror" && distanceToAxis(edge.transform.kind === "mirror" ? edge.transform.a : [0, 0], edge.transform.kind === "mirror" ? edge.transform.b : [1, 0], parentPos) < ON_AXIS_MM) {
    // A point on the mirror line is its own image (as copySources makes it).
    id = parentId;
  } else id = edge.pairs.get(parentId);
  if (id === undefined) {
    const q = applyTransform(edge.transform, parentPos);
    id = draft.newPoint(q[0], q[1]);
  }
  m.ids.set(rootId, id);
  return id;
}

/** The curve may be named by a constraint: own curves, projected lines and circles (a projected arc is no reference). */
function holdsReference(s: SketchData, projected: ProjectedGeometry | null | undefined, id: string): boolean {
  if (isProjectedId(id)) return (projected?.lines.some((l) => l.id === id) ?? false) || (projected?.circles.some((c) => c.id === id) ?? false);
  if (id.startsWith("@")) return id === SKETCH_AXIS_U || id === SKETCH_AXIS_V;
  return curveElements(s).some((c) => c.id === id && c.kind !== "text");
}

/**
 * Makes the elements of a member's pieces: the kept piece in the place of the member (same id; an arc or ellipse arc with a new id when a
 * circle or ellipse is cut), the others as new curves of the same kind and role. Returns the ids in the order of the pieces.
 */
function buildPieces(draft: ModifyDraft, before: SketchData, m: Member, pieces: readonly { from: End; to: End }[], keep: number): string[] {
  const opts = { construction: curveElements(before).find((c) => c.id === m.id)!.construction };
  return pieces.map((piece, i) => {
    const geom = curvePiece(m.geom, piece.from.t, piece.to.t);
    const kept = i === keep;
    switch (m.list) {
      case "lines": {
        const l = elementOf(before, "lines", m.id);
        if (kept) {
          draft.replace({ ...l, p1: piece.from.id, p2: piece.to.id } satisfies SketchLine);
          return m.id;
        }
        return draft.line(piece.from.id, piece.to.id, { ...opts, ...(l.role ? { role: l.role } : {}) });
      }
      case "circles": {
        const c = elementOf(before, "circles", m.id);
        return draft.arc(c.center, piece.from.id, piece.to.id, opts);
      }
      case "arcs": {
        const a = elementOf(before, "arcs", m.id);
        if (kept) {
          draft.replace({ ...a, start: piece.from.id, end: piece.to.id } satisfies SketchArc);
          return m.id;
        }
        return draft.arc(a.center, piece.from.id, piece.to.id, opts);
      }
      case "ellipses": {
        const e = elementOf(before, "ellipses", m.id);
        return draft.ellipseArc(e.center, e.majorEnd, e.minorEnd, piece.from.id, piece.to.id, opts);
      }
      case "ellipseArcs": {
        const e = elementOf(before, "ellipseArcs", m.id);
        if (kept) {
          draft.replace({ ...e, start: piece.from.id, end: piece.to.id } satisfies SketchEllipseArc);
          return m.id;
        }
        return draft.ellipseArc(e.center, e.majorEnd, e.minorEnd, piece.from.id, piece.to.id, opts);
      }
      case "splines": {
        if (geom.kind !== "spline") throw new Error("A spline piece is a spline.");
        const n = elementOf(before, "splines", m.id);
        const spec = splineSpec(draft, n, geom, piece);
        if (kept) {
          const { startTangent: _s, endTangent: _e, periodic: _p, fit: _f, ...rest } = n;
          draft.replace({ ...rest, ...spec } satisfies SketchSpline);
          return m.id;
        }
        return draft.spline(spec, opts);
      }
      case "conics": {
        if (geom.kind !== "conic") throw new Error("A conic piece is a conic.");
        const o = elementOf(before, "conics", m.id);
        const apex = draft.newPoint(geom.apex[0], geom.apex[1]);
        if (kept) {
          draft.replace({ ...o, start: piece.from.id, apex, end: piece.to.id, rho: { value: geom.rho } } satisfies SketchConic);
          return m.id;
        }
        return draft.conic(piece.from.id, apex, piece.to.id, { value: geom.rho }, opts);
      }
      case "texts":
        throw new Invalid(`"${m.id}" is a text; a text is never trimmed, extended or broken.`, "modifyText");
    }
  });
}

/**
 * The spline fields of a piece: its poles (the ends are the pieces' end points, the inner ones new points), knots and multiplicities. A fit
 * point spline stays one: a fit point at every knot (the original's fit point where the knot was one of its own, else a new point on the curve),
 * and a cut end is "free" (the curve bends there; the natural end condition would change its form).
 */
function splineSpec(draft: ModifyDraft, n: SketchSpline, geom: Extract<CurveGeom, { kind: "spline" }>, piece: { from: End; to: End }): Omit<SketchSpline, "id" | "construction"> {
  const last = geom.poles.length - 1;
  const poles = geom.poles.map((q, i) => (i === 0 ? piece.from.id : i === last ? piece.to.id : draft.newPoint(q[0], q[1])));
  const spec: Omit<SketchSpline, "id" | "construction"> = { degree: geom.degree, poles, knots: [...geom.knots], mults: [...geom.mults] };
  if (!n.fit) return spec;
  const period = n.knots[n.knots.length - 1]! - n.knots[0]!;
  const original = (k: number): string | undefined =>
    n.fit!.find((f) => {
      const v = n.knots[f.knot]!;
      if (Math.abs(v - k) <= 1e-9 * Math.max(1, period)) return true;
      return n.periodic === true && Math.abs(Math.abs(v - k) - period) <= 1e-9 * Math.max(1, period);
    })?.point;
  const lastKnot = geom.knots.length - 1;
  spec.fit = geom.knots.map((k, i) => {
    if (i === 0) return { point: piece.from.id, knot: 0 };
    if (i === lastKnot) return { point: piece.to.id, knot: i };
    const id = original(k);
    if (id !== undefined) return { point: id, knot: i };
    const q = pointAt(geom, k);
    return { point: draft.newPoint(q[0], q[1]), knot: i };
  });
  const start = piece.from.original === "start" ? n.startTangent : "free";
  const end = piece.to.original === "end" ? n.endTangent : "free";
  if (start) spec.startTangent = start;
  if (end) spec.endTangent = end;
  return spec;
}

/**
 * Ties the pieces of the clicked curve to each other so they stay one curve: lines collinear; arcs share their centre and keep one radius
 * (equal, where the pieces do not already share an end point, which would make it redundant); ellipse arcs share their centre and axes; splines
 * and conics tangent where two pieces meet and the curve was smooth there.
 */
function tieRootPieces(draft: ModifyDraft, st: MemberState): void {
  const kind = st.member.geom.kind;
  const others = st.pieces.filter((p) => p.id !== st.kept);
  if (others.length === 0) return;
  if (kind === "line") {
    for (const p of others) draft.constraint("collinear", [st.kept, p.id]);
    return;
  }
  if (kind === "circle" || kind === "arc") {
    // Pieces that share an end point lie on one circle already (an arc keeps its end on its circle); one equal per group of joined pieces.
    const group = new Map<string, string>();
    const find = (id: string): string => {
      let r = id;
      while (group.has(r) && group.get(r) !== r) r = group.get(r)!;
      return r;
    };
    for (const a of st.pieces) for (const b of st.pieces) if (a !== b && (a.to.id === b.from.id || a.from.id === b.to.id)) group.set(find(a.id), find(b.id));
    const done = new Set([find(st.kept)]);
    for (const p of others) {
      if (done.has(find(p.id))) continue;
      done.add(find(p.id));
      draft.constraint("equal", [st.kept, p.id]);
    }
    return;
  }
  if (kind === "spline" || kind === "conic") {
    const g = st.member.geom;
    for (const a of st.pieces) {
      for (const b of st.pieces) {
        if (a === b || a.to.id !== b.from.id || a.to.original || b.from.original) continue;
        if (g.kind === "spline" && !smoothAt(g, a.to.t)) continue;
        draft.constraint("tangent", [a.id, b.id]);
      }
    }
  }
}

/** A spline is smooth (its tangent turns continuously) at t unless t is a knot with multiplicity of at least its degree. */
function smoothAt(g: Extract<CurveGeom, { kind: "spline" }>, t: number): boolean {
  const range = parameterRange(g);
  const u = range.closed ? wrapParameter(g, t) : t;
  const i = g.knots.findIndex((k) => Math.abs(k - u) <= 1e-12 * Math.max(1, range.hi - range.lo));
  return i < 0 || g.mults[i]! < g.degree;
}

/** The patterns that refer to any of these ids. */
function patternsOf(s: SketchData, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return (s.patterns ?? []).filter((p) => patternRefs(p).some((id) => set.has(id))).map((p) => p.id);
}

/**
 * A pattern whose sources grew (new pieces, an arc instead of a circle) copies more values per place: refused with the room the other patterns
 * leave (patternValues), or patternNoRoom when not even one copy fits, as when the pattern is made (sketch-shapes/pattern.ts).
 */
function checkPatternRoom(s: SketchData, pid: string): void {
  const p = s.patterns?.find((x) => x.id === pid);
  if (!p) return;
  const room = patternRoom({ ...s, patterns: s.patterns!.filter((x) => x.id !== pid) }, p.sources);
  const places = 1 + p.instances.filter((i) => !i.suppressed).length;
  if (places <= room.maxPlaces) return;
  if (room.maxPlaces < 2) {
    throw new Invalid(`No pattern of the cut pieces fits in this sketch: the other patterns and one place of its sources copy more than ${MAX_PATTERN_COPIED_VALUES} values.`, "patternNoRoom", {
      max: MAX_PATTERN_COPIED_VALUES,
    });
  }
  throw new Invalid(`With the cut pieces the pattern may have at most ${room.maxPlaces} places (each place copies ${room.perPlace} values, at most ${MAX_PATTERN_COPIED_VALUES} per sketch); it has ${places}.`, "patternValues", {
    places: room.maxPlaces,
    perPlace: room.perPlace,
    max: MAX_PATTERN_COPIED_VALUES,
  });
}

/** Refuses when a dimension that falls is used by a formula of a value that stays (as deleting it would be refused). */
function checkFormulaUses(before: SketchData, after: SketchData, uses: FormulaUses): void {
  const kept = new Set(after.constraints.map((c) => c.id));
  const fallen = before.constraints.filter((c) => isDimension(c) && !kept.has(c.id) && uses.has(c.id));
  const slots = new Set(fallen.map((c) => uses.get(c.id)!.slot));
  for (const c of fallen) {
    const use = uses.get(c.id)!;
    if (use.users.some((u) => !slots.has(u))) {
      throw new Invalid(`The dimension ${use.name} is used by formulas and would be gone after this change.`, "modifyFormulaInUse", { name: use.name });
    }
  }
}

/**
 * How the formulas of the document use the dimensions of one sketch: every dimension some formula uses, with its name (d3), its slot and the
 * slots of the values whose formulas use it. The editor's draft reads it from the document (ModifyDraft.formulaUses), so splitCurve has it without
 * the tool; a caller that works without a draft of the editor hands it over (SplitInput.formulaUses).
 */
export function formulaUses(doc: HalfCubeDocument, sketchId: string): FormulaUses {
  const sketch = sketchFeature(doc, sketchId)?.sketch;
  const out = new Map<string, { name: string; slot: string; users: string[] }>();
  if (!sketch) return out;
  const graph = documentGraph(doc);
  for (const c of sketch.constraints) {
    if (!isDimension(c)) continue;
    const slot = dimensionSlotId(sketchId, c.id);
    const users = graph.nodes.get(slot)?.dependents ?? [];
    if (users.length > 0) out.set(c.id, { name: dimensionName(c), slot, users: [...users] });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The corner point of a fillet or chamfer

export interface CornerRule {
  /** The corner stays as a point with "point on curve" to both neighbours. */
  readonly keep: boolean;
  /** The point ids at the corner (the end of each neighbour there; one when they share it). */
  readonly points: readonly string[];
  /** What ties the corner to other geometry: constraint and dimension ids, other curves and patterns that use a corner point. */
  readonly holding: readonly string[];
  /**
   * Both neighbours can carry a point beyond their new end (a line its infinite line, an arc its whole circle, an ellipse arc its whole
   * ellipse). A spline or a conic holds a point only within its range: the corner of a fillet with one cannot stay, and what holds it falls.
   */
  readonly extendable: boolean;
}

/**
 * Whether the corner point between two curves stays (a deliberate rule): at a chamfer always (its dimensions hang
 * on it); at a fillet only when something ties it to other geometry (a dimension, a constraint with something besides the two curves, another
 * curve or a pattern) and both curves can carry it; otherwise it falls with what refers to it (a dimension that formulas use is then refused).
 * `corner` are the end points of the two curves at the corner (the same id, or two joined by coincident).
 */
export function cornerPointRule(s: SketchData, curves: readonly [string, string], corner: readonly string[], kind: "fillet" | "chamfer"): CornerRule {
  const points = [...new Set(corner)];
  const own = new Set([...points, ...curves]);
  const holding: string[] = [];
  for (const c of s.constraints) {
    if (!c.refs.some((r) => points.includes(r))) continue;
    // The coincidence of the two corner points and constraints between the two curves themselves do not hold the corner to anything else.
    if (c.refs.every((r) => own.has(r))) continue;
    holding.push(c.id);
  }
  for (const curve of curveElements(s)) if (!curves.includes(curve.id) && curve.points.some((p) => points.includes(p))) holding.push(curve.id);
  for (const p of s.patterns ?? []) if (patternRefs(p).some((id) => points.includes(id))) holding.push(p.id);
  const extendable = curves.every((id) => {
    const list = listOf(s, id);
    return list === "lines" || list === "arcs" || list === "circles" || list === "ellipseArcs" || list === "ellipses";
  });
  return { keep: extendable && (kind === "chamfer" || holding.length > 0), points, holding, extendable };
}

/**
 * Keeps the corner point after both neighbours were cut (splitCurve with keepPoints = rule.points): the corner points become one (the first),
 * the coincidence between them goes, and the point gets "point on curve" to each neighbour's kept piece, so it stays at the intersection of
 * their extensions. Returns the id of the corner point. An ordinary point: no fillet object stores where it lies.
 */
export function keepCorner(draft: ModifyDraft, rule: CornerRule, kept: readonly [string, string]): string {
  const [point, ...others] = rule.points;
  if (point === undefined) throw new Error("A corner needs a point.");
  if (others.length > 0) {
    draft.rewriteRefs(new Map(others.map((id) => [id, point] as const)));
    const self = draft.sketch.constraints.filter((c) => c.kind === "coincident" && c.refs.every((r) => r === point)).map((c) => c.id);
    draft.remove([...self, ...others]);
  }
  for (const curve of kept) {
    const has = draft.sketch.constraints.some((c) => c.kind === "pointOnCurve" && c.refs[0] === point && c.refs[1] === curve);
    if (!has) draft.constraint("pointOnCurve", [point, curve]);
  }
  return point;
}
