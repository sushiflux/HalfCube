// A sketch on a sheet of a drawing (DrawingSheetSketch): lines, circles and arcs held by constraints and dimensions, on the paper or on a view. It is the sketch of the
// timeline with fewer lists and fewer kinds of constraints, and solved by the same solver. On a view it can be tied to edges and corners of the model: each has an entry in
// refs with the anchor it is found by and the place it had last, and is fixed geometry for the solver.
//
// What passes this check can be sent to the solver: the engine never refuses it as damaged. The engine checks the same (engine/src/model/drawing_sketches.cpp).
import {
  MAX_DRAWING_PAPER_MM,
  MAX_DRAWING_SKETCH_CONSTRAINTS,
  MAX_DRAWING_SKETCH_GEOMETRY,
  MAX_DRAWING_SKETCH_REFS,
  MAX_MODEL_EXTENT_MM,
  MAX_PROJECTED_REACH_MM,
  type ProjectedGeometry,
} from "../engine/generated/protocol.ts";
import type { Dimension, DrawingSheetSketch, DrawingSketchPlace, DrawingSketchRef, DrawingViewPoint, SketchConstraint, SketchData } from "./types.ts";

/** What a constraint can refer to: a point, a line, a circle or an arc. */
type RefKind = "P" | "L" | "C" | "A";

const CURVE_PAIRS = ["LL", "LC", "LA", "CL", "CC", "CA", "AL", "AC", "AA"];
const ROUND_PAIRS = ["CC", "CA", "AC", "AA"];

/** The kinds of constraints and dimensions a sketch on a sheet has, each with what it refers to, in this order. */
const REFS_OF: Readonly<Partial<Record<SketchConstraint["kind"], readonly string[]>>> = {
  coincident: ["PP"],
  pointOnCurve: ["PL", "PC", "PA"],
  horizontal: ["L"],
  vertical: ["L"],
  parallel: ["LL"],
  perpendicular: ["LL"],
  equal: ["LL", ...ROUND_PAIRS],
  tangent: CURVE_PAIRS,
  midpoint: ["PL", "PA"],
  concentric: ROUND_PAIRS,
  collinear: ["LL"],
  symmetric: ["PPL", "PPP", "LLL", "CCL", "AAL"],
  fix: ["P", "L", "C", "A"],
  distance: ["L", "PP", "PL", "PC", "PA", "LP", "CP", "AP", ...CURVE_PAIRS],
  distanceX: ["PP"],
  distanceY: ["PP"],
  angle: ["LL"],
  diameter: ["C", "A"],
  radius: ["C", "A"],
};

/** Whether a sketch on a sheet can have a constraint or a dimension of this kind. */
export const isSheetConstraintKind = (kind: SketchConstraint["kind"]): boolean => REFS_OF[kind] !== undefined;

/** The lists of a sketch that one on a sheet does not have. The first three are kept by the editor while a sketch is open and never stored on a sheet. */
const OTHER_LISTS = ["forms", "shapeCounts", "steps", "ellipses", "ellipseArcs", "splines", "conics", "texts", "patterns"] as const satisfies readonly (keyof SketchData)[];

const isDimension = (c: SketchConstraint): c is Dimension => "value" in c;

/**
 * The sketch as a sheet stores it: without the record of its steps, the numbers of its shapes and dimensions, and without a list of arcs that is empty. What a sheet cannot
 * have at all (other curves, formulas) stays, so that the check finds it.
 */
export function storedSketch(sketch: SketchData): SketchData {
  const { forms: _forms, shapeCounts: _counts, steps: _steps, arcs, ...rest } = sketch;
  const constraints = sketch.constraints.map((c): SketchConstraint => {
    if (!isDimension(c) || c.number === undefined) return c;
    const { number: _number, ...dimension } = c;
    return dimension;
  });
  return { ...rest, constraints, ...(arcs?.length ? { arcs } : {}) };
}

// ------------------------------------------------------------------------------------------------ what it is tied to

const EDGE = "@edge:", VERTEX = "@vertex:", CENTRE = "@center:";
/** What an edge or a corner is called in the sketch. Letters between the r and the number come from documents that are renumbered while they are joined. */
const REF_ID = /^@(?:edge|vertex):r[a-z]*[0-9]+$/;

/** What the constraints call the centre of a round edge. */
export const centreOfRef = (id: string): string => CENTRE + id.slice(EDGE.length);

/** The edges and corners a sketch is tied to as the fixed geometry the solver takes, each where it lay last. */
export function projectedOfRefs(refs: readonly Pick<DrawingSketchRef, "id" | "was">[]): ProjectedGeometry {
  const out: ProjectedGeometry = { points: [], lines: [], circles: [], arcs: [] };
  const point = (id: string, at: DrawingViewPoint): string => {
    out.points.push({ id, x: at.u, y: at.v });
    return id;
  };
  for (const { id, was } of refs) {
    // The ends of an edge are points of their own that no constraint can name.
    const end = (name: string, at: DrawingViewPoint): string => point(`${VERTEX}${id.slice(1)}:${name}`, at);
    if (was.kind === "point") point(id, was.at);
    else if (was.kind === "line") out.lines.push({ id, p1: end("a", was.a), p2: end("b", was.b) });
    else if (was.kind === "circle") out.circles.push({ id, center: point(centreOfRef(id), was.centre), radius: was.radius });
    else out.arcs.push({ id, center: point(centreOfRef(id), was.centre), start: end("a", was.start), end: end("b", was.end), radius: radiusOf(was) });
  }
  return out;
}

const radiusOf = (was: DrawingSketchPlace & { kind: "arc" }): number => Math.hypot(was.start.u - was.centre.u, was.start.v - was.centre.v);

function placeProblems(was: DrawingSketchPlace, path: string): string[] {
  const points = was.kind === "point" ? [was.at] : was.kind === "line" ? [was.a, was.b] : was.kind === "circle" ? [was.centre] : [was.centre, was.start, was.end];
  if (points.some((p) => Math.max(Math.abs(p.u), Math.abs(p.v)) > MAX_PROJECTED_REACH_MM)) return [`${path} lies more than ${MAX_PROJECTED_REACH_MM} mm away.`];
  if (was.kind === "line" && was.a.u === was.b.u && was.a.v === was.b.v) return [`${path} is a line without a length.`];
  if (was.kind === "circle" && !(was.radius > 0)) return [`${path}.radius is not above 0.`];
  const radius = was.kind === "arc" ? radiusOf(was) : 1;
  return radius > 0 && radius <= MAX_PROJECTED_REACH_MM ? [] : [`${path} is an arc with the radius ${radius} mm.`];
}

/** The kind of everything of the model a constraint can name; reports what is wrong with the entries. */
function tiedKinds(refs: readonly DrawingSketchRef[], path: string, out: string[]): Map<string, RefKind> {
  const kinds = new Map<string, RefKind>();
  refs.forEach((r, i) => {
    const at = `${path}[${i}]`;
    const edge = r.id.startsWith(EDGE);
    if (!REF_ID.test(r.id)) out.push(`${at}.id is "${r.id}"; it is @edge: or @vertex:, then r and a number.`);
    if (kinds.has(r.id)) out.push(`${at}.id is "${r.id}", which another one has already.`);
    if (edge !== (r.anchor.kind === "edge") || edge === (r.was.kind === "point")) out.push(`${at}: the id, the anchor and the place are not all of an edge or all of a corner.`);
    out.push(...placeProblems(r.was, `${at}.was`));
    kinds.set(r.id, r.was.kind === "point" ? "P" : r.was.kind === "line" ? "L" : r.was.kind === "circle" ? "C" : "A");
    if (r.was.kind === "circle" || r.was.kind === "arc") kinds.set(centreOfRef(r.id), "P");
  });
  return kinds;
}

// ------------------------------------------------------------------------------------------------ rules

/** An id of a point, a curve or a constraint: not empty, and without what the engine and the references keep for themselves. */
const ELEMENT_ID = /^[^@.[\]~*#+,|][^.[\]~*#+,|]*$/;

function valueProblems(d: Dimension, path: string): string[] {
  const out: string[] = [];
  const { value, unit } = d.value;
  if (d.number !== undefined) out.push(`${path}.number: a dimension of a sketch on a sheet has none.`);
  if (d.value.expression !== undefined) out.push(`${path}.value has a formula; a sketch on a sheet has none.`);
  if (unit !== (d.kind === "angle" ? "deg" : "mm")) out.push(`${path}.value has the unit ${unit}.`);
  if (Math.abs(value) > MAX_MODEL_EXTENT_MM) out.push(`${path}.value is ${value}; it is at most ${MAX_MODEL_EXTENT_MM}.`);
  if (d.driving && !(value > 0) && (d.kind === "distance" || d.kind === "diameter" || d.kind === "radius")) out.push(`${path}.value is not above 0.`);
  if (!d.reverse) return out;
  if (d.kind !== "angle" || d.reverse.length !== 2) out.push(`${path}.reverse belongs to an angle and has two entries.`);
  if (d.driving && !(value >= 0 && value <= 180)) out.push(`${path}.value is ${value}; an angle between two rays lies from 0 to 180 degrees.`);
  return out;
}

/** `centres`: the point each round curve has its centre at; `ends`: the two points of each line of the sketch, in either order the same text. */
function constraintProblems(c: SketchConstraint, path: string, kinds: ReadonlyMap<string, RefKind>, centres: ReadonlyMap<string, string>, ends: ReadonlyMap<string, string>): string[] {
  const taken = REFS_OF[c.kind];
  if (!taken) return [`${path}.kind is ${c.kind}, which a sketch on a sheet does not have.`];
  const unknown = c.refs.find((r) => !kinds.has(r));
  if (unknown !== undefined) return [`${path}.refs names "${unknown}", which the sketch does not have.`];
  if (!taken.includes(c.refs.map((r) => kinds.get(r)).join(""))) return [`${path}.refs are not what the kind ${c.kind} goes with.`];
  const out: string[] = [];
  if ((!isDimension(c) || c.driving) && c.refs.every((r) => r.startsWith("@"))) out.push(`${path}.refs names nothing of the sketch that can move.`);
  if (c.kind === "tangent" && c.refs[0] === c.refs[1]) out.push(`${path}.refs names one curve twice.`);
  if (c.kind === "concentric" && centres.get(c.refs[0]!) === centres.get(c.refs[1]!)) out.push(`${path}.refs have the same centre already.`);
  if (c.kind === "collinear" && ends.has(c.refs[0]!) && ends.get(c.refs[0]!) === ends.get(c.refs[1]!)) out.push(`${path}.refs run through the same two points already.`);
  if (c.kind === "symmetric" && c.refs.slice(0, 2).some((r) => r === "@axisU" || r === "@axisV")) out.push(`${path}.refs names an axis as a mirrored line.`);
  if (isDimension(c)) out.push(...valueProblems(c, path));
  else if (c.sidesExpression !== undefined) out.push(`${path} has a formula; a sketch on a sheet has none.`);
  return out;
}

/** The rules of a sketch on a sheet the schema cannot say; for one that matches it. That its view is there is checked with the sheet. */
export function sheetSketchProblems(x: DrawingSheetSketch, path: string): string[] {
  const { sketch, refs } = x;
  const at = `${path}.sketch`;
  const arcs = sketch.arcs ?? [];
  const out: string[] = [];
  for (const name of OTHER_LISTS) if (sketch[name] !== undefined) out.push(`${at}.${name}: a sketch on a sheet does not have this list.`);
  const count = sketch.points.length + sketch.lines.length + sketch.circles.length + arcs.length;
  if (count > MAX_DRAWING_SKETCH_GEOMETRY) out.push(`${at} has ${count} points and curves; on a sheet it has at most ${MAX_DRAWING_SKETCH_GEOMETRY}.`);
  if (sketch.constraints.length > MAX_DRAWING_SKETCH_CONSTRAINTS) out.push(`${at}.constraints holds ${sketch.constraints.length} entries; on a sheet a sketch has at most ${MAX_DRAWING_SKETCH_CONSTRAINTS}.`);
  if (sketch.points.length === 0) out.push(`${at}.points must not be empty.`);
  if (sketch.arcs?.length === 0) out.push(`${at}.arcs must not be empty.`);
  if (refs && x.view === undefined) out.push(`${path}.refs goes with a sketch on a view only.`);
  if (refs && (refs.length === 0 || refs.length > MAX_DRAWING_SKETCH_REFS)) out.push(`${path}.refs holds ${refs.length} entries; it has from 1 to ${MAX_DRAWING_SKETCH_REFS}.`);
  if (out.length > 0) return out;

  const ids = new Set<string>();
  const claim = (id: string, where: string): void => {
    if (!ELEMENT_ID.test(id)) out.push(`${where}.id is "${id}", which is no id of a part of a sketch.`);
    if (ids.has(id)) out.push(`${where}.id is "${id}", which another part of the sketch has already.`);
    ids.add(id);
  };
  const reach = x.view === undefined ? MAX_DRAWING_PAPER_MM : MAX_MODEL_EXTENT_MM;
  const kinds = new Map<string, RefKind>([["@origin", "P"], ["@axisU", "L"], ["@axisV", "L"], ...tiedKinds(refs ?? [], `${path}.refs`, out)]);
  /** The point each round curve has its centre at. */
  const centres = new Map<string, string>((refs ?? []).map((r) => [r.id, centreOfRef(r.id)]));
  const ends = new Map(sketch.lines.map((l) => [l.id, JSON.stringify([l.p1, l.p2].sort())]));
  const points = new Map(sketch.points.map((p) => [p.id, p]));
  const onPoints = (where: string, ...names: string[]): void => {
    const unknown = names.find((n) => !points.has(n));
    if (unknown !== undefined) out.push(`${where} uses the point "${unknown}", which the sketch does not have.`);
    else if (new Set(names).size < names.length) out.push(`${where} uses one point twice.`);
  };
  sketch.points.forEach((p, i) => {
    claim(p.id, `${at}.points[${i}]`);
    if (Math.max(Math.abs(p.x), Math.abs(p.y)) > reach) out.push(`${at}.points[${i}] lies more than ${reach} mm away.`);
    kinds.set(p.id, "P");
  });
  sketch.lines.forEach((l, i) => {
    const where = `${at}.lines[${i}]`;
    claim(l.id, where);
    onPoints(where, l.p1, l.p2);
    if (l.role === "centerline" && !l.construction) out.push(`${where} is a centre line and no construction line.`);
    kinds.set(l.id, "L");
  });
  sketch.circles.forEach((c, i) => {
    const where = `${at}.circles[${i}]`;
    claim(c.id, where);
    onPoints(where, c.center);
    if (!(c.radius > 0 && c.radius <= reach)) out.push(`${where}.radius is ${c.radius}; it is above 0 and at most ${reach} mm.`);
    kinds.set(c.id, "C");
    centres.set(c.id, c.center);
  });
  arcs.forEach((a, i) => {
    const where = `${at}.arcs[${i}]`;
    claim(a.id, where);
    onPoints(where, a.center, a.start, a.end);
    const centre = points.get(a.center), start = points.get(a.start);
    const radius = centre && start ? Math.hypot(start.x - centre.x, start.y - centre.y) : 1;
    if (!(radius > 0 && radius <= MAX_MODEL_EXTENT_MM)) out.push(`${where} has the radius ${radius}; it is above 0 and at most ${MAX_MODEL_EXTENT_MM} mm.`);
    kinds.set(a.id, "A");
    centres.set(a.id, a.center);
  });
  const used = new Set<string>();
  sketch.constraints.forEach((c, i) => {
    const where = `${at}.constraints[${i}]`;
    claim(c.id, where);
    out.push(...constraintProblems(c, where, kinds, centres, ends));
    for (const r of c.refs) used.add(r);
  });
  (refs ?? []).forEach((r, i) => {
    if (!used.has(r.id) && !used.has(centreOfRef(r.id))) out.push(`${path}.refs[${i}] is used by nothing in the sketch.`);
  });
  return out;
}
